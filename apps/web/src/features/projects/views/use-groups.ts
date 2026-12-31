/**
 * The groups a view cuts its work into (`group-lines.ts`), made again only from what they are made of: a grouped List's, and a
 * Board's bands across its columns (D-542). A change of a few items puts right the groups they stand in alone
 * (`group-patch.ts`).
 */
import { useMemo, useRef } from 'react';
import type { ItemTree, SnapshotItem, SortContext } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { rowChangesBetween } from '../project-store';
import { noContainerWords, stageType } from '../project-work';
import {
  groupsOf,
  type DrawnGroup,
  type GroupWords,
  type GroupedBy,
  type GroupedWork,
  type GroupingAsked,
} from './group-lines';
import { regrouped, stepsBetween } from './group-patch';
import type { ProjectWork } from './project-views';

/** What a group's heading is titled with, in the screen's language. */
const groupWordsOf = (
  t: Translate,
  locale: Locale,
  project: ProjectWork['project'],
): GroupWords => ({
  nobody: t('projects.items.nobody'),
  noStage: noContainerWords(t, locale, stageType(project)),
  noPriority: t('projects.priority.none'),
  noDue: t('projects.list.due.none'),
  noLabel: t('projects.work.group.noLabel'),
  empty: t('projects.fields.value.none'),
  yes: t('projects.fields.value.yes'),
  no: t('projects.fields.value.no'),
  former: t('projects.picker.former'),
  priority: {
    urgent: t('projects.priority.urgent'),
    high: t('projects.priority.high'),
    medium: t('projects.priority.medium'),
    low: t('projects.priority.low'),
  },
  due: {
    overdue: t('projects.list.due.overdue'),
    today: t('projects.list.due.today'),
    this_week: t('projects.list.due.thisWeek'),
    next_week: t('projects.list.due.nextWeek'),
    later: t('projects.list.due.later'),
    earlier: t('projects.list.due.earlier'),
  },
});

/** `groupWordsOf`, made once a language. */
export const useGroupWords = (project: ProjectWork['project']): GroupWords => {
  const { t, locale } = useI18n();
  return useMemo(() => groupWordsOf(t, locale, project), [t, locale, project]);
};

/** A view's groups before any is folded; none when it is not grouped. */
export const useGroups = (
  work: GroupingAsked['work'],
  { grouping, subgrouping, sort }: GroupedBy,
  tree: ItemTree,
  context: SortContext,
  words: GroupWords,
  me: string,
): readonly DrawnGroup[] | null => {
  const { project, items, members, today, labels, fields } = work;
  const made = useRef<{
    readonly items: readonly SnapshotItem[];
    readonly shape: readonly unknown[];
    readonly grouped: GroupedWork;
  } | null>(null);
  // Grouped and sorted again only when the items, the groupings or the sort change, so a fold at 5 000 items draws the lines
  // again from them and sorts nothing (D-445); and a change of a few items puts right the groups they stand in alone (D-542).
  return useMemo(() => {
    if (grouping === null) return null;
    const shape = [
      grouping,
      subgrouping,
      sort,
      project,
      members,
      today,
      labels,
      fields,
      context,
      words,
      me,
    ];
    const was = made.current;
    const steps =
      was?.shape.every((each, at) => each === shape[at]) === true
        ? (rowChangesBetween(was.items, items) ?? stepsBetween(was.items, items))
        : null;
    const grouped =
      (was === null || steps === null ? null : regrouped(was.grouped, steps, project, sort)) ??
      groupsOf({
        work: { project, items, members, today, labels, fields },
        view: { grouping, subgrouping: subgrouping ?? null, sort },
        tree,
        context,
        words,
        me,
      });
    made.current = { items, shape, grouped };
    return grouped.groups;
  }, [
    grouping,
    subgrouping,
    sort,
    project,
    items,
    members,
    today,
    labels,
    fields,
    tree,
    context,
    words,
    me,
  ]);
};
