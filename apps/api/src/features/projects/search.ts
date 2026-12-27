/**
 * Projects' two sources of the workspace-wide find (D-285, D-364): `projects`, a workspace's projects whose name holds the words,
 * and `work_items`, its work items whose title or body does, each ignoring case, newest first. Two sources and not one, so a
 * project is never pushed out of the answer by newer items that mention its name, and each says on its own whether it had more.
 * Any member may read any item and any project (D-254), so the workspace is the only narrowing, and it is in each query. An
 * archived project is found too: archiving takes it out of the overview and the sidebar's list, not out of reach (the sidebar
 * keeps it in its archive), and the find is where a person goes for what they no longer see. An item in a project says which
 * (`within`), so a stage is never read as a project.
 *
 * The title, the body and the name are three queries, each on its own trigram index (`projects/0015_projects_search_bare.sql`)
 * and not one `OR`, which no index serves (chat's search learned that, #1019); the items' two are merged under one order, the
 * time in their ids, and cut to the limit. Each compares `purlay_fold_bare` of the column with the folded words: I, ı, İ and i
 * are one letter (#700), as in chat, and the marks are folded away as a project's own search folds them, so "igdir" finds
 * "Iğdır" and "sube" finds "şube" (G0a B4). Words that are an item's key (`IZM-14`, design §6.26) find
 * that item too, by the unique number of its project, first among the items.
 */
import { itemKeyOf, parseItemKey, type FindHit } from '@purlay/types';
import { literalPattern } from '../../platform/like-pattern';
import { oneLine } from '../../platform/one-line';
import type { SearchSource } from '../../platform/ports/search-source';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

const LINE_MAX = 200;

type Column = 'work_items.title' | 'work_items.body';

/** What an item's hit says: the item, and its project's name and key. */
const HIT_COLUMNS = [
  'work_items.id',
  'work_items.title',
  'work_items.body',
  'work_items.created_at',
  'work_items.number',
  'projects.name as project_name',
  'projects.key as project_key',
] as const;

const matchingItems = async (
  database: ProjectsDb,
  workspaceId: string,
  column: Column,
  pattern: string,
  limit: number,
): Promise<readonly ItemMatch[]> =>
  await database
    .selectFrom(liveItems())
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .select(HIT_COLUMNS)
    .where('work_items.workspace_id', '=', workspaceId)
    .where((eb) =>
      eb(
        eb.fn<string>('purlay_fold_bare', [column]),
        'like',
        eb.fn<string>('purlay_fold_bare', [eb.val(pattern)]),
      ),
    )
    .orderBy('work_items.id', 'desc')
    .limit(limit)
    .execute();

/**
 * The one item the words name by its key, or none: the project by the workspace's unique key, then the item by the project's
 * unique number (`projects/0011`), so the item is this workspace's through its project.
 */
const itemByKey = async (
  database: ProjectsDb,
  workspaceId: string,
  words: string,
): Promise<readonly ItemMatch[]> => {
  const key = parseItemKey(words);
  if (key === null) return [];
  return await database
    .selectFrom(liveItems())
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .select(HIT_COLUMNS)
    .where('work_items.project_id', '=', (where) =>
      where
        .selectFrom('projects as named')
        .select('named.id')
        .where('named.workspace_id', '=', workspaceId)
        .where('named.key', '=', key.projectKey),
    )
    .where('work_items.number', '=', key.number)
    .execute();
};

interface ItemMatch {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly created_at: Date;
  readonly number: number | null;
  readonly project_name: string | null;
  readonly project_key: string | null;
}

const itemHit = (row: ItemMatch): FindHit => ({
  id: row.id,
  title: oneLine(row.title, LINE_MAX),
  excerpt: row.body === '' ? null : oneLine(row.body, LINE_MAX),
  at: row.created_at.toISOString(),
  target: { type: 'work_item', itemId: row.id },
  ...(row.project_name === null ? {} : { within: oneLine(row.project_name, LINE_MAX) }),
  ...(row.project_key === null || row.number === null
    ? {}
    : { key: itemKeyOf(row.project_key, row.number) }),
});

const matchingProjects = async (
  database: ProjectsDb,
  workspaceId: string,
  pattern: string,
  limit: number,
): Promise<readonly FindHit[]> => {
  const rows = await database
    .selectFrom('projects')
    .select(['id', 'name', 'description', 'created_at'])
    .where('workspace_id', '=', workspaceId)
    .where((eb) =>
      eb(
        eb.fn<string>('purlay_fold_bare', ['name']),
        'like',
        eb.fn<string>('purlay_fold_bare', [eb.val(pattern)]),
      ),
    )
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    title: oneLine(row.name, LINE_MAX),
    excerpt: row.description === '' ? null : oneLine(row.description, LINE_MAX),
    at: row.created_at.toISOString(),
    target: { type: 'project', projectId: row.id },
  }));
};

export const projectsSearchSource: SearchSource = {
  id: 'projects',
  search: async ({ database, context, query, limit }) =>
    await matchingProjects(database, context.workspaceId, literalPattern(query), limit),
};

export const workItemsSearchSource: SearchSource = {
  id: 'work_items',
  search: async ({ database, context, query, limit }) => {
    const pattern = literalPattern(query);
    const [byKey, byTitle, byBody] = await Promise.all([
      itemByKey(database, context.workspaceId, query),
      matchingItems(database, context.workspaceId, 'work_items.title', pattern, limit),
      matchingItems(database, context.workspaceId, 'work_items.body', pattern, limit),
    ]);
    const found = new Map([...byTitle, ...byBody].map((row) => [row.id, itemHit(row)]));
    const named = byKey.map(itemHit);
    for (const hit of named) found.delete(hit.id);
    const newestFirst = [...found.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
    return [...named, ...newestFirst].slice(0, limit);
  },
};
