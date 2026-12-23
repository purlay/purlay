/**
 * A change of many items at once, from the List's bar (design §6.34, G1.8): one change per item through the screen's optimistic
 * helper, sent ten at a time and a batch a second at most (the server's ten writes a second, `WRITE_BUDGET`), so twelve items are
 * twelve requests and never one refused for the pace; a move's go one after another, which keeps their order. What the server or the rules refuse is listed with its reason where it is
 * known; the rest are kept. One toast says what was done, with one Undo, which puts back what each kept item had before: each
 * as far as it can, one refused never stopping the rest, and what it could not put back named (r4 F4).
 *
 * A run longer than one batch says how far it is in that toast's place ("Changing 20 of 48 items…"), and while any run is still
 * sending, leaving or reloading the page is warned against (r3 M9): a run belongs to the module, not to the bar or the List, so
 * leaving the List for another screen lets it go on to its end. A reload that is let go stops what was not yet sent; nothing is
 * sent again by itself after a reload, since what the person sees then is what the server has.
 *
 * No endpoint changes many items: each is its own `PATCH`, and so its own lock path (workspace → project → items).
 */
import { useRef } from 'react';
import {
  itemKeyOf,
  type ProjectStatus,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { withShown } from '../fields/field-values';
import { useWorkToast } from '../parts/work-toast';
import { placeAfter, siblingBefore } from './manual-order';
import type { ItemChange, ProjectWork, WorkActions } from './project-views';

/** How many changes go at once, and how often a batch may start: the server's ten writes a second. */
const WRITES_PER_BATCH = 10;
const BATCH_EVERY_MS = 1_000;
/** How many refused items the toast names before it counts the rest. */
const NAMED_MAX = 3;
/** How long the progress toast stays without news: each batch shows it again, the end takes its place. */
const PROGRESS_SHOWN_MS = 30_000;

type Shown = Parameters<ItemChange>[1];
type Request = Parameters<ItemChange>[2];

/** What puts an item back: as it was planned, or worked out when Undo is pressed from the items as they are then. */
interface BulkBack {
  readonly shown: Shown;
  readonly request: Request;
}

/** What one item is to become, and what puts it back. */
interface Changing {
  readonly kind: 'change';
  readonly shown: Shown;
  readonly request: Request;
  /**
   * Worked out at Undo, from the items then and the ids this Undo has put back so far (one after another, in order); `null` for
   * an item somebody has changed since, which is left as they put it.
   */
  readonly back:
    | BulkBack
    | ((itemsNow: readonly SnapshotItem[], putBack: ReadonlySet<string>) => BulkBack | null);
}

/** What one item is to become, and what puts it back; or why it is not changed at all. */
export type BulkStep =
  Changing | { readonly kind: 'skip' } | { readonly kind: 'refuse'; readonly reason: string };

/** Each item to `status`, one already there skipped, and back to its own: the bar's Status and a Board drop on a column. */
export const statusStep =
  (status: ProjectStatus) =>
  (item: SnapshotItem): BulkStep =>
    item.statusId === status.id
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { statusId: status.id, state: status.category },
          request: { status: status.id },
          back: {
            shown: { statusId: item.statusId, state: item.state },
            request: { status: item.statusId },
          },
        };

/** Each item given to `assigneeId` (nobody for `null`), and back to whom it had: the bar's Assignee and a drop on a person. */
export const assigneeStep =
  (assigneeId: string | null) =>
  (item: SnapshotItem): BulkStep =>
    item.assigneeId === assigneeId
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { assigneeId },
          request: { assigneeId },
          back: {
            shown: { assigneeId: item.assigneeId },
            request: { assigneeId: item.assigneeId },
          },
        };

/** Each item given `priority`, and back to its own: the bar's Priority and a Board drop on a priority's column (#2209). */
export const priorityStep =
  (priority: WorkItemPriority) =>
  (item: SnapshotItem): BulkStep =>
    item.priority === priority
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { priority },
          request: { priority },
          back: { shown: { priority: item.priority }, request: { priority: item.priority } },
        };

/**
 * An item moved under `parentId` (the project's top for `null`), where the server puts it last, and back to its place. Many keep
 * their order only when sent one after another (`inOrder`): side by side, each is last as its change arrives (#2411).
 */
