/**
 * The items of every project in one list (D-550, #2386), filtered, ordered and paged on the plain list's own statement (`list.ts`), so
 * what no list shows is not shown here either: an item in the trash, one of another workspace, and one of an archived project
 * unless the filter names it. A container is left out, as a filter never finds one in a project's List.
 *
 * Every project is seen by whoever reaches the module in its workspace, a guest let into it too, so the membership the route reads
 * first is the whole of who may ask.
 */
import { expressionBuilder } from '@purlay/db';
import {
  WorkspaceFilter,
  dayInZone,
  zoneOfDays,
  type AllItemsQuery,
  type WorkItemPage,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { projectsNamed, testsOfFilter, testsOfOnly } from './all-items-filter';
import { invalid } from './item-row';
import { workItemPage } from './list';
import { definitionFault } from './saved-view-rules';
import type { ProjectsDb, ProjectsSchema } from './schema';

const items = expressionBuilder<ProjectsSchema, 'work_items'>();

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw invalid('filter', 'Not a filter: it is no JSON.');
  }
};

/** The filter a request carries, held to what a view may keep: refused here, a view that holds it could not be saved either. */
const filterOf = (text: string | undefined): WorkspaceFilter => {
  if (text === undefined) return {};
  const filter = parsed(text);
  if (!Value.Check(WorkspaceFilter, filter))
    throw invalid('filter', 'Not a filter of what every project shares.');
  const fault = definitionFault({ v: 1, filter });
  if (fault !== null) throw invalid('filter', fault);
  return filter;
};

/** Which cursor of the plain list goes on in the order asked; one of the other order is refused, for it names no place in this one. */
const pageAfter = (
  sort: AllItemsQuery['sort'],
  after: string | undefined,
): { readonly order?: 'due'; readonly after?: string; readonly before?: string } => {
  const inDueOrder = sort !== 'created';
  if (after !== undefined && after.includes('.') !== inDueOrder)
    throw invalid('after', 'Not a cursor this order gave.');
  if (inDueOrder) return { order: 'due', ...(after === undefined ? {} : { after }) };
  return after === undefined ? {} : { before: after };
};

/** `GET all-items`: a page of the workspace's work, read on the workspace's day. */
export const allItemsPage = async (
  database: ProjectsDb,
  clock: Clock,
  context: WorkspaceContext,
  { filter: text, only, sort, after, limit }: AllItemsQuery,
): Promise<WorkItemPage> => {
  const filter = filterOf(text);
  const page = { ...pageAfter(sort, after), ...(limit === undefined ? {} : { limit }) };
  return await atomicallyOn(database)(async (transaction) => {
    const { time_zone: zone } = await transaction
      .selectFrom('workspaces')
      .select('time_zone')
      .where('id', '=', context.workspaceId)
      .executeTakeFirstOrThrow();
    const today = dayInZone(zoneOfDays(zone), clock.now());
    return await workItemPage(transaction, context, page, {
      onlyWork: true,
      also: items.and([
        ...testsOfOnly(only, context.userId, today),
        ...testsOfFilter(filter, today),
      ]),
      archivedToo: projectsNamed(filter),
    });
  });
};
