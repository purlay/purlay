/**
 * What a project's screen, its views and its item panel share (D-366, design §6.11, §6.25): the project with its shape, the
 * words a refused change is said in, which places an item may move to, and which branches of the tree a person left open.
 * Rules only, and the hooks that read them; nothing here draws.
 */
import { useCallback, useMemo, useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  WORK_ITEM_DEPTH_MAX,
  type ProjectDetail,
  type ProjectStatus,
  type SnapshotItem,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import type { Translate } from '../../i18n/types';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

export const projectKey = (workspaceId: string, projectId: string) =>
  [...keys.workItems(workspaceId), 'project', projectId] as const;

/** One project with its types and statuses: in the items' family, so a change to the shape reads it again. */
export const useProject = (projectId: string): UseQueryResult<ProjectDetail> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: projectKey(workspace.id, projectId),
    queryFn: ({ signal }) => api.project(workspace.id, projectId, signal),
  });
};

/** Whether an item is a container — a stage, an epic, a milestone: a gate only the lead or an admin closes. */
export const isContainer = (project: ProjectDetail, item: Pick<SnapshotItem, 'typeId'>): boolean =>
  project.types.find((type) => type.id === item.typeId)?.contains === true;

/** The levels of an item's branch, itself included: 1 for an item that holds none. */
export const branchHeight = (items: readonly SnapshotItem[], itemId: string): number => {
  const below = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentId === null) continue;
    below.set(item.parentId, [...(below.get(item.parentId) ?? []), item.id]);
  }
  const height = (id: string): number =>
    1 + Math.max(0, ...(below.get(id) ?? []).map((child) => height(child)));
  return height(itemId);
};

/** The item and every item under it. */
export const branchOf = (items: readonly SnapshotItem[], itemId: string): Set<string> => {
  const branch = new Set([itemId]);
  // Items come in the order they were made, a parent before its children only by chance: walk until nothing joins.
  for (let grew = true; grew;) {
    grew = false;
    for (const item of items) {
      if (item.parentId !== null && branch.has(item.parentId) && !branch.has(item.id)) {
        branch.add(item.id);
        grew = true;
      }
    }
  }
  return branch;
};

/**
 * Where an item may be put, by the rules the server holds (design §6.11): not under itself or its own branch, not under a done
 * item, a container nowhere but the top, nothing under a container but what is no container, and no deeper than three levels
 * with its whole branch. The top of the project is offered as `null` where allowed.
 */
export const allowedParents = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): SnapshotItem[] => {
  if (isContainer(project, item)) return [];
  const branch = branchOf(items, item.id);
  const height = branchHeight(items, item.id);
  return items.filter(
    (candidate) =>
      !branch.has(candidate.id) &&
      candidate.state === 'open' &&
      candidate.depth + height <= WORK_ITEM_DEPTH_MAX,
  );
};

/** The first status of a category, in the project's order: what a state alone moves to. */
export const firstStatusOf = (
  project: ProjectDetail,
  category: ProjectStatus['category'],
): ProjectStatus | undefined => project.statuses.find((status) => status.category === category);

/**
 * Why the server refused a change to `item`, in the words of design §6.11 for the refusals a project's rules make, else the
 * failure as any is described. The web keeps no `details` of an error, so a stage and a task are told apart by the item's type
 * and the height of a branch is read from the snapshot.
 */
export const refusalWords = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): string => {
  if (!isApiError(failure)) return describe(failure);
  const container = isContainer(project, item);
  if (failure.code === 'STAGE_HAS_OPEN_ITEMS')
    return t(container ? 'projects.work.refused.openItems' : 'projects.work.refused.openSubItems');
  if (failure.code === 'CONTAINER_DONE') return t('projects.work.refused.parentDone');
  if (failure.code === 'DEPTH_LIMIT')
    return t('projects.work.refused.depth', { height: branchHeight(items, item.id) });
  if (failure.code === 'FORBIDDEN' && container) return t('projects.work.refused.gatekeeper');
  return describe(failure);
};

const EXPANDED_KEY = 'purlay.projects.expanded.';

/** The ids a person left open in a project, read from this device; none when the store cannot be read. */
const readExpanded = (projectId: string): string[] | null => {
  try {
    const kept = localStorage.getItem(EXPANDED_KEY + projectId);
    if (kept === null) return null;
    const parsed: unknown = JSON.parse(kept);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : null;
  } catch {
    return null;
  }
};

const writeExpanded = (projectId: string, ids: ReadonlySet<string>): void => {
  try {
    localStorage.setItem(EXPANDED_KEY + projectId, JSON.stringify([...ids]));
  } catch {
    // A private window or a full store: the tree still opens and closes, it is only not kept.
  }
};

/**
 * Which branches of a project's tree are open, kept per project on this device. A project never opened here starts with its
 * top level open while it is small enough to read whole (`openAtFirst`), and closed otherwise.
 */
export const useExpanded = (
  projectId: string,
  openAtFirst: () => readonly string[],
): {
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (id: string, open: boolean) => void;
} => {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(readExpanded(projectId) ?? openAtFirst()),
  );
  const toggle = useCallback(
    (id: string, open: boolean) => {
      setExpanded((was) => {
        if (was.has(id) === open) return was;
        const next = new Set(was);
        if (open) next.add(id);
        else next.delete(id);
        writeExpanded(projectId, next);
        return next;
      });
    },
    [projectId],
  );
  return useMemo(() => ({ expanded, toggle }), [expanded, toggle]);
};

/** What the List and the Board are asked to show: everything, or the items assigned to the viewer, or those past their date. */
export type Only = 'mine' | 'overdue';

/**
 * The items a search and a filter leave (approved design's toolbar), in their order: those whose title or key has the words,
 * folded as Turkish folds them, and that pass the filter, with every container above them so the tree still reads.
 */
export const itemsShown = (
  items: readonly SnapshotItem[],
  asked: {
    readonly query: string;
    readonly only: Only | null;
    readonly me: string;
    readonly today: string;
    readonly keyOf: (item: SnapshotItem) => string;
  },
): readonly SnapshotItem[] => {
  // Folded as Turkish lowers case, then ı as i: a key (IZM-14) and a name (İzmir, Iğdır) are found however they are typed.
  const fold = (text: string): string => text.toLocaleLowerCase('tr').replaceAll('ı', 'i');
  const words = fold(asked.query.trim());
  if (words === '' && asked.only === null) return items;
  const passes = (item: SnapshotItem): boolean => {
    if (asked.only === 'mine' && item.assigneeId !== asked.me) return false;
    if (
      asked.only === 'overdue' &&
      !(item.state === 'open' && item.dueOn !== null && item.dueOn < asked.today)
    )
      return false;
    if (words === '') return true;
    return fold(`${item.title} ${asked.keyOf(item)}`).includes(words);
  };
  const byId = new Map(items.map((item) => [item.id, item]));
  const kept = new Set<string>();
  for (const item of items) {
    if (!passes(item)) continue;
    for (let at: SnapshotItem | undefined = item; at !== undefined && !kept.has(at.id);) {
      kept.add(at.id);
      at = at.parentId === null ? undefined : byId.get(at.parentId);
    }
  }
  return items.filter((item) => kept.has(item.id));
};
