/**
 * What a project's screen, its views and its item panel share (D-366, design §6.11, §6.25): the project with its shape, the
 * words a refused change is said in, which places an item may move to, and which branches of the tree a person left open.
 * Rules only, and the hooks that read them; nothing here draws.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  WORK_ITEM_DEPTH_MAX,
  fieldsMatcher,
  filterClauses,
  itemKeyOf,
  labelPlacesOf,
  matchesFilter,
  wearsAnyOf,
  type ItemFilter,
  type LinkedItem,
  type ProjectDetail,
  type ProjectField,
  type ProjectLabel,
  type SnapshotItem,
  type WorkItemLink,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import type { Translate } from '../../i18n/types';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { useProjectOverview } from './overview-query';
import { useCanEditProjects, useProjectsApi } from './projects-api';

const projectKey = (workspaceId: string, projectId: string) =>
  [...keys.workItems(workspaceId), 'project', projectId] as const;

/** How one project is read: its key and its request, for the screen and for a read ahead of it. */
interface ProjectQuery {
  readonly queryKey: ReturnType<typeof projectKey>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<ProjectDetail>;
}

/** One project's read: by the screen, and ahead of it when the sidebar sees the person reach for it. */
export const projectQuery = (
  api: ProjectsApi,
  workspaceId: string,
  projectId: string,
): ProjectQuery => ({
  queryKey: projectKey(workspaceId, projectId),
  queryFn: ({ signal }) => api.project(workspaceId, projectId, signal),
});

/** One project with its types and statuses: in the items' family, so a change to the shape reads it again. */
export const useProject = (projectId: string): UseQueryResult<ProjectDetail> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    ...projectQuery(api, workspace.id, projectId),
    // New item with No project chosen names none, and there is nothing to read.
    enabled: projectId !== '',
  });
};

/**
 * What the viewer may do in a project, so a screen offers only what the server would take: change its items — add, edit, move,
 * delete — a member may and a guest may not (decision 7: a guest whose access names projects sees them), and nobody in an
 * archived project; add a container (a stage, an epic), the project's lead, an owner or an admin, as the dialog that names
 * the lead allows them. The project's own fields (D-457) are made, changed and deleted by the same people as a container is
 * added, which is the rule the server holds for them (`projects/http/fields.ts`: no guest, no archived project, then the
 * lead, an owner or an admin): `containers` says it.
 */
export interface WorkRights {
  readonly edit: boolean;
  readonly containers: boolean;
}

/** Whether the person leads the project: its lead, or a workspace owner or admin (the server's `projects.delete-any`). */
export const useLeadsProject = (project: Pick<ProjectDetail, 'leadId'> | undefined): boolean => {
  const { role } = useWorkspace();
  const { user } = useSession();
  return role === 'owner' || role === 'admin' || project?.leadId === user.id;
};

export const useWorkRights = (
  project: Pick<ProjectDetail, 'archivedAt' | 'leadId'> | undefined,
): WorkRights => {
  const member = useCanEditProjects();
  const edit = member && project?.archivedAt === null;
  const leads = useLeadsProject(project);
  return useMemo(() => ({ edit, containers: edit && leads }), [edit, leads]);
};

/**
 * Whether the project's Archive, Restore and Delete are offered (and a change of its key would be taken): to the one who made
 * it, its lead, and the workspace's owners and admins, the rule the server holds (`projects.ts`, `mayGovern`, D-373); anyone
 * else is not shown them, as an item's Delete is not.
 */
export const useCanGovernProject = (
  project: Pick<ProjectDetail, 'createdBy' | 'leadId'>,
): boolean => {
  const { role } = useWorkspace();
  const { user } = useSession();
  const member = useCanEditProjects();
  return (
    member &&
    (role === 'owner' ||
      role === 'admin' ||
      project.createdBy === user.id ||
      project.leadId === user.id)
  );
};