export const moveStep = (
  all: readonly SnapshotItem[],
  item: SnapshotItem,
  parentId: string | null,
): Changing => {
  const was = item.parentId;
  const before = siblingBefore(all, item);
  return {
    kind: 'change',
    shown: { parentId },
    request: { parentId },
    // Back after the sibling it followed. One moved with it is put back first, as Undo goes in this order, and is followed at
    // once (the items shown may not have it back yet); one that could not be put back is not asked for, which the server would
    // refuse, and the place is worked out from the items as they are.
    back: (itemsNow, putBack): BulkBack | null => {
      if (itemsNow.find((each) => each.id === item.id)?.parentId !== parentId) return null;
      const place =
        before !== null && putBack.has(before)
          ? { after: before, rank: null }
          : placeAfter(itemsNow, item.id, was, before);
      return {
        shown: { parentId: was, ...(place.rank === null ? {} : { rank: place.rank }) },
        request: { parentId: was, ...(place.after === undefined ? {} : { after: place.after }) },
      };
    },
  };
};

/** Runs still sending, module-wide: while any is, the browser asks before the page is left. */
let sending = 0;
const askBeforeLeaving = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};
const runStarts = (): void => {
  sending += 1;
  if (sending === 1) window.addEventListener('beforeunload', askBeforeLeaving);
};
const runEnds = (): void => {
  sending -= 1;
  if (sending === 0) window.removeEventListener('beforeunload', askBeforeLeaving);
};

/**
 * Sends `send` for each item, ten at a time, a batch a second at most; resolves with whether each was taken. `inOrder` sends one
 * after another within a batch, where each depends on the one before (a place after the item put back just before). `onBatch`
 * hears how many are done after each batch but the last.
 */
const paced = async <T>(
  items: readonly T[],
  send: (item: T) => Promise<boolean>,
  {
    inOrder = false,
    onBatch,
  }: { readonly inOrder?: boolean; readonly onBatch?: (done: number) => void },
): Promise<readonly boolean[]> => {
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  const taken: boolean[] = [];
  runStarts();
  try {
    for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
      const turn = wait(BATCH_EVERY_MS);
      const batch = items.slice(at, at + WRITES_PER_BATCH);
      if (inOrder) for (const each of batch) taken.push(await send(each));
      else taken.push(...(await Promise.all(batch.map(send))));
      if (at + WRITES_PER_BATCH < items.length) {
        onBatch?.(taken.length);
        await turn;
      }
    }
  } finally {
    runEnds();
  }
  return taken;
};

/** A run's own toast tag: its progress, then what it did, in one place. */
let runs = 0;

/**
 * Sends one request per item at the server's pace, with the run's progress said in a toast while it lasts and the page guarded
 * against being left; the progress toast goes when the run ends, for the caller to say what was done. For a run with no toast of
 * its own at the end (a delete, said only where it fails), and under `useBulkChange`.
 */
export const usePacedRun = (): (<T>(
  items: readonly T[],
  send: (item: T) => Promise<boolean>,
  options?: {
    readonly inOrder?: boolean;
    readonly tag?: string;
    /** What the run is doing, in its progress: a change (the default) or a delete. */
    readonly doing?: 'change' | 'delete';
  },
) => Promise<readonly boolean[]>) => {
  const { t } = useI18n();
  const { show, dismiss } = useWorkToast();
  return async (items, send, { inOrder = false, tag, doing = 'change' } = {}) => {
    runs += 1;
    const said = tag ?? `bulk:${String(runs)}`;
    // The progress toast, once a batch has been said.
    const progress: number[] = [];
    const taken = await paced(items, send, {
      inOrder,
      onBatch: (done) => {
        progress[0] = show({
          message: t(
            doing === 'delete' ? 'projects.bulk.progressDelete' : 'projects.bulk.progress',
            {
              done,
              total: items.length,
            },
          ),
          tag: said,
          durationMs: PROGRESS_SHOWN_MS,
        });
      },
    });
    const shown = progress[0];
    if (shown !== undefined && tag === undefined) dismiss(shown);
    return taken;
  };
};

/** How a run ended, for a caller that says it with what comes next (`saidWithNext`), in the run's own toast (`tag`). */
export interface BulkEnd {
  readonly refused: number;
  readonly tag: string;
  /** What was kept, in words; null where nothing was. */
  readonly words: string | null;
  /** Says it on its own after all, with its Undo: what was to come next did not. */
  readonly say: () => void;
  /** Puts back what was kept. */
  readonly undo: () => Promise<void>;
}

/**
 * The bar's way of changing the chosen items, said once with one Undo. `inOrder` sends them, and puts them back, one after
 * another in the order given: a move, where each item goes after the one before it. `saidWithNext` leaves a run with nothing
 * refused to its caller to say, so one press is not said twice.
 */
