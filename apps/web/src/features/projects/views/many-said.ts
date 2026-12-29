/**
 * What a change of many items says (design §6.34): how far it is while it lasts, and at its end which items were left out and why,
 * those of one reason together, so fifty refused alike are one reason and not fifty.
 */
import { useCallback } from 'react';
import { itemKeyOf, type ProjectDetail, type SnapshotItem, type WorkItemSet } from '@purlay/types';
import { isApiError, type ApiError, type ApiErrorCode } from '../../../data/errors';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../../i18n/types';
import { useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure } from '../projects-api';
import { whileSending } from '../while-sending';

/** How many items the toast names before it counts the rest. */
const NAMED_MAX = 3;
/** How long the progress toast stays without news: each part shows it again, the end takes its place. */
const PROGRESS_SHOWN_MS = 30_000;

/** What a run says while it lasts, by what it does. */
const PROGRESS = {
  change: 'projects.bulk.progress',
  undo: 'projects.bulk.progressUndo',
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

/** An item left out, by its key, and why, in words. */
export interface LeftOut {
  readonly key: string;
  readonly reason: string;
}

/** The items of each reason, in the order the reasons were met. */
export const byReason = (left: readonly LeftOut[]): ReadonlyMap<string, readonly string[]> => {
  const groups = new Map<string, string[]>();
  for (const { key, reason } of left) groups.set(reason, [...(groups.get(reason) ?? []), key]);
  return groups;
};

/** An item left out with why in brackets: a reason that is a whole sentence leaves its full stop outside them (#2749). */
export const refusedPhrase = (t: Translate, key: string, reason: string): string =>
  t('projects.bulk.refusedOne', { key, reason: reason.replace(/\.$/, '') });

/** Those left out in one phrase, "IZM-3 and IZM-4 (it starts after that day)"; null for none. */
const useLeftOut = (): ((left: readonly LeftOut[]) => string | null) => {
  const { t, locale } = useI18n();
  const listed = useListed();
  return useCallback(
    (left) =>
      left.length === 0
        ? null
        : new Intl.ListFormat(locale, { type: 'conjunction' }).format(
            [...byReason(left)].map(([reason, keys]) => refusedPhrase(t, listed(keys), reason)),
          ),
    [t, locale, listed],
  );
};

/** The lines of a toast's second part as one: one that ends its own sentence is given no second full stop. */
export const inOneLine = (lines: readonly (string | null)[]): { readonly detail?: string } => {
  const said = lines.filter((line) => line !== null);
  if (said.length === 0) return {};
  return {
    detail: said.reduce((all, line) => `${all}${/[.!?]$/.test(all) ? '' : '.'} ${line}`),
  };
};

/** What is said of items that may be done all the same, by whether an answer came at all. */
const UNSURE = {
  lost: {
    change: 'projects.bulk.unsure',
    undo: 'projects.bulk.undoUnsure',
    delete: 'projects.trash.unsureOf',
    restore: 'projects.trash.restoreUnsureOf',
  },
  failed: {
    change: 'projects.bulk.unsureFailed',
    undo: 'projects.bulk.undoUnsureFailed',
    delete: 'projects.trash.unsureFailed',
    restore: 'projects.trash.restoreUnsureFailed',
  },
} as const;

/** The codes of a server, or of a proxy before it, that answered that it failed: the connection was there. */
const FAILED_THERE: ReadonlySet<string> = new Set<ApiErrorCode>([
  'INTERNAL',
  'DATABASE_UNAVAILABLE',
  'MALFORMED',
]);

const hasFailedThere = (failure: unknown): boolean =>
  isApiError(failure) && FAILED_THERE.has(failure.code);

/** The words for items nobody here knows of, by the failure that left them so. */
export const unsureWords = (
  failure: unknown,
): (typeof UNSURE)['lost'] | (typeof UNSURE)['failed'] =>
  hasFailedThere(failure) ? UNSURE.failed : UNSURE.lost;

/** What a run says that did nothing, where that is known. */
const NONE = {
  change: 'projects.bulk.noneChanged',
  undo: 'projects.bulk.noneUndone',
  delete: 'projects.trash.noneMoved',
  restore: 'projects.trash.noneRestored',
} as const;

/** What leads the toast of a run not one item is known to be done by. */
export const noneWords = (
  doing: keyof typeof NONE,
  { isUnsure, failure }: { readonly isUnsure: boolean; readonly failure: unknown },
): PlainKey => {
  if (!isUnsure) return NONE[doing];
  return hasFailedThere(failure) ? 'projects.bulk.serverFailed' : 'projects.trash.noneKnown';
};

/** The items a run did not come to the end of, by key. */
export interface NotDone {
  /** Those left out, each with why. */
  readonly refused: readonly LeftOut[];
  /** Those a stopped run did not come to. */
  readonly left: readonly string[];
  /** Those whose answer was lost: they may be done, and nobody here knows. */
  readonly unsure: readonly string[];
  /** What stopped the run, in words that say what to do. Asked for again, what was done stays done. */
  readonly stopped: string;
  /** What stopped it, as it failed; null where nothing did. */
  readonly stoppedBy: unknown;
}

/** What is said of those refused, by whether the run changed them or put them back. */
const NOT_DONE = {
  change: 'projects.bulk.refused',
  undo: 'projects.bulk.notUndone',
} as const;

/** The toast's second part: which items were not done and why; nothing where all were. */
export const useNotDone = (): ((
  doing: keyof typeof NOT_DONE,
  notDone: NotDone,
) => { readonly detail?: string }) => {
  const { t } = useI18n();
  const listed = useListed();
  const leftOut = useLeftOut();
  return useCallback(
    (doing, { refused, left, unsure, stopped, stoppedBy }) => {
      const names = leftOut(refused);
      return inOneLine([
        names === null ? null : t(NOT_DONE[doing], { items: names }),
        unsure.length === 0 ? null : t(unsureWords(stoppedBy)[doing], { items: listed(unsure) }),
        left.length === 0
          ? unsure.length === 0
            ? null
            : stopped
          : t('projects.bulk.left', { items: listed(left), reason: stopped }),
      ]);
    },
    [t, listed, leftOut],
  );
};

/** The short words of a refusal, or none where it is said in full. */
const SHORT: Partial<
  Record<
    ApiErrorCode,
    (refused: {
      readonly failure: ApiError;
      readonly request: WorkItemSet;
      readonly container: boolean;
    }) => PlainKey | null
  >
> = {
  WORK_ITEM_CHANGED: () => 'projects.bulk.changedSince',
  WORK_ITEM_NOT_FOUND: () => 'projects.bulk.gone',
  STAGE_HAS_OPEN_ITEMS: () => 'projects.bulk.openUnder',
  BLOCKED_BY_OPEN_ITEM: () => 'projects.mine.bulk.blocked',
  CONTAINER_DONE: ({ request }) =>
    request.parentId === undefined ? 'projects.bulk.parentDone' : 'projects.bulk.placeDone',
  DEPTH_LIMIT: () => 'projects.bulk.tooDeep',
  WIP_LIMIT_REACHED: () => 'projects.bulk.full',
  BLOCKING_LEAD_REQUIRED: ({ failure }) =>
    failure.blockingLead?.leadless === true ? 'projects.bulk.adminOnly' : 'projects.bulk.leadOnly',
  FORBIDDEN: ({ container }) => (container ? 'projects.bulk.leadOnly' : null),
  VALIDATION_FAILED: ({ failure: { fields } }) => {
    if ('dueOn' in fields) return 'projects.bulk.startsAfter';
    if ('parentId' in fields) return 'projects.bulk.placeRefused';
    // The sibling it was to follow has gone elsewhere since.
    return 'after' in fields ? 'projects.bulk.changedSince' : null;
  },
};

/**
 * Why the server left one item of many out, short enough for the brackets after its key; what has no short words is said as any
 * failure is (`describe`). `container` is a stage or an epic, which only the project's lead or an admin may close.
 */
export const leftOutReason = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  container: boolean,
  request: WorkItemSet = {},
): string => {
  if (!isApiError(failure)) return describe(failure);
  const short = SHORT[failure.code]?.({ failure, request, container }) ?? null;
  return short === null ? describe(failure) : t(short);
};

