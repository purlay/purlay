/**
 * What My work's bar for chosen rows does to many items at once (G1.5b): Mark done, a due date, a move to a section. Each is
 * drawn at once, said in one toast with one Undo for all, and resolves with the items that could not be changed, which the bar
 * keeps chosen for Retry.
 *
 * - **Done and due** go through the item's own route, one request an item at the server's pace (`usePacedRun`: ten at a time,
 *   a batch a second, the person's write budget), each guarded by when it was read (an item in no project: last write wins, as
 *   `no-project.ts` has it). The list is read again once, when the run ends, never once an item.
 * - **A move** is the bulk placement (`useMyWorkMoves().moveMany`): a hundred items a request, each last of its section.
 * - **Honest about the rest:** "Moved 8 of 10 to Do today, 2 could not be changed", with the ones refused named in the toast and
 *   left chosen. An item that starts after the day asked is refused with its reason and not sent.
 * - **Undo** puts back what was changed: a finish or a date item by item, guarded by the server's answer, so a change made since
 *   is not overwritten; a move by one bulk placement per hundred, each back in the section it left, in the order it had there
 *   (the route places each last, so among the items it did not move it lands at the section's end). What Undo could not put back
 *   is named.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { UpdateWorkItemRequest, WorkItem } from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { shortDay } from '../health-words';
import { useProjectsApi } from '../projects-api';
import { useWorkToast } from '../parts/work-toast';
import { sessionOver, useListed, usePacedRun } from '../views/bulk-changes';
import { SECTION_KEYS, sectionOf, sectionsOf, type SectionKey } from './model';
import type { MyWorkMoves, MyWorkRead, RowProject } from './my-work-data';

export interface MyWorkBulk {
  /** Each resolves with the ids that could not be changed: what the bar keeps chosen for Retry. */
  readonly markDone: (items: readonly WorkItem[]) => Promise<readonly string[]>;
  readonly setDue: (items: readonly WorkItem[], day: string | null) => Promise<readonly string[]>;
  readonly move: (items: readonly WorkItem[], to: SectionKey) => Promise<readonly string[]>;
}

interface Naming {
  readonly name: (item: WorkItem) => string;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly section: (section: SectionKey) => string;
}

/** An item not changed, and why, in words. */
interface Refused {
  readonly item: WorkItem;
  readonly reason: string;
}

/** Why the server did not take a change, in words; `over` where the session is, so the rest would fare no better. */
interface Refusal {
  readonly reason: string;
  readonly over: boolean;
}

/** A refusal as the run takes it: one for a session that is over stops it, its words kept in `stops`. */
const endOf = ({ reason, over }: Refusal, stops: string[]): false | 'stop' => {
  if (!over) return false;
  stops.push(reason);
  return 'stop';
};

/** An item changed by the run: what it was, and the server's answer, which its Undo is guarded by. */
interface Kept {
  readonly item: WorkItem;
  readonly answer: WorkItem;
  readonly back: UpdateWorkItemRequest;
}

