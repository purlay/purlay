/**
 * A change of many items at once, from the List's bar (design §6.34, G1.8): one change per item through the screen's optimistic
 * helper, sent ten at a time and a batch a second at most (the server's ten writes a second, `WRITE_BUDGET`), so twelve items are
 * twelve requests and never one refused for the pace; a move's go one after another, which keeps their order. What the server or the rules refuse is listed with its reason where it is
 * known; the rest are kept. One toast says what was done, with one Undo, which puts back what each kept item had before: each
 * as far as it can, one refused never stopping the rest, and what it could not put back named (r4 F4). What every item would
 * meet stops the run instead: a connection lost, or the place they go to deleted. The rest is not tried, and the toast says
 * what is left and why, with no alert for each item (#2411).
 *
 * A run longer than one batch says how far it is in that toast's place ("Changing 20 of 48 items…"), and while any run is still
 * sending, leaving or reloading the page is warned against (r3 M9): a run belongs to the module, not to the bar or the List, so
 * leaving the List for another screen lets it go on to its end. A reload that is let go stops what was not yet sent; nothing is
 * sent again by itself after a reload, since what the person sees then is what the server has.
 *
 * No endpoint changes many items: each is its own `PATCH`, and so its own lock path (workspace → project → items).
 */
import {
  itemKeyOf,
  type ProjectStatus,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { useCallback } from 'react';
import { isApiError } from '../../../data/errors';
import { codeOf, failureKey } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { withShown } from '../fields/field-values';
import { useWorkToast } from '../parts/work-toast';
import { useHeldItems, type HeldItems } from '../project-store';
import { placeAfter, siblingsBefore } from './manual-order';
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
   * Worked out at Undo, from the items then, those this Undo has put back so far among them (one after another, in order);
   * `null` for an item somebody has changed since, which is left as they put it.
   */
  readonly back: BulkBack | ((itemsNow: readonly SnapshotItem[]) => BulkBack | null);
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
  const before = siblingsBefore(all, item);
  return {
    kind: 'change',
    shown: { parentId },
    request: { parentId },
    // Back after the nearest sibling it followed that is there again: one moved with it is put back first, as Undo goes in this
    // order. Where none is, it goes first, as every item left there stood after it. A parent gone since takes nothing back.
    back: (itemsNow): BulkBack | null => {
      if (itemsNow.find((each) => each.id === item.id)?.parentId !== parentId) return null;
      if (was !== null && !itemsNow.some((each) => each.id === was)) return null;
      const there = new Set(
        itemsNow.filter((each) => each.parentId === was).map((each) => each.id),
      );
      const after = before.find((each) => there.has(each)) ?? null;
      const { rank } = placeAfter(itemsNow, item.id, was, after);
      return {
        shown: { parentId: was, ...(rank === null ? {} : { rank }) },
        request: { parentId: was, after },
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

/** Whether the server took an item's change; `stop` where it did not and the rest would fare no better: they are not sent. */
type SendEnd = boolean | 'stop';

/** Sends a batch one after another, up to the one that stops it. */
const sendInTurn = async <T>(
  batch: readonly T[],
  send: (item: T) => Promise<SendEnd>,
): Promise<readonly SendEnd[]> => {
  const ends: SendEnd[] = [];
  for (const each of batch) {
    const end = await send(each);
    ends.push(end);
    if (end === 'stop') break;
  }
  return ends;
};

/**
 * Sends `send` for each item, ten at a time, a batch a second at most; resolves with whether each was taken, one never sent not.
 * `inOrder` sends one after another within a batch, where each depends on the one before (a place after the item put back just
 * before). `onBatch` hears how many are done after each batch but the last.
 */
const paced = async <T>(
  items: readonly T[],
  send: (item: T) => Promise<SendEnd>,
  {
    inOrder = false,
    onBatch,
  }: { readonly inOrder?: boolean; readonly onBatch?: (done: number) => void },
): Promise<readonly boolean[]> => {
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  const ends: SendEnd[] = [];
  runStarts();
  try {
    for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
      const turn = wait(BATCH_EVERY_MS);
      const batch = items.slice(at, at + WRITES_PER_BATCH);
      ends.push(...(await (inOrder ? sendInTurn(batch, send) : Promise.all(batch.map(send)))));
      if (ends.includes('stop')) break;
      if (at + WRITES_PER_BATCH < items.length) {
        onBatch?.(ends.length);
        await turn;
      }
    }
  } finally {
    runEnds();
  }
  return items.map((_, at) => ends[at] === true);
};

/** What a run says while it lasts, by what it does. */
const PROGRESS = {
  change: 'projects.bulk.progress',
  delete: 'projects.bulk.progressDelete',
  restore: 'projects.trash.progressRestore',
} as const;

/** The items a toast names, by key: the first few, the rest counted. */
export const useListed = (): ((keys: readonly string[]) => string) => {
  const { t, locale } = useI18n();
  return useCallback(
    (keys) =>
      new Intl.ListFormat(locale, { type: 'conjunction' }).format(
        keys.length > NAMED_MAX
          ? [
              ...keys.slice(0, NAMED_MAX),
              t('projects.bulk.more', { count: keys.length - NAMED_MAX }),
            ]
          : keys,
      ),
    [t, locale],
  );
};

/** A run's own toast tag: its progress, then what it did, in one place. */
let runs = 0;

/**
 * Sends one request per item at the server's pace, with the run's progress said in a toast while it lasts and the page guarded
 * against being left; the progress toast goes when the run ends, for the caller to say what was done. For a run with no toast of
 * its own at the end, or one that says it itself (`bulk-delete.ts`), and under `useBulkChange`.
 */
export const usePacedRun = (): (<T>(
  items: readonly T[],
  send: (item: T) => Promise<SendEnd>,
  options?: {
    readonly inOrder?: boolean;
    readonly tag?: string;
    /** What the run is doing, in its progress: a change unless it says otherwise. */
    readonly doing?: keyof typeof PROGRESS;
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
          message: t(PROGRESS[doing], { done, total: items.length }),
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
  /** How many were refused, or left when the run stopped. */
  readonly notChanged: number;
  readonly tag: string;
  /** What was kept, in words; null where nothing was. */
  readonly words: string | null;
  /** Says it on its own after all, with its Undo: what was to come next did not. */
  readonly say: () => void;
  /** Puts back what was kept. */
  readonly undo: () => Promise<void>;
}

/** An item a run sends, with what it is to become. */
interface Sent {
  readonly item: SnapshotItem;
  readonly step: Changing;
}

/** How the sending of a run went: each item in one of the three, in the run's order. */
interface SentEnd {
  readonly kept: readonly Sent[];
  /** Not taken by the server, or not asked for at all. */
  readonly refused: readonly Sent[];
  /** The one a stopped run stopped at, whose change may have been made if its answer was lost, and those never sent. */
  readonly left: readonly Sent[];
  /** Why the run stopped, in words; null for one that went to its end. */
  readonly stopped: string | null;
}

/** A change refused because the session is over, or somebody else's by now: so is every one after it, and each is only asked for nothing. */
export const sessionOver = (failure: unknown): boolean => codeOf(failure) === 'UNAUTHENTICATED';

/** A change the server never answered: the connection's failure, which the next item's would meet too. */
const neverReached = (failure: unknown): boolean =>
  failureKey(codeOf(failure)) === 'failure.network';

/** A failure every item after it would meet too, whatever it is: a run stops there. */
export const stopsARun = (failure: unknown): boolean =>
  neverReached(failure) || sessionOver(failure);

/** A move refused for the place it names: gone, or not one the item can go to. */
const placeRefused = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'VALIDATION_FAILED' && 'parentId' in failure.fields;

/** The refusals a run's own toast says, so no item is given an alert of its own for them. */
const saidByRun = {
  refusal: (failure: unknown): boolean => stopsARun(failure) || placeRefused(failure),
};

/**
 * Sends the change of each item of a run, or of its Undo (`changeOf`; null where there is none to ask for), and sorts them by how
 * they ended. A refusal the rest would meet too stops it.
 */
const useSendAll = (
  actions: WorkActions,
  held: HeldItems,
): ((
  items: readonly Sent[],
  changeOf: (each: Sent) => { readonly from: SnapshotItem; readonly to: BulkBack } | null,
  options: {
    /** Every item goes to one place, so its being gone stops the run. */
    readonly onePlace: boolean;
    readonly inOrder: boolean;
    readonly tag?: string;
  },
) => Promise<SentEnd>) => {
  const { t } = useI18n();
  const run = usePacedRun();
  /** Null once taken; else why not. */
  const refusalOf = (
    item: SnapshotItem,
    { shown, request }: BulkBack,
  ): Promise<{ readonly failure: unknown } | null> =>
    new Promise((resolve) => {
      actions.change(
        item,
        shown,
        request,
        (end, failure) => {
          resolve(end === 'accepted' ? null : { failure });
        },
        saidByRun,
      );
    });
  /**
   * Why a refusal stops the run, in words, or null where the next item may fare better: the server is out of reach, the
   * session is over, or the place they all go to (`onePlace`) is gone. The server says the same of a place one item alone cannot take, so the items are
   * read again to tell.
   */
  const stopWords = async (
    failure: unknown,
    { parentId }: Request,
    onePlace: boolean,
  ): Promise<string | null> => {
    if (neverReached(failure)) return t('failure.network');
    if (sessionOver(failure)) return t('failure.session');
    if (!placeRefused(failure)) return null;
    await held.readAgain('always');
    const gone = !held.now().some((each) => each.id === parentId);
    return gone && onePlace ? t('projects.bulk.placeGone') : null;
  };
  return async (items, changeOf, { onePlace, ...options }) => {
    const refused = new Set<Sent>();
    const stops: string[] = [];
    const taken = await run(
      items,
      async (each) => {
        const change = changeOf(each);
        const refusal = change === null ? null : await refusalOf(change.from, change.to);
        if (change !== null && refusal === null) return true;
        const stop =
          change === null || refusal === null
            ? null
            : await stopWords(refusal.failure, change.to.request, onePlace);
        if (stop === null) {
          refused.add(each);
          return false;
        }
        stops.push(stop);
        return 'stop';
      },
      options,
    );
    return {
      kept: items.filter((_, at) => taken[at] === true),
      refused: items.filter((each) => refused.has(each)),
      left: items.filter((each, at) => taken[at] !== true && !refused.has(each)),
      stopped: stops[0] ?? null,
    };
  };
};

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
  const { t } = useI18n();
  const { show } = useWorkToast();
  const held = useHeldItems(work.project.id);
  const sendAll = useSendAll(actions, held);
  const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
  const listed = useListed();
  /** The toast's second line: what was refused (`refused`, already in words), then what a stopped run left, with why. */
  const detailOf = (
    refused: string | null,
    { left, stopped }: SentEnd,
  ): { readonly detail?: string } => {
    const rest =
      stopped === null
        ? null
        : t('projects.bulk.left', {
            items: listed(left.map((each) => keyOf(each.item))),
            reason: stopped,
          });
    const lines = [refused, rest].filter((line) => line !== null);
    return lines.length === 0 ? {} : { detail: lines.join('. ') };
  };
  /**
   * Puts back what a run kept, each as far as it can: one refused does not stop the rest, and each place is worked out from the
   * items as they are then. What could not be put back is said by its key.
   */
  const undo = async (kept: readonly Sent[], tag: string, inOrder: boolean): Promise<void> => {
    // Somebody may have moved one since; with no screen on the project, nothing has read that.
    if (kept.some((each) => typeof each.step.back === 'function'))
      await held.readAgain('unwatched');
    const end = await sendAll(
      kept,
      ({ item, step }) => {
        const now = held.now();
        const back = typeof step.back === 'function' ? step.back(now) : step.back;
        // As the item is now, its change shown: what Undo takes back is the change, not a later one's base.
        const from = withShown(now.find((one) => one.id === item.id) ?? item, step.shown);
        return back === null ? null : { from, to: back };
      },
      { inOrder, onePlace: false },
    );
    if (end.kept.length === kept.length) return;
    show({
      tag,
      tone: 'error',
      message:
        end.kept.length === 0
          ? t('projects.bulk.noneUndone')
          : t('projects.bulk.undone', { count: end.kept.length }),
      ...detailOf(
        end.refused.length === 0
          ? null
          : t('projects.bulk.notUndone', {
              items: listed(end.refused.map((each) => keyOf(each.item))),
            }),
        end,
      ),
    });
  };
  return async (items, step, said, { inOrder = false, saidWithNext = false } = {}) => {
    runs += 1;
    const tag = `bulk:${String(runs)}`;
    const planned = items.map((item) => ({ item, step: step(item) }));
    const end = await sendAll(
      planned.flatMap((each) =>
        each.step.kind === 'change' ? [{ item: each.item, step: each.step }] : [],
      ),
      (each) => ({ from: each.item, to: each.step }),
      { tag, inOrder, onePlace: true },
    );
    const { kept } = end;
    const refused = [
      ...planned.flatMap((each) =>
        each.step.kind === 'refuse'
          ? [t('projects.bulk.refusedOne', { key: keyOf(each.item), reason: each.step.reason })]
          : [],
      ),
      ...end.refused.map((each) => keyOf(each.item)),
    ];
    const notChanged = refused.length + end.left.length;
    const words = kept.length === 0 ? null : said(kept.length);
    const putBack = (): Promise<void> => undo(kept, tag, inOrder);
    const say = (): void => {
      // Every chosen item had it already: said, so the press is not taken for one that did nothing (r3 S15).
      if (words === null && notChanged === 0) {
        show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
        return;
      }
      show({
        tag,
        ...(words === null ? { tone: 'error' as const } : { glyph: 'check' as const }),
        message: words ?? t('projects.bulk.noneChanged'),
        ...detailOf(
          refused.length === 0 ? null : t('projects.bulk.refused', { items: listed(refused) }),
          end,
        ),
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
    if (!saidWithNext || notChanged > 0) say();
    return { notChanged, tag, words, say, undo: putBack };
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