/** The types a new item may take: no container at all for one who may not add one, and only at the project's top. */
export const typesToAdd = (project: ProjectDetail, rights: WorkRights): ProjectDetail['types'] =>
  rights.edit ? project.types.filter((type) => !type.contains || rights.containers) : [];

/** The container type the design's Add stage makes: the stage, else the first container the project has. */
export const stageType = (project: ProjectDetail): ProjectDetail['types'][number] | undefined =>
  project.types.find((type) => type.contains && type.glyph === 'stage') ??
  project.types.find((type) => type.contains);

/**
 * What the project's container is called as a label (G0c PM-10): Stage for the shipped stage or none, else the type's own name, so
 * an epic project's head and Group menu say Epic, not Stage.
 */
export const containerLabel = (t: Translate, project: ProjectDetail): string => {
  const type = stageType(project);
  return type === undefined || type.glyph === 'stage' ? t('projects.head.stage') : type.name;
};

/**
 * The words of the button that adds the project's container: Add stage, or Add {type} for an epic or a milestone, the type's
 * name lower-cased mid-sentence where the language writes it so (English: "Add epic"; Turkish keeps "Epik ekle").
 */
export const addContainerWords = (
  t: Translate,
  locale: string,
  type: Pick<ProjectDetail['types'][number], 'glyph' | 'name'>,
): string =>
  type.glyph === 'stage'
    ? t('projects.work.addStage')
    : t('projects.work.addContainer', {
        type: locale.startsWith('en') ? type.name.toLocaleLowerCase('en') : type.name,
      });

/**
 * What the items in none of the project's containers are called (G0c): No stage where the container is the shipped stage, else
 * No and the type's own name (an epic project's No epic), lower-cased only where the language writes it so, as `addContainerWords`.
 */
export const noContainerWords = (
  t: Translate,
  locale: string,
  type: Pick<ProjectDetail['types'][number], 'glyph' | 'name'> | undefined,
): string =>
  type === undefined || type.glyph === 'stage'
    ? t('projects.work.group.noStage')
    : t('projects.place.noContainer', {
        type: locale.startsWith('en') ? type.name.toLocaleLowerCase('en') : type.name,
      });

/**
 * The project's current stage, by the rule the Overview and the header follow (`projectHealth`'s `currentStageOf`): of its open
 * stages at the top, the one due first, the first made on a tie (the number says which); with none dated, the first made. Where
 * New item puts a task (G0c UX-H4).
 */
export const currentStageOf = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
): SnapshotItem | undefined => {
  const open = items.filter(
    (item) => item.parentId === null && item.state === 'open' && isContainer(project, item),
  );
  const dated = open.filter((stage) => stage.dueOn !== null);
  return (dated.length > 0 ? dated : open).toSorted((a, b) =>
    a.dueOn !== b.dueOn ? ((a.dueOn ?? '') < (b.dueOn ?? '') ? -1 : 1) : a.number - b.number,
  )[0];
};

/** Whether an item is a container — a stage, an epic, a milestone: a gate only the lead or an admin closes. */
export const isContainer = (project: ProjectDetail, item: Pick<SnapshotItem, 'typeId'>): boolean =>
  project.types.find((type) => type.id === item.typeId)?.contains === true;

/**
 * Whether an item counts as work: a task or a sub-task, never a container (a stage, an epic), which only groups them. The one
 * rule every count of the screen reads — the List's groups, the filter's numbers, a stage's progress — as the server's counts
 * read it (`overview.ts`), so the Overdue filter and the Overview say the same number.
 */
export const isWork = (project: ProjectDetail, item: Pick<SnapshotItem, 'typeId'>): boolean =>
  !isContainer(project, item);

/** Whether an item is work that is open and past its due date, as the viewer's day has it. */
/**
 * The work a project holds, as its delete counts it: its tasks (work under a stage or at the top) and its sub-tasks (work under
 * work), never a stage, an epic or a milestone, which hold work and are none.
 */
