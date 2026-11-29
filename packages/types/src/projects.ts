/**
 * Projects (D-364, `MODULES.md` §11): a workspace's projects and work items. It absorbed issues (D-254): every issue is a work
 * item with no project.
 */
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

/**
 * The kinds of notice projects writes to a person's inbox (D-286), declared in its manifest. An assignment is the only one. It is
 * `pushed`, since a device is told of it (D-286 §9), and `needsYou`, since the inbox's dot counts it.
 */
export const PROJECTS_NOTIFICATION_KINDS = [
  { type: 'work_item_assigned', needsYou: true, pushed: true, mailed: false },
] as const;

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

/** The longest name of a project: one line, as the sidebar and the overview show it. */
export const PROJECT_NAME_MAX = 120;
/** The longest description of a project, in characters: as long as an item's body. */
export const PROJECT_DESCRIPTION_MAX = 10_000;
/** The longest name of a type or a status: a board's column heading. */
export const PROJECT_SHAPE_NAME_MAX = 40;

/**
 * What a type is drawn as, one glyph each; the database holds a type to the same list (`project_types_glyph_known`, in
 * projects' migration `0003`).
 */
export const WORK_ITEM_GLYPHS = ['item', 'task', 'bug', 'milestone', 'stage', 'document'] as const;
export const WorkItemGlyph = Type.Union(WORK_ITEM_GLYPHS.map((glyph) => Type.Literal(glyph)));
export type WorkItemGlyph = Static<typeof WorkItemGlyph>;

/** A calendar day, `YYYY-MM-DD`: a project's dates are days, the same in every time zone. */
const Day = Type.String({ format: 'date' });
const ProjectName = Type.String({ minLength: 1, maxLength: PROJECT_NAME_MAX, format: 'name' });
const ProjectDescription = Type.String({
  maxLength: PROJECT_DESCRIPTION_MAX,
  format: 'plain-text',
});
const ShapeName = Type.String({ minLength: 1, maxLength: PROJECT_SHAPE_NAME_MAX, format: 'name' });

/** A type of a project's items: its own, copied from a template. `contains`: an item of it holds others, and is a gate. */
export const ProjectType = Type.Object({
  id: Uuid,
  name: Type.String(),
  position: Type.Integer(),
  glyph: WorkItemGlyph,
  contains: Type.Boolean(),
});
export type ProjectType = Static<typeof ProjectType>;

/** A status of a project's items. Its `category` is what every derived rule reads; its name is what a person sees. */
export const ProjectStatus = Type.Object({
  id: Uuid,
  name: Type.String(),
  position: Type.Integer(),
  category: WorkItemState,
});
export type ProjectStatus = Static<typeof ProjectStatus>;

const projectFields = {
  id: Uuid,
  name: Type.String(),
  description: Type.String(),
  /** Who signs its gates off; `null` for nobody. */
  leadId: Type.Union([Uuid, Type.Null()]),
  startsOn: Type.Union([Day, Type.Null()]),
  dueOn: Type.Union([Day, Type.Null()]),
  /** When it was put away; `null` while it is in use. */
  archivedAt: Type.Union([Timestamp, Type.Null()]),
  /** The name of the template it was made from, in the words it had then: not a key. */
  templateName: Type.Union([Type.String(), Type.Null()]),
  createdBy: Type.Union([Uuid, Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

/** A project as a list shows it: no health, which only the overview derives (design §6.4). */
export const Project = Type.Object(projectFields);
export type Project = Static<typeof Project>;

/** A project with its types and statuses, each in its order: what one project's routes answer. */
export const ProjectDetail = Type.Object({
  ...projectFields,
  types: Type.Array(ProjectType),
  statuses: Type.Array(ProjectStatus),
});
export type ProjectDetail = Static<typeof ProjectDetail>;

/** `GET /api/workspaces/:workspaceId/projects` — newest first, keyset on `id`; `nextCursor` is the next page's `before`. */
export const ProjectPage = Type.Object({
  data: Type.Array(Project),
  nextCursor: Type.Union([Uuid, Type.Null()]),
});
export type ProjectPage = Static<typeof ProjectPage>;

export const ProjectQuery = FromClient({
  /** `true`: only the archived; otherwise only those in use. */
  archived: Type.Optional(Type.Boolean()),
  before: Type.Optional(Uuid),
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: PAGE_LIMIT.max, default: PAGE_LIMIT.default }),
  ),
});
export type ProjectQuery = Static<typeof ProjectQuery>;