export const useBulkChange = (
  work: ProjectWork,
  actions: WorkActions,
): ((
  items: readonly SnapshotItem[],
  step: (item: SnapshotItem) => BulkStep,
  said: (count: number) => string,
  options?: { readonly inOrder?: boolean; readonly saidWithNext?: boolean },
) => Promise<BulkEnd>) => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const run = usePacedRun();
  // The project as it is when Undo is pressed, which may be long after the change.
  const latest = useRef(work);
  latest.current = work;
  const changed = (item: SnapshotItem, shown: Shown, request: Request): Promise<boolean> =>
    new Promise((resolve) => {
      actions.change(item, shown, request, (end) => {
        resolve(end === 'accepted');
      });
    });
  const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
  const listed = (keys: readonly string[]): string =>
    new Intl.ListFormat(locale, { type: 'conjunction' }).format(
      keys.length > NAMED_MAX
        ? [...keys.slice(0, NAMED_MAX), t('projects.bulk.more', { count: keys.length - NAMED_MAX })]
        : keys,
    );
  /**
   * Puts back what a run kept, each as far as it can: one refused does not stop the rest, and where the item before one was not
   * put back, that one's place is worked out from the items as they are. What could not be put back is said by its key.
   */
  const undo = async (
    kept: readonly { readonly item: SnapshotItem; readonly step: Changing }[],
    tag: string,
    itemsNow: () => readonly SnapshotItem[],
    inOrder: boolean,
  ): Promise<void> => {
    const putBack = new Set<string>();
    const taken = await run(
      kept,
      async (each) => {
        const now = itemsNow();
        const back =
          typeof each.step.back === 'function' ? each.step.back(now, putBack) : each.step.back;
        if (back === null) return false;
        const done = await changed(
          // As the item is now, its change shown: what Undo takes back is the change, not a later one's base.
          withShown(now.find((one) => one.id === each.item.id) ?? each.item, each.step.shown),
          back.shown,
          back.request,
        );
        if (done) putBack.add(each.item.id);
        return done;
      },
      { inOrder },
    );
    const notBack = kept.filter((_, at) => taken[at] !== true).map((each) => keyOf(each.item));
    if (notBack.length === 0) return;
    const back = kept.length - notBack.length;
    show({
      tag,
      tone: 'error',
      message:
        back === 0 ? t('projects.bulk.noneUndone') : t('projects.bulk.undone', { count: back }),
      detail: t('projects.bulk.notUndone', { items: listed(notBack) }),
    });
  };
  return async (items, step, said, { inOrder = false, saidWithNext = false } = {}) => {
    runs += 1;
    const tag = `bulk:${String(runs)}`;
    const planned = items.map((item) => ({ item, step: step(item) }));
    const sent = planned.flatMap((each) =>
      each.step.kind === 'change' ? [{ item: each.item, step: each.step }] : [],
    );
    const taken = await run(
      sent,
      (each) => changed(each.item, each.step.shown, each.step.request),
      { tag, inOrder },
    );
    const kept = sent.filter((_, at) => taken[at] === true);
    const refused = [
      ...planned.flatMap((each) =>
        each.step.kind === 'refuse'
          ? [t('projects.bulk.refusedOne', { key: keyOf(each.item), reason: each.step.reason })]
          : [],
      ),
      ...sent.filter((_, at) => taken[at] !== true).map((each) => keyOf(each.item)),
    ];
    const itemsNow = (): readonly SnapshotItem[] => latest.current.allItems ?? latest.current.items;
    const words = kept.length === 0 ? null : said(kept.length);
    const putBack = (): Promise<void> => undo(kept, tag, itemsNow, inOrder);
    const say = (): void => {
      // Every chosen item had it already: said, so the press is not taken for one that did nothing (r3 S15).
      if (words === null && refused.length === 0) {
        show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        return;
      }
      show({
        tag,
        ...(words === null ? { tone: 'error' as const } : { glyph: 'check' as const }),
        message: words ?? t('projects.bulk.noneChanged'),
        ...(refused.length === 0
          ? {}
          : { detail: t('projects.bulk.refused', { items: listed(refused) }) }),
        ...(words === null
          ? {}
          : {
              actionLabel: t('projects.board.undo'),
              onAction: (): void => {
                void putBack();
              },
            }),
      });
    };
    if (!saidWithNext || refused.length > 0) say();
    return { refused: refused.length, tag, words, say, undo: putBack };
  };
};

/**
 * The chosen items that no other chosen item holds (r3 M7, M16): a task chosen with its sub-items moves, or is deleted, as one
 * branch, by the task alone. Sent for each, a sub-item would leave its parent on a move, and be gone already on a delete.
 */
export const outermostChosen = (
  all: readonly SnapshotItem[],
  chosen: ReadonlySet<string>,
): readonly SnapshotItem[] => {
  const byId = new Map(all.map((each) => [each.id, each]));
  const heldByChosen = (item: SnapshotItem): boolean => {
    for (let up = item.parentId; up !== null; up = byId.get(up)?.parentId ?? null)
      if (chosen.has(up)) return true;
    return false;
  };
  return all.filter((each) => chosen.has(each.id) && !heldByChosen(each));
};
