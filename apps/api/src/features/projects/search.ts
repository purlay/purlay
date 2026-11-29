/**
 * Projects' source of the workspace-wide find (D-285, D-364): a workspace's work items whose title or body hold the words, and its
 * projects whose name does, ignoring case, newest first. Any member may read any item and any project (D-254), so the workspace
 * is the only narrowing, and it is in each query. An archived project is found too: archiving takes it out of the overview and
 * the sidebar's list, not out of reach (the sidebar keeps it in its archive), and the find is where a person goes for what they
 * no longer see.
 *
 * The title, the body and the name are three queries, each on its own trigram index (`projects/0002_projects_search.sql`,
 * `0004_projects_indexes.sql`) and not one `OR`, which no index serves (chat's search learned that, #1019); their answers are
 * merged under one order, the time in their ids, and cut to the limit. Each compares `purlay_fold` of the column with the
 * folded words, as chat does, so I, ı, İ and i are one letter (#700).
 */
import type { FindHit } from '@purlay/types';
import { literalPattern } from '../../platform/like-pattern';
import { oneLine } from '../../platform/one-line';
import type { SearchSource } from '../../platform/ports/search-source';
import type { ProjectsDb } from './schema';

const LINE_MAX = 200;

const SEARCH_COLUMNS = ['id', 'title', 'body', 'created_at'] as const;

type Column = 'title' | 'body';

const matchingItems = async (
  database: ProjectsDb,
  workspaceId: string,
  column: Column,
  pattern: string,
  limit: number,
): Promise<readonly ItemMatch[]> =>
  await database
    .selectFrom('work_items')
    .select(SEARCH_COLUMNS)
    .where('workspace_id', '=', workspaceId)
    .where((eb) =>
      eb(
        eb.fn<string>('purlay_fold', [column]),
        'like',
        eb.fn<string>('purlay_fold', [eb.val(pattern)]),
      ),
    )
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();

interface ItemMatch {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly created_at: Date;
}

const itemHit = (row: ItemMatch): FindHit => ({
  id: row.id,
  title: oneLine(row.title, LINE_MAX),
  excerpt: row.body === '' ? null : oneLine(row.body, LINE_MAX),
  at: row.created_at.toISOString(),
  target: { type: 'work_item', itemId: row.id },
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
        eb.fn<string>('purlay_fold', ['name']),
        'like',
        eb.fn<string>('purlay_fold', [eb.val(pattern)]),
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
  search: async ({ database, context, query, limit }) => {
    const pattern = literalPattern(query);
    const [byTitle, byBody, projects] = await Promise.all([
      matchingItems(database, context.workspaceId, 'title', pattern, limit),
      matchingItems(database, context.workspaceId, 'body', pattern, limit),
      matchingProjects(database, context.workspaceId, pattern, limit),
    ]);
    const items = new Map([...byTitle, ...byBody].map((row) => [row.id, itemHit(row)]));
    return [...items.values(), ...projects].sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, limit);
  },
};
