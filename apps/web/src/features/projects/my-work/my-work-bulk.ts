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
import type { WorkItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { shortDay } from '../health-words';
import type { Undone } from '../parts/chosen-run';
import { duringChange } from '../parts/last-changes';
import { useWorkToast } from '../parts/work-toast';
import { nextRunTag, useDescribeRunFailure } from '../views/many-said';
import { sectionOf, type SectionKey } from './model';
import {
  ALL_DONE,
  TO_THE_END,
  refusedOf,
  undoneOf,
  useChangeAll,
  useDetailOf,
  useMoveManyBack,
  useSayRun,
  useSend,
  useUndoChanges,
  type DetailOf,
  type Naming,
} from './my-work-bulk-run';
import type { MyWorkMoves } from './my-work-data';
import type { MyWorkRead } from './my-work-read';

export interface MyWorkBulk {
  /** Each resolves with the items that could not be changed: what the bar keeps chosen for Retry. */
  readonly markDone: (items: readonly WorkItem[]) => Promise<Undone>;
  readonly setDue: (items: readonly WorkItem[], day: string | null) => Promise<Undone>;
  readonly move: (items: readonly WorkItem[], to: SectionKey) => Promise<Undone>;
}

/** What each act of the bar runs with. */
interface Run {
  readonly latest: React.RefObject<Naming>;
  readonly changeAll: ReturnType<typeof useChangeAll>;
  readonly say: ReturnType<typeof useSayRun>;
  readonly undoChanges: ReturnType<typeof useUndoChanges>;
}

const useMarkDone = ({ latest, changeAll, say, undoChanges }: Run): MyWorkBulk['markDone'] => {
  const { t } = useI18n();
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
  return markDone;
};

const useSetDue = ({ changeAll, say, undoChanges }: Run): MyWorkBulk['setDue'] => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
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
  return setDue;
};

const useMoveMany = ({
  latest,
  say,
  detailOf,
  moveMany,
}: Pick<Run, 'latest' | 'say'> & {
  readonly detailOf: DetailOf;
  readonly moveMany: MyWorkMoves['moveMany'];
}): MyWorkBulk['move'] => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const { show } = useWorkToast();
  const describe = useDescribeRunFailure();
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);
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
  return move;
};

export const useMyWorkBulk = (naming: Naming, moves: Pick<MyWorkMoves, 'moveMany'>): MyWorkBulk => {
  const latest = useRef(naming);
  latest.current = naming;
  const sendNow = useSend(latest);
  const sending = useRef(sendNow);
  sending.current = sendNow;
  const detailOf = useDetailOf(latest);
  const say = useSayRun(detailOf);
  const run: Run = {
    latest,
    say,
    changeAll: useChangeAll(sending),
    undoChanges: useUndoChanges(sending, detailOf),
  };
  const markDone = useMarkDone(run);
  const setDue = useSetDue(run);
  const move = useMoveMany({ latest, say, detailOf, moveMany: moves.moveMany });

  return useMemo(() => ({ markDone, setDue, move }), [markDone, setDue, move]);
};
