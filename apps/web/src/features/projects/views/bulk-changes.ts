/**
 * A change of many items at once, from the List's bar and the Board (design §6.34, G1.8): shown at once and sent together, five
 * hundred in a request (`many-changes.ts`, D-511), and said in one toast with one Undo. What the server or the rules refuse is
 * listed with its reason; the rest are kept. What every item would meet stops the run instead: a connection lost, a session
 * over, or the place they go to deleted (#2411). The rest is not tried, and the toast says what is left and why, with no alert
 * for each item. Beside each refused item stands why, with what may be done (`noteRefused`); the toast offers it too where the
 * item is the only one left out, as its row may be out of view.
 *
 * **Undo** puts back what this run changed, each item as far as it can: one somebody changed since is left as they put it, and
 * what could not be put back is named with why (r4 F4). One that was so already is not this run's to take back.
 *
 * A run belongs to the module, not to the bar or the List, so leaving the List for another screen lets it go on to its end; it
 * ends with its person. A reload that is let go stops what was not yet sent; nothing is sent again by itself after a reload.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { isApiError } from '../../../data/errors';
import { useI18n } from '../../../i18n/i18n-provider';
import { whilePersonHere } from '../../../lib/page-person';
import { useWorkspace } from '../../shell/workspace';
import { holdsAll } from '../conflict';
import { withShown } from '../fields/field-values';
import type { ManyChange, ManyChangeEnd } from '../many-changes';
import type { Undone } from '../parts/chosen-run';
import { duringChange, type TakeBack } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { useWorkToast } from '../parts/work-toast';
import { readAroundSnapshot, useHeldItems } from '../project-store';
import { isContainer } from '../project-work';
import { blockedRefusalOf, type ProjectWork, type WorkActions } from './project-views';
import { refusalToastAction } from './row-parts';
import type { BulkBack, BulkStep, Changing } from './bulk-steps';
import {
  leftOutReason,
  nextRunTag,
  noneWords,
  useDescribeRunFailure,
  useKeyOf,
  useNotDone,
  useRunOfMany,
  type LeftOut,
} from './many-said';

/** How a run ended, for a caller that says it with what comes next (`saidWithNext`), in the run's own toast (`tag`). */
export interface BulkEnd {
  /** Those refused, those left when the run stopped, and those nobody knows of. */
  readonly undone: Undone;
  readonly tag: string;
  /** What was kept, in words; null where nothing was. */
  readonly words: string | null;
  /** The keys of the items kept. */
  readonly keys: readonly string[];
  /** Says it on its own after all, with its Undo: what was to come next did not. */
  readonly say: () => void;
  /**
   * Puts back what was kept, and says what was taken back, by `said` where the caller's own change is undone in the same press.
   * What of that stays as it is (`stays`) is named with what could not be put back.
   */
  readonly undo: (options?: {
    readonly stays?: readonly LeftOut[];
    readonly said?: UndoWords['said'];
  }) => Promise<void>;
}

interface UndoWords {
  /** What was done to so many items, as it was said: what was taken back is said in the same words. */
  readonly said: (count: number) => string;
}

/** Changes the chosen items given, in their order, each by its own step, and says it once. */
export type ChangeChosen = (
  items: readonly SnapshotItem[],
  step: (item: SnapshotItem) => BulkStep,
  said: (count: number) => string,
) => Promise<void>;

/** An item a run sends, with what it is to become. */
interface Sent {
  readonly item: SnapshotItem;
  readonly step: Changing;
}

/** One this run changed, with the time the change left it at. */
interface Kept extends Sent {
  readonly updatedAt: string;
}

interface Refused {
  readonly item: SnapshotItem;
  readonly to: BulkBack;
  readonly failure: unknown;
}

/** How the sending of a run went; an item that was so already is in none of them. */
interface SentEnd<Asked> {
  readonly kept: readonly { readonly asked: Asked; readonly updatedAt: string }[];
  readonly refused: readonly (Refused & { readonly asked: Asked })[];
  /** Those a stopped run did not come to. */
  readonly left: readonly SnapshotItem[];
  /** Those asked for whose answer was lost: they may be changed, and nobody here knows. */
  readonly unsure: readonly SnapshotItem[];
  /** What stopped it. */
  readonly stoppedBy: unknown;
}

