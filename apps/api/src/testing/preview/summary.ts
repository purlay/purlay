/**
 * What the harness prints once the preview is served: where to sign in, what each workspace shows, and the counts of what was
 * seeded. The items are counted as the viewer's screen reads them, through the list route, after the departures settled; the
 * members by the table, since the roles are what the summary is about.
 */
import {
  PAGE_LIMIT,
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_TITLE_MAX,
  type WorkItemPage,
} from '@purlay/types';
import type { PreviewContext } from './context';
import { DEPARTING, ERASED, VIEWER } from './people';
import { WORKSPACE_PLANS } from './workspaces';

const NO_PROJECT = 'projects/none';
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const TURKISH_I = /[İı]/u;

const everyItem = async (
  context: PreviewContext,
  workspaceId: string,
): Promise<WorkItemPage['data']> => {
  const items: WorkItemPage['data'][number][] = [];
  let before: string | null = null;
  do {
    const query = `project=none&limit=${String(PAGE_LIMIT.max)}${before === null ? '' : `&before=${before}`}`;
    const page = (await context.expectOk(
      VIEWER,
      'GET',
      `/api/workspaces/${workspaceId}/work-items?${query}`,
    )) as WorkItemPage;
    items.push(...page.data);
    before = page.nextCursor;
  } while (before !== null);
  return items;
};

const membersByRole = async (context: PreviewContext, workspaceId: string): Promise<string> => {
  const rows = await context.database
    .selectFrom('workspace_members')
    .select(['role', 'access_kind'])
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', workspaceId)
    .groupBy(['role', 'access_kind'])
    .orderBy('role')
    .execute();
  return rows
    .map((row) => `${row.access_kind === 'guest' ? 'guest' : row.role} ${row.count}`)
    .join(', ');
};

const count = <T>(items: readonly T[], test: (item: T) => boolean): string =>
  String(items.filter(test).length);

export const summarize = async (context: PreviewContext, origin: string): Promise<string[]> => {
  const rich = context.workspaces.get(WORKSPACE_PLANS.onizleme.slug);
  if (rich === undefined) throw new Error('Önizleme Atölyesi was not made');
  const items = await everyItem(context, rich.id);
  const departed = context.people.get(DEPARTING)?.userId;
  const erased = context.people.get(ERASED)?.userId;

  const lines = [
    `  Open the preview: ${origin}/__demo/login?as=${VIEWER}`,
    `  then go to ${origin}/w/${rich.slug}/${NO_PROJECT}`,
    '',
    '  Workspaces:',
  ];
  for (const workspace of context.workspaces.values()) {
    lines.push(`    /w/${workspace.slug}/${NO_PROJECT}  ${workspace.name}: ${workspace.shows}`);
  }
  lines.push(
    '',
    `  Önizleme Atölyesi, members: ${await membersByRole(context, rich.id)}`,
    `  Its items (${String(items.length)}): open ${count(items, (item) => item.state === 'open')}, done ${count(items, (item) => item.state === 'done')}; assigned ${count(items, (item) => item.assigneeId !== null)}, unassigned ${count(items, (item) => item.assigneeId === null)}`,
    `    assigned to the member who left: open ${count(items, (item) => item.assigneeId === departed && item.state === 'open')}, done ${count(items, (item) => item.assigneeId === departed && item.state === 'done')}`,
    `    made by the erased account ${count(items, (item) => item.createdBy === erased)}, still assigned to it ${count(items, (item) => item.assigneeId === erased)}`,
    `    titles of ${String(WORK_ITEM_TITLE_MAX)} characters ${count(items, (item) => item.title.length === WORK_ITEM_TITLE_MAX)}, with emoji ${count(items, (item) => PICTOGRAPH.test(item.title))}, with İ or ı ${count(items, (item) => TURKISH_I.test(item.title))}`,
    `    bodies of ${String(WORK_ITEM_BODY_MAX)} characters ${count(items, (item) => item.body.length === WORK_ITEM_BODY_MAX)}, empty ${count(items, (item) => item.body === '')}, with a code fence ${count(items, (item) => item.body.includes('```'))}`,
    '',
    '  Refused, none stored:',
    ...context.refusals.map(
      (refusal) => `    ${String(refusal.status)} ${refusal.code ?? '(no code)'}  ${refusal.what}`,
    ),
    '',
    ...context.notes.map((note) => `  ${note}`),
  );
  return lines;
};
