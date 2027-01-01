/**
 * One run of My work's bar over many items (`my-work-bulk.ts`): what is sent, drawn, said and put back, and what is told of
 * the items it could not change.
 */
import { useCallback } from 'react';
import type { WorkItem, WorkItemSet } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { whilePersonHere } from '../../../lib/page-person';
import { useWorkspace } from '../../shell/workspace';
import { sendChanges } from '../many-changes';
import { isContainer } from '../project-work';
import type { Undone } from '../parts/chosen-run';
import { useProjectsApi } from '../projects-api';
import { useUndoable } from '../parts/undoable';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import {
  leftOutReason,
  noneWords,
  useDescribeRunFailure,
  useNotDone,
  useRunOfMany,
} from '../views/many-said';
import { SECTION_KEYS, sectionOf, sectionsOf, type SectionKey } from './model';
import { useMineCache } from './mine-cache';
import type { ManyMoved, MyWorkMoves, RowProject } from './my-work-data';
import { useMyWorkNow, type MyWorkRead } from './my-work-read';

export interface Naming {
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
export interface Asked {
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
export interface NotKept {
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
export const TO_THE_END = { left: [], unsure: [], stopped: '', stoppedBy: null } as const;

export const ALL_DONE: Undone = { ids: [], unsure: false };

const itemsOf = ({ refused, left, unsure }: NotKept): readonly WorkItem[] => [
  ...refused.map(({ item }) => item),
  ...left,
  ...unsure,
];

export const undoneOf = (notKept: NotKept): Undone => ({
  ids: itemsOf(notKept).map((item) => item.id),
  unsure: notKept.unsure.length > 0,
});

/** Sends changes of items together, and sorts them by what became of each. */
export const useSend = (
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
  const { turns } = useMineCache();
  const { workspace } = useWorkspace();
  const { t } = useI18n();
  const describe = useDescribeRunFailure();
  const run = useRunOfMany();
  return async (asked, tag, doing) => {
    const here = whilePersonHere();
    const ends = await run(
      (onProgress) =>
        turns.inTurn(
          asked.map(({ item }) => item.id),
          async () => {
            // Read once the items' turns have come: a change is carried on by the person's own writes before it, an Undo by none.
            const changes = asked.map(({ item, guard, request, state }) => ({
              itemId: item.id,
              depth: item.depth,
              state,
              expectedUpdatedAt:
                guard === undefined || doing === 'undo' ? guard : turns.expectedAt(item.id, guard),
              set: request,
            }));
            const sent = await sendChanges(api, workspace.id, changes, { here, onProgress });
            for (const { itemId, expectedUpdatedAt } of changes) {
              const end = sent.get(itemId);
              if (end?.kind === 'changed' && expectedUpdatedAt !== undefined)
                turns.wrote(itemId, expectedUpdatedAt, end.updatedAt);
            }
            return sent;
          },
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
    const stopped = left.length + unsure.length === 0 ? '' : describe(stoppedBy);
    return { done, already, refused, left, unsure, stopped, stoppedBy, here: here() };
  };
};

/** The items of a move that were refused, each with why. */
export const refusedOf = (
  moving: readonly WorkItem[],
  { failed }: Pick<ManyMoved, 'failed'>,
  describe: (failure: unknown) => string,
): { readonly item: WorkItem; readonly reason: string }[] =>
  moving.flatMap((item) => {
    const refusal = failed.find((each) => each.itemId === item.id);
    return refusal === undefined ? [] : [{ item, reason: describe(refusal.failure) }];
  });

export type DetailOf = (
  doing: 'change' | 'undo',
  done: number,
  notKept: NotKept,
) => ReturnType<ReturnType<typeof useNotDone>>;

export const useDetailOf = (latest: { readonly current: Naming }): DetailOf => {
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
export const useMoveManyBack = (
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

/** Sends a run's changes, as the latest drawing names the items. */
export type Sending = React.RefObject<ReturnType<typeof useSend>>;

export type UndoChanges = (
  kept: readonly Kept[],
  tag: string,
  all: (count: number) => string,
) => Promise<void>;

/** What a run did, to be said. */
interface RunSaid {
  readonly tag: string;
  readonly done: number;
  readonly notKept: NotKept;
  readonly all: (count: number) => string;
  readonly some: (done: number, count: number, failed: number) => string;
  readonly undo: () => Promise<void>;
}

export type SayRun = (said: RunSaid) => void;

export type ChangeAll = (
  items: readonly WorkItem[],
  tag: string,
  plan: (item: WorkItem) => {
    readonly request: WorkItemSet;
    readonly back: WorkItemSet;
    readonly state?: WorkItem['state'];
    readonly shown: Partial<WorkItem>;
  },
) => Promise<NotKept & { readonly kept: readonly Kept[] }>;

/** Puts back what a run kept, each guarded by the time the run left it at; what could not be put back is named. */
export const useUndoChanges = (sending: Sending, detailOf: DetailOf): UndoChanges => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const { readAgain } = useMineCache();
  const undoChanges = useCallback(
    async (kept: readonly Kept[], tag: string, all: (count: number) => string): Promise<void> => {
      const end = await sending.current(kept, tag, 'undo');
      if (end.here) readAgain();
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
  return undoChanges;
};

/** Says what a run did: all of it, some of it (how many of how many, the rest named), or nothing; Undo for what was done. */
export const useSayRun = (detailOf: DetailOf): SayRun => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const say = useCallback(
    ({ tag, done, notKept, all, some, undo }: RunSaid): void => {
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
  return say;
};

/** The items changed together, drawn first; the kept, and those that were not. */
export const useChangeAll = (sending: Sending): ChangeAll => {
  // Drawn at once wherever My work holds the items; the read at the run's end settles them.
  const { begin } = useMineCache();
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
      const planned = new Map(items.map((item) => [item.id, plan(item)]));
      const endChange = begin(items.map((item) => ({ item, shown: plan(item).shown })));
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
      const notKept = new Set(itemsOf(end).map((item) => item.id));
      // One finished is off the list; one not changed is drawn as the server has it.
      const before = endChange(
        new Map(
          [...planned].flatMap(([id, { shown }]) =>
            notKept.has(id)
              ? []
              : [
                  [
                    id,
                    (row: WorkItem): WorkItem => ({
                      ...row,
                      ...shown,
                      updatedAt: times.get(id) ?? row.updatedAt,
                    }),
                  ] as const,
                ],
          ),
        ),
        end.here,
      );
      const kept = end.done.flatMap(({ asked: { item }, updatedAt }): Kept[] => {
        // What puts it back is what the server held, which the row it was asked of may not have been (#3139).
        const to = plan(before.get(item.id) ?? item);
        // An Undo is guarded in no project too: it takes back what this run did, never what somebody did since.
        const state = to.state === undefined ? undefined : 'open';
        return [{ item, guard: updatedAt, request: to.back, state }];
      });
      return { ...end, kept };
    },
    [begin],
  );
  return changeAll;
};