/** A refusal of one field of the change: the parent it names, or the sibling it is to follow. */
const refusedFor = (failure: unknown, field: 'parentId' | 'after'): boolean =>
  isApiError(failure) && failure.code === 'VALIDATION_FAILED' && field in failure.fields;

/** Puts why beside each refused item, but for one whose place is refused, which the toast alone says. */
const noteEach = (actions: WorkActions, refused: readonly Refused[]): void => {
  for (const { item, to, failure } of refused)
    if (!refusedFor(failure, 'parentId')) actions.noteRefused(item, to, failure);
};

/**
 * What a run's toast offers for the one item it left out (`leftOut`), where its refusal has a way on (Finish anyway, or the
 * blocker to open). Pressed, the toast stays for its Undo and is said again without the offer (`without`).
 */
const useOffer = (
  actions: WorkActions,
): ((
  leftOut: number,
  refused: readonly Refused[],
  without: () => void,
) => { readonly firstActionLabel?: string; readonly onFirstAction?: () => void }) => {
  const { t } = useI18n();
  return (leftOut, refused, without) => {
    const [only] = refused;
    if (only === undefined || leftOut !== 1) return {};
    const blocked = blockedRefusalOf(only.failure, only.to);
    const { actionLabel, onAction } = refusalToastAction(t, { blocked }, only.item.id, actions);
    if (actionLabel === undefined || onAction === undefined) return {};
    return {
      firstActionLabel: actionLabel,
      onFirstAction: (): void => {
        without();
        onAction();
      },
    };
  };
};

const useSend = (
  work: ProjectWork,
  actions: WorkActions,
): (<Asked extends { readonly item: SnapshotItem; readonly from: SnapshotItem }>(
  asked: readonly (Asked & { readonly to: BulkBack })[],
  options: { readonly here: () => boolean; readonly onProgress: (done: number) => void },
) => Promise<SentEnd<Asked>>) => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return async (asked, options) => {
    if (asked.length === 0) return { kept: [], refused: [], left: [], unsure: [], stoppedBy: null };
    for (const { item } of asked) actions.dismissNote(item.id);
    const ends = await work.changes.changeMany(
      asked.map(({ from, to }): ManyChange => ({ from, shown: to.shown, request: to.request })),
      options,
    );
    // My work, the open item and the project's health show these items too: read once for the run.
    if (options.here()) void readAroundSnapshot(client, workspace.id, work.project.id);
    const endOf = ({ item }: { readonly item: SnapshotItem }): ManyChangeEnd | undefined =>
      ends.get(item.id);
    const left = asked.flatMap((each) => {
      const end = endOf(each);
      return end?.kind === 'left' ? [{ item: each.item, end }] : [];
    });
    return {
      kept: asked.flatMap((each) => {
        const end = endOf(each);
        return end?.kind === 'changed' ? [{ asked: each, updatedAt: end.updatedAt }] : [];
      }),
      refused: asked.flatMap((each) => {
        const end = endOf(each);
        return end?.kind === 'refused'
          ? [{ asked: each, item: each.item, to: each.to, failure: end.failure }]
          : [];
      }),
      left: left.filter(({ end }) => !end.asked).map(({ item }) => item),
      unsure: left.filter(({ end }) => end.asked).map(({ item }) => item),
      stoppedBy: left[0]?.end.failure ?? null,
    };
  };
};