/**
 * A failure of a run in words. A server that does not know the route is one an update has not reached yet, for the minutes a
 * deploy takes: the items are there, so it is said to try again, not that they are gone.
 */
export const useDescribeRunFailure = (): ((failure: unknown) => string) => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  return useCallback(
    (failure) =>
      isApiError(failure) && failure.code === 'ROUTE_NOT_FOUND'
        ? t('failure.generic')
        : describe(failure),
    [t, describe],
  );
};

/** An item's key, as a toast names it. */
export const useKeyOf =
  (project: ProjectDetail): ((item: SnapshotItem) => string) =>
  (item) =>
    itemKeyOf(project.key, item.number);

/** Each run says its progress and its end in one place: the tag its toasts share. */
let runs = 0;
export const nextRunTag = (kind: 'bulk' | 'trash'): string => {
  runs += 1;
  return `${kind}:${String(runs)}`;
};

/**
 * Runs what sends many items, with the page guarded against being left and how far it is said in the run's own toast. The end
 * takes that toast's place; `wasSaid` tells a run that would end without a word that how far it was is on the screen.
 */
export const useRunOfMany = (): (<T>(
  run: (onProgress: (done: number) => void) => Promise<T>,
  said: {
    readonly total: number;
    readonly tag: string;
    readonly doing: keyof typeof PROGRESS;
  },
) => Promise<{ readonly end: T; readonly wasSaid: boolean }>) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  return async (run, { total, tag, doing }) => {
    const said: number[] = [];
    const end = await whileSending(() =>
      run((done) => {
        said.push(
          show({
            message: t(PROGRESS[doing], { done, total }),
            tag,
            durationMs: PROGRESS_SHOWN_MS,
          }),
        );
      }),
    );
    return { end, wasSaid: said.length > 0 };
  };
};