export const workCountOf = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
): { readonly tasks: number; readonly subTasks: number } => {
  const work = new Set(items.filter((item) => isWork(project, item)).map((item) => item.id));
  let subTasks = 0;
  for (const item of items)
    if (work.has(item.id) && item.parentId !== null && work.has(item.parentId)) subTasks += 1;
  return { tasks: work.size - subTasks, subTasks };
};

/** The status a number key names, as every status menu shows beside each (1 is the first); none for any other key. */
export const statusOfKey = <Status>(
  statuses: readonly Status[],
  key: string,
): Status | undefined => (/^[1-9]$/.test(key) ? statuses[Number(key) - 1] : undefined);

export const isOverdue = (item: SnapshotItem, today: string): boolean =>
  item.state === 'open' && item.dueOn !== null && item.dueOn < today;

/** How many items are overdue work: the Overdue filter's number, and the Overview's. */
export const overdueWork = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  today: string,
): number => overdueCountOf(null, project, items, today).count;

/** An overdue count with what it was counted from, so the next one can start from it. */
export interface OverdueCount {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  readonly today: string;
  readonly count: number;
}

/**
 * The overdue count after a change (D-369): counted on every change of a 5 000-item project, so from the last count when the
 * items are the same ones in the same places, only the rows that are new objects weighed again; else counted whole, the
 * containers' types looked up once.
 */
export const overdueCountOf = (
  was: OverdueCount | null,
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  today: string,
  /** The rows replaced in place since `was.items`, where the snapshot told them: then the items are not walked. */
  told?: readonly { readonly was: SnapshotItem; readonly now: SnapshotItem }[],
): OverdueCount => {
  const weight = (item: SnapshotItem | undefined): number =>
    item !== undefined && isOverdue(item, today) && isWork(project, item) ? 1 : 0;
  if (was !== null && was.items === items && was.project === project && was.today === today)
    return was;
  let count = 0;
  const alike = was !== null && was.project === project && was.today === today;
  if (alike && told !== undefined) {
    count = was.count;
    for (const change of told) count += weight(change.now) - weight(change.was);
  } else if (alike && was.items.length === items.length) {
    count = was.count;
    for (let at = 0; at < items.length; at++) {
      const before = was.items[at];
      const now = items[at];
      if (before === now) continue;
      if (before?.id !== now?.id) return overdueCountOf(null, project, items, today);
      count += weight(now) - weight(before);
    }
  } else {
    for (const item of items) count += weight(item);
  }
  return { project, items, today, count };
};

/** A stage's progress: the tasks and sub-tasks under it, how many are done, the share done in whole percent. */
export interface StageProgress {
  readonly total: number;
  readonly done: number;
  readonly share: number;
  /** The estimate of its work, in minutes (D-445). */
  readonly estimateMinutes: number;
}

/**
 * Every container's progress, over all of the project's items: what a stage's heading says whatever the search or the filter
 * leaves of it, so a filtered stage never reads as one with nothing done.
 */
export const stageProgress = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
): ReadonlyMap<string, StageProgress> => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const tally = new Map<string, { total: number; done: number; estimateMinutes: number }>();
  for (const item of items)
    if (!isWork(project, item)) tally.set(item.id, { total: 0, done: 0, estimateMinutes: 0 });
  for (const item of items) {
    if (!isWork(project, item)) continue;
    let at = item.parentId === null ? undefined : byId.get(item.parentId);
    while (at !== undefined && isWork(project, at))
      at = at.parentId === null ? undefined : byId.get(at.parentId);
    const counted = at === undefined ? undefined : tally.get(at.id);
    if (counted === undefined) continue;
    counted.total += 1;
    counted.estimateMinutes += item.estimateMinutes ?? 0;
    if (item.state === 'done') counted.done += 1;
  }
  return new Map(
    [...tally].map(([id, { total, done, estimateMinutes }]) => [
      id,
      { total, done, share: total === 0 ? 0 : Math.round((done / total) * 100), estimateMinutes },
    ]),
  );
};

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