/** Puts back what a run kept, and says what it could not. */
const useUndo = (
  work: ProjectWork,
  actions: WorkActions,
): ((
  kept: readonly Kept[],
  tag: string,
  options: UndoWords & { readonly stays?: readonly LeftOut[] },
) => Promise<void>) => {
  const { t } = useI18n();
  const { show, dismiss } = useWorkToast();
  const describe = useDescribeRunFailure();
  const held = useHeldItems(work.project.id);
  const send = useSend(work, actions);
  const offer = useOffer(actions);
  const run = useRunOfMany();
  const keyOf = useKeyOf(work.project);
  const notDoneWords = useNotDone();

  /** What each is to go back to, worked out from the items as they are and as those before it leave them; or why it is not. */
  const plan = (
    kept: readonly Kept[],
  ): {
    readonly asked: readonly (Kept & { readonly from: SnapshotItem; readonly to: BulkBack })[];
    readonly notAsked: readonly LeftOut[];
  } => {
    const now = held.now();
    const then = new Map(now.map((item) => [item.id, item] as const));
    const asked: (Kept & { readonly from: SnapshotItem; readonly to: BulkBack })[] = [];
    const notAsked: LeftOut[] = [];
    const left = (item: SnapshotItem, reason: string): void => {
      notAsked.push({ key: keyOf(item), reason });
    };
    for (const each of kept) {
      const { item, step, updatedAt } = each;
      // With no items held at all, the project let go of since, the change is measured from what this run left.
      const from =
        now.length === 0 ? { ...withShown(item, step.shown), updatedAt } : then.get(item.id);
      if (from === undefined) left(item, t('projects.bulk.gone'));
      else if (step.stays !== undefined) left(item, step.stays);
      else if (!holdsAll(from, step.shown)) left(item, t('projects.bulk.changedSince'));
      else {
        const to = typeof step.back === 'function' ? step.back([...then.values()]) : step.back;
        if (to === null) left(item, t('projects.bulk.placeWasGone'));
        else {
          asked.push({ ...each, from, to });
          then.set(item.id, withShown(from, to.shown));
        }
      }
    }
    return { asked, notAsked };
  };

  return async (kept, tag, { said: saidOf, stays = [] }) => {
    const here = whilePersonHere();
    // Somebody may have changed one since; with no screen on the project, nothing has read that.
    await held.readAgain('unwatched');
    const end = await run(
      async (onProgress) => {
        const notBack: LeftOut[] = [...stays];
        const refused: Refused[] = [];
        let back = 0;
        let waiting = kept;
        for (;;) {
          const { asked, notAsked } = plan(waiting);
          notBack.push(...notAsked);
          const sent = await send(asked, {
            here,
            onProgress: (done) => {
              onProgress(kept.length - waiting.length + done);
            },
          });
          back += sent.kept.length;
          // One that was to follow an item which is not back follows the nearest before it that is. Asked again only while fewer
          // are left than before, or once where all of them were refused so.
          const misplaced = sent.refused.filter(({ failure }) => refusedFor(failure, 'after'));
          const again = sent.stoppedBy === null && misplaced.length > 0 && here();
          const over = !again || (waiting !== kept && misplaced.length >= waiting.length);
          const refusedNow = sent.refused.filter((each) => over || !misplaced.includes(each));
          refused.push(...refusedNow);
          notBack.push(
            ...refusedNow.map(({ item, to, failure }) => ({
              key: keyOf(item),
              reason: refusedFor(failure, 'parentId')
                ? t('projects.bulk.placeWasGone')
                : leftOutReason(t, describe, failure, isContainer(work.project, item), to.request),
            })),
          );
          if (over) return { ...sent, back, notBack, refused };
          waiting = misplaced.map((each) => each.asked);
          await held.readAgain('always');
        }
      },
      { total: kept.length, tag, doing: 'undo' },
    );
    const { back, notBack, refused, left, unsure, stoppedBy } = end;
    if (here()) noteEach(actions, refused);
    const words = t('projects.undone', { what: saidOf(back) });
    const notDone = notBack.length + left.length + unsure.length;
    if (notDone === 0) {
      show({ tag, glyph: 'check', message: words });
      return;
    }
    const said = show({
      tag,
      tone: 'error',
      ...offer(notDone, refused, () => {
        dismiss(said);
      }),
      message:
        back > 0
          ? words
          : t(noneWords('undo', { isUnsure: unsure.length > 0, failure: stoppedBy })),
      ...notDoneWords('undo', {
        refused: notBack,
        left: left.map(keyOf),
        unsure: unsure.map(keyOf),
        stopped: describe(stoppedBy),
        ...(back === 0 && { ledBy: stoppedBy }),
      }),
    });
  };
};

/**
 * The bar's way of changing the chosen items, in the order given, said once with one Undo. `saidWithNext` leaves a run with
 * nothing refused to its caller to say, so one press is not said twice.
 */
