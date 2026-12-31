/** What the assigned work's list says of its items: their projects, their names, the sections they stand in. */
import { useCallback, useMemo } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useToday } from '../today';
import {
  useDoneLately,
  useMyWorkProjects,
  type MyWorkProjects,
  type RowProject,
} from './my-work-data';
import type { MyWorkRead } from './my-work-read';
import { useKeyColumn } from './key-probe';
import { itemName, rowKeyOf } from './my-work-row';
import { SECTION_KEYS, sectionsOf, type SectionKey } from './model';

export interface AssignedItems {
  readonly done: ReturnType<typeof useDoneLately>;
  readonly projects: MyWorkProjects;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly nameOf: (item: WorkItem) => string;
  /** The item's key, or `null` where it has none. */
  readonly keyOf: (item: WorkItem) => string | null;
  readonly sectionWords: (section: SectionKey) => string;
  readonly keyColumn: ReturnType<typeof useKeyColumn>;
  readonly sections: ReturnType<typeof sectionsOf>;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly byId: ReadonlyMap<string, WorkItem>;
}

export const useAssignedItems = (data: MyWorkRead): AssignedItems => {
  const { t } = useI18n();
  const today = useToday();
  const done = useDoneLately(today);
  const doneItems = done.data;
  const rowItems = useMemo(
    () => (doneItems === undefined ? data.items : [...data.items, ...doneItems]),
    [data.items, doneItems],
  );
  const projects = useMyWorkProjects(rowItems);
  const quoted = useCallback((title: string): string => t('projects.mine.quoted', { title }), [t]);
  const projectOf = useCallback(
    (item: WorkItem): RowProject | undefined =>
      item.projectId === null ? undefined : projects.byId.get(item.projectId),
    [projects.byId],
  );
  const nameOf = useCallback(
    (item: WorkItem): string => itemName(item, projectOf(item), quoted),
    [projectOf, quoted],
  );
  const keyOf = useCallback(
    (item: WorkItem): string | null => rowKeyOf(item, projectOf(item)) || null,
    [projectOf],
  );
  const sectionWords = useCallback(
    (section: SectionKey): string => t(`projects.mine.section.${section}`),
    [t],
  );
  // One key column for the open rows and Done lately, as wide as the widest key of every item the list holds, so a search or
  // a folded section never moves the titles.
  const keyColumn = useKeyColumn(rowItems.map((item) => rowKeyOf(item, projectOf(item))));
  const sections = useMemo(() => sectionsOf(data), [data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        SECTION_KEYS.map((section) => [section, sections[section].length]),
      ) as Record<SectionKey, number>,
    [sections],
  );
  const byId = useMemo(() => new Map(data.items.map((each) => [each.id, each])), [data.items]);
  return {
    done,
    projects,
    projectOf,
    nameOf,
    keyOf,
    sectionWords,
    keyColumn,
    sections,
    counts,
    byId,
  };
};
