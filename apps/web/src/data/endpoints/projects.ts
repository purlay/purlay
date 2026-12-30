// The projects module’s client (D-364): its work items, every issue among them, its projects and their overview.
import {
  ChangedWorkItem,
  DashboardItemPage,
  ProjectDashboard,
  ProjectEventPageReceived,
  ProjectDetail,
  ProjectField,
  ProjectFieldOption,
  ProjectLabel,
  ProjectOverview,
  ProjectPage,
  ProjectViewsReceived,
  SavedViewReceived,
  WorkItem,
  WorkItemComment,
  WorkItemCommentPage,
  WorkItemFollow,
  WorkItemLink,
  WorkItemLinks,
  WorkItemPage,
  MyWorkPage,
  PlacedMyWork,
  PlacedMyWorkBulk,
  type CreateFieldOptionRequest,
  type CreateProjectFieldRequest,
  type CreateProjectLabelRequest,
  type ReorderFieldOptionsRequest,
  type UpdateFieldOptionRequest,
  type UpdateProjectFieldRequest,
  type CreateProjectRequest,
  type MyWorkQuery,
  type PlaceMyWorkBulkRequest,
  type PlaceMyWorkRequest,
  type CreateSavedViewRequest,
  type CreateWorkItemLinkRequest,
  type CreateWorkItemRequest,
  type DashboardItemsQuery,
  type DuplicateSavedViewRequest,
  type ProjectQuery,
  type PutProjectStatusesRequest,
  type PutProjectTypesRequest,
  type PutViewDefaultRequest,
  type ReorderSavedViewsRequest,
  type UpdateProjectRequest,
  type UpdateSavedViewRequest,
  type UpdateWorkItemRequest,
  type WorkItemQuery,
} from '@purlay/types';
import { Type } from '@sinclair/typebox';
import type { Http, Made } from '../http';
import { createItemRemindersApi, type ItemRemindersApi } from './projects-item-reminders';
import { ItemRead, createItemRepeatsApi, type ItemRepeatsApi } from './projects-item-repeats';
import { createItemTemplatesApi, type ItemTemplatesApi } from './projects-item-templates';
import { createManyItemsApi, type ManyItemsApi } from './projects-many';
import { createSnapshotApi, type SnapshotApi } from './projects-snapshot';
import { createTrashApi, type TrashApi } from './projects-trash';
import { at, options } from './request';