export const useBulkChange = (
  work: ProjectWork,
  actions: WorkActions,
): ((
  items: readonly SnapshotItem[],
  step: (item: SnapshotItem) => BulkStep,
  said: (count: number) => string,
  options?: { readonly saidWithNext?: boolean },
) => Promise<BulkEnd>) => {
  const { t } = useI18n();
  const { show, dismiss } = useWorkToast();
  const undoable = useUndoable();
  const describe = useDescribeRunFailure();
  const held = useHeldItems(work.project.id);
  const send = useSend(work, actions);
  const offer = useOffer(actions);
  const undo = useUndo(work, actions);
  const run = useRunOfMany();
  const keyOf = useKeyOf(work.project);
  const notDoneWords = useNotDone();

  /**
   * Whether the place the items were to go to is gone: the server says the same of a place one item alone cannot take, so the
   * items are read again to tell.
   */
  const placeGone = async (refused: readonly Refused[]): Promise<boolean> => {
    const parentId = refused.find(({ failure }) => refusedFor(failure, 'parentId'))?.to.request
      .parentId;
    if (parentId === undefined || parentId === null) return false;
    await held.readAgain('always');
    return !held.now().some((each) => each.id === parentId);
  };

  return async (items, step, said, { saidWithNext = false } = {}) => {
    return await duringChange(async (change) => {
      const tag = nextRunTag('bulk');
      const here = whilePersonHere();
      const planned = items.map((item) => ({ item, step: step(item) }));
      const asked = planned.flatMap(({ item, step: to }) =>
        to.kind === 'change' ? [{ item, from: item, step: to, to }] : [],
      );
      const end = await run((onProgress) => send(asked, { here, onProgress }), {
        total: asked.length,
        tag,
        doing: 'change',
      });
      const isGone = here() && (await placeGone(end.refused));
      const misplaced = end.refused.filter(
        ({ failure }) => isGone && refusedFor(failure, 'parentId'),
      );
      if (here()) noteEach(actions, end.refused);
      const left = [...misplaced.map(({ item }) => item), ...end.left];
      const refused: LeftOut[] = [
        ...planned.flatMap((each) =>
          each.step.kind === 'refuse' ? [{ key: keyOf(each.item), reason: each.step.reason }] : [],
        ),
        ...end.refused
          .filter((each) => !misplaced.includes(each))
          .map(({ item, to, failure }) => ({
            key: keyOf(item),
            reason: leftOutReason(
              t,
              describe,
              failure,
              isContainer(work.project, item),
              to.request,
            ),
          })),
      ];
      const kept = end.kept.map(({ asked: { item, step: to }, updatedAt }) => ({
        item,
        step: to,
        updatedAt,
      }));
      const { unsure } = end;
      const notChanged = refused.length + left.length + unsure.length;
      const words = kept.length === 0 ? null : said(kept.length);

      const takeBack: TakeBack = async () => {
        await undo(kept, tag, { said });
        return 'said';
      };
      const say = (offers = true): void => {
        // Every chosen item had it already: said, so the press is not taken for one that did nothing (r3 S15).
        if (words === null && notChanged === 0) {
          show({ tag, glyph: 'check', message: t('projects.bulk.nothingToChange') });
          return;
        }
        const what = {
          tag,
          ...(words === null ? { tone: 'error' as const } : { glyph: 'check' as const }),
          ...(offers
            ? offer(notChanged, end.refused, () => {
                if (words === null) dismiss(shown);
                else say(false);
              })
            : {}),
          message:
            words ??
            t(noneWords('change', { isUnsure: unsure.length > 0, failure: end.stoppedBy })),
          ...notDoneWords('change', {
            refused,
            left: left.map(keyOf),
            unsure: unsure.map(keyOf),
            stopped: isGone ? t('projects.bulk.placeGone') : describe(end.stoppedBy),
            ...(words === null && { ledBy: end.stoppedBy }),
          }),
        };
        // With nothing Undo could put back there is none, and why is said.
        const [first] = kept;
        const stays = kept.every((each) => each.step.stays !== undefined)
          ? first?.step.stays
          : undefined;
        const shown =
          words === null
            ? show(what)
            : stays === undefined
              ? undoable.show(what, takeBack)
              : show({ ...what, detail: what.detail ?? t('projects.board.noUndoFormer') });
      };
      change.end(() => {
        if (!saidWithNext || notChanged > 0) say();
      });
      const isKept = new Set(kept.map(({ item }) => item.id));
      const isSkipped = new Set(
        planned.flatMap((each) => (each.step.kind === 'skip' ? [each.item.id] : [])),
      );
      return {
        undone: {
          ids:
            notChanged === 0
              ? []
              : planned.flatMap(({ item: { id } }) =>
                  isKept.has(id) || isSkipped.has(id) ? [] : [id],
                ),
          unsure: unsure.length > 0,
        },
        tag,
        words,
        keys: kept.map(({ item }) => keyOf(item)),
        say: (): void => {
          say();
        },
        undo: (options) => undo(kept, tag, { said, ...options }),
      };
    });
  };
};