/** The ancestors of an item, top first. */
export const ancestorsOf = (
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly SnapshotItem[] => {
  const chain: SnapshotItem[] = [];
  let parentId = item.parentId;
  while (parentId !== null) {
    const parent = items.find((each) => each.id === parentId);
    if (parent === undefined) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
};

/**
 * The siblings that may take the focus of an item that leaves the project: the next, which takes its place, then the one
 * before. In the order they were made, as the List draws them by default.
 */
export const takingItsPlace = (
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly string[] => {
  const siblings = items
    .filter((each) => each.parentId === item.parentId)
    .toSorted((a, b) => a.number - b.number);
  const at = siblings.findIndex((each) => each.id === item.id);
  return [siblings[at + 1], siblings[at - 1]].flatMap((each) =>
    each === undefined ? [] : [each.id],
  );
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
  return items.filter((candidate) => !branch.has(candidate.id) && mayHold(candidate, height));
};

/** Whether an item may hold a branch this many levels high: an open one, with room under it for every level. */
const mayHold = (candidate: SnapshotItem, height: number): boolean =>
  candidate.state === 'open' && candidate.depth + height <= WORK_ITEM_DEPTH_MAX;

/** Where a new item of a type may go (the New item dialog): as `allowedParents`, for an item with nothing under it yet. */
export const allowedParentsOfNew = (
  type: ProjectDetail['types'][number],
  items: readonly SnapshotItem[],
): SnapshotItem[] => (type.contains ? [] : items.filter((candidate) => mayHold(candidate, 1)));

/** A place an item can be put under, as a picker lists it: how far in it is set (1 at the left), and whether it is a stage. */
export interface Place {
  readonly item: SnapshotItem;
  readonly level: 1 | 2 | 3;
  readonly stage: boolean;
}

/**
 * The places allowed, in the plan's order (G0c, after UX-H4, PM-7, CO-P7): first what is in no stage, then each stage by its
 * number, each followed by the places under it in their numbers' order, so the list reads as the List does and never in the
 * order the ids happened to be made. A place in no stage is set in one step, under the picker's own No stage.
 */
export const placesInPlanOrder = (
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  allowed: readonly SnapshotItem[],
): Place[] => {
  const may = new Set(allowed.map((each) => each.id));
  const children = new Map<string | null, SnapshotItem[]>();
  for (const item of items) {
    const siblings = children.get(item.parentId) ?? [];
    siblings.push(item);
    children.set(item.parentId, siblings);
  }
  const byNumber = (a: SnapshotItem, b: SnapshotItem): number => a.number - b.number;
  const places: Place[] = [];
  const walk = (item: SnapshotItem, level: number, stage: boolean): void => {
    if (may.has(item.id)) places.push({ item, level: Math.min(level, 3) as Place['level'], stage });
    for (const child of (children.get(item.id) ?? []).toSorted(byNumber))
      walk(child, level + 1, false);
  };
  const roots = (children.get(null) ?? []).toSorted(byNumber);
  for (const root of roots.filter((each) => !isContainer(project, each))) walk(root, 2, false);
  for (const root of roots.filter((each) => isContainer(project, each))) walk(root, 1, true);
  return places;
};

/** How many items under `itemId` are open, at every level below it: the server's count, as the snapshot has it. */
const openUnder = (items: readonly SnapshotItem[], itemId: string): number => {
  const branch = branchOf(items, itemId);
  return items.filter((each) => each.id !== itemId && branch.has(each.id) && each.state === 'open')
    .length;
};

/**
 * Why the server refused a change to `item`, in the words of design §6.11 for the refusals a project's rules make, else the
 * failure as any is described: a title, and for a container's close what to do then (the approved design's refusal, a bold
 * line with the count the server sent and a second line under it). A stage and a task are told apart by the item's type,
 * and the height of a branch is read from the snapshot.
 */
export const refusalLines = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  item: SnapshotItem,
  /** The snapshot's links, which a block's refusal names its items from; without them it is said as any refusal is. */
  context?: LinksContext,
): { readonly words: string; readonly more: string | null } => {
  const only = (words: string): { readonly words: string; readonly more: null } => ({
    words,
    more: null,
  });
  if (!isApiError(failure)) return only(describe(failure));
  const blocking =
    context === undefined ? null : blockingLeadWords(t, failure, project, item, context);
  if (blocking !== null) return only(blocking);
  const container = isContainer(project, item);
  // A refusal of an archived project's change says so, before anything else it could have been refused for.
  if (failure.code === PROJECT_ARCHIVED) return only(t('projects.work.refused.archived'));
  if (failure.code === 'STAGE_HAS_OPEN_ITEMS') {
    const count = failure.openItems ?? openUnder(items, item.id);
    if (!container)
      return only(
        t('projects.work.refused.openSubItems', {
          key: itemKeyOf(project.key, item.number),
          count,
        }),
      );
    // "Mark them not needed" only where the project has a second way to be done (a Not needed status).
    const waysDone = project.statuses.filter((status) => status.category === 'done').length;
    return {
      words: t('projects.work.refused.stageOpen', {
        type: project.types.find((type) => type.id === item.typeId)?.name ?? '',
        count,
      }),
      more: t(
        waysDone > 1
          ? 'projects.work.refused.stageOpenMore'
          : 'projects.work.refused.stageOpenFinish',
      ),
    };
  }
  // A finish over an open blocker (D-378): what holds it back, and who may finish it anyway: with no lead (in no project
  // too), an owner or an admin alone. An item with no key is named by its title.
  if (failure.code === 'BLOCKED_BY_OPEN_ITEM')
    return {
      words: t('projects.work.refused.blocked', {
        key: itemKeyOf(project.key, item.number) || item.title,
      }),
      // The one who may finish it anyway is told what to do instead, removing a link only where they may remove each; anyone else, who may.
      more: t(
        failure.blocked?.mayOverride === true
          ? mayUnlinkAll(context?.unlink, project, failure.blocked.blockers)
            ? 'projects.work.refused.panelFix'
            : 'projects.work.refused.panelFinish'
          : project.leadId === null
            ? 'projects.work.refused.blockedMoreNoLead'
            : 'projects.work.refused.blockedMore',
      ),
    };
  if (failure.code === 'CONTAINER_DONE') return only(t('projects.work.refused.parentDone'));
  // A hard work-in-progress limit (D-396): the status by its name, and where its limit is raised.
  const full =
    failure.wipLimit === null
      ? undefined
      : project.statuses.find((status) => status.id === failure.wipLimit?.statusId);
  if (full !== undefined && failure.wipLimit !== null)
    return {
      words: t('projects.work.refused.wipLimit', {
        status: full.name,
        count: failure.wipLimit.limit,
      }),
      more: t('projects.work.refused.wipLimitMore'),
    };
  if (failure.code === 'DEPTH_LIMIT')
    return only(t('projects.work.refused.depth', { height: branchHeight(items, item.id) }));
  if (failure.code === 'FORBIDDEN' && container) return only(t('projects.work.refused.gatekeeper'));
  return only(describe(failure));
};

/** The refusal in one sentence, for a place that says it on one line (the panel, a toast). */
export const refusalWords = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  items: readonly SnapshotItem[],
  item: SnapshotItem,
  context?: LinksContext,
): string => {
  const { words, more } = refusalLines(t, describe, failure, project, items, item, context);
  return more === null ? words : `${words} ${more}`;
};

/**
 * Why a move of `item` to another project was refused. An item that holds nothing is refused a move by a member only when it is
 * open and something open blocks it (D-378: the say stays where it is), so a `403` on one says who may there: its project's
 * lead, an owner or an admin, and with no lead (in no project too) the latter alone; a container's is its gates', and every
 * other refusal is described as any is.
 */
export const moveRefusalWords = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  item: SnapshotItem,
  context?: LinksContext,
): string =>
  (context === undefined ? null : blockingLeadWords(t, failure, project, item, context)) ??
  (isApiError(failure) && failure.code === 'FORBIDDEN' && !isContainer(project, item)
    ? t(
        project.leadId === null
          ? 'projects.work.refused.blockedMoveNoLead'
          : 'projects.work.refused.blockedMove',
      )
    : describe(failure));

