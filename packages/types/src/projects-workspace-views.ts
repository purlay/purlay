/**
 * A workspace's own saved views (D-547, #2386): a view over the items of every project, drawn by the Overview's "Items". The shape
 * is a project's view's (`projects-views.ts`), made of the same clauses and held to the same rules
 * (`savedViewDefinitionFault`, the same size and names); what differs is said here.
 *
 * - **Only what means the same in every project.** Statuses, types, labels and a project's own fields are one project's, so their
 *   clauses, and a column of a field, are refused by the shape rather than kept and passed over. `projects` is new: which
 *   projects' items, `null` those in none.
 * - **A paged list.** The server reads it a page at a time, so it is ordered by the due day or the newest made, and has no groups,
 *   no Board columns and no sums, which would need every item.
 * - **Personal or shared**, as a project's view; shared is with the workspace.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp, Uuid } from './models';
import {
  FILTER_CLAUSES,
  IdOrNone,
  SAVED_VIEW_SETS_MAX,
  SAVED_VIEW_SETS_MIN,
  SavedViewName,
  SavedViewVisibility,
  VIEW_BASICS,
} from './projects-views';
import { columnClauses } from './projects-view-columns';

/** The most views of one part: those shared with the workspace, or one person's own. `409 SAVED_VIEWS_LIMIT` past it. */
export const WORKSPACE_VIEWS_PER_PART_MAX = 50;
/** The most projects one clause names; as many fit the bytes a definition is held to. */
export const WORKSPACE_VIEW_PROJECTS_MAX = 100;

/** The clauses of a project's filter that mean the same in every project, and the projects themselves. */
const COMMON_CLAUSES = {
  /** The projects whose items are kept; `null` is an item in no project. */
  projects: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(IdOrNone, {
      minItems: 1,
      maxItems: WORKSPACE_VIEW_PROJECTS_MAX,
      uniqueItems: true,
    }),
  ),
  assignees: FILTER_CLAUSES.assignees,
  makers: FILTER_CLAUSES.makers,
  priorities: FILTER_CLAUSES.priorities,
  due: FILTER_CLAUSES.due,
  start: FILTER_CLAUSES.start,
  estimate: FILTER_CLAUSES.estimate,
};

/** The filter a workspace's view keeps: its own clauses, every one at once, and one of its "or" sets where it has them (D-542). */
export const WorkspaceFilter = /* @__PURE__ */ FromClient({
  ...COMMON_CLAUSES,
  hideFinished: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  any: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(/* @__PURE__ */ FromClient(COMMON_CLAUSES, { minProperties: 1 }), {
      minItems: SAVED_VIEW_SETS_MIN,
      maxItems: SAVED_VIEW_SETS_MAX,
      description:
        'No clause of a set is an empty list; one that is, is 400 VALIDATION_FAILED on definition.',
    }),
  ),
});
export type WorkspaceFilter = Static<typeof WorkspaceFilter>;

/** A column by its built-in key: no project's own field stands in a list over all of them. */
const ColumnKey = /* @__PURE__ */ Type.String({ pattern: '^[a-z][A-Za-z]{0,31}$' });

/** What a workspace's view is ordered by: the due day, the undated last (also where it says nothing), or the newest made first. */
export const WORKSPACE_VIEW_SORTS = ['due', 'created'] as const;

/** What a workspace's view holds besides its name, version 1. What its shape cannot say is `savedViewDefinitionFault`'s. */
export const WorkspaceViewDefinition = /* @__PURE__ */ FromClient({
  ...VIEW_BASICS,
  filter: /* @__PURE__ */ Type.Optional(WorkspaceFilter),
  sort: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(
      WORKSPACE_VIEW_SORTS.map((sort) => /* @__PURE__ */ Type.Literal(sort)),
    ),
  ),
  .../* @__PURE__ */ columnClauses(ColumnKey),
});
export type WorkspaceViewDefinition = Static<typeof WorkspaceViewDefinition>;

/** The one view type a workspace's view is drawn as. The table stores any of a project's, so another needs no migration. */
export const WorkspaceViewKind = /* @__PURE__ */ Type.Literal('list');

/** A workspace's saved view as the API answers it: a project's (`SavedView`), of no one project. */
export const WorkspaceView = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  kind: WorkspaceViewKind,
  visibility: SavedViewVisibility,
  definition: WorkspaceViewDefinition,
  createdBy: IdOrNone,
  /** Its place in its part: the shared views', or the caller's own. */
  position: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type WorkspaceView = Static<typeof WorkspaceView>;

/** `GET /api/workspaces/:workspaceId/item-views` — the shared views in their order, then the caller's own in theirs. */
export const WorkspaceViews = /* @__PURE__ */ Type.Object({
  views: /* @__PURE__ */ Type.Array(WorkspaceView),
});
export type WorkspaceViews = Static<typeof WorkspaceViews>;

/** `POST …/item-views` — a new view, last in its part; the same `id` again answers the view it made (`200`). */
export const CreateWorkspaceViewRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: SavedViewName,
  kind: WorkspaceViewKind,
  visibility: SavedViewVisibility,
  definition: WorkspaceViewDefinition,
});
export type CreateWorkspaceViewRequest = Static<typeof CreateWorkspaceViewRequest>;

/**
 * `PATCH …/item-views/:workspaceViewId` — a rename, or the view saved again; at least one of `name` and `definition`.
 * `expectedUpdatedAt` is the `updatedAt` the change was made against: another change since is `409 SAVED_VIEW_CHANGED`.
 */
export const UpdateWorkspaceViewRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(SavedViewName),
    definition: /* @__PURE__ */ Type.Optional(WorkspaceViewDefinition),
    expectedUpdatedAt: /* @__PURE__ */ Type.Optional(Timestamp),
  },
  { minProperties: 1 },
);
export type UpdateWorkspaceViewRequest = Static<typeof UpdateWorkspaceViewRequest>;
