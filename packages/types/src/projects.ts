/**
 * Projects (D-364, `MODULES.md` §11): a workspace's projects and work items. It absorbed issues (D-254): every issue is a work
 * item with no project.
 */
import { Type, type Static } from '@sinclair/typebox';
import { defineFact, type FactDeclaration } from './fact-declaration';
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

/** A calendar day, `YYYY-MM-DD`: a project's and an item's dates are days, the same in every time zone. */
const Day = Type.String({ format: 'date' });

/** The longest name of a type or a status: a board's column heading. */
export const PROJECT_SHAPE_NAME_MAX = 40;

/**
 * A work item. `assigneeId` and `createdBy` are people's ids — the workspace's members come from `/members` — and are
 * `null` for nobody. An erased account is taken off what was assigned to it; `createdBy` stays, naming the anonymised
 * account (D-256). An item in a project has a type, a status (whose category is its `state`) and maybe a parent; an item in
 * none has only its state (design §6.1).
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
  projectId: Type.Union([Uuid, Type.Null()]),
  typeId: Type.Union([Uuid, Type.Null()]),
  statusId: Type.Union([Uuid, Type.Null()]),
  /** The container it sits in, an item of the same project. */
  parentId: Type.Union([Uuid, Type.Null()]),
  dueOn: Type.Union([Day, Type.Null()]),
});
export type WorkItem = Static<typeof WorkItem>;

/**
 * Where a page in due order ended: the last item's due day, or `none` when it had none, then its id. A list in due order sorts
 * by the day and then the id, the undated last, so a cursor of the id alone could not say where in that order to go on.
 */
export const WORK_ITEM_DUE_CURSOR_PATTERN =
  '^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|none)\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const WorkItemDueCursor = Type.String({ pattern: WORK_ITEM_DUE_CURSOR_PATTERN });

/**
 * `GET /api/workspaces/:workspaceId/work-items` — newest first, keyset on `id`, and `nextCursor` is the next page's `before`;
 * in due order (`order=due`) it is the next page's `after`.
 */
export const WorkItemPage = Type.Object({
  data: Type.Array(WorkItem),
  nextCursor: Type.Union([Uuid, WorkItemDueCursor, Type.Null()]),
});
export type WorkItemPage = Static<typeof WorkItemPage>;

/**
 * The list's filters, each narrowing the last: `due_from` and `due_to` are days, both included. Newest first unless `order=due`:
 * by due day, then by id (the order items were made in), the undated last — My work's and the calendar's order. `before` goes on
 * from a page newest first, `after` from a page in due order; neither is taken in the other order.
 */
export const WorkItemQuery = FromClient({
  /** `none`: the items in no project, every migrated issue among them; an id: that project's items. */
  project: Type.Optional(Type.Union([Type.Literal('none'), Uuid])),
  state: Type.Optional(WorkItemState),
  status: Type.Optional(Uuid),
  /** `me`: the caller's own. */
  assignee: Type.Optional(Type.Union([Type.Literal('me'), Uuid])),
  parent: Type.Optional(Uuid),
  due_from: Type.Optional(Day),
  due_to: Type.Optional(Day),
  order: Type.Optional(Type.Literal('due')),
  before: Type.Optional(Uuid),
  after: Type.Optional(WorkItemDueCursor),
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: PAGE_LIMIT.max, default: PAGE_LIMIT.default }),
  ),
});
export type WorkItemQuery = Static<typeof WorkItemQuery>;

/** One line a person can read as it is: no newline, control or bidi override, which spoof `gpj<RLO>exe`. */
const ItemTitle = Type.String({ minLength: 1, maxLength: WORK_ITEM_TITLE_MAX, format: 'name' });
/** Text that may span lines, and that the database can store: no NUL, no lone surrogate. */
const ItemBody = Type.String({ maxLength: WORK_ITEM_BODY_MAX, format: 'plain-text' });

/**
 * `POST /api/workspaces/:workspaceId/work-items` — a new item; the body defaults to empty, the assignee to nobody, the due day to
 * none. In no project it is open. In a project its type defaults to the project's first that holds no others, its status to the
 * first open one, and its state is its status's category; a type, a status or a parent is only given with the project.
 */
export const CreateWorkItemRequest = FromClient({
  title: ItemTitle,
  body: Type.Optional(ItemBody),
  assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
  projectId: Type.Optional(Uuid),
  typeId: Type.Optional(Uuid),
  statusId: Type.Optional(Uuid),
  parentId: Type.Optional(Uuid),
  dueOn: Type.Optional(Type.Union([Day, Type.Null()])),
});
export type CreateWorkItemRequest = Static<typeof CreateWorkItemRequest>;

/**
 * `PATCH /api/workspaces/:workspaceId/work-items/:itemId` — what is given changes, at least one field. A status or a state, not
 * both: in a project a state is its first status of that category. A project moves the item (design §6.1), `null` out of every
 * project, and a status or a parent given with it is the destination's.
 */