export interface ProjectsApi
  extends TrashApi, ManyItemsApi, SnapshotApi, ItemTemplatesApi, ItemRepeatsApi, ItemRemindersApi {
  /** The workspace’s work items, newest first, a page of `query.limit` from `query.before`. */
  readonly workItems: (
    workspaceId: string,
    query?: Pick<
      WorkItemQuery,
      'project' | 'state' | 'before' | 'after' | 'limit' | 'key' | 'blocked' | 'order'
    >,
    signal?: AbortSignal,
  ) => Promise<WorkItemPage>;
  /** One item of the workspace, by its id, with the repeat it belongs to (`repeatOn`). */
  readonly workItem: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<ItemRead>;
  readonly createWorkItem: (workspaceId: string, input: CreateWorkItemRequest) => Promise<WorkItem>;
  readonly updateWorkItem: (
    workspaceId: string,
    itemId: string,
    input: UpdateWorkItemRequest,
  ) => Promise<ChangedWorkItem>;
  /**
   * The caller's own work in due order, a page after `query.after`, with each item's placement or `null` (D-386); with
   * `completed_from`, only the work done since that instant (Done lately, D-413).
   */
  readonly myWork: (
    workspaceId: string,
    query: Pick<MyWorkQuery, 'state' | 'completed_from' | 'after' | 'limit'>,
    signal?: AbortSignal,
  ) => Promise<MyWorkPage>;
  /** Places one of the caller's items in a section: last, or beside the neighbour named. */
  readonly placeMyWorkItem: (
    workspaceId: string,
    itemId: string,
    input: PlaceMyWorkRequest,
  ) => Promise<PlacedMyWork>;
  /**
   * Places or unplaces several of the caller's items at once, in the order given, each last of its section (`null`: To plan);
   * all or nothing, at most `MY_WORK_PLACEMENTS_PER_REQUEST_MAX`.
   */
  readonly placeMyWorkItems: (
    workspaceId: string,
    input: PlaceMyWorkBulkRequest,
  ) => Promise<PlacedMyWorkBulk>;
  /** Takes the item back to To plan: unplaced, whether it was placed or not. */
  readonly unplaceMyWorkItem: (workspaceId: string, itemId: string) => Promise<void>;
  /**
   * Every project in use with its health against `today`, the viewer's own day, and the sidebar's two counts; with `cause`, each
   * row's cause too (design §6.15's second depth, the Overview's). Kept by the browser and asked for with its `ETag`.
   */
  readonly projectOverview: (
    workspaceId: string,
    today: string,
    signal?: AbortSignal,
    detail?: 'cause',
  ) => Promise<ProjectOverview>;
  /**
   * The Overview's dashboard against the viewer's day and zone (G0b): kept by the browser and asked for with its `ETag`, so an
   * unchanged workspace answers `304` and the kept answer is used.
   */
  readonly projectDashboard: (
    workspaceId: string,
    today: string,
    zone: string,
    signal?: AbortSignal,
  ) => Promise<ProjectDashboard>;
  /**
   * The week's recorded changes against the viewer's day and zone (D-375): the first page, newest first, kept by the browser and
   * asked for with its `ETag`.
   */
  readonly projectEvents: (
    workspaceId: string,
    today: string,
    zone: string,
    /** The page after this line, newest first; the first page without it. */
    before: string | undefined,
    signal?: AbortSignal,
  ) => Promise<ProjectEventPageReceived>;
  /** The open tasks a number on the dashboard counts, a page at a time. */
  readonly projectDashboardItems: (
    workspaceId: string,
    query: DashboardItemsQuery,
    signal?: AbortSignal,
  ) => Promise<DashboardItemPage>;
  /**
   * A project's saved views and the defaults (D-377): the project's shared views in its lead's order, then the caller's own, each
   * read on its own by the client (`ProjectViewsReceived`). Asked for beside the snapshot, never inside it, so a failure leaves
   * the standard views working.
   */
  readonly projectViews: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ProjectViewsReceived>;
  /**
   * A new label of the project, last in its order (D-439); the same id again answers the label it made, so a make sent twice
   * makes one.
   */
  readonly createLabel: (
    workspaceId: string,
    projectId: string,
    input: CreateProjectLabelRequest,
  ) => Promise<ProjectLabel>;
  /**
   * A new field of the project, last in its order (D-457), by its lead, an owner or an admin; the same id again answers the
   * field it made, so a make sent twice makes one, and says which it was.
   */
  readonly createField: (
    workspaceId: string,
    projectId: string,
    input: CreateProjectFieldRequest,
  ) => Promise<Made<ProjectField>>;
  /** A field's new name, a number field's new look, or both; its kind never changes. */
  readonly updateField: (
    workspaceId: string,
    projectId: string,
    fieldId: string,
    input: UpdateProjectFieldRequest,
  ) => Promise<ProjectField>;
  /** A field and, with it, every item's value in it. */
  readonly deleteField: (workspaceId: string, projectId: string, fieldId: string) => Promise<void>;
  /** A new option, last in its field's order; the same id again answers the option it made. */
  readonly createFieldOption: (
    workspaceId: string,
    projectId: string,
    fieldId: string,
    input: CreateFieldOptionRequest,
  ) => Promise<ProjectFieldOption>;
  readonly updateFieldOption: (
    workspaceId: string,
    projectId: string,
    fieldId: string,
    optionId: string,
    input: UpdateFieldOptionRequest,
  ) => Promise<ProjectFieldOption>;
  /** An option and, with it, every item's tick of it. */
  readonly deleteFieldOption: (
    workspaceId: string,
    projectId: string,
    fieldId: string,
    optionId: string,
  ) => Promise<void>;
  /** The field's options in a new order: every option, each once. The field as it now stands. */
  readonly reorderFieldOptions: (
    workspaceId: string,
    projectId: string,
    fieldId: string,
    input: ReorderFieldOptionsRequest,
  ) => Promise<ProjectField>;
  /** A new view, last in its part; the same id again answers the view it made (an undone delete makes it again). */
  readonly createSavedView: (
    workspaceId: string,
    projectId: string,
    input: CreateSavedViewRequest,
  ) => Promise<SavedViewReceived>;
  /** A rename, or the view saved again over the `updatedAt` it was read at. */
  readonly updateSavedView: (
    workspaceId: string,
    projectId: string,
    viewId: string,
    input: UpdateSavedViewRequest,
  ) => Promise<SavedViewReceived>;
  readonly deleteSavedView: (
    workspaceId: string,
    projectId: string,
    viewId: string,
    /** `keepalive`: sent as the page goes, to outlive it (an Undo's wait cut short). */
    sent?: { readonly keepalive?: boolean },
  ) => Promise<void>;
  /** A personal copy of a view the caller sees, under the name the client gives it in the person's language. */
  readonly duplicateSavedView: (
    workspaceId: string,
    projectId: string,
    viewId: string,
    input: DuplicateSavedViewRequest,
  ) => Promise<SavedViewReceived>;
  /** Shares a personal view with the project (`true`), or makes a shared one its maker's again (`false`). */
  readonly shareSavedView: (
    workspaceId: string,
    projectId: string,
    viewId: string,
    shared: boolean,
  ) => Promise<ProjectViewsReceived>;
  /** Every view of one part, in its new order. */
  readonly reorderSavedViews: (
    workspaceId: string,
    projectId: string,
    input: ReorderSavedViewsRequest,
  ) => Promise<ProjectViewsReceived>;
  /** The caller's default on the project, or the project's: a standard view, a saved one, or neither. */
  readonly putViewDefault: (
    workspaceId: string,
    projectId: string,
    input: PutViewDefaultRequest,
  ) => Promise<ProjectViewsReceived>;
  /** The workspace's projects, newest first, a page from `query.before`; `archived` lists only the archived. */
  readonly projects: (
    workspaceId: string,
    query?: Pick<ProjectQuery, 'archived' | 'before'>,
    signal?: AbortSignal,
  ) => Promise<ProjectPage>;
  /** One project with its types and statuses, each in its order. */
  readonly project: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ProjectDetail>;
  /** `made`: by this request, or by an earlier one under the same id, whose project it answers as it stands (#2830). */
  readonly createProject: (
    workspaceId: string,
    input: CreateProjectRequest,
  ) => Promise<Made<ProjectDetail>>;
  readonly updateProject: (
    workspaceId: string,
    projectId: string,
    input: UpdateProjectRequest,
  ) => Promise<ProjectDetail>;
  readonly deleteProject: (workspaceId: string, projectId: string) => Promise<void>;
  /** The whole list of a project's types, or of its statuses, in their order. */
  readonly putProjectTypes: (
    workspaceId: string,
    projectId: string,
    input: PutProjectTypesRequest,
  ) => Promise<ProjectDetail>;
  readonly putProjectStatuses: (
    workspaceId: string,
    projectId: string,
    input: PutProjectStatusesRequest,
  ) => Promise<ProjectDetail>;
  /** An item's comments, oldest first, a page from `after`. */
  readonly itemComments: (
    workspaceId: string,
    itemId: string,
    after?: string,
    signal?: AbortSignal,
  ) => Promise<WorkItemCommentPage>;
  readonly createComment: (
    workspaceId: string,
    itemId: string,
    body: string,
  ) => Promise<WorkItemComment>;
  readonly updateComment: (
    workspaceId: string,
    commentId: string,
    body: string,
  ) => Promise<WorkItemComment>;
  readonly deleteComment: (workspaceId: string, commentId: string) => Promise<void>;
  /** Whether the caller follows the item. */
  readonly itemFollow: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<WorkItemFollow>;
  readonly setItemFollow: (
    workspaceId: string,
    itemId: string,
    following: boolean,
  ) => Promise<WorkItemFollow>;
  /** An item's Dependencies (plan G2): what blocks it, what it blocks, what it is related to. */
  readonly itemLinks: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<WorkItemLinks>;
  readonly createLink: (
    workspaceId: string,
    itemId: string,
    input: CreateWorkItemLinkRequest,
  ) => Promise<WorkItemLink>;
  readonly removeLink: (workspaceId: string, linkId: string) => Promise<void>;
}

