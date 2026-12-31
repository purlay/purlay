/**
 * Move, on the bar for chosen items (`bulk-bar.tsx`): the place picker over every place some chosen item may go, each item held
 * to its own rules when it is moved. A branch moves whole (r3 M7): a sub-item chosen with the item above it goes with it, not on
 * its own; a move's Undo puts each back in its place among its siblings, one after another (r3 M8).
 */
import { useMemo, useRef, useState } from 'react';
import type { SnapshotItem, TreeSort } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { isNowhere } from '../../../ui/focus-home';
import { PlacePicker } from '../parts/place-picker';
import type { FromMore } from '../parts/selection-actions';
import {
  allowedParents,
  branchOf,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  stageType,
  type Place,
} from '../project-work';
import type { ChangeChosen } from './bulk-changes';
import { moveStep, outermostChosen, type BulkStep } from './bulk-steps';
import { inListOrder } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';

/** Nothing is chosen in the Move picker: the chosen items may sit in many places. */
const NOWHERE = '';

export const BulkMove = ({
  work,
  actions,
  selected,
  sort,
  change,
  trigger,
  from,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly selected: ReadonlySet<string>;
  /** The view's sort, which says how its stages stand: a move of items from several keeps that order. */
  readonly sort: TreeSort;
  readonly change: ChangeChosen;
  /** Its button on the bar, or what it opens beside from "⋯". */
  readonly trigger: React.ReactElement;
  readonly from?: FromMore | undefined;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const all = work.allItems ?? work.items;
  // Retry moves what was left from where it stands then.
  const allNow = useRef(all);
  allNow.current = all;
  const outLabel =
    stageType(work.project) === undefined
      ? t('projects.panel.parent.none')
      : noContainerWords(t, locale, stageType(work.project));
  const [open, setOpen] = useState(false);
  const placing = from?.open ?? open;
  // Every place some chosen item may go, in the plan's order; each item is held to its own rules when it is moved.
  const places = useMemo((): readonly Place[] => {
    if (!placing) return [];
    const may = new Map<string, SnapshotItem>();
    for (const item of all.filter((each) => selected.has(each.id)))
      for (const parent of allowedParents(work.project, all, item)) may.set(parent.id, parent);
    return placesInPlanOrder(work.project, all, [...may.values()]);
  }, [placing, all, selected, work.project]);
  const moveUnder = (parentId: string | null): void => {
    const items = all.filter((item) => selected.has(item.id));
    const parent = parentId === null ? null : (all.find((each) => each.id === parentId) ?? null);
    const placeWords = parent === null ? outLabel : parent.title;
    const isStage = (item: SnapshotItem): boolean => isContainer(work.project, item);
    // A stage stays where it is, so what is under a chosen stage moves on its own; under a chosen item, it goes with that item.
    const branchHeads = new Set(items.filter((item) => !isStage(item)).map((item) => item.id));
    const heads = new Set(outermostChosen(all, branchHeads).map((item) => item.id));
    const moved = inListOrder(
      all,
      items.filter((item) => heads.has(item.id) || isStage(item)),
      sort,
      isStage,
    );
    void change(
      moved,
      (item): BulkStep => {
        if (item.parentId === parentId) return { kind: 'skip' };
        if (isStage(item)) return { kind: 'refuse', reason: t('projects.bulk.stageStays') };
        const now = allNow.current;
        if (
          parent !== null &&
          !allowedParents(work.project, now, item).some((each) => each.id === parent.id)
        )
          return {
            kind: 'refuse',
            reason: branchOf(now, item.id).has(parent.id)
              ? t('projects.bulk.underItself')
              : parent.state === 'done'
                ? t('projects.bulk.placeDone')
                : t('projects.bulk.tooDeep'),
          };
        return moveStep(now, item, parentId);
      },
      (count) => t('projects.bulk.movedUnder', { count, place: placeWords }),
    ).then(() => {
      if (parentId !== null) actions.view.current?.revealItem?.(moved[0]?.id ?? parentId);
    });
  };
  return (
    <PlacePicker
      label={t('projects.bulk.move')}
      projectKey={work.project.key}
      places={places}
      outLabel={outLabel}
      value={NOWHERE}
      onOpenChange={from?.onOpenChange ?? setOpen}
      onChange={moveUnder}
      trigger={trigger}
      {...(from === undefined
        ? {}
        : {
            open: from.open,
            onClosed: (): void => {
              // Closed by a press elsewhere, the focus is where the person put it.
              if (isNowhere()) from.more()?.focus();
            },
          })}
    />
  );
};