/**
 * `POST /api/workspaces/:workspaceId/projects` — a project, its types and statuses copied from the template named: a
 * shipped one by its key (`simple-list`). The lead defaults to nobody; the dates to none.
 */
export const CreateProjectRequest = FromClient({
  templateId: Type.String({ minLength: 1, maxLength: 64 }),
  name: ProjectName,
  leadId: Type.Optional(Type.Union([Uuid, Type.Null()])),
  startsOn: Type.Optional(Type.Union([Day, Type.Null()])),
  dueOn: Type.Optional(Type.Union([Day, Type.Null()])),
});
export type CreateProjectRequest = Static<typeof CreateProjectRequest>;

/** `PATCH /api/workspaces/:workspaceId/projects/:projectId` — what is given changes, at least one field. */
export const UpdateProjectRequest = FromClient(
  {
    name: Type.Optional(ProjectName),
    description: Type.Optional(ProjectDescription),
    leadId: Type.Optional(Type.Union([Uuid, Type.Null()])),
    startsOn: Type.Optional(Type.Union([Day, Type.Null()])),
    dueOn: Type.Optional(Type.Union([Day, Type.Null()])),
    archived: Type.Optional(Type.Boolean()),
  },
  { minProperties: 1 },
);
export type UpdateProjectRequest = Static<typeof UpdateProjectRequest>;

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId/types` — the whole list in its order. A row with an `id` is that
 * type kept; one without is new; one left out is removed.
 */
export const PutProjectTypesRequest = FromClient({
  types: Type.Array(
    FromClient({
      id: Type.Optional(Uuid),
      name: ShapeName,
      glyph: WorkItemGlyph,
      contains: Type.Boolean(),
    }),
    { minItems: 1 },
  ),
});
export type PutProjectTypesRequest = Static<typeof PutProjectTypesRequest>;

/** `PUT /api/workspaces/:workspaceId/projects/:projectId/statuses` — the whole list in its order, as the types'. */
export const PutProjectStatusesRequest = FromClient({
  statuses: Type.Array(
    FromClient({ id: Type.Optional(Uuid), name: ShapeName, category: WorkItemState }),
    { minItems: 1 },
  ),
});
export type PutProjectStatusesRequest = Static<typeof PutProjectStatusesRequest>;

const TemplateKey = Type.String({ minLength: 1, maxLength: 64 });

/**
 * A template (design §6.2), version 1: types and statuses, and ready-made items, each named by a key of the template's
 * own. An item's date is an offset in days from the project's start, since calendar dates mean nothing for the next
 * project. Copied whole, never referenced.
 */
export const TemplateDefinition = Type.Object({
  version: Type.Literal(1),
  types: Type.Array(
    Type.Object({
      key: TemplateKey,
      name: ShapeName,
      glyph: WorkItemGlyph,
      contains: Type.Boolean(),
    }),
  ),
  statuses: Type.Array(Type.Object({ key: TemplateKey, name: ShapeName, category: WorkItemState })),
  items: Type.Array(
    Type.Object({
      key: TemplateKey,
      typeKey: TemplateKey,
      title: ItemTitle,
      body: Type.Optional(ItemBody),
      parentKey: Type.Optional(TemplateKey),
      dueOffsetDays: Type.Optional(Type.Integer({ minimum: 0 })),
    }),
  ),
});
export type TemplateDefinition = Static<typeof TemplateDefinition>;

/**
 * The facts projects publishes (`docs/MODULE-GUIDE.md` §5), joined to `FACTS` in `facts.ts` already. Declare each with
 * `defineFact` from `./fact-declaration`: `./facts` imports this file, so a value imported from it here is a cycle. A fact that
 * later gains a required field takes a `shape` and a `reads` for the one before it (§5, "Evolving a fact").
 */
export const PROJECTS_FACTS: readonly FactDeclaration[] = [];