/** A change's answer as a server of any version gives it: an older one leaves `previousUpdatedBy` out (a rolling upgrade). */
const ChangeAnswer = Type.Object({
  ...ChangedWorkItem.properties,
  previousUpdatedBy: Type.Optional(ChangedWorkItem.properties.previousUpdatedBy),
});

const projectPath = (workspaceId: string, projectId: string): string =>
  `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}`;
const viewsPath = (workspaceId: string, projectId: string): string =>
  `${projectPath(workspaceId, projectId)}/views`;
const fieldsPath = (workspaceId: string, projectId: string): string =>
  `${projectPath(workspaceId, projectId)}/fields`;
const itemPath = (workspaceId: string, itemId: string): string =>
  `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`;

export const createProjectsApi = (http: Http): ProjectsApi => ({
  ...createTrashApi(http),
  ...createItemTemplatesApi(http),
  ...createItemRepeatsApi(http),
  ...createItemRemindersApi(http),
  ...createManyItemsApi(http),
  ...createSnapshotApi(http),
  workItems: (workspaceId, { blocked, ...query } = {}, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItemPage,
      // A flag is said in the address as its word (`blocked=true`).
      options(
        { query: { ...query, ...(blocked === undefined ? {} : { blocked: String(blocked) }) } },
        signal,
      ),
    ),
  workItem: (workspaceId, itemId, signal) =>
    http.request('GET', itemPath(workspaceId, itemId), ItemRead, options({}, signal)),
  createWorkItem: (workspaceId, input) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/work-items`,
      WorkItem,
      options({ body: input }),
    ),
  updateWorkItem: (workspaceId, itemId, input) =>
    http
      .request(
        'PATCH',
        `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`,
        ChangeAnswer,
        options({ body: input }),
      )
      // A server older than `previousUpdatedBy` answers the item alone: nobody is known to have changed it before.
      .then((answer) => ({ ...answer, previousUpdatedBy: answer.previousUpdatedBy ?? null })),
  myWork: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/my-work`,
      MyWorkPage,
      options({ query }, signal),
    ),
  placeMyWorkItem: (workspaceId, itemId, input) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/my-work/placements/${at(itemId)}`,
      PlacedMyWork,
      options({ body: input }),
    ),
  placeMyWorkItems: (workspaceId, input) =>
    http.request(
      'PUT',
      `/api/workspaces/${at(workspaceId)}/my-work/placements`,
      PlacedMyWorkBulk,
      options({ body: input }),
    ),
  unplaceMyWorkItem: (workspaceId, itemId) =>
    http.send(
      'DELETE',
      `/api/workspaces/${at(workspaceId)}/my-work/placements/${at(itemId)}`,
      options(),
    ),
  projectOverview: (workspaceId, today, signal, detail) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/project-overview`,
      ProjectOverview,
      options({ query: detail === undefined ? { today } : { today, detail } }, signal),
    ),
  projectDashboard: (workspaceId, today, zone, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/project-dashboard`,
      ProjectDashboard,
      options({ query: { today, zone } }, signal),
    ),
  projectEvents: (workspaceId, today, zone, before, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/project-events`,
      // Each line is read on its own (`wholeWeek`): one of a kind this build does not know never refuses the week.
      ProjectEventPageReceived,
      options({ query: { today, zone, before } }, signal),
    ),
  projectDashboardItems: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/project-dashboard/items`,
      DashboardItemPage,
      options(
        {
          query: {
            today: query.today,
            kind: query.kind,
            status: query.status,
            due: query.due,
            person: query.person,
            zone: query.zone,
            after: query.after,
            limit: query.limit,
          },
        },
        signal,
      ),
    ),
  projectViews: (workspaceId, projectId, signal) =>
    http.request(
      'GET',
      viewsPath(workspaceId, projectId),
      ProjectViewsReceived,
      options({}, signal),
    ),
  createLabel: (workspaceId, projectId, input) =>
    http.request(
      'POST',
      `${projectPath(workspaceId, projectId)}/labels`,
      ProjectLabel,
      options({ body: input }),
    ),
  createField: (workspaceId, projectId, input) =>
    http.requestMade(fieldsPath(workspaceId, projectId), ProjectField, options({ body: input })),
  updateField: (workspaceId, projectId, fieldId, input) =>
    http.request(
      'PATCH',
      `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}`,
      ProjectField,
      options({ body: input }),
    ),
  deleteField: (workspaceId, projectId, fieldId) =>
    http.send('DELETE', `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}`, options()),
  createFieldOption: (workspaceId, projectId, fieldId, input) =>
    http.request(
      'POST',
      `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}/options`,
      ProjectFieldOption,
      options({ body: input }),
    ),
  updateFieldOption: (workspaceId, projectId, fieldId, optionId, input) =>
    http.request(
      'PATCH',
      `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}/options/${at(optionId)}`,
      ProjectFieldOption,
      options({ body: input }),
    ),
  deleteFieldOption: (workspaceId, projectId, fieldId, optionId) =>
    http.send(
      'DELETE',
      `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}/options/${at(optionId)}`,
      options(),
    ),
  reorderFieldOptions: (workspaceId, projectId, fieldId, input) =>
    http.request(
      'PUT',
      `${fieldsPath(workspaceId, projectId)}/${at(fieldId)}/options/order`,
      ProjectField,
      options({ body: input }),
    ),
  createSavedView: (workspaceId, projectId, input) =>
    http.request(
      'POST',
      viewsPath(workspaceId, projectId),
      SavedViewReceived,
      options({ body: input }),
    ),
  updateSavedView: (workspaceId, projectId, viewId, input) =>
    http.request(
      'PATCH',
      `${viewsPath(workspaceId, projectId)}/${at(viewId)}`,
      SavedViewReceived,
      options({ body: input }),
    ),
  deleteSavedView: (workspaceId, projectId, viewId, sent) =>
    http.send(
      'DELETE',
      `${viewsPath(workspaceId, projectId)}/${at(viewId)}`,
      options(sent?.keepalive === true ? { keepalive: true } : {}),
    ),
  duplicateSavedView: (workspaceId, projectId, viewId, input) =>
    http.request(
      'POST',
      `${viewsPath(workspaceId, projectId)}/${at(viewId)}/duplicate`,
      SavedViewReceived,
      options({ body: input }),
    ),
  shareSavedView: (workspaceId, projectId, viewId, shared) =>
    http.request(
      shared ? 'PUT' : 'DELETE',
      `${viewsPath(workspaceId, projectId)}/${at(viewId)}/shared`,
      ProjectViewsReceived,
      options(),
    ),
  reorderSavedViews: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${viewsPath(workspaceId, projectId)}/order`,
      ProjectViewsReceived,
      options({ body: input }),
    ),
  putViewDefault: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${viewsPath(workspaceId, projectId)}/default`,
      ProjectViewsReceived,
      options({ body: input }),
    ),
  projects: (workspaceId, query = {}, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/projects`,
      ProjectPage,
      options(
        {
          query: {
            ...(query.archived === undefined ? {} : { archived: String(query.archived) }),
            before: query.before,
          },
        },
        signal,
      ),
    ),
  project: (workspaceId, projectId, signal) =>
    http.request('GET', projectPath(workspaceId, projectId), ProjectDetail, options({}, signal)),
  createProject: (workspaceId, input) =>
    http.requestMade(
      `/api/workspaces/${at(workspaceId)}/projects`,
      ProjectDetail,
      options({ body: input }),
    ),
  updateProject: (workspaceId, projectId, input) =>
    http.request(
      'PATCH',
      projectPath(workspaceId, projectId),
      ProjectDetail,
      options({ body: input }),
    ),
  deleteProject: (workspaceId, projectId) =>
    http.send('DELETE', projectPath(workspaceId, projectId), options()),
  putProjectTypes: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${projectPath(workspaceId, projectId)}/types`,
      ProjectDetail,
      options({ body: input }),
    ),
  putProjectStatuses: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${projectPath(workspaceId, projectId)}/statuses`,
      ProjectDetail,
      options({ body: input }),
    ),
  itemComments: (workspaceId, itemId, after, signal) =>
    http.request(
      'GET',
      `${itemPath(workspaceId, itemId)}/comments`,
      WorkItemCommentPage,
      options({ query: { after } }, signal),
    ),
  createComment: (workspaceId, itemId, body) =>
    http.request(
      'POST',
      `${itemPath(workspaceId, itemId)}/comments`,
      WorkItemComment,
      options({ body: { body } }),
    ),
  updateComment: (workspaceId, commentId, body) =>
    http.request(
      'PATCH',
      `/api/workspaces/${at(workspaceId)}/work-item-comments/${at(commentId)}`,
      WorkItemComment,
      options({ body: { body } }),
    ),
  deleteComment: (workspaceId, commentId) =>
    http.send(
      'DELETE',
      `/api/workspaces/${at(workspaceId)}/work-item-comments/${at(commentId)}`,
      options(),
    ),
  itemFollow: (workspaceId, itemId, signal) =>
    http.request(
      'GET',
      `${itemPath(workspaceId, itemId)}/follow`,
      WorkItemFollow,
      options({}, signal),
    ),
  setItemFollow: (workspaceId, itemId, following) =>
    http.request(
      following ? 'PUT' : 'DELETE',
      `${itemPath(workspaceId, itemId)}/follow`,
      WorkItemFollow,
      options(),
    ),
  itemLinks: (workspaceId, itemId, signal) =>
    http.request(
      'GET',
      `${itemPath(workspaceId, itemId)}/links`,
      WorkItemLinks,
      options({}, signal),
    ),
  createLink: (workspaceId, itemId, input) =>
    http.request(
      'POST',
      `${itemPath(workspaceId, itemId)}/links`,
      WorkItemLink,
      options({ body: input }),
    ),
  removeLink: (workspaceId, linkId) =>
    http.send(
      'DELETE',
      `/api/workspaces/${at(workspaceId)}/work-item-links/${at(linkId)}`,
      options(),
    ),
});
