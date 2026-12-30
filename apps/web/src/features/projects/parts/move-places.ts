/** Where an item's Move to… may take it and what it is called, for the item's menu, its picker and ⌘K alike. */
import type { SnapshotItem } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import {
  allowedParents,
  noContainerWords,
  placesInPlanOrder,
  stageType,
  type Place,
} from '../project-work';
import type { ProjectWork } from '../views/project-views';

/** What Move to… says in a project: Move to stage… (or its own stage type's words), or Move under… where it has no stages. */
export const moveLabelOf = (work: ProjectWork, t: Translate, locale: string): string => {
  const containerType = stageType(work.project);
  if (containerType === undefined) return t('projects.panel.moveUnder');
  if (containerType.glyph === 'stage') return t('projects.menu.moveToStage');
  return t('projects.menu.moveToContainer', {
    type: locale.startsWith('en') ? containerType.name.toLocaleLowerCase('en') : containerType.name,
  });
};

/** The choice that takes an item out of every place: No stage (its stage type's words), or the top of a project without stages. */
export const outLabelOf = (work: ProjectWork, t: Translate, locale: string): string => {
  const containerType = stageType(work.project);
  return containerType === undefined
    ? t('projects.panel.parent.none')
    : noContainerWords(t, locale, containerType);
};

/** Where Move to… may take an item, in the plan's order, from the whole project: the stages alone where it has stages. */
export const placesFor = (
  work: ProjectWork,
  all: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly Place[] => {
  const each = placesInPlanOrder(work.project, all, allowedParents(work.project, all, item));
  return stageType(work.project) === undefined ? each : each.filter((one) => one.stage);
};
