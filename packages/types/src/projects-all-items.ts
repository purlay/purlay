/**
 * The items of every project a person sees, in one paged list (D-550, #2386): what a workspace's own saved view
 * (`projects-workspace-views.ts`) is drawn from. The server filters, orders and pages it; the filter is read by the one rule the
 * browser reads a project's by (`filterMatcher`).
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Uuid } from './models';
import { WorkItemQuery } from './projects';
import { SAVED_VIEW_DEFINITION_MAX_BYTES } from './projects-views';
import { WORKSPACE_VIEW_SORTS, WorkspaceViewDefinition } from './projects-workspace-views';

/** The longest filter a request carries: as long as the longest a view keeps. */
export const ALL_ITEMS_FILTER_MAX = SAVED_VIEW_DEFINITION_MAX_BYTES;

/**
 * `GET /api/workspaces/:workspaceId/all-items` — work alone, outside the trash and archived projects. `filter` is a `WorkspaceFilter`
 * as JSON text; `only` the caller's own or the overdue; `sort` the due day, the undated last (the default), or the newest made
 * first. `after` is the last page's `nextCursor`, of the same order. The answer is a `WorkItemPage`.
 */
export const AllItemsQuery = /* @__PURE__ */ FromClient({
  filter: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ maxLength: ALL_ITEMS_FILTER_MAX }),
  ),
  only: WorkspaceViewDefinition.properties.only,
  sort: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(
      WORKSPACE_VIEW_SORTS.map((sort) => /* @__PURE__ */ Type.Literal(sort)),
    ),
  ),
  after: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, WorkItemQuery.properties.after]),
  ),
  limit: WorkItemQuery.properties.limit,
});
export type AllItemsQuery = Static<typeof AllItemsQuery>;