export const UpdateWorkItemRequest = FromClient(
  {
    title: Type.Optional(ItemTitle),
    body: Type.Optional(ItemBody),
    state: Type.Optional(WorkItemState),
    /** A status id of the item's project, named as the list's filter names it. */
    status: Type.Optional(Uuid),
    assigneeId: Type.Optional(Type.Union([Uuid, Type.Null()])),
    parentId: Type.Optional(Type.Union([Uuid, Type.Null()])),
    projectId: Type.Optional(Type.Union([Uuid, Type.Null()])),
    dueOn: Type.Optional(Type.Union([Day, Type.Null()])),
  },
  { minProperties: 1 },
);
export type UpdateWorkItemRequest = Static<typeof UpdateWorkItemRequest>;

/** The longest name of a project: one line, as the sidebar and the overview show it. */
export const PROJECT_NAME_MAX = 120;
/** The longest description of a project, in characters: as long as an item's body. */
export const PROJECT_DESCRIPTION_MAX = 10_000;
/**
 * What a type is drawn as, one glyph each; the database holds a type to the same list (`project_types_glyph_known`, in
 * projects' migration `0003`).
 */
export const WORK_ITEM_GLYPHS = ['item', 'task', 'bug', 'milestone', 'stage', 'document'] as const;
export const WorkItemGlyph = Type.Union(WORK_ITEM_GLYPHS.map((glyph) => Type.Literal(glyph)));
export type WorkItemGlyph = Static<typeof WorkItemGlyph>;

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

/** `GET /api/workspaces/:workspaceId/project-overview?today=` — `today` is the viewer's own date (design §6.4). */
export const OverviewQuery = FromClient({ today: Day });
export type OverviewQuery = Static<typeof OverviewQuery>;

/** A project's health, derived by `projectHealth` (`./projects-health`) and never stored. */
export const OverviewHealth = Type.Union([
  Type.Literal('late'),
  Type.Literal('at_risk'),
  Type.Literal('on_track'),
  Type.Literal('done'),
]);

/** The rule that set the health, with the values its words need: `HealthReason` on the wire. */
export const OverviewReason = Type.Union([
  Type.Object({ code: Type.Literal('stage_overdue'), stage: Type.String(), date: Day }),
  Type.Object({ code: Type.Literal('project_overdue'), date: Day }),
  Type.Object({ code: Type.Literal('items_overdue'), count: Type.Integer() }),
  Type.Object({
    code: Type.Literal('stage_due_soon'),
    stage: Type.String(),
    days: Type.Integer(),
    open: Type.Integer(),
  }),
  Type.Object({
    code: Type.Literal('project_due_soon'),
    days: Type.Integer(),
    open: Type.Integer(),
  }),
  Type.Object({ code: Type.Literal('all_done') }),
]);

/**
 * One project of the overview, against the viewer's today. `date` is the one that set the health (the earliest missed date
 * when late, else the current stage's, else the project's); `daysOver` is today less it, positive when late, `null` without
 * a date and when done. `stage` is the current stage's title: the open container due first.
 */
export const OverviewRow = Type.Object({
  projectId: Uuid,
  name: Type.String(),
  leadId: Type.Union([Uuid, Type.Null()]),
  health: OverviewHealth,
  reason: Type.Union([OverviewReason, Type.Null()]),
  stage: Type.Union([Type.String(), Type.Null()]),
  date: Type.Union([Day, Type.Null()]),
  daysOver: Type.Union([Type.Integer(), Type.Null()]),
  openItems: Type.Integer(),
  overdueItems: Type.Integer(),
});
export type OverviewRow = Static<typeof OverviewRow>;

/**
 * Every project in use, in the overview's order, in one answer: bounded by `PROJECTS_PER_WORKSPACE_MAX`, and sorted by
 * derived values no keyset follows. `noProjectCount` and `myOpenCount` are what the sidebar's No project and My work show.
 */
export const ProjectOverview = Type.Object({
  rows: Type.Array(OverviewRow),
  /** Every item in no project, open or done: the No project list's length. */
  noProjectCount: Type.Integer(),
  /** The caller's open items, in no project or in one in use. */
  myOpenCount: Type.Integer(),
});
export type ProjectOverview = Static<typeof ProjectOverview>;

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
/** A status as the fact names it: as a board's column heading reads, or `null` for an item in no project. */
const StatusName = Type.Union([Type.String({ maxLength: PROJECT_SHAPE_NAME_MAX }), Type.Null()]);

/**
 * An item's status or state was changed by a person (design §6.8, §6.9): chat posts it as a line in the item's thread, where it
 * has one. The two names are the status's at the moment of the change, so the line reads as it did then. A move into another
 * project that keeps the item's state is not a change of status. Dropped where its consumer is not run: a line nobody could post
 * then is not worth holding.
 */
export const PROJECTS_ITEM_STATUS_CHANGED = defineFact({
  type: 'projects.item-status-changed',
  owner: 'projects',
  absent: 'drop',
  schema: Type.Object({
    itemId: Uuid,
    /** The project the item is in after the change; `null` for none. */
    projectId: Type.Union([Uuid, Type.Null()]),
    actorId: Uuid,
    fromStatus: StatusName,
    toStatus: StatusName,
    fromState: WorkItemState,
    toState: WorkItemState,
  }),
});

export const PROJECTS_FACTS: readonly FactDeclaration[] = [PROJECTS_ITEM_STATUS_CHANGED];
