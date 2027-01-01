/**
 * The ground of the items chosen in the list over every project (#2386): their projects differ, and with them who may change an
 * item and what it can be made. What the person may not do to one is not asked of the server; it is named with its reason among
 * those left out, as a refusal of the server's is.
 */
import { useQueryClient } from '@tanstack/react-query';
import {
  itemKeyOf,
  type ProjectDetail,
  type ProjectStatus,
  type SnapshotItem,
  type WorkItem,
} from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { projectItemHref } from '../../../router/project-addresses';
import { useRoute } from '../../../router/router-provider';
import { useWorkspace } from '../../shell/workspace';
import { useCanDelete } from '../item-change';
import { rowProject, type RowProject } from '../my-work/my-work-data';
import { NO_PROJECT_ID, noProjectDetail } from '../no-project';
import { deleteRefusalWords, isContainer } from '../project-work';
import { useDescribeRunFailure } from '../views/many-said';
import type { BulkGround, DeleteGround } from '../views/bulk-ground';
import { openBlockerAction } from '../views/row-parts';
import { rowOfItem, useAllItemsChanges, type HeldAllItems } from './held-items';

export interface ChosenGround {
  readonly ground: BulkGround;
  readonly deletes: DeleteGround;
  readonly held: HeldAllItems;
  /** The item's project, No project's own for an item of none; none until it is read. */
  readonly projectOf: (itemId: string) => ProjectDetail | undefined;
  /** The status that finishes the item in its project. */
  readonly doneOf: (itemId: string) => ProjectStatus | undefined;
  /** The one project of these rows, whose statuses they take, or why they take none: each project has its own. */
  readonly statusesOf: (
    rows: readonly SnapshotItem[],
  ) => { readonly project: ProjectDetail } | { readonly off: string };
}

/** What else shows the items: all of it but this list, whose run reads it by itself. */
const isAround = ({ queryKey }: { readonly queryKey: readonly unknown[] }): boolean =>
  queryKey[2] !== 'all-items';

const DRAWS_NO_NOTES: BulkGround['notes'] = {
  noteRefused: () => undefined,
  dismissNote: () => undefined,
};

export const useChosenGround = ({
  items,
  projects,
  leave,
}: {
  /** The list as it is read. */
  readonly items: readonly WorkItem[];
  readonly projects: ReadonlyMap<string, RowProject>;
  /** The items have gone: a panel open on one of them closes. */
  readonly leave: DeleteGround['leave'];
}): ChosenGround => {
  const { t } = useI18n();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const describe = useDescribeRunFailure();
  const canDelete = useCanDelete();
  const { held, changeMany } = useAllItemsChanges();
  const openItem = (itemId: string, projectId: string | null): void => {
    navigate(projectItemHref(workspace.slug, projectId ?? NO_PROJECT_ID, itemId));
  };
  const rowProjectOf = (itemId: string): RowProject | undefined => {
    const projectId = held.projectIdOf(itemId);
    if (projectId === undefined) return undefined;
    return projectId === null ? rowProject(noProjectDetail(t, undefined)) : projects.get(projectId);
  };
  const projectOf = (itemId: string): ProjectDetail | undefined => rowProjectOf(itemId)?.detail;
  // An item of no project has no key, and one whose project is not read shows none: each is named by its title.
  const keyOf = (item: SnapshotItem): string =>
    itemKeyOf(projectOf(item.id)?.key ?? '', item.number) ||
    t('projects.mine.quoted', { title: item.title });
  return {
    held,
    projectOf,
    doneOf: (itemId) => rowProjectOf(itemId)?.done,
    statusesOf: (rows): ReturnType<ChosenGround['statusesOf']> => {
      const projects = new Map(rows.map((row) => [projectOf(row.id)?.id, projectOf(row.id)]));
      if (projects.size > 1) return { off: t('projects.allItems.bulk.statusOfMany') };
      const [project] = projects.values();
      return project === undefined
        ? { off: t('projects.allItems.bulk.statusUnread') }
        : { project };
    },
    ground: {
      changeMany,
      held: {
        now: () => [...held.items().values()].map(rowOfItem),
        // With no screen on the list its rows may be old. Nothing is read for that: an item changed since is known by its time
        // as it is sent, and read then.
        readAgain: async (which): Promise<void> => {
          if (which === 'always') await held.readAgain();
        },
      },
      isWhole: false,
      readAround: (): void => {
        void client.invalidateQueries({
          queryKey: keys.workItems(workspace.id),
          predicate: isAround,
        });
      },
      keyOf,
      isContainer: (item): boolean => {
        const project = projectOf(item.id);
        return project !== undefined && isContainer(project, item);
      },
      notes: DRAWS_NO_NOTES,
      // The way to the blocker alone: finishing over it is asked for in the item's own panel.
      wayOn: (_itemId, blocked) =>
        blocked === undefined ? {} : openBlockerAction(t, blocked, openItem),
    },
    deletes: {
      items: () => items.map(rowOfItem),
      keyOf,
      projectIdOf: (item) => held.projectIdOf(item.id) ?? NO_PROJECT_ID,
      refuses: (item): string | null => {
        if (projectOf(item.id)?.archivedAt != null) return t('projects.work.refused.archived');
        return canDelete(item) ? null : t('projects.allItems.bulk.notYours');
      },
      refusalOf: (item, failure): string => {
        const project = projectOf(item.id);
        return project === undefined
          ? describe(failure)
          : deleteRefusalWords(t, describe, failure, project, item, {
              items: [],
              links: [],
              linkedItems: [],
            });
      },
      deleteOne: null,
      leave,
    },
  };
};