/** Why a delete of `item` was refused: a block's say in its own words (G2 design §3.5), else as any refusal is. */
export const deleteRefusalWords = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  item: SnapshotItem | undefined,
  context: LinksContext,
): string =>
  (item === undefined ? null : blockingLeadWords(t, failure, project, item, context)) ??
  describe(failure);

/**
 * Who may remove a blocking link, as the screen can tell (D-378): an owner or an admin, or the one who leads every project
 * the link joins. Another's lead, a project with no lead and an unread one all say no.
 */
export interface UnlinkRights {
  readonly admin: boolean;
  readonly userId: string;
  readonly leadOf: (projectId: string) => string | null | undefined;
}

/** Whether the person may remove a blocking link between `project` and an item in `otherProjectId`: it may be this project's own. */
export const mayUnlink = (
  rights: UnlinkRights | undefined,
  project: Pick<ProjectDetail, 'id' | 'leadId'>,
  otherProjectId: string | null,
): boolean => {
  if (rights === undefined) return false;
  if (rights.admin) return true;
  if (project.leadId !== rights.userId || otherProjectId === null) return false;
  return otherProjectId === project.id || rights.leadOf(otherProjectId) === rights.userId;
};

const mayUnlinkAll = (
  rights: UnlinkRights | undefined,
  project: Pick<ProjectDetail, 'id' | 'leadId'>,
  blockers: readonly { readonly projectId: string | null }[],
): boolean => blockers.every((blocker) => mayUnlink(rights, project, blocker.projectId));

