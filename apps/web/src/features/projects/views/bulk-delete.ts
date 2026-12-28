/**
 * Deleting the chosen items from the bulk bar, one way for the List and the Board (r3 M16, D-508): at once, into the trash, with one
 * toast that says how many went and one Undo that brings them all back. A sub-item goes with its chosen parent, not on its own,
 * since sent alone too it would be gone already and said as a failure; the deletes, and the Undo's restores, go at the server's
 * pace (`bulk-changes.ts`). What was refused is named with the first reason, the rest done all the same; what every item would
 * meet (no connection, a trash that is full) stops the run. One chosen item is deleted as one is anywhere (`use-delete-item.ts`).
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type RestoredWorkItem, type SnapshotItem } from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { focusFell } from '../item-fields';
import { useLeaveItem } from '../item-leaving';
import { isOnItsWay, itemMoveOf, settleItemMove, startItemMove } from '../moves-under-way';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { branchOf, deleteRefusalWords, linksOf } from '../project-work';
import { useWorkToast } from '../parts/work-toast';
import { useReadItemsAgain } from '../trash-acts';
import { restoreOutcomeOf, type Deletion } from '../trash-outcome';
import { useDeleteItem } from '../use-delete-item';
import { deleteOutcomeOf } from '../delete-outcome';
import { neverReached, outermostChosen, useListed, usePacedRun } from './bulk-changes';
import type { ProjectWork, WorkActions } from './project-views';

/** An item in the trash, with what puts it back. */
interface Gone extends Deletion {
  readonly item: SnapshotItem;
}

/** Whether the focus is the delete's to place once the items are gone: it fell to the page, or is still in the bar that goes. */
export const focusWithBar = (): boolean =>
  focusFell() || document.activeElement?.closest('[data-selection-bar]') != null;

/** Each run says its progress and its end in one place. */
let runs = 0;

/** Brings back what a run put in the trash, each as far as it can, and says it once. */
const useRestoreMany = (
  keyOf: (item: SnapshotItem) => string,
): ((gone: readonly Gone[], tag: string) => Promise<void>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const readAgain = useReadItemsAgain();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const listed = useListed();
  const run = usePacedRun();
  return async (gone, tag) => {
    const back: RestoredWorkItem[] = [];
    /** Asked, the answer lost and the item not read either: named apart, as nobody here knows. */
    const unsure: Gone[] = [];
    const reasons: string[] = [];
    const taken = await run(
      gone,
      async (each) => {
        const outcome = await restoreOutcomeOf(api, workspace.id, each);
        if (outcome.state === 'done') {
          back.push(outcome.answer);
          return true;
        }
        if (outcome.state === 'notThere') {
          reasons.push(t('projects.trash.notThere'));
          return false;
        }
        if (outcome.state === 'unsure') unsure.push(each);
        reasons.push(describe(outcome.failure));
        return outcome.state === 'unsure' || neverReached(outcome.failure) ? 'stop' : false;
      },
      { doing: 'restore', tag },
    );
    const left = gone.filter((each, at) => taken[at] !== true && !unsure.includes(each));
    const named = (some: readonly Gone[]): string => listed(some.map((each) => keyOf(each.item)));
    const dropped = back.reduce((sum, each) => sum + each.linksDropped, 0);
    const detail = [
      dropped === 0 ? null : t('projects.trash.linksDropped', { count: dropped }),
      unsure.length === 0 ? null : t('projects.trash.restoreUnsureOf', { items: named(unsure) }),
      left.length === 0
        ? null
        : t('projects.trash.notRestored', { items: named(left), reason: reasons[0] ?? '' }),
    ].filter((line) => line !== null);
    show({
      tag,
      ...(back.length === 0 ? { tone: 'error' as const } : { glyph: 'check' as const }),
      message:
        back.length === 0
          ? t(unsure.length > 0 ? 'projects.trash.noneKnown' : 'projects.trash.noneRestored')
          : t('projects.trash.restoredMany', { count: back.length }),
      ...(detail.length === 0 ? {} : { detail: detail.join('. ') }),
    });
    await readAgain();
  };
};

