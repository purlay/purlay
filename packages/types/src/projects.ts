/** Projects (`MODULES.md` §11): a workspace's rows, each a title. */
import { Type, type Static } from '@sinclair/typebox';
import type { FactDeclaration } from './fact-declaration';
import { PAGE_LIMIT } from './api';
import { FromClient, Timestamp, Uuid } from './models';

/**
 * The limits of projects (D-364), one constant each and the one home of each number. Counts, not bytes, for D-254 §5's
 * reason; each is taken under the workspace's row locked, and an operator's override is a row of `workspace_quotas`.
 */
/** Bounds the overview, which is one answer and not paged: `409 PROJECTS_LIMIT`. */
export const PROJECTS_PER_WORKSPACE_MAX = 500;
/** Every item of every project and every item with none (quota kind `projects:items`): `409 WORK_ITEMS_LIMIT`. */
export const WORK_ITEMS_PER_WORKSPACE_MAX = 50_000;
/** Bounds a board and a gate's count of children: `409 PROJECT_ITEMS_LIMIT`. */
export const WORK_ITEMS_PER_PROJECT_MAX = 2_000;
/** A workspace's own templates: `409 TEMPLATES_LIMIT`. */
export const TEMPLATES_PER_WORKSPACE_MAX = 50;
/** A board of more than twelve columns is not a board: `409 PROJECT_SHAPE_LIMIT`. */
export const TYPES_PER_PROJECT_MAX = 12;
export const STATUSES_PER_PROJECT_MAX = 12;
/** The ready-made items a template copies in one transaction: more is `400 VALIDATION_FAILED`. */
export const TEMPLATE_ITEMS_MAX = 300;
/** A template's definition, in octets of its JSON. */
export const TEMPLATE_DEFINITION_MAX_BYTES = 65_536;

/** The longest title of a work item: one line, as a list shows it. */
export const WORK_ITEM_TITLE_MAX = 200;
/** The longest body, in characters: text as long as a long message. */
export const WORK_ITEM_BODY_MAX = 10_000;

/** Open or done: what every derived rule reads. A status in a project has one of the two as its category. */
export const WorkItemState = Type.Union([Type.Literal('open'), Type.Literal('done')]);
export type WorkItemState = Static<typeof WorkItemState>;

/**
 * A work item. `assigneeId` and `createdBy` are people's ids — the workspace's members come from `/members` — and are
 * `null` for nobody. An erased account is taken off what was assigned to it; `createdBy` stays, naming the anonymised
 * account (D-256).
 */
export const WorkItem = Type.Object({
  id: Uuid,
  title: Type.String(),
  body: Type.String(),
  state: WorkItemState,
  assigneeId: Type.Union([Uuid, Type.Null()]),
  createdBy: Type.Union([Uuid, Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type WorkItem = Static<typeof WorkItem>;

/** `GET /api/workspaces/:workspaceId/work-items` — newest first, keyset on `id`; `nextCursor` is the next page's `before`. */
export const WorkItemPage = Type.Object({
  data: Type.Array(WorkItem),
  nextCursor: Type.Union([Uuid, Type.Null()]),
});
export type WorkItemPage = Static<typeof WorkItemPage>;

export const WorkItemQuery = FromClient({
  /** `none`: the items in no project, every migrated issue among them. */
  project: Type.Optional(Type.Literal('none')),
  state: Type.Optional(WorkItemState),
  before: Type.Optional(Uuid),
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: PAGE_LIMIT.max, default: PAGE_LIMIT.default }),
  ),
});
export type WorkItemQuery = Static<typeof WorkItemQuery>;

/** One line a person can read as it is: no newline, control or bidi override, which spoof `gpj<RLO>exe`. */
const ItemTitle = Type.String({ minLength: 1, maxLength: WORK_ITEM_TITLE_MAX, format: 'name' });
/** Text that may span lines, and that the database can store: no NUL, no lone surrogate. */
const ItemBody = Type.String({ maxLength: WORK_ITEM_BODY_MAX, format: 'plain-text' });

/** `POST /api/workspaces/:workspaceId/work-items` — a new item, open; the body defaults to empty, the assignee to nobody. */
export const CreateWorkItemRequest = FromClient({
  title: ItemTitle,
  body: Type.Optional(ItemBody),
  assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
});
export type CreateWorkItemRequest = Static<typeof CreateWorkItemRequest>;

/** `PATCH /api/workspaces/:workspaceId/work-items/:itemId` — what is given changes, at least one field. */
export const UpdateWorkItemRequest = FromClient(
  {
    title: Type.Optional(ItemTitle),
    body: Type.Optional(ItemBody),
    state: Type.Optional(WorkItemState),
    assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
  },
  { minProperties: 1 },
);
export type UpdateWorkItemRequest = Static<typeof UpdateWorkItemRequest>;

/** The longest title: one line, as a list shows it. */
export const PROJECTS_TITLE_MAX = 200;

export const ProjectsItem = Type.Object({ id: Uuid, title: Type.String(), createdAt: Timestamp });
export type ProjectsItem = Static<typeof ProjectsItem>;

/** `GET /api/workspaces/:workspaceId/projects` — newest first. */
export const ProjectsItemList = Type.Array(ProjectsItem);

/** `POST /api/workspaces/:workspaceId/projects` — a new row. */
export const CreateProjectsItemRequest = FromClient({
  title: Type.String({ minLength: 1, maxLength: PROJECTS_TITLE_MAX, format: 'name' }),
});
export type CreateProjectsItemRequest = Static<typeof CreateProjectsItemRequest>;

/**
 * The facts projects publishes (`docs/MODULE-GUIDE.md` §5), joined to `FACTS` in `facts.ts` already. Declare each with
 * `defineFact` from `./fact-declaration`: `./facts` imports this file, so a value imported from it here is a cycle. A fact that
 * later gains a required field takes a `shape` and a `reads` for the one before it (§5, "Evolving a fact").
 */
export const PROJECTS_FACTS: readonly FactDeclaration[] = [];