/** What the snapshot holds of a project's links: what a block's refusal names its items and projects from. */
export interface LinksContext {
  readonly items: readonly SnapshotItem[];
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
  /** Who may remove a blocking link; without it, nobody is told they may. */
  readonly unlink?: UnlinkRights;
}

/** Who may remove a blocking link, read from the person's role and the projects' leads. */
export const useUnlinkRights = (): UnlinkRights => {
  const { role } = useWorkspace();
  const { user } = useSession();
  const overview = useProjectOverview().data;
  return useMemo(
    () => ({
      admin: role === 'owner' || role === 'admin',
      userId: user.id,
      leadOf: (projectId) => overview?.rows.find((row) => row.projectId === projectId)?.leadId,
    }),
    [role, user.id, overview],
  );
};

/** The links' context of a project's work, every item counted whatever the filter leaves. */
export const linksOf = (work: {
  readonly items: readonly SnapshotItem[];
  readonly allItems?: readonly SnapshotItem[];
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
}): LinksContext => ({
  items: work.allItems ?? work.items,
  links: work.links,
  linkedItems: work.linkedItems,
});

/**
 * A block's refusal in the words of G2 design §3.5 (`403 BLOCKING_LEAD_REQUIRED`, D-378): a reopen names the done item that
 * waits on it and that item's project; a move says it stays in its project; a delete names every project whose open work it
 * holds back. With no lead (`leadless`), an owner or an admin alone. `null` for any other failure, said as any is.
 */