/** Deletes the chosen items, resolving once the items are read again. */
export const useBulkDelete = (
  work: ProjectWork,
  focusItem: WorkActions['focusItem'],
): ((chosen: ReadonlySet<string>) => Promise<void>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const readAgain = useReadItemsAgain();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const listed = useListed();
  const run = usePacedRun();
  const deleteOne = useDeleteItem(work, focusItem);
  const leave = useLeaveItem(work, focusItem);
  const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
  const restoreMany = useRestoreMany(keyOf);
  /** What the toast says first: what was deleted, else what somebody else had, else that nothing was, as far as is known. */
  const headline = (moved: number, already: number, unsure: number): string => {
    if (moved > 0) return t('projects.trash.movedMany', { count: moved });
    if (already > 0) return t('projects.trash.alreadyMany', { count: already });
    return t(unsure > 0 ? 'projects.trash.noneKnown' : 'projects.trash.noneMoved');
  };
  return async (chosen) => {
    const from = work.project.id;
    const all = work.allItems ?? work.items;
    /** The items with everything under them. */
    const under = (rows: readonly SnapshotItem[]): readonly SnapshotItem[] => {
      const ids = new Set(rows.flatMap((row) => [...branchOf(all, row.id)]));
      return all.filter((each) => ids.has(each.id));
    };
    // Asked once: the bar stands until the items are gone, and may be pressed again.
    const items = outermostChosen(all, chosen).filter(
      (item) => !isOnItsWay(itemMoveOf(client, from, item.id)),
    );
    const [only] = items;
    if (only === undefined) return;
    if (items.length === 1) {
      await deleteOne(only);
      return;
    }
    runs += 1;
    const tag = `trash:${String(runs)}`;
    const going = under(items);
    for (const row of going) startItemMove(client, from, row.id, { state: 'deleting', row });
    const gone: Gone[] = [];
    let already = 0;
    /** Sent, the answer lost and the trash out of reach: named apart, as nobody here knows. */
    const unsure: SnapshotItem[] = [];
    const refusals: { readonly failure: unknown; readonly item: SnapshotItem }[] = [];
    const taken = await run(
      items,
      async (item) => {
        const outcome = await deleteOutcomeOf(api, workspace.id, item.id);
        if (outcome.state === 'moved') {
          if (outcome.deleted !== null)
            gone.push({ item, itemId: item.id, title: item.title, ...outcome.deleted });
          return true;
        }
        if (outcome.state === 'already') {
          already += 1;
          return true;
        }
        const { failure } = outcome;
        if (outcome.state === 'unsure') unsure.push(item);
        refusals.push({ failure, item });
        return outcome.state === 'unsure' ||
          neverReached(failure) ||
          codeOf(failure) === 'TRASH_LIMIT'
          ? 'stop'
          : false;
      },
      { doing: 'delete', tag },
    );
    const left = items.filter((item, at) => taken[at] !== true && !unsure.includes(item));
    const subItems = gone.reduce((sum, each) => sum + each.subItems, 0);
    const [refused] = refusals;
    const moved = taken.filter(Boolean).length - already;
    const detail = [
      subItems === 0 ? null : t('projects.trash.movedManyUnder', { count: subItems }),
      unsure.length === 0
        ? null
        : t('projects.trash.unsureOf', { items: listed(unsure.map(keyOf)) }),
      already === 0 || moved === 0 ? null : t('projects.trash.alreadyMany', { count: already }),
      refused === undefined || left.length === 0
        ? null
        : t('projects.trash.notMoved', {
            items: listed(left.map(keyOf)),
            reason: deleteRefusalWords(
              t,
              describe,
              refused.failure,
              work.project,
              refused.item,
              linksOf(work),
            ),
          }),
    ].filter((line) => line !== null);
    show({
      tag,
      ...(moved + already === 0 ? { tone: 'error' as const } : { glyph: 'trash' as const }),
      message: headline(moved, already, unsure.length),
      ...(detail.length === 0 ? {} : { detail: detail.join('. ') }),
      ...(gone.length === 0
        ? {}
        : {
            actionLabel: t('projects.board.undo'),
            onAction: (): void => {
              void restoreMany(gone, tag);
            },
          }),
    });
    leave(under(items.filter((_, at) => taken[at] === true)));
    await readAgain();
    for (const row of going) settleItemMove(client, from, row.id, null);
  };
};
