/**
 * What My work's bar for chosen rows does to many items at once (G1.5b): Mark done, a due date, a move to a section. Each is
 * drawn at once, said in one toast with one Undo for all, and resolves with the items that could not be changed, which the bar
 * keeps chosen for Retry.
 *
 * - **Done and due** go together, five hundred in a request (`sendChanges`, D-511), each item guarded by when it was read (one in
 *   no project: last write wins, as `no-project.ts` has it). The list is read again once, when the run ends. An item that was so
 *   already is not this run's: neither counted nor taken back.
 * - **A move** is the bulk placement (`useMyWorkMoves().moveMany`): a hundred items a request, each last of its section.
 * - **Honest about the rest:** "Moved 8 of 10 to Do today, 2 could not be changed", with the ones refused named in the toast and
 *   left chosen. An item that starts after the day asked is refused with its reason and not sent. One whose answer was lost is
 *   said to be unknown, not unchanged, and stays chosen too: asked for again, what was done stays done.
 * - **Undo** puts back what was changed: a finish or a date guarded by the server's answer, so a change made since is not
 *   overwritten; a move by one bulk placement per hundred, each back in the section it left, in the order it had there
 *   (the route places each last, so among the items it did not move it lands at the section's end). What Undo could not put back
 *   is named.
 */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { WorkItem, WorkItemSet } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { whilePersonHere } from '../../../lib/page-person';
import { useWorkspace } from '../../shell/workspace';
import { shortDay } from '../health-words';
import { sendChanges } from '../many-changes';
import { isContainer } from '../project-work';
import type { Undone } from '../parts/chosen-run';
import { useProjectsApi } from '../projects-api';
import { duringChange } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import {
  leftOutReason,
  nextRunTag,
  noneWords,
  useDescribeRunFailure,
  useNotDone,
  useRunOfMany,
} from '../views/many-said';
import { SECTION_KEYS, sectionOf, sectionsOf, type SectionKey } from './model';
import { useMineCache } from './mine-cache';
import type { ManyMoved, MyWorkMoves, RowProject } from './my-work-data';
import { useMyWorkNow, type MyWorkRead } from './my-work-read';

export interface MyWorkBulk {
  /** Each resolves with the items that could not be changed: what the bar keeps chosen for Retry. */
  readonly markDone: (items: readonly WorkItem[]) => Promise<Undone>;
  readonly setDue: (items: readonly WorkItem[], day: string | null) => Promise<Undone>;
  readonly move: (items: readonly WorkItem[], to: SectionKey) => Promise<Undone>;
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

/** An item to be changed, as it was read. */
interface Asked {
  readonly item: WorkItem;
  /** The time that guards it against somebody else's change; none where the last write wins. */
  readonly guard: string | undefined;
  readonly request: WorkItemSet;
  /** What it finishes or reopens the item to; none for a date. */
  readonly state: WorkItem['state'] | undefined;
}

/** An item changed by the run: what puts it back, guarded by the time the change left it at. */
type Kept = Asked;

/** The items a run did not change, by why. */
interface NotKept {
  readonly refused: readonly Refused[];
  /** Those a stopped run did not come to. */
  readonly left: readonly WorkItem[];
  /** Those whose answer was lost: they may be changed, and nobody here knows. */
  readonly unsure: readonly WorkItem[];
  /** What stopped it, in words. */
  readonly stopped: string;
  readonly stoppedBy: unknown;
}

/** Nothing stopped it. */
const TO_THE_END = { left: [], unsure: [], stopped: '', stoppedBy: null } as const;

const ALL_DONE: Undone = { ids: [], unsure: false };

const itemsOf = ({ refused, left, unsure }: NotKept): readonly WorkItem[] => [
  ...refused.map(({ item }) => item),
  ...left,
  ...unsure,
];

const undoneOf = (notKept: NotKept): Undone => ({
  ids: itemsOf(notKept).map((item) => item.id),
  unsure: notKept.unsure.length > 0,
});

/** Sends changes of items together, and sorts them by what became of each. */
const useSend = (
  naming: React.RefObject<Naming>,
): ((
  asked: readonly Asked[],
  tag: string,
  doing: 'change' | 'undo',
) => Promise<
  NotKept & {
    readonly done: readonly { readonly asked: Asked; readonly updatedAt: string }[];
    /** Those that were so already. */
    readonly already: readonly WorkItem[];
    readonly here: boolean;
  }
>) => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const describe = useDescribeRunFailure();
  const run = useRunOfMany();
  return async (asked, tag, doing) => {
    const here = whilePersonHere();
    const ends = await run(
      (onProgress) =>
        sendChanges(
          api,
          workspace.id,
          asked.map(({ item, guard, request, state }) => ({
            itemId: item.id,
            depth: item.depth,
            state,
            expectedUpdatedAt: guard,
            set: request,
          })),
          { here, onProgress },
        ),
      { total: asked.length, tag, doing },
    );
    const done: { asked: Asked; updatedAt: string }[] = [];
    const already: WorkItem[] = [];
    const refused: Refused[] = [];
    const left: WorkItem[] = [];
    const unsure: WorkItem[] = [];
    let stoppedBy: unknown = null;
    for (const each of asked) {
      const { item, request } = each;
      const end = ends.get(item.id);
      if (end?.kind === 'changed') done.push({ asked: each, updatedAt: end.updatedAt });
      else if (end?.kind === 'unchanged') already.push(item);
      else if (end?.kind === 'refused') {
        const project = naming.current.projectOf(item)?.detail;
        const container =
          project !== undefined &&
          item.typeId !== null &&
          isContainer(project, { typeId: item.typeId });
        refused.push({
          item,
          reason: leftOutReason(t, describe, end.failure, container, request),
        });
      } else if (end !== undefined) {
        stoppedBy = end.failure;
        (end.asked ? unsure : left).push(item);
      }
    }
    // The sidebar's count, the projects' screens, and this list, once for the whole run. Not waited for: a project still being
    // read under the same key would hold the bar's next change until it came.
    if (here()) void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    const stopped = left.length + unsure.length === 0 ? '' : describe(stoppedBy);
    return { done, already, refused, left, unsure, stopped, stoppedBy, here: here() };
  };
};