export const blockingLeadWords = (
  t: Translate,
  failure: unknown,
  project: ProjectDetail,
  item: SnapshotItem,
  context: LinksContext,
): string | null => {
  if (!isApiError(failure) || failure.blockingLead === null) return null;
  const { act, leadless } = failure.blockingLead;
  const key = itemKeyOf(project.key, item.number) || item.title;
  const own = new Map(context.items.map((each) => [each.id, each]));
  const far = new Map(context.linkedItems.map((each) => [each.id, each]));
  /** The items it blocks, each with its name and its project's, in the links' order. */
  const dependants = context.links
    .filter((link) => link.kind === 'blocks' && link.sourceId === item.id)
    .flatMap((link) => {
      const here = own.get(link.targetId);
      if (here !== undefined)
        return [
          {
            state: here.state,
            name: `${itemKeyOf(project.key, here.number)} ${here.title}`.trim(),
            project: project.name,
          },
        ];
      const there = far.get(link.targetId);
      return there === undefined
        ? []
        : [
            {
              state: there.state,
              name: `${there.key ?? ''} ${there.title}`.trim(),
              project: there.projectName,
            },
          ];
    });
  if (act === 'reopen') {
    const dep = dependants.find((each) => each.state === 'done');
    if (dep === undefined) return null;
    return leadless
      ? t('projects.rule.reopenNoLead', { key, dep: dep.name })
      : t('projects.rule.reopen', { key, dep: dep.name, project: dep.project ?? project.name });
  }
  if (act === 'move')
    return t(leadless ? 'projects.rule.moveNoLead' : 'projects.rule.move', {
      key,
      project: project.name,
    });
  if (act === 'delete') {
    const projects = [
      ...new Set(
        dependants
          .filter((each) => each.state === 'open')
          .flatMap((each) => (each.project === null ? [] : [each.project])),
      ),
    ];
    // Nothing it holds back is known here (a link the snapshot does not carry): said as any refusal is.
    if (projects.length === 0) return null;
    const who = leadless
      ? 'projects.rule.deleteWhoNoLead'
      : projects.length > 1
        ? 'projects.rule.deleteWhoMany'
        : 'projects.rule.deleteWhoOne';
    return `${t('projects.rule.delete', { key, projects: projects.join(', ') })} ${t(who)}`;
  }
  return null;
};

/** The code an archived project's every change is refused with, before it is read (`docs/API.md`). */
const PROJECT_ARCHIVED = 'PROJECT_ARCHIVED';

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

const FOLDS_KEY = 'purlay.projects.folds.';

/** The groups a person folded under one grouping of a project, read from this device; none when the store cannot be read. */
const readFolds = (scope: string): ReadonlySet<string> => {
  try {
    const kept = localStorage.getItem(FOLDS_KEY + scope);
    if (kept === null) return new Set();
    const parsed: unknown = JSON.parse(kept);
    return new Set(Array.isArray(parsed) ? parsed.filter((key) => typeof key === 'string') : []);
  } catch {
    return new Set();
  }
};

const writeFolds = (scope: string, keys: ReadonlySet<string>): void => {
  try {
    if (keys.size === 0) localStorage.removeItem(FOLDS_KEY + scope);
    else localStorage.setItem(FOLDS_KEY + scope, JSON.stringify([...keys]));
  } catch {
    // A private window or a full store: the groups still fold, they are only not kept.
  }
};

/**
 * Which groups of the List are folded (D-445), kept per person, project and grouping on this device, never in the view: a new
 * group starts open, so the folded ones are what is kept. A grouping read for the first time here has none folded.
 */