export const useMyWorkBulk = (naming: Naming, moves: MyWorkMoves): MyWorkBulk => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const paced = usePacedRun();
  const describeFailure = useDescribeFailure();
  // A finish refused while the item waits on an open one (D-378) says so: Retry will not change it until that one is done.
  const describe = useCallback(
    (failure: unknown): string =>
      codeOf(failure) === 'BLOCKED_BY_OPEN_ITEM'
        ? t('projects.mine.bulk.blocked')
        : describeFailure(failure),
    [describeFailure, t],
  );
  const latest = useRef(naming);
  latest.current = naming;
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);

  const listed = useListed();

  /** An item drawn as `patch` makes it, or taken off the list (`null`); the read at the run's end settles it. */
  const patchItem = useCallback(
    (itemId: string, patch: (item: WorkItem) => WorkItem | null): void => {
      client.setQueryData<MyWorkRead>(key, (data) =>
        data === undefined
          ? data
          : {
              ...data,
              items: data.items.flatMap((each) => {
                if (each.id !== itemId) return [each];
                const next = patch(each);
                return next === null ? [] : [next];
              }),
            },
      );
    },
    [client, key],
  );

  /** One change of one item, as it was read: the server's item, or why it was refused, in words. */
  const send = useCallback(
    (item: WorkItem, request: UpdateWorkItemRequest): Promise<WorkItem | Refusal> =>
      api
        .updateWorkItem(
          workspace.id,
          item.id,
          item.projectId === null ? request : { ...request, expectedUpdatedAt: item.updatedAt },
        )
        .then(
          (answer): WorkItem => answer,
          (failure: unknown) => ({ reason: describe(failure), over: sessionOver(failure) }),
        ),
    [api, workspace.id, describe],
  );

  const reread = useCallback((): void => {
    // The sidebar's count, the projects' screens, and this list, once for the whole run. Not waited for: a project still being
    // read under the same key would hold the bar's next change until it came.
    void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  }, [client, workspace.id]);

  /** Puts back what a run kept, each guarded by the server's answer; what could not be put back is named. */
  const undoChanges = useCallback(
    async (kept: readonly Kept[], tag: string): Promise<void> => {
      const stops: string[] = [];
      const taken = await paced(kept, (each) =>
        send(each.answer, each.back).then((answer) =>
          'reason' in answer ? endOf(answer, stops) : true,
        ),
      );
      reread();
      const notBack = kept.filter((_, at) => taken[at] !== true);
      if (notBack.length === 0) return;
      const back = kept.length - notBack.length;
      const items = listed(notBack.map((each) => latest.current.name(each.item)));
      show({
        tag,
        tone: 'error',
        message:
          back === 0 ? t('projects.bulk.noneUndone') : t('projects.bulk.undone', { count: back }),
        detail:
          stops[0] === undefined
            ? t('projects.bulk.notUndone', { items })
            : t('projects.bulk.left', { items, reason: stops[0] }),
      });
    },
    [paced, send, reread, show, t, listed],
  );

  /**
   * Says what a run did: all of it, some of it (how many of how many, the rest named), or nothing; Undo for what was done.
   * `refused` are the items not sent, each with its reason.
   */
  const say = useCallback(
    ({
      tag,
      total,
      done,
      failed,
      refused,
      all,
      some,
      undo,
    }: {
      readonly tag: string;
      readonly total: number;
      readonly done: number;
      readonly failed: readonly Refused[];
      readonly refused: readonly Refused[];
      readonly all: (count: number) => string;
      readonly some: (done: number, count: number, failed: number) => string;
      readonly undo: () => void;
    }): void => {
      // Grouped by reason, so a request of a hundred refused for one reason says it once.
      const byReason = new Map<string, string[]>();
      for (const each of [...refused, ...failed])
        byReason.set(each.reason, [
          ...(byReason.get(each.reason) ?? []),
          latest.current.name(each.item),
        ]);
      const names = [...byReason].map(([reason, keys]) =>
        t('projects.bulk.refusedOne', { key: listed(keys), reason }),
      );
      const detail =
        names.length === 0
          ? {}
          : {
              detail: t('projects.bulk.refused', {
                items: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names),
              }),
            };
      if (done === 0) {
        show({ tag, tone: 'error', message: t('projects.bulk.noneChanged'), ...detail });
        return;
      }
      show({
        tag,
        glyph: 'check',
        message: names.length === 0 ? all(done) : some(done, total, total - done),
        ...detail,
        actionLabel: t('projects.board.undo'),
        onAction: undo,
      });
    },
    [show, t, listed, locale],
  );

  // Each run's toast tag: its words, then an Undo's failure, in one place.
  const runs = useRef(0);
  const tagOf = useCallback((): string => {
    runs.current += 1;
    return `mine-bulk:${String(runs.current)}`;
  }, []);

  /** Each item changed at the server's pace, drawn first; the kept and the refused. */
  const changeEach = useCallback(
    async (
      items: readonly WorkItem[],
      plan: (item: WorkItem) => {
        readonly request: UpdateWorkItemRequest;
        readonly back: UpdateWorkItemRequest;
        readonly shown: (item: WorkItem) => WorkItem;
        /** The row once the server took it: drawn as answered, or off the list (a finish). */
        readonly landed: (answer: WorkItem) => WorkItem | null;
      },
    ): Promise<{ readonly kept: readonly Kept[]; readonly failed: readonly Refused[] }> => {
      void client.cancelQueries({ queryKey: key });
      const planned = items.map((item) => ({ item, ...plan(item) }));
      for (const each of planned) patchItem(each.item.id, each.shown);
      const kept: Kept[] = [];
      const failed: Refused[] = [];
      const stops: string[] = [];
      await paced(planned, async (each) => {
        const answer = await send(each.item, each.request);
        if ('reason' in answer) {
          patchItem(each.item.id, () => each.item);
          failed.push({ item: each.item, reason: answer.reason });
          return endOf(answer, stops);
        }
        patchItem(each.item.id, () => each.landed(answer));
        kept.push({ item: each.item, answer, back: each.back });
        return true;
      });
      // Those a stopped run never sent are drawn as they were, and said as not changed.
      for (const reason of stops.slice(0, 1))
        for (const { item } of planned.slice(kept.length + failed.length)) {
          patchItem(item.id, () => item);
          failed.push({ item, reason });
        }
      reread();
      return { kept, failed };
    },
    [client, key, patchItem, paced, send, reread],
  );

  const markDone = useCallback(
    async (items: readonly WorkItem[]): Promise<readonly string[]> => {
      const tag = tagOf();
      // A project not read yet has not said its done status: the item is not finished by a bare state (as its row's Mark done
      // is not offered then).
      const unread = (item: WorkItem): boolean =>
        item.projectId !== null && latest.current.projectOf(item) === undefined;
      const refused = items
        .filter(unread)
        .map((item) => ({ item, reason: t('projects.mine.bulk.notRead') }));
      const { kept, failed } = await changeEach(
        items.filter((item) => !unread(item)),
        (item) => {
          // MW7: the project's first done status; an item in no project is done by its state.
          const done = latest.current.projectOf(item)?.done;
          return {
            request:
              item.projectId === null || done === undefined
                ? { state: 'done' }
                : { status: done.id },
            back:
              item.projectId === null || item.statusId === null
                ? { state: 'open' }
                : { status: item.statusId },
            shown: (each): WorkItem => ({
              ...each,
              state: 'done',
              ...(done === undefined ? {} : { statusId: done.id }),
            }),
            landed: (): null => null,
          };
        },
      );
      say({
        tag,
        total: items.length,
        done: kept.length,
        failed,
        refused,
        all: (count) => t('projects.mine.bulk.done', { count }),
        some: (done, count, left) =>
          t('projects.mine.bulk.doneSome', { done, count, failed: left }),
        undo: () => void undoChanges(kept, tag),
      });
      // One whose project was not read yet is kept for Retry too: by then it is.
      return [...refused, ...failed].map((each) => each.item.id);
    },
    [tagOf, changeEach, say, t, undoChanges],
  );

  const setDue = useCallback(
    async (items: readonly WorkItem[], day: string | null): Promise<readonly string[]> => {
      const tag = tagOf();
      const changing = items.filter((item) => item.dueOn !== day);
      // A due date before the item's start is refused by the server: said with its reason, never sent.
      const startsAfter = (item: WorkItem): boolean =>
        day !== null && item.startsOn !== null && day < item.startsOn;
      const refused = changing
        .filter(startsAfter)
        .map((item) => ({ item, reason: t('projects.bulk.startsAfter') }));
      const sent = changing.filter((item) => !startsAfter(item));
      if (sent.length === 0 && refused.length === 0) {
        show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        return [];
      }
      const { kept, failed } = await changeEach(sent, (item) => ({
        request: { dueOn: day },
        back: { dueOn: item.dueOn },
        shown: (each): WorkItem => ({ ...each, dueOn: day }),
        landed: (answer): WorkItem => answer,
      }));
      say({
        tag,
        total: changing.length,
        done: kept.length,
        failed,
        refused,
        all: (count) =>
          day === null
            ? t('projects.mine.bulk.undated', { count })
            : t('projects.mine.bulk.dated', { count, date: shortDay(locale, day) }),
        some: (done, count, left) =>
          t('projects.mine.bulk.datedSome', { done, count, failed: left }),
        undo: () => void undoChanges(kept, tag),
      });
      // Every row not changed stays chosen, a refused one too: its start can be moved, and the date set again.
      return [...refused, ...failed].map((each) => each.item.id);
    },
    [tagOf, changeEach, say, show, t, locale, undoChanges],
  );

  const { moveMany } = moves;
  const move = useCallback(
    async (items: readonly WorkItem[], to: SectionKey): Promise<readonly string[]> => {
      const tag = tagOf();
      const before = client.getQueryData<MyWorkRead>(key);
      if (before === undefined) return [];
      const moving = items.filter((item) => sectionOf(before, item.id) !== to);
      if (moving.length === 0) {
        show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        return [];
      }
      const { moved, failed } = await moveMany(
        moving.map((item) => ({ itemId: item.id, section: to })),
      );
      const failedItems = moving.flatMap((item) => {
        const refusal = failed.find((each) => each.itemId === item.id);
        return refusal === undefined ? [] : [{ item, reason: describe(refusal.failure) }];
      });
      const words = latest.current.section(to);
      say({
        tag,
        total: moving.length,
        done: moved.length,
        failed: failedItems,
        refused: [],
        all: (count) => t('projects.mine.bulk.moved', { count, section: words }),
        some: (done, count, left) =>
          t('projects.mine.bulk.movedSome', { done, count, failed: left, section: words }),
        undo: () => {
          const now = client.getQueryData<MyWorkRead>(key);
          if (now === undefined) return;
          // Back to the section each left, in the order each had there; one moved on since is left where it is now.
          const was = sectionsOf(before);
          const back = SECTION_KEYS.flatMap((section) =>
            was[section]
              .filter((each) => moved.includes(each.id) && sectionOf(now, each.id) === to)
              .map((each) => ({ itemId: each.id, section })),
          );
          void moveMany(back).then(({ moved: putBack, failed: refusals }) => {
            const notBack = refusals.map((each) => each.itemId);
            if (notBack.length === 0) return;
            show({
              tag,
              tone: 'error',
              message:
                putBack.length === 0
                  ? t('projects.bulk.noneUndone')
                  : t('projects.bulk.undone', { count: putBack.length }),
              detail: t('projects.bulk.notUndone', {
                items: listed(
                  before.items
                    .filter((each) => notBack.includes(each.id))
                    .map((each) => latest.current.name(each)),
                ),
              }),
            });
          });
        },
      });
      return failed.map((each) => each.itemId);
    },
    [tagOf, client, key, moveMany, say, show, t, listed],
  );

  return useMemo(() => ({ markDone, setDue, move }), [markDone, setDue, move]);
};