/** The items of a move that were refused, each with why. */
const refusedOf = (
  moving: readonly WorkItem[],
  { failed }: Pick<ManyMoved, 'failed'>,
  describe: (failure: unknown) => string,
): { readonly item: WorkItem; readonly reason: string }[] =>
  moving.flatMap((item) => {
    const refusal = failed.find((each) => each.itemId === item.id);
    return refusal === undefined ? [] : [{ item, reason: describe(refusal.failure) }];
  });

type DetailOf = (
  doing: 'change' | 'undo',
  done: number,
  notKept: NotKept,
) => ReturnType<ReturnType<typeof useNotDone>>;

const useDetailOf = (latest: { readonly current: Naming }): DetailOf => {
  const notDoneWords = useNotDone();
  /** The toast's second part, of the items not changed or not put back. */
  return useCallback(
    (doing, done, notKept) => {
      const { name } = latest.current;
      return notDoneWords(doing, {
        refused: notKept.refused.map(({ item, reason }) => ({ key: name(item), reason })),
        left: notKept.left.map(name),
        unsure: notKept.unsure.map(name),
        stopped: notKept.stopped,
        ...(done === 0 && { ledBy: notKept.stoppedBy }),
      });
    },
    [latest, notDoneWords],
  );
};

/** Items moved to a section together: what puts them back, by the sections as they were. */
interface MovedMany {
  readonly tag: string;
  readonly before: MyWorkRead;
  readonly to: SectionKey;
  readonly moved: readonly string[];
  /** What was done to so many of them, as it was said. */
  readonly all: (count: number) => string;
}

/** Undo of a move of many. */
const useMoveManyBack = (
  moveMany: MyWorkMoves['moveMany'],
  detailOf: DetailOf,
): ((undoing: MovedMany) => Promise<void>) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const describe = useDescribeRunFailure();
  const myWorkNow = useMyWorkNow();
  return useCallback(
    async ({ tag, before, to, moved, all }) => {
      let now: MyWorkRead;
      try {
        now = await myWorkNow();
      } catch (failure) {
        show({
          tag,
          tone: 'error',
          message: `${t('projects.bulk.noneUndone')}. ${describe(failure)}`,
          ...requestDetail(t, failure),
        });
        return;
      }
      // Back to the section each left, in the order each had there; one moved on since is left where it is now, and named.
      const was = sectionsOf(before);
      const back = SECTION_KEYS.flatMap((section) =>
        was[section]
          .filter((each) => moved.includes(each.id) && sectionOf(now, each.id) === to)
          .map((each) => ({ itemId: each.id, section })),
      );
      const { moved: putBack, failed: refusals } = await moveMany(back);
      const reasons = new Map([
        ...moved
          .filter((itemId) => !back.some((each) => each.itemId === itemId))
          .map((itemId) => [itemId, t('projects.bulk.changedSince')] as const),
        ...refusals.map((each) => [each.itemId, describe(each.failure)] as const),
      ]);
      const words = t('projects.undone', { what: all(putBack.length) });
      if (reasons.size === 0) {
        show({ tag, glyph: 'check', message: words });
        return;
      }
      show({
        tag,
        tone: 'error',
        message: putBack.length === 0 ? t('projects.bulk.noneUndone') : words,
        ...detailOf('undo', putBack.length, {
          ...TO_THE_END,
          refused: before.items.flatMap((item) => {
            const reason = reasons.get(item.id);
            return reason === undefined ? [] : [{ item, reason }];
          }),
        }),
      });
    },
    [moveMany, myWorkNow, show, t, describe, detailOf],
  );
};