export const useFolds = (
  personId: string,
  projectId: string,
  grouping: string,
): {
  readonly folded: ReadonlySet<string>;
  readonly fold: (keys: readonly string[], folded: boolean) => void;
} => {
  const scope = `${personId}.${projectId}.${grouping}`;
  // Read once a scope: another grouping or project is drawn with its own folds at once, never the last one's.
  const kept = useMemo(() => readFolds(scope), [scope]);
  const [held, setHeld] = useState<{
    readonly scope: string;
    readonly folded: ReadonlySet<string>;
  } | null>(null);
  const folded = held?.scope === scope ? held.folded : kept;
  // The folds as last drawn, for a fold asked for before the next render (Fold every group, then a key).
  const latest = useRef(folded);
  latest.current = folded;
  const fold = useCallback(
    (keys: readonly string[], shut: boolean) => {
      const base = latest.current;
      if (keys.every((key) => base.has(key) === shut)) return;
      const next = new Set(base);
      for (const key of keys) {
        if (shut) next.add(key);
        else next.delete(key);
      }
      latest.current = next;
      writeFolds(scope, next);
      setHeld({ scope, folded: next });
    },
    [scope],
  );
  return useMemo(() => ({ folded, fold }), [folded, fold]);
};

/** What the List and the Board are asked to show: everything, or the items assigned to the viewer, or those past their date. */
export type Only = 'mine' | 'overdue';

/**
 * Text as a search reads it (the List's and My work's): folded as Turkish lowers case, then ı as i and every mark taken off
 * (ç, ş, ğ, ö, ü), so a key (IZM-14) and a name (İzmir, Açılış) are found however they are typed, ACILIS as açılış.
 */
export const searchFold = (text: string): string =>
  text
    .toLocaleLowerCase('tr')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '');

/**
 * The items a search and a filter leave (approved design's toolbar), in their order: those whose title or key has the words,
 * folded as Turkish folds them and without marks, and that pass the filter, with every container above them so the tree still reads.
 */
export const itemsShown = (
  items: readonly SnapshotItem[],
  asked: {
    readonly query: string;
    readonly only: Only | null;
    /** More filters, and the finished hidden (design §6.34); absent or empty, nothing is narrowed by it. */
    readonly filter?: ItemFilter;
    readonly me: string;
    readonly today: string;
    readonly keyOf: (item: SnapshotItem) => string;
    /** Whether an item is work (`isWork`): a container is never what a filter finds, only kept above what it found. */
    readonly isWork: (item: SnapshotItem) => boolean;
    /** The blocked items (`blocking.ts`), which Blocked only keeps (`filter.blocked`). */
    readonly blocked?: { readonly has: (id: string) => boolean };
    /** The project's labels in its order, which the items' `labelRefs` count into: what a labels clause is read against. */
    readonly labels?: readonly Pick<ProjectLabel, 'id'>[];
    /** The project's own fields in its order, which the items' `values` are keyed into: what a field's clause is read against. */
    readonly fields?: readonly ProjectField[];
  },
): readonly SnapshotItem[] => {
  const words = searchFold(asked.query.trim());
  const filter = asked.filter ?? {};
  const filtering = asked.only !== null || filterClauses(filter) > 0;
  if (words === '' && !filtering) return items;
  // The asked labels' places, read once for the pass: a row says its labels by place (D-439).
  const labelPlaces =
    filter.labels === undefined || filter.labels.length === 0
      ? null
      : labelPlacesOf(filter.labels, asked.labels ?? []);
  // The clauses on the fields, each field and its options read once for the pass (D-457, F6).
  const fieldsPass = fieldsMatcher(filter.fields ?? [], asked.fields ?? [], asked.today);
  const passes = (item: SnapshotItem): boolean => {
    if (filtering && !asked.isWork(item)) return false;
    if (!matchesFilter(item, filter)) return false;
    if (filter.blocked === true && asked.blocked?.has(item.id) !== true) return false;
    if (labelPlaces !== null && !wearsAnyOf(item, labelPlaces)) return false;
    if (fieldsPass !== null && !fieldsPass(item)) return false;
    if (asked.only === 'mine' && item.assigneeId !== asked.me) return false;
    if (asked.only === 'overdue' && !isOverdue(item, asked.today)) return false;
    if (words === '') return true;
    return searchFold(`${item.title} ${asked.keyOf(item)}`).includes(words);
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