export const useMyWorkBulk = (naming: Naming, moves: Pick<MyWorkMoves, 'moveMany'>): MyWorkBulk => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const describe = useDescribeRunFailure();
  const latest = useRef(naming);
  latest.current = naming;
  const sendNow = useSend(latest);
  const sending = useRef(sendNow);
  sending.current = sendNow;
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);
  const detailOf = useDetailOf(latest);
  // Drawn at once wherever My work holds the items; the read at the run's end settles them.
  const { hold, patch: patchItems } = useMineCache();

  /** Puts back what a run kept, each guarded by the time the run left it at; what could not be put back is named. */
  const undoChanges = useCallback(
    async (kept: readonly Kept[], tag: string, all: (count: number) => string): Promise<void> => {
      const end = await sending.current(kept, tag, 'undo');
      const back = end.done.length + end.already.length;
      if (itemsOf(end).length === 0) {
        show({ tag, glyph: 'check', message: t('projects.undone', { what: all(back) }) });
        return;
      }
      show({
        tag,
        tone: 'error',
        message:
          back > 0
            ? t('projects.undone', { what: all(back) })
            : t(noneWords('undo', { isUnsure: end.unsure.length > 0, failure: end.stoppedBy })),
        ...detailOf('undo', back, end),
      });
    },
    [show, t, detailOf],
  );

  /** Says what a run did: all of it, some of it (how many of how many, the rest named), or nothing; Undo for what was done. */
  const say = useCallback(
    ({
      tag,
      done,
      notKept,
      all,
      some,
      undo,
    }: {
      readonly tag: string;
      readonly done: number;
      readonly notKept: NotKept;
      readonly all: (count: number) => string;
      readonly some: (done: number, count: number, failed: number) => string;
      readonly undo: () => Promise<void>;
    }): void => {
      const failed = itemsOf(notKept).length;
      const unsure = notKept.unsure.length > 0;
      const detail = detailOf('change', done, notKept);
      if (done === 0) {
        if (failed === 0)
          show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        else
          show({
            tag,
            tone: 'error',
            message: t(noneWords('change', { isUnsure: unsure, failure: notKept.stoppedBy })),
            ...detail,
          });
        return;
      }
      const said = {
        tag,
        glyph: 'check',
        // Those nobody knows of are not said to have failed: the second part says what they are.
        message: failed === 0 || unsure ? all(done) : some(done, done + failed, failed),
        ...detail,
      } as const;
      undoable.show(said, async () => {
        await undo();
        return 'said';
      });
    },
    [show, undoable, t, detailOf],
  );

  /** The items changed together, drawn first; the kept, and those that were not. */
  const changeAll = useCallback(
    async (
      items: readonly WorkItem[],
      tag: string,
      plan: (item: WorkItem) => {
        readonly request: WorkItemSet;
        readonly back: WorkItemSet;
        readonly state?: WorkItem['state'];
        readonly shown: Partial<WorkItem>;
      },
    ): Promise<NotKept & { readonly kept: readonly Kept[] }> => {
      hold();
      const planned = new Map(items.map((item) => [item.id, plan(item)]));
      patchItems(
        new Map(
          [...planned].map(([id, { shown }]) => [id, (row): WorkItem => ({ ...row, ...shown })]),
        ),
      );
      const end = await sending.current(
        items.flatMap((item) => {
          const to = planned.get(item.id);
          if (to === undefined) return [];
          const guard = item.projectId === null ? undefined : item.updatedAt;
          return [{ item, guard, request: to.request, state: to.state }];
        }),
        tag,
        'change',
      );
      const times = new Map(end.done.map(({ asked, updatedAt }) => [asked.item.id, updatedAt]));
      const notKept = new Map(itemsOf(end).map((item) => [item.id, item]));
      // One finished is off the list; one not changed is drawn as it was.
      if (end.here)
        patchItems(
          new Map(
            [...planned].map(([id, { shown }]) => [
              id,
              (row): WorkItem | null => {
                const was = notKept.get(id);
                if (was !== undefined) return was;
                if (shown.state === 'done') return null;
                return { ...row, ...shown, updatedAt: times.get(id) ?? row.updatedAt };
              },
            ]),
          ),
        );
      const kept = end.done.flatMap(({ asked: { item }, updatedAt }): Kept[] => {
        const to = planned.get(item.id);
        if (to === undefined) return [];
        // An Undo is guarded in no project too: it takes back what this run did, never what somebody did since.
        const state = to.state === undefined ? undefined : 'open';
        return [{ item, guard: updatedAt, request: to.back, state }];
      });
      return { ...end, kept };
    },
    [hold, patchItems],
  );

  const markDone = useCallback(
    async (items: readonly WorkItem[]): Promise<Undone> => {
      const tag = nextRunTag('bulk');
      return await duringChange(async (change) => {
        // A project not read yet has not said its done status: the item is not finished by a bare state (as its row's Mark done
        // is not offered then).
        const unread = (item: WorkItem): boolean =>
          item.projectId !== null && latest.current.projectOf(item) === undefined;
        const refused = items
          .filter(unread)
          .map((item) => ({ item, reason: t('projects.mine.bulk.notRead') }));
        const { kept, ...end } = await changeAll(
          items.filter((item) => !unread(item)),
          tag,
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
              state: 'done',
              shown: { state: 'done', ...(done === undefined ? {} : { statusId: done.id }) },
            };
          },
        );
        // One whose project was not read yet is kept for Retry too: by then it is.
        const notKept = { ...end, refused: [...refused, ...end.refused] };
        const all = (count: number): string => t('projects.mine.bulk.done', { count });
        change.end(() => {
          say({
            tag,
            done: kept.length,
            notKept,
            all,
            some: (done, count, left) =>
              t('projects.mine.bulk.doneSome', { done, count, failed: left }),
            undo: () => undoChanges(kept, tag, all),
          });
        });
        return undoneOf(notKept);
      });
    },
    [changeAll, say, t, undoChanges],
  );

  const setDue = useCallback(
    async (items: readonly WorkItem[], day: string | null): Promise<Undone> => {
      const tag = nextRunTag('bulk');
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
        return ALL_DONE;
      }
      return await duringChange(async (change) => {
        const { kept, ...end } = await changeAll(sent, tag, (item) => ({
          request: { dueOn: day },
          back: { dueOn: item.dueOn },
          shown: { dueOn: day },
        }));
        // Every row not changed stays chosen, a refused one too: its start can be moved, and the date set again.
        const notKept = { ...end, refused: [...refused, ...end.refused] };
        const all = (count: number): string =>
          day === null
            ? t('projects.mine.bulk.undated', { count })
            : t('projects.mine.bulk.dated', { count, date: shortDay(locale, day) });
        change.end(() => {
          say({
            tag,
            done: kept.length,
            notKept,
            all,
            some: (done, count, left) =>
              t('projects.mine.bulk.datedSome', { done, count, failed: left }),
            undo: () => undoChanges(kept, tag, all),
          });
        });
        return undoneOf(notKept);
      });
    },
    [changeAll, say, show, t, locale, undoChanges],
  );

  const { moveMany } = moves;
  const moveManyBack = useMoveManyBack(moveMany, detailOf);
  const move = useCallback(
    async (items: readonly WorkItem[], to: SectionKey): Promise<Undone> => {
      const tag = nextRunTag('bulk');
      const before = client.getQueryData<MyWorkRead>(key);
      if (before === undefined) return ALL_DONE;
      const moving = items.filter((item) => sectionOf(before, item.id) !== to);
      if (moving.length === 0) {
        show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        return ALL_DONE;
      }
      return await duringChange(async (change) => {
        const { moved, failed } = await moveMany(
          moving.map((item) => ({ itemId: item.id, section: to })),
        );
        const failedItems = refusedOf(moving, { failed }, describe);
        const section = latest.current.section(to);
        const all = (count: number): string => t('projects.mine.bulk.moved', { count, section });
        change.end(() => {
          say({
            tag,
            done: moved.length,
            notKept: { ...TO_THE_END, refused: failedItems },
            all,
            some: (done, count, left) =>
              t('projects.mine.bulk.movedSome', { done, count, failed: left, section }),
            undo: () => moveManyBack({ tag, before, to, moved, all }),
          });
        });
        return { ids: failed.map((each) => each.itemId), unsure: false };
      });
    },
    [client, key, moveMany, moveManyBack, say, show, t, describe],
  );

  return useMemo(() => ({ markDone, setDue, move }), [markDone, setDue, move]);
};
