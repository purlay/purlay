/**
 * Projects (D-364, `MODULES.md` §11): a workspace's projects and work items. It absorbed issues (D-254): every issue is a work
 * item with no project.
 */
import { Type, type Static } from '@sinclair/typebox';
import { defineFact, type FactDeclaration } from './fact-declaration';
import { PAGE_LIMIT, PushLocale } from './api';
import { isName } from './formats';
import { FromClient, Timestamp, User, Uuid } from './models';
import { PROJECT_KEY_PATTERN, WORK_ITEM_KEY_PATTERN } from './projects-keys';
import { RANK_PATTERN } from './projects-rank';
import { StatusTone } from './projects-tones';
import {
  FIELD_ID_TEXT,
  FIELD_NAME_KEY_MAX,
  FIELD_NAME_MAX,
  FIELD_NUMBER_DECIMALS_MAX,
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
  FieldName,
  FieldNumberFormat,
  FieldValue,
  FieldValueInput,
  OPTION_FIELD_KINDS,
  PLAIN_FIELD_KINDS,
  ProjectField,
  SnapshotFieldValue,
  isOptionFieldKind,
  type FieldKind,
} from './projects-fields';
import { savedViewName, savedViewNameKey } from './projects-names';

/**
 * The limits of projects (D-364), one constant each and the one home of each number. Counts, not bytes, for D-254 §5's
 * reason; each is taken under the workspace's row locked, and an operator's override is a row of `workspace_quotas`.
 */
/** Bounds the overview, which is one answer and not paged: `409 PROJECTS_LIMIT`. */
export const PROJECTS_PER_WORKSPACE_MAX = 500;
/** Every item of every project and every item with none (quota kind `projects:items`): `409 WORK_ITEMS_LIMIT`. */
export const WORK_ITEMS_PER_WORKSPACE_MAX = 50_000;
/**
 * Bounds a project's snapshot, a board and a gate's count of children: `409 PROJECT_ITEMS_LIMIT`. 5 000 by the owner's answer
 * (D-366, 2026-11-30; it was 2 000): every per-project read is held to it (design §6.23).
 */
export const WORK_ITEMS_PER_PROJECT_MAX = 5_000;
/**
 * How deep items nest (D-366, design §6.11): a stage, its tasks, their sub-tasks. A make or a move past it is
 * `409 DEPTH_LIMIT`; the database's checks and its deferred key on `depth` are the backstop.
 */
export const WORK_ITEM_DEPTH_MAX = 3;
/** The longest estimate or remaining, in minutes: 999 hours. An item larger than that is a project (design §6.19). */
export const ESTIMATE_MAX_MINUTES = 59_940;
/** A workspace's own templates: `409 TEMPLATES_LIMIT`. */
export const TEMPLATES_PER_WORKSPACE_MAX = 50;
/** A board of more than twelve columns is not a board: `409 PROJECT_SHAPE_LIMIT`. */
export const TYPES_PER_PROJECT_MAX = 12;
export const STATUSES_PER_PROJECT_MAX = 12;
/** The ready-made items a template copies in one transaction: more is `400 VALIDATION_FAILED`. */
export const TEMPLATE_ITEMS_MAX = 300;
/** A template's definition, in octets of its JSON. */
export const TEMPLATE_DEFINITION_MAX_BYTES = 65_536;

/**
 * Staged delivery's five stages fall due this many days after the project's start (2, 6, 10, 12 and 14 weeks), each starting
 * where the one before is due: the shipped template's dates (`shipped-templates.ts`), and what New project checks against the
 * due date before a project is made (G0c UX-H3).
 */
export const STAGED_DELIVERY_STAGE_DUE_DAYS = [14, 42, 70, 84, 98] as const;

/** The longest title of a work item: one line, as a list shows it. */
export const WORK_ITEM_TITLE_MAX = 200;
/** The longest body, in characters: text as long as a long message. */
export const WORK_ITEM_BODY_MAX = 10_000;
/** The longest comment, in characters, as a body (D-366, design §6.19). */
export const WORK_ITEM_COMMENT_MAX = 10_000;
/** An item's comments, its finishing reasons not counted: `409 COMMENTS_LIMIT`. A longer talk is chat's. */
export const COMMENTS_PER_ITEM_MAX = 1_000;
/** An item's followers: `409 FOLLOWERS_LIMIT` for one asked for; a follow the product makes past it is skipped. */
export const FOLLOWERS_PER_ITEM_MAX = 200;
/** The people one comment mentions: more is `400 VALIDATION_FAILED` on `body`. */
export const MENTIONS_PER_COMMENT_MAX = 20;
/**
 * An item's links, both directions and kinds (plan G2, design §6.19): `409 LINKS_LIMIT`. Bounds an item's panel and one step of
 * the wait graph's walk.
 */
export const WORK_ITEM_LINKS_PER_ITEM_MAX = 50;
/** A workspace's links, counted under its row as a link's write takes it: `409 LINKS_LIMIT`. Bounds the cycle walk. */
export const WORK_ITEM_LINKS_PER_WORKSPACE_MAX = 100_000;
/**
 * The items one cycle walk visits before it gives up (design §6.12): a link whose check would go further is
 * `409 WAIT_GRAPH_TOO_LARGE`, rather than walk long under the workspace's row.
 */
export const WAIT_GRAPH_VISIT_MAX = 20_000;
/** The longest path a `LINK_CYCLE` refusal names, from the link's target back round to its source. */
export const LINK_CYCLE_PATH_MAX = 10;
/** The open blockers a `BLOCKED_BY_OPEN_ITEM` refusal names, the first by due date; `count` says how many there are. */
export const BLOCKERS_NAMED_MAX = 3;
/** The reason the lead gives for finishing an item over an open blocker, in characters (design §6.12). */
export const OVERRIDE_REASON_MAX = 500;

/**
 * The kinds of notice projects writes to a person's inbox (D-286), declared in its manifest. An assignment and a mention are
 * `pushed`, since a device is told of them (D-286 §9), and `needsYou`, since the inbox's dot counts them; a comment and a
 * finish or a reopen are lines for an item's followers (D-366, design §6.21).
 */
export const PROJECTS_NOTIFICATION_KINDS = [
  { type: 'work_item_assigned', needsYou: true, pushed: true, mailed: false },
  // D-366, design §6.21: a mention needs the person; a comment and a finish or a reopen are lines in a follower's inbox.
  { type: 'work_item_mentioned', needsYou: true, pushed: true, mailed: false },
  { type: 'work_item_commented', needsYou: false, pushed: false, mailed: false },
  { type: 'work_item_status_changed', needsYou: false, pushed: false, mailed: false },
  // D-373: the lead is told when somebody else moves the project's due date, as a line in their inbox.
  { type: 'project_due_changed', needsYou: false, pushed: false, mailed: false },
  // Plan G2, design §6.21: an item's assignee and followers are told when its last open blocker finished or went.
  { type: 'work_item_unblocked', needsYou: false, pushed: false, mailed: false },
  // D-450 §14: an idea's author, voters and followers are told of its decision; its author when it comes back from Sonra.
  { type: 'idea_decided', needsYou: false, pushed: false, mailed: false },
  { type: 'idea_returned', needsYou: false, pushed: false, mailed: false },
  // D-450 §8, §14: and when the work it became has shipped, once.
  { type: 'idea_shipped', needsYou: false, pushed: false, mailed: false },
  // D-521: an item that repeats is made on its day by nobody, so it is no assignment by a person, and as much whom it is given to's.
  { type: 'work_item_repeated', needsYou: true, pushed: true, mailed: false },
  // D-521: one that could not be made is a line for whoever set it, or for the project's lead.
  { type: 'item_repeat_refused', needsYou: false, pushed: false, mailed: false },
  // D-522: a person's own reminder on an item, at the time they asked for; nobody else is told, and nobody is named.
  { type: 'work_item_reminder', needsYou: true, pushed: true, mailed: false },
] as const;

/** Open or done: what every derived rule reads. A status in a project has one of the two as its category. */
export const WorkItemState = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('open'),
  /* @__PURE__ */ Type.Literal('done'),
]);
export type WorkItemState = Static<typeof WorkItemState>;

/**
 * How much an item matters beside the others (design §6.26), lowest first: the order the database's type holds them in. Four
 * steps and none, the set a person picks from without thinking, and the four the design draws: urgent a red mark, high, medium
 * and low three, two and one bars. `none` is every item's until a person sets another, so a list is not made of guesses.
 */
export const WORK_ITEM_PRIORITIES = ['none', 'low', 'medium', 'high', 'urgent'] as const;
export const WorkItemPriority = /* @__PURE__ */ Type.Union(
  WORK_ITEM_PRIORITIES.map((priority) => /* @__PURE__ */ Type.Literal(priority)),
);
export type WorkItemPriority = Static<typeof WorkItemPriority>;

/**
 * How an item's body is written (D-384): `plain`, the words as typed, drawn as they are with their line breaks; or
 * `markdown`, written by the formatted editor and drawn by the renderer. Every body stored before the editor is plain; the
 * editor's first save of one writes it as escaped Markdown and says so.
 */
export const WORK_ITEM_BODY_FORMATS = ['plain', 'markdown'] as const;
export const WorkItemBodyFormat = /* @__PURE__ */ Type.Union(
  WORK_ITEM_BODY_FORMATS.map((format) => /* @__PURE__ */ Type.Literal(format)),
);
export type WorkItemBodyFormat = Static<typeof WorkItemBodyFormat>;

/** A calendar day, `YYYY-MM-DD`: a project's and an item's dates are days, the same in every time zone. */
const Day = /* @__PURE__ */ Type.String({ format: 'date' });

/** A manual order's key (`projects-rank.ts`). */
const Rank = /* @__PURE__ */ Type.String({ pattern: RANK_PATTERN.source });

/** The longest name of a type or a status: a board's column heading. */
export const PROJECT_SHAPE_NAME_MAX = 40;

// A status's tone, which a label and a field's option share: its own module, so a project's fields read it too (D-457).
export { STATUS_TONES, StatusTone } from './projects-tones';

/** The most labels a project holds (D-439): `409 LABELS_LIMIT` past it, counted under the project's row. */
export const LABELS_PER_PROJECT_MAX = 100;
/** The most labels an item wears (D-439): the database holds an item's labels to ten places (`projects/0029`). */
export const LABELS_PER_ITEM_MAX = 10;
/** The longest label name, in characters: a chip's words, not a sentence. */
export const LABEL_NAME_MAX = 40;
/**
 * The longest name key the table holds: NFKC spells some characters out, so a name of `LABEL_NAME_MAX` characters may fold to
 * more (`savedViewNameKey`, the one folding of a project's names); such a name is refused `400` on `name`.
 */
export const LABEL_NAME_KEY_MAX = 160;

/** A label's name: one line a person reads, as an item's title is. */
const LabelName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: LABEL_NAME_MAX,
  format: 'name',
});

/**
 * One of a project's labels (D-439): its own words for its items, in a tone of the eight a status has. A project's labels come in
 * the project's order, which its lead or an admin sets; an item wears up to `LABELS_PER_ITEM_MAX` of them in its own order, and
 * a List grouped by label puts it under its first.
 */
export const ProjectLabel = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  tone: StatusTone,
});
export type ProjectLabel = Static<typeof ProjectLabel>;

/**
 * `POST /api/workspaces/:workspaceId/projects/:projectId/labels` — a label, last in the project's order: `id` a UUIDv7 the client
 * made, so a repeated make answers the label it made; `tone` `neutral` when not given. `201` with the `ProjectLabel`.
 */
export const CreateProjectLabelRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: LabelName,
  tone: /* @__PURE__ */ Type.Optional(StatusTone),
});
export type CreateProjectLabelRequest = Static<typeof CreateProjectLabelRequest>;

/** `PATCH …/projects/:projectId/labels/:labelId` — a rename, a new tone, or both. */
export const UpdateProjectLabelRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(LabelName),
    tone: /* @__PURE__ */ Type.Optional(StatusTone),
  },
  { minProperties: 1 },
);
export type UpdateProjectLabelRequest = Static<typeof UpdateProjectLabelRequest>;

/** `PUT …/projects/:projectId/labels/order` — every label of the project, each once, in its new order. */
export const ReorderProjectLabelsRequest = /* @__PURE__ */ FromClient({
  ids: /* @__PURE__ */ Type.Array(Uuid, { maxItems: LABELS_PER_PROJECT_MAX, uniqueItems: true }),
});
export type ReorderProjectLabelsRequest = Static<typeof ReorderProjectLabelsRequest>;

/** A project's labels in its order: what a reorder answers. */
export const ProjectLabels = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  labels: /* @__PURE__ */ Type.Array(ProjectLabel),
});
export type ProjectLabels = Static<typeof ProjectLabels>;

/**
 * A work item. `assigneeId`, `createdBy` and `updatedBy` are people's ids — the workspace's members come from `/members` — and
 * are `null` for nobody. An erased account is taken off what was assigned to it; `createdBy` and `updatedBy` stay, naming the
 * anonymised account (D-256). An item in a project has a type, a status (whose category is its `state`) and maybe a parent; an item in
 * none has only its state (design §6.1).
 */
export const WorkItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  title: /* @__PURE__ */ Type.String(),
  body: /* @__PURE__ */ Type.String(),
  bodyFormat: WorkItemBodyFormat,
  state: WorkItemState,
  priority: WorkItemPriority,
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  createdBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  /**
   * Who made its last change, with `updatedAt`; `null` when nobody is known: changed before this was recorded, or by the server
   * itself (a departure's sweep).
   */
  updatedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  typeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  statusId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** The item it sits under, an item of the same project. */
  parentId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /**
   * Its number in its project, which with the project's `key` is the item's key (`IZM-14`, design §6.26): counted up in the
   * project and never given twice. `null` in no project; an item moved into one is given that project's next.
   */
  number: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer({ minimum: 1 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** 1 with no parent, its parent's plus one otherwise, at most `WORK_ITEM_DEPTH_MAX`. */
  depth: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: WORK_ITEM_DEPTH_MAX }),
  /**
   * Its place among its siblings in the manual order (design §6.28, `projects-rank.ts`): a key compared byte by byte, ties by
   * id. `null` in no project, which has no manual order.
   */
  rank: /* @__PURE__ */ Type.Union([Rank, /* @__PURE__ */ Type.Null()]),
  startsOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** Whole minutes; `null` for none given. */
  estimateMinutes: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** Whole minutes a person set by hand; `null` while it is derived from the estimate (design §6.13). */
  remainingMinutes: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** When it reached done; `null` while it is open. Items done before three levels carry an approximate one. */
  completedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  /** How many comments people wrote on it, its finishing reasons not counted (design §6.26). A comment is no change of it. */
  commentCount: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
});
export type WorkItem = Static<typeof WorkItem>;

/** A field of the item's project, as an item's values are keyed: its id (D-457). */
export const FieldIdKey = /* @__PURE__ */ Type.String({ pattern: `^${FIELD_ID_TEXT}$` });

/**
 * The values an item holds, by field id (D-457): each `FieldValue` by its field's kind; a field with no value is absent, so an
 * item with none holds `{}`. At most one a field of its project, `FIELDS_PER_PROJECT_MAX` in all.
 */
export const ItemFieldValues = /* @__PURE__ */ Type.Record(FieldIdKey, FieldValue, {
  additionalProperties: false,
  description: `At most ${String(FIELDS_PER_PROJECT_MAX)} values, one a field of the item's project.`,
});
export type ItemFieldValues = Static<typeof ItemFieldValues>;

/** Values given to an item, by field id, only the fields named: made with it, or set by a change; `null` is none (D-457). */
const GivenFieldValues = /* @__PURE__ */ Type.Record(FieldIdKey, FieldValueInput, {
  additionalProperties: false,
  description: `At most ${String(FIELDS_PER_PROJECT_MAX)} fields; more is 400 VALIDATION_FAILED on fieldValues.`,
});

/**
 * `PATCH …/work-items/:itemId`'s answer: the item as it is now, and who had last changed it before this change
 * (`previousUpdatedBy`, `null` for nobody known). A change's own `updatedBy` is the caller, so it alone cannot say whose write
 * landed between a person's read and their change; the row the server locked for the change can (design §6.25). A save of
 * what is there changes nothing, so both name the same person.
 */
export const ChangedWorkItem = /* @__PURE__ */ Type.Object({
  ...WorkItem.properties,
  /**
   * As `LabelledWorkItem`'s: the item's labels, in its order, after the change (D-439). Always sent by the server; optional so an
   * answer a client puts together of its own needs none, and its absence says nothing of the labels, never "none".
   */
  labelIds: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(Uuid, { maxItems: LABELS_PER_ITEM_MAX }),
  ),
  /** As `LabelledWorkItem`'s: the item's values after the change (D-457). Sent and optional as `labelIds`. */
  fieldValues: /* @__PURE__ */ Type.Optional(ItemFieldValues),
  previousUpdatedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type ChangedWorkItem = Static<typeof ChangedWorkItem>;

/**
 * `GET /api/workspaces/:workspaceId/work-items/:itemId` — the item with the labels it wears (D-439), its project's, in its order;
 * none in no project. Kept off `WorkItem`, which every list carries, as its links and its following are.
 */
export const LabelledWorkItem = /* @__PURE__ */ Type.Object({
  ...WorkItem.properties,
  labelIds: /* @__PURE__ */ Type.Array(Uuid, { maxItems: LABELS_PER_ITEM_MAX }),
  /**
   * The values it holds in its project's fields, by field id (D-457); `{}` for none, and in no project. Always sent by the
   * server; optional so an answer of a server from before fields reads as one with none.
   */
  fieldValues: /* @__PURE__ */ Type.Optional(ItemFieldValues),
});
export type LabelledWorkItem = Static<typeof LabelledWorkItem>;

/**
 * Where a page in due order ended: the last item's due day, or `none` when it had none, then its id. A list in due order sorts
 * by the day and then the id, the undated last, so a cursor of the id alone could not say where in that order to go on.
 */
export const WORK_ITEM_DUE_CURSOR_PATTERN =
  '^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|none)\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const WorkItemDueCursor = /* @__PURE__ */ Type.String({ pattern: WORK_ITEM_DUE_CURSOR_PATTERN });

/** A field's place in a snapshot's `fields`, as an item's `values` are keyed: `0` to `FIELDS_PER_PROJECT_MAX - 1`, no leading 0. */
const FieldPlaceKey = /* @__PURE__ */ Type.String({ pattern: '^(?:0|[1-9][0-9]?)$' });

/**
 * One item as a project's snapshot carries it (D-366, design §6.20, §6.25): what a view of the project draws and derives its
 * tree, groups, sorts and rollups from, without the body, which only the item's panel reads. In a project every item has a
 * type and a status.
 */
export const SnapshotItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  /** As `WorkItem`'s: its number in the project, the project's `key` before it. */
  number: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
  parentId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  depth: /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: WORK_ITEM_DEPTH_MAX }),
  /** As `WorkItem`'s: its place among its siblings in the manual order; every item of a project has one. */
  rank: Rank,
  typeId: Uuid,
  title: /* @__PURE__ */ Type.String(),
  state: WorkItemState,
  priority: WorkItemPriority,
  statusId: Uuid,
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  startsOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  estimateMinutes: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  remainingMinutes: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  completedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  updatedAt: Timestamp,
  /** As `WorkItem`'s: who made its last change, or `null` for nobody known. */
  updatedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** As `WorkItem`'s: who made it, which decides who may delete it (a member, only what they made). */
  createdBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** As `WorkItem`'s: its comments, its finishing reasons not counted. */
  commentCount: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  /**
   * The labels it wears, in its order, each by its place in the snapshot's `labels` (D-439): a small number rather than an id, so
   * a project of `WORK_ITEMS_PER_PROJECT_MAX` items wearing three labels each is not half a megabyte of ids. Sent only for an
   * item that wears one; none is no labels.
   */
  labelRefs: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Integer({ minimum: 0 }), {
      maxItems: LABELS_PER_ITEM_MAX,
    }),
  ),
  /**
   * The values it holds, keyed by its field's place in the snapshot's `fields` (`"0"` the first), each compact
   * (`SnapshotFieldValue`, D-457 point 7): read by its field's kind, never by its shape. Sent only for an item that holds one;
   * none is no values.
   */
  values: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Record(FieldPlaceKey, SnapshotFieldValue, {
      additionalProperties: false,
    }),
  ),
});
export type SnapshotItem = Static<typeof SnapshotItem>;

/**
 * How two items are linked (plan G2, design §6.12): `blocks`, the source blocks the target, which cannot reach a done status while
 * the source is open; `relates`, a pointer for people, stored the smaller id first.
 */
export const WorkItemLinkKind = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('blocks'),
  /* @__PURE__ */ Type.Literal('relates'),
]);
export type WorkItemLinkKind = Static<typeof WorkItemLinkKind>;

/** A link between two items of a workspace, across projects or none; one per pair of items, whatever the kind and direction. */
export const WorkItemLink = /* @__PURE__ */ Type.Object({
  id: Uuid,
  kind: WorkItemLinkKind,
  sourceId: Uuid,
  targetId: Uuid,
});
export type WorkItemLink = Static<typeof WorkItemLink>;

/**
 * An item at a link's end, as another project draws it (design §6.29): its key (`null` in no project), title, state and its
 * start and due days (D-397: a dependency arrow reaches it on Timeline), and its project's id and name with whether it is archived ("(archived project)" beside it), so it is named without
 * opening it.
 */
export const LinkedItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  title: /* @__PURE__ */ Type.String(),
  state: WorkItemState,
  startsOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  projectName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  archived: /* @__PURE__ */ Type.Boolean(),
});
export type LinkedItem = Static<typeof LinkedItem>;

/** One line of an item's Dependencies: the link, to remove it by, and the item at its other end. */
export const WorkItemLinkEntry = /* @__PURE__ */ Type.Object({
  linkId: Uuid,
  item: LinkedItem,
});
export type WorkItemLinkEntry = Static<typeof WorkItemLinkEntry>;

/**
 * `GET /api/workspaces/:workspaceId/work-items/:itemId/links` — the item's Dependencies (design §6.29): what it blocks, what blocks
 * it, and what it is related to, each by the other item's due day (undated last) and then its id. At most
 * `WORK_ITEM_LINKS_PER_ITEM_MAX` in all. Kept off `WorkItem`, which every list carries, as following is.
 */
export const WorkItemLinks = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  blocks: /* @__PURE__ */ Type.Array(WorkItemLinkEntry),
  blockedBy: /* @__PURE__ */ Type.Array(WorkItemLinkEntry),
  related: /* @__PURE__ */ Type.Array(WorkItemLinkEntry),
});
export type WorkItemLinks = Static<typeof WorkItemLinks>;

/**
 * `POST /api/workspaces/:workspaceId/work-items/:itemId/links` — a link from this item to `otherId`: `blocks` (this blocks the
 * other), `blocked_by` (the other blocks this) or `relates`. `201` with the `WorkItemLink`.
 */
export const CreateWorkItemLinkRequest = /* @__PURE__ */ FromClient({
  kind: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Literal('blocks'),
    /* @__PURE__ */ Type.Literal('blocked_by'),
    /* @__PURE__ */ Type.Literal('relates'),
  ]),
  otherId: Uuid,
});
export type CreateWorkItemLinkRequest = Static<typeof CreateWorkItemLinkRequest>;

/** An item a refusal or a list names by its key and title: a blocker, a step of a cycle's path. */
export const NamedItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  title: /* @__PURE__ */ Type.String(),
});
export type NamedItem = Static<typeof NamedItem>;

/** Why a row of the keyset lists is blocked (design §6.29): how many open blockers it has, and the first by due date. */
export const BlockedBy = /* @__PURE__ */ Type.Object({
  count: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
  first: NamedItem,
});
export type BlockedBy = Static<typeof BlockedBy>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/items` — every item of the project, in the order they were made (by id),
 * in one answer: not paged, bounded by `WORK_ITEMS_PER_PROJECT_MAX`. Answered with an `ETag`, and `304` with no body while
 * nothing in it changed.
 */
export const ProjectSnapshot = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  items: /* @__PURE__ */ Type.Array(SnapshotItem),
  /**
   * Every link with an end in the project (plan G2, design §6.29), by id; with `linkedItems`, what `blockedIds` derives the
   * Blocked chip from. Always sent by the server; optional so a snapshot a client puts together of its own (No project's) needs
   * none.
   */
  links: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(WorkItemLink)),
  /** The items of other projects, or of none, at the far end of those links, by id. Sent and optional as `links`. */
  linkedItems: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(LinkedItem)),
  /**
   * The project's labels in its order (D-439), which an item's `labelRefs` count into. Sent by the server, empty for a project
   * with none; optional as `links`.
   */
  labels: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(ProjectLabel)),
  /**
   * The project's own fields in its order, each with its options in theirs (D-457), which an item's `values` are keyed into by
   * place. Sent by the server, empty for a project with none; optional as `links`.
   */
  fields: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(ProjectField, { maxItems: FIELDS_PER_PROJECT_MAX }),
  ),
});
export type ProjectSnapshot = Static<typeof ProjectSnapshot>;

/**
 * `GET /api/workspaces/:workspaceId/work-items` — newest first, keyset on `id`, and `nextCursor` is the next page's `before`;
 * in due order (`order=due`) it is the next page's `after`.
 */
export const WorkItemPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(WorkItem),
  nextCursor: /* @__PURE__ */ Type.Union([Uuid, WorkItemDueCursor, /* @__PURE__ */ Type.Null()]),
  /**
   * The page's blocked items by id, each with its open blockers' count and first (plan G2, design §6.29): an open item with an
   * open blocker. An item not named is not blocked. Read in one grouped statement over the page's ids, never per row. Always
   * sent by the server; optional so a page a client puts together of its own needs none.
   */
  blocked: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Record(/* @__PURE__ */ Type.String(), BlockedBy),
  ),
});
export type WorkItemPage = Static<typeof WorkItemPage>;

/**
 * The longest instant `completed_from` takes: nine digits of a second and an offset (`2026-12-01T00:00:00.123456789+03:00`).
 * PostgreSQL keeps microseconds, so a longer fraction says nothing more and is only work to read.
 */
export const COMPLETED_FROM_LENGTH_MAX = 35;

/**
 * An inclusive lower bound on when an item was done (`completedAt`), an instant with its offset (`Z` or `+03:00`): only done
 * work has one, so it keeps done work alone, as My work's Done lately asks it (plan G4.4). The server refuses one that names
 * no moment (`2026-02-30T…`, an hour of 24, the year 0000), which the format's pattern alone lets through.
 */
export const CompletedFrom = /* @__PURE__ */ Type.String({
  format: 'date-time',
  maxLength: COMPLETED_FROM_LENGTH_MAX,
});

/**
 * The list's filters, each narrowing the last: `due_from` and `due_to` are days, both included; `completed_from` an instant,
 * included. Newest first unless `order=due`:
 * by due day, then by id (the order items were made in), the undated last — My work's and the calendar's order. `before` goes on
 * from a page newest first, `after` from a page in due order; neither is taken in the other order.
 */
export const WorkItemQuery = /* @__PURE__ */ FromClient({
  /** `none`: the items in no project, every migrated issue among them; an id: that project's items. */
  project: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.Literal('none'), Uuid]),
  ),
  state: /* @__PURE__ */ Type.Optional(WorkItemState),
  status: /* @__PURE__ */ Type.Optional(Uuid),
  priority: /* @__PURE__ */ Type.Optional(WorkItemPriority),
  /** `me`: the caller's own. */
  assignee: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.Literal('me'), Uuid]),
  ),
  parent: /* @__PURE__ */ Type.Optional(Uuid),
  /** An item's key (`IZM-14`): the one item it names in the workspace, archived project or not, or none (design §6.26). */
  key: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ pattern: WORK_ITEM_KEY_PATTERN }),
  ),
  due_from: /* @__PURE__ */ Type.Optional(Day),
  due_to: /* @__PURE__ */ Type.Optional(Day),
  completed_from: /* @__PURE__ */ Type.Optional(CompletedFrom),
  order: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Literal('due')),
  /** `true`: only the blocked items, open with an open blocker (plan G2); `false` is every item, as without it. */
  blocked: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  before: /* @__PURE__ */ Type.Optional(Uuid),
  after: /* @__PURE__ */ Type.Optional(WorkItemDueCursor),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({
      minimum: 1,
      maximum: PAGE_LIMIT.max,
      default: PAGE_LIMIT.default,
    }),
  ),
});
export type WorkItemQuery = Static<typeof WorkItemQuery>;

/**
 * One line a person can read as it is: no newline, control or bidi override, which spoof `gpj<RLO>exe`. Its length is in
 * characters, code points as JSON Schema counts a string's length and the table's `char_length` does: the API judges it so,
 * where TypeBox alone would count UTF-16 units and take half as many emoji.
 */
export const ItemTitle = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: WORK_ITEM_TITLE_MAX,
  format: 'name',
});
/** Text that may span lines, and that the database can store: no NUL, no lone surrogate. Its length is in characters too. */
export const ItemBody = /* @__PURE__ */ Type.String({
  maxLength: WORK_ITEM_BODY_MAX,
  format: 'plain-text',
});

/** An item's labels as a request gives them (D-439): whole and in order, each once. */
const GivenLabelIds = /* @__PURE__ */ Type.Array(Uuid, {
  maxItems: LABELS_PER_ITEM_MAX,
  uniqueItems: true,
});

/**
 * `POST /api/workspaces/:workspaceId/work-items` — a new item; the body defaults to empty, the assignee to nobody, the due day to
 * none, the priority to `none`. In no project it is open. In a project its type defaults to the project's first that holds no others, its status to the
 * first open one, and its state is its status's category; a type, a status or a parent is only given with the project.
 *
 * `id` is a UUIDv7 the client made: the same person asking again under it is answered the item it made, as it stands (`200`), so a
 * try again after a lost answer makes one. Without it the server gives one, and two requests make two items.
 */
export const CreateWorkItemRequest = /* @__PURE__ */ FromClient({
  id: /* @__PURE__ */ Type.Optional(Uuid),
  title: ItemTitle,
  body: /* @__PURE__ */ Type.Optional(ItemBody),
  /** How the body is written; `plain` when not given. */
  bodyFormat: /* @__PURE__ */ Type.Optional(WorkItemBodyFormat),
  priority: /* @__PURE__ */ Type.Optional(WorkItemPriority),
  assigneeId: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  ),
  projectId: /* @__PURE__ */ Type.Optional(Uuid),
  typeId: /* @__PURE__ */ Type.Optional(Uuid),
  statusId: /* @__PURE__ */ Type.Optional(Uuid),
  parentId: /* @__PURE__ */ Type.Optional(Uuid),
  /** On or before the due day when both are given (D-397): a drag-create or a quick add on Timeline and Calendar is one write. */
  startsOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
  dueOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
  /** The values it starts with in its project's fields, by the rules of a change's (`UpdateWorkItemRequest`); none in no project. */
  fieldValues: /* @__PURE__ */ Type.Optional(GivenFieldValues),
  /** The labels it starts with, in order, by the rules of a change's (`UpdateWorkItemRequest`); none in no project. */
  labelIds: /* @__PURE__ */ Type.Optional(GivenLabelIds),
});
export type CreateWorkItemRequest = Static<typeof CreateWorkItemRequest>;

/**
 * `PATCH /api/workspaces/:workspaceId/work-items/:itemId` — what is given changes, at least one field. A status or a state, not
 * both: in a project a state is its first status of that category. A project moves the item (design §6.1), `null` out of every
 * project, and a status or a parent given with it is the destination's.
 */
export const UpdateWorkItemRequest = /* @__PURE__ */ FromClient(
  {
    title: /* @__PURE__ */ Type.Optional(ItemTitle),
    body: /* @__PURE__ */ Type.Optional(ItemBody),
    /** How the body given with it is written; a body without it keeps the item's format, and it is refused without a body. */
    bodyFormat: /* @__PURE__ */ Type.Optional(WorkItemBodyFormat),
    state: /* @__PURE__ */ Type.Optional(WorkItemState),
    priority: /* @__PURE__ */ Type.Optional(WorkItemPriority),
    /** A status id of the item's project, named as the list's filter names it. */
    status: /* @__PURE__ */ Type.Optional(Uuid),
    assigneeId: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    ),
    parentId: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    ),
    projectId: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    ),
    /**
     * A reorder (design §6.28): the sibling the item goes right after, under the parent it has or the one given with it, `null`
     * for the first place. A sibling that is not one there, or no longer exists, is `400` on `after`. A reorder is the item's
     * place, not its content: alone, it leaves `updatedAt` and `updatedBy` as they were.
     */
    after: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    ),
    dueOn: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
    ),
    /** On or before the due day, the one given or the one it has. */
    startsOn: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
    ),
    estimateMinutes: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([
        /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: ESTIMATE_MAX_MINUTES }),
        /* @__PURE__ */ Type.Null(),
      ]),
    ),
    /**
     * The labels the item wears, whole and in order, replacing those it had; `[]` takes them all off (D-439). Each a label of the
     * item's project, the one it is moved to when given with `projectId`, else `400` on `labelIds`; an item in no project wears
     * none. A change of them is a change of the item: it moves `updatedAt` and `updatedBy` as any other does.
     */
    labelIds: /* @__PURE__ */ Type.Optional(GivenLabelIds),
    /**
     * Values of the item's project's fields, by field id, only the fields named (D-457): a value as its field's kind takes it
     * (`fieldValueFits`), and `null` clears any field (`false` a checkbox, `[]` a multi-select). Each a field of the project the
     * item is in after the change, and each value one of its kind, else `400` on `fieldValues`; an item in no project holds none.
     * A change of a value is a change of the item; a value given as it is changes nothing.
     */
    fieldValues: /* @__PURE__ */ Type.Optional(GivenFieldValues),
    /**
     * The item's `updatedAt` as the caller read it: when it was changed since, the change is `409 WORK_ITEM_CHANGED` and lands
     * nowhere, and the caller reads the item again (design §6.25). Without it the last write wins.
     */
    expectedUpdatedAt: /* @__PURE__ */ Type.Optional(Timestamp),
    /**
     * Finishing an item over an open blocker anyway (design §6.12), by the project's lead or whoever holds
     * `projects.override-block`: the reason is posted on the item as a comment of kind `override_reason`. Read only by a change
     * that finishes a blocked item; with no open blocker the change lands as it would without it and nothing is posted.
     */
    override: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Object(
        {
          reason: /* @__PURE__ */ Type.String({
            minLength: 1,
            maxLength: OVERRIDE_REASON_MAX,
            format: 'plain-text',
          }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { minProperties: 1 },
);
export type UpdateWorkItemRequest = Static<typeof UpdateWorkItemRequest>;

/** What a comment is: one a person wrote, or the reason an item was finished over an open blocker (design §6.12). */
export const WorkItemCommentKind = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('comment'),
  /* @__PURE__ */ Type.Literal('override_reason'),
]);
export type WorkItemCommentKind = Static<typeof WorkItemCommentKind>;

/**
 * A comment of an item (D-366, design §6.16): plain text, a mention written in it as `<@` and a member's id and `>`, which the
 * web draws as the person's name. `authorId` is `null` for an account deleted for good; an erased one stays, anonymised.
 */
export const WorkItemComment = /* @__PURE__ */ Type.Object({
  id: Uuid,
  itemId: Uuid,
  kind: WorkItemCommentKind,
  authorId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  body: /* @__PURE__ */ Type.String(),
  createdAt: Timestamp,
  /** When its author last changed it; `null` while it is as written. */
  editedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
});
export type WorkItemComment = Static<typeof WorkItemComment>;

/** `GET …/work-items/:itemId/comments` — oldest first, keyset on `id`; `nextCursor` is the next page's `after`. */
export const WorkItemCommentPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(WorkItemComment),
  nextCursor: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type WorkItemCommentPage = Static<typeof WorkItemCommentPage>;

export const WorkItemCommentQuery = /* @__PURE__ */ FromClient({
  after: /* @__PURE__ */ Type.Optional(Uuid),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({
      minimum: 1,
      maximum: PAGE_LIMIT.max,
      default: PAGE_LIMIT.default,
    }),
  ),
});
export type WorkItemCommentQuery = Static<typeof WorkItemCommentQuery>;

const CommentBody = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: WORK_ITEM_COMMENT_MAX,
  format: 'plain-text',
});

/** `POST …/work-items/:itemId/comments` and `PATCH …/work-item-comments/:commentId` — the comment's words. */
export const WriteCommentRequest = /* @__PURE__ */ FromClient({ body: CommentBody });
export type WriteCommentRequest = Static<typeof WriteCommentRequest>;

/** `GET …/work-items/:itemId/follow` — whether the caller follows the item. */
export const WorkItemFollow = /* @__PURE__ */ Type.Object({
  following: /* @__PURE__ */ Type.Boolean(),
});
export type WorkItemFollow = Static<typeof WorkItemFollow>;

/** The longest name of a project: one line, as the sidebar and the overview show it. */
export const PROJECT_NAME_MAX = 120;
/** The longest description of a project, in characters: as long as an item's body. */
export const PROJECT_DESCRIPTION_MAX = 10_000;
/**
 * What a type is drawn as, one glyph each; the database holds a type to the same list (`project_types_glyph_known`, in
 * projects' migration `0003`, widened with `epic` by `0006`).
 */
export const WORK_ITEM_GLYPHS = [
  'item',
  'task',
  'bug',
  'milestone',
  'stage',
  'document',
  'epic',
] as const;
export const WorkItemGlyph = /* @__PURE__ */ Type.Union(
  WORK_ITEM_GLYPHS.map((glyph) => /* @__PURE__ */ Type.Literal(glyph)),
);
export type WorkItemGlyph = Static<typeof WorkItemGlyph>;

const ProjectName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: PROJECT_NAME_MAX,
  format: 'name',
});
/** Capitals and digits, a letter first, two to ten (`projects-keys.ts`); another project of the workspace's is `400` on `key`. */
const ProjectKey = /* @__PURE__ */ Type.String({ pattern: PROJECT_KEY_PATTERN });
const ProjectDescription = /* @__PURE__ */ Type.String({
  maxLength: PROJECT_DESCRIPTION_MAX,
  format: 'plain-text',
});
const ShapeName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: PROJECT_SHAPE_NAME_MAX,
  format: 'name',
});

/** A type of a project's items: its own, copied from a template. `contains`: an item of it holds others, and is a gate. */
export const ProjectType = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  position: /* @__PURE__ */ Type.Integer(),
  glyph: WorkItemGlyph,
  contains: /* @__PURE__ */ Type.Boolean(),
});
export type ProjectType = Static<typeof ProjectType>;

export const STATUS_GLYPHS = ['dashed', 'half', 'three_quarters', 'check'] as const;
export const StatusGlyph = /* @__PURE__ */ Type.Union(
  STATUS_GLYPHS.map((glyph) => /* @__PURE__ */ Type.Literal(glyph)),
);
export type StatusGlyph = Static<typeof StatusGlyph>;

/** A status's tone and glyph. */
export interface StatusLook {
  readonly tone: StatusTone;
  readonly glyph: StatusGlyph;
}

/**
 * The look a status takes when none is given (a template's that names none, a new status of a PUT, every status made before
 * looks, `projects/0014`), by its place among the statuses of its category, in order: a done status is green with a check;
 * the first open is neutral with a dashed ring; the last open, of three or more, is violet at three quarters; any other open
 * is blue at half. One look per status given, in the order given.
 */
export const statusLooks = (
  statuses: readonly { readonly category: WorkItemState }[],
): StatusLook[] => {
  const opens = statuses.filter((status) => status.category === 'open').length;
  let place = 0;
  return statuses.map((status): StatusLook => {
    if (status.category === 'done') return { tone: 'green', glyph: 'check' };
    place += 1;
    if (place === 1) return { tone: 'neutral', glyph: 'dashed' };
    if (place === opens && opens >= 3) return { tone: 'violet', glyph: 'three_quarters' };
    return { tone: 'blue', glyph: 'half' };
  });
};

/**
 * A status's work-in-progress limit (D-396, `projects/0028`): how many cards its Board column may hold, 1 to 99, or none. A
 * card is an item whose type holds no others, as the Board draws them; a stage is not counted. `soft` only warns past it;
 * `hard` has the server refuse a make, a change of status or state, or a move from another project that would put one card
 * more into a status already at or over it (`409 WIP_LIMIT_REACHED`). A limit lowered below the count is kept: the status is
 * over it until cards leave.
 */
export const WIP_LIMIT_MIN = 1;
export const WIP_LIMIT_MAX = 99;
export const WipLimit = /* @__PURE__ */ Type.Integer({
  minimum: WIP_LIMIT_MIN,
  maximum: WIP_LIMIT_MAX,
});
export const STATUS_WIP_MODES = ['soft', 'hard'] as const;
export const WipMode = /* @__PURE__ */ Type.Union(
  STATUS_WIP_MODES.map((mode) => /* @__PURE__ */ Type.Literal(mode)),
);
export type WipMode = Static<typeof WipMode>;

/** A status of a project's items. Its `category` is what every derived rule reads; its name and look are what a person sees. */
export const ProjectStatus = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  position: /* @__PURE__ */ Type.Integer(),
  category: WorkItemState,
  tone: StatusTone,
  glyph: StatusGlyph,
  /** `null` for no limit. */
  wipLimit: /* @__PURE__ */ Type.Union([WipLimit, /* @__PURE__ */ Type.Null()]),
  wipMode: WipMode,
});
export type ProjectStatus = Static<typeof ProjectStatus>;

const projectFields = {
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  /** Its key (`IZM`, design §6.26), one in its workspace: an item's key is it and the item's `number`. */
  key: /* @__PURE__ */ Type.String(),
  description: /* @__PURE__ */ Type.String(),
  /** Who signs its gates off; `null` for nobody. */
  leadId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  startsOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** When it was put away; `null` while it is in use. */
  archivedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  /** The name of the template it was made from, in the words it had then: not a key. */
  templateName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  createdBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

/** A project as a list shows it: no health, which only the overview derives (design §6.4). */
export const Project = /* @__PURE__ */ Type.Object(projectFields);
export type Project = Static<typeof Project>;

/**
 * A project's work counted (design §6.26): its tasks and sub-tasks, never a container (`projectHealth`'s one definition), the
 * open and the done; and when a project whose every item, its stages too, is done was finished, its last item's finish, `null`
 * while one is open or it has none.
 */
export const ProjectItemCounts = /* @__PURE__ */ Type.Object({
  total: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  open: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  done: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  finishedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
});
export type ProjectItemCounts = Static<typeof ProjectItemCounts>;

/** A project with its types and statuses, each in its order, and its items counted: what one project's routes answer. */
export const ProjectDetail = /* @__PURE__ */ Type.Object({
  ...projectFields,
  types: /* @__PURE__ */ Type.Array(ProjectType),
  statuses: /* @__PURE__ */ Type.Array(ProjectStatus),
  itemCounts: ProjectItemCounts,
  /**
   * The current members the project names (its lead, its items' assignees, makers and last changers, its comments' authors, its
   * person fields' people), told to whoever sees the project: a guest's members list holds only the people of their
   * conversations, and a name is no secret once the project shows the id. One who left is not here. Sent by every server
   * that has it; absent from an older one.
   */
  people: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(User)),
  /**
   * Those a person field still names who are no longer of the team (D-457 §10 keeps the value): what a field's cell and the
   * item panel name them from; anywhere else they read as a former member. An erased account is here as the deleted user,
   * never as it was called. Absent from an older server.
   */
  formerPeople: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(User)),
  /** How many fields of its own the project has (D-457), known before its snapshot is read. Absent from an older server. */
  fieldCount: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: FIELDS_PER_PROJECT_MAX }),
  ),
});
export type ProjectDetail = Static<typeof ProjectDetail>;

/** `GET /api/workspaces/:workspaceId/projects` — newest first, keyset on `id`; `nextCursor` is the next page's `before`. */
export const ProjectPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(Project),
  nextCursor: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type ProjectPage = Static<typeof ProjectPage>;

export const ProjectQuery = /* @__PURE__ */ FromClient({
  /** `true`: only the archived; otherwise only those in use. */
  archived: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  before: /* @__PURE__ */ Type.Optional(Uuid),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({
      minimum: 1,
      maximum: PAGE_LIMIT.max,
      default: PAGE_LIMIT.default,
    }),
  ),
});
export type ProjectQuery = Static<typeof ProjectQuery>;

/**
 * `POST /api/workspaces/:workspaceId/projects` — a project, its types and statuses copied from the template named: a
 * shipped one by its key (`simple-list`). The lead defaults to nobody; the dates to none; the key to the one its name makes
 * (`projectKeyFrom`), with the smallest number from 2 when another project of the workspace holds that.
 *
 * `id` is a UUIDv7 the client made: the same person asking again under it is answered the project it made, as it stands (`200`),
 * so a try again after a lost answer makes one. Without it the server gives one, and two requests make two projects.
 */
export const CreateProjectRequest = /* @__PURE__ */ FromClient({
  id: /* @__PURE__ */ Type.Optional(Uuid),
  templateId: /* @__PURE__ */ Type.String({ minLength: 1, maxLength: 64 }),
  name: ProjectName,
  key: /* @__PURE__ */ Type.Optional(ProjectKey),
  leadId: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  ),
  startsOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
  dueOn: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  ),
  /**
   * The language the template's words are copied in: the one the person's screen shows, which the browser holds. Without it,
   * the language stored for the person, else English. Stored as plain words, the project's from then on.
   */
  locale: /* @__PURE__ */ Type.Optional(PushLocale),
});
export type CreateProjectRequest = Static<typeof CreateProjectRequest>;

/** `PATCH /api/workspaces/:workspaceId/projects/:projectId` — what is given changes, at least one field. */
export const UpdateProjectRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(ProjectName),
    /** Its items' keys change with it: a key written down before names nothing after (design §6.26). */
    key: /* @__PURE__ */ Type.Optional(ProjectKey),
    description: /* @__PURE__ */ Type.Optional(ProjectDescription),
    leadId: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    ),
    startsOn: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
    ),
    dueOn: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
    ),
    archived: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  },
  { minProperties: 1 },
);
export type UpdateProjectRequest = Static<typeof UpdateProjectRequest>;

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId/types` — the whole list in its order. A row with an `id` is that
 * type kept; one without is new; one left out is removed.
 */
export const PutProjectTypesRequest = /* @__PURE__ */ FromClient({
  types: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({
      id: /* @__PURE__ */ Type.Optional(Uuid),
      name: ShapeName,
      glyph: WorkItemGlyph,
      contains: /* @__PURE__ */ Type.Boolean(),
    }),
    { minItems: 1 },
  ),
});
export type PutProjectTypesRequest = Static<typeof PutProjectTypesRequest>;

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId/statuses` — the whole list in its order, as the types'. A status kept
 * without a `tone` or a `glyph` keeps the one it has; a new one without takes the one `statusLooks` gives its place. So with
 * its work-in-progress limit (D-396): left out, a kept status keeps its `wipLimit` and `wipMode` and a new one has none and
 * `soft`; `wipLimit: null` clears the limit.
 */
export const PutProjectStatusesRequest = /* @__PURE__ */ FromClient({
  statuses: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ FromClient({
      id: /* @__PURE__ */ Type.Optional(Uuid),
      name: ShapeName,
      category: WorkItemState,
      tone: /* @__PURE__ */ Type.Optional(StatusTone),
      glyph: /* @__PURE__ */ Type.Optional(StatusGlyph),
      wipLimit: /* @__PURE__ */ Type.Optional(
        /* @__PURE__ */ Type.Union([WipLimit, /* @__PURE__ */ Type.Null()]),
      ),
      wipMode: /* @__PURE__ */ Type.Optional(WipMode),
    }),
    { minItems: 1 },
  ),
});
export type PutProjectStatusesRequest = Static<typeof PutProjectStatusesRequest>;

/**
 * `GET /api/workspaces/:workspaceId/project-overview?today=&detail=` — `today` is the viewer's own date (design §6.4); `detail=cause`
 * adds each row's `cause`, the chains read for it (design §6.15's second depth), which the Overview screen asks for and the
 * sidebar and a project's head do not.
 */
export const OverviewQuery = /* @__PURE__ */ FromClient({
  today: Day,
  detail: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Literal('cause')),
});
export type OverviewQuery = Static<typeof OverviewQuery>;

/** A project's health, derived by `projectHealth` (`./projects-health`) and never stored. */
export const OverviewHealth = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('late'),
  /* @__PURE__ */ Type.Literal('at_risk'),
  /* @__PURE__ */ Type.Literal('on_track'),
  /* @__PURE__ */ Type.Literal('done'),
]);

/** The rule that set the health, with the values its words need: `HealthReason` on the wire. */
export const OverviewReason = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('stage_overdue'),
    stage: /* @__PURE__ */ Type.String(),
    date: Day,
    /** Its open items, at both levels below it (design §6.26). */
    open: /* @__PURE__ */ Type.Integer(),
  }),
  /* @__PURE__ */ Type.Object({ code: /* @__PURE__ */ Type.Literal('project_overdue'), date: Day }),
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('items_overdue'),
    count: /* @__PURE__ */ Type.Integer(),
    /** The earliest date of those missed, and the title of the item due then; `null` when not known (design §6.26). */
    date: Day,
    title: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  }),
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('stage_due_soon'),
    stage: /* @__PURE__ */ Type.String(),
    days: /* @__PURE__ */ Type.Integer(),
    open: /* @__PURE__ */ Type.Integer(),
  }),
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('blocked_by_late'),
    /** The project's item that waits, the overdue item of another project it waits on, and that one's project. */
    item: /* @__PURE__ */ Type.String(),
    blocker: /* @__PURE__ */ Type.String(),
    /** `null`: the blocker is in no project. */
    project: /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.String(),
      /* @__PURE__ */ Type.Null(),
    ]),
    /** Whether the blocker's project is archived. */
    archived: /* @__PURE__ */ Type.Boolean(),
    days: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
  }),
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('short_of_time'),
    scope: /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('stage'),
      /* @__PURE__ */ Type.Literal('project'),
    ]),
    /** The current stage's title; `null` when the project is the scope. */
    stage: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
    /** The estimated work left, and the working time before the date (`WORKDAY_MINUTES` a working day a person). */
    needMinutes: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    haveMinutes: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    /** Open items in scope with no estimate, said and never counted as none. */
    unestimated: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  }),
  /* @__PURE__ */ Type.Object({
    code: /* @__PURE__ */ Type.Literal('project_due_soon'),
    days: /* @__PURE__ */ Type.Integer(),
    open: /* @__PURE__ */ Type.Integer(),
  }),
  /* @__PURE__ */ Type.Object({ code: /* @__PURE__ */ Type.Literal('all_done') }),
]);

/** An item a blocked item waits on, with its project: `null` for an item in no project (design §6.15). */
export const OverviewBlocker = /* @__PURE__ */ Type.Object({
  id: Uuid,
  title: /* @__PURE__ */ Type.String(),
  projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  projectName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  projectArchived: /* @__PURE__ */ Type.Boolean(),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
});
export type OverviewBlocker = Static<typeof OverviewBlocker>;

/**
 * What one blocked item of the project waits on (`HealthCause`): the last step of its chain, the one most days late, with how
 * many steps lie before it and its days late against the viewer's today (negative: days left; `null`: undated).
 */
export const OverviewCause = /* @__PURE__ */ Type.Object({
  item: /* @__PURE__ */ Type.Object({ id: Uuid, title: /* @__PURE__ */ Type.String() }),
  blocker: OverviewBlocker,
  via: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  daysLate: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer(),
    /* @__PURE__ */ Type.Null(),
  ]),
});
export type OverviewCause = Static<typeof OverviewCause>;

/**
 * One project of the overview, against the viewer's today. `date` is the one that set the health (the earliest missed date
 * when late, else the current stage's, else the project's); `daysOver` is today less it, positive when late, `null` without
 * a date and when done. `stage` is the current stage's title: the open container due first, `stageDueOn` its date; `dueOn` is
 * the project's own due date, which the table's Due column shows.
 */
export const OverviewRow = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  name: /* @__PURE__ */ Type.String(),
  leadId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  health: OverviewHealth,
  reason: /* @__PURE__ */ Type.Union([OverviewReason, /* @__PURE__ */ Type.Null()]),
  stage: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  /** The current stage's own due date, `null` without a current stage or a date on it. */
  stageDueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** The project's own due date, as set on it; `null` when it has none. Never the date that set the health. */
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  date: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  daysOver: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Integer(),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** Its open work: open items that hold no others, tasks and sub-tasks; a stage is never counted (`projectHealth`). */
  openItems: /* @__PURE__ */ Type.Integer(),
  /** Its open work past its date. */
  overdueItems: /* @__PURE__ */ Type.Integer(),
  /**
   * Its work, and the done part of it, containers never counted: a project with none says it has no items yet, a project of
   * stages and no task included (design §6.26).
   */
  totalItems: /* @__PURE__ */ Type.Integer(),
  doneItems: /* @__PURE__ */ Type.Integer(),
  /**
   * Its containers (stages, epics, milestones), open or done: never work, but what tells a project with stages and no task yet
   * ("No tasks yet") from one with nothing at all ("No items yet").
   */
  containerItems: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  /** When a project that is done was finished, its last item's finish; `null` for any other (design §6.26). */
  finishedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  /**
   * What one blocked item waits on (design §6.15), on any health; `null` when nothing is blocked. Only with `detail=cause`:
   * absent from the sidebar's and the head's depth, and from an older server.
   */
  cause: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([OverviewCause, /* @__PURE__ */ Type.Null()]),
  ),
});
export type OverviewRow = Static<typeof OverviewRow>;

/**
 * Every project in use, in the overview's order, in one answer: bounded by `PROJECTS_PER_WORKSPACE_MAX`, and sorted by
 * derived values no keyset follows. `noProjectCount` and `myOpenCount` are what the sidebar's No project and My work show.
 */
export const ProjectOverview = /* @__PURE__ */ Type.Object({
  rows: /* @__PURE__ */ Type.Array(OverviewRow),
  /** Every item in no project, open or done: the No project list's length. */
  noProjectCount: /* @__PURE__ */ Type.Integer(),
  /** The caller's open work, in no project or in one in use: a container given to them is not counted. */
  myOpenCount: /* @__PURE__ */ Type.Integer(),
  /** The rows' leads who are current members, by name, as `ProjectDetail.people` tells them; absent from an older server. */
  people: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Array(User)),
  /**
   * Every key the workspace's projects hold, archived ones too, in order: a new project's dialog suggests a key none holds
   * (`uniqueProjectKey`), as the server would make it. Absent from an older server.
   */
  takenKeys: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.String()),
  ),
});
export type ProjectOverview = Static<typeof ProjectOverview>;

const TemplateKey = /* @__PURE__ */ Type.String({ minLength: 1, maxLength: 64 });

const OffsetDays = /* @__PURE__ */ Type.Integer({ minimum: 0 });

/** An option of a template's field: its name, and its tone (`neutral` when not given, as the API makes one). */
const TemplateFieldOption = /* @__PURE__ */ Type.Object({
  name: FieldName,
  tone: /* @__PURE__ */ Type.Optional(StatusTone),
});

/**
 * A field of a template (version 3, D-457 point 14): its definition, a number's look, a select's or a multi-select's options
 * in their order; never a value, which is an item's, and a template's items are new.
 */
const TemplateField = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({
    key: TemplateKey,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Literal('number'),
    number: FieldNumberFormat,
  }),
  /* @__PURE__ */ Type.Object({
    key: TemplateKey,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Union(
      OPTION_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
    options: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Array(TemplateFieldOption, { maxItems: FIELD_OPTIONS_MAX }),
    ),
  }),
  /* @__PURE__ */ Type.Object({
    key: TemplateKey,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Union(
      PLAIN_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
  }),
]);

/**
 * A template (design §6.2), version 3 (D-457): types and statuses, and ready-made items, each named by a key of the template's
 * own, nested up to three levels by their parents' keys. An item's dates are offsets in days from the project's start, since
 * calendar dates mean nothing for the next project, and its estimate is whole minutes; its links join two of its items, one
 * blocking the other or the two related; its fields are the project's own fields, with their options. Version 1 is read as
 * version 2 without starts, estimates and links, and version 2 as version 3 without fields. A new version, not only a new
 * member, so that a reader of version 2, which would pass `fields` over unread, refuses a stored definition with them rather
 * than make a project without them (D-457 point 14); nothing stores or reads one yet, and the shipped templates carry no
 * version. Copied whole, never referenced; what the schema cannot say is `templateDefinitionProblems`'.
 */
export const TemplateDefinition = /* @__PURE__ */ Type.Object({
  version: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Literal(1),
    /* @__PURE__ */ Type.Literal(2),
    /* @__PURE__ */ Type.Literal(3),
  ]),
  types: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Object({
      key: TemplateKey,
      name: ShapeName,
      glyph: WorkItemGlyph,
      contains: /* @__PURE__ */ Type.Boolean(),
    }),
  ),
  statuses: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Object({
      key: TemplateKey,
      name: ShapeName,
      category: WorkItemState,
      // Without, the look `statusLooks` gives its place (design §6.26).
      tone: /* @__PURE__ */ Type.Optional(StatusTone),
      glyph: /* @__PURE__ */ Type.Optional(StatusGlyph),
    }),
  ),
  items: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Object({
      key: TemplateKey,
      typeKey: TemplateKey,
      title: ItemTitle,
      body: /* @__PURE__ */ Type.Optional(ItemBody),
      parentKey: /* @__PURE__ */ Type.Optional(TemplateKey),
      startOffsetDays: /* @__PURE__ */ Type.Optional(OffsetDays),
      dueOffsetDays: /* @__PURE__ */ Type.Optional(OffsetDays),
      estimateMinutes: /* @__PURE__ */ Type.Optional(
        /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: ESTIMATE_MAX_MINUTES }),
      ),
    }),
  ),
  // Version 2: an item blocking another, or two related, by their keys; copied as the project's links.
  links: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(
      /* @__PURE__ */ Type.Object({
        kind: /* @__PURE__ */ Type.Union([
          /* @__PURE__ */ Type.Literal('blocks'),
          /* @__PURE__ */ Type.Literal('relates'),
        ]),
        fromKey: TemplateKey,
        toKey: TemplateKey,
      }),
    ),
  ),
  // Version 3: the project's own fields, in their order (D-457 point 14).
  fields: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(TemplateField, { maxItems: FIELDS_PER_PROJECT_MAX }),
  ),
});
export type TemplateDefinition = Static<typeof TemplateDefinition>;

/** Words as a template holds them: a saved template's are the words its project had; a shipped one's are per language. */
export type TemplateWords = string | Readonly<Record<PushLocale, string>>;

/** A template's field as its rules read it, whatever words it holds (`TemplateDefinition`'s `fields`). */
export interface TemplateFieldShape {
  readonly key: string;
  readonly name: TemplateWords;
  readonly kind: FieldKind;
  /** A number's look; no other kind takes one. */
  readonly number?: FieldNumberFormat;
  /** A select's or a multi-select's options, in their order; no other kind takes any. */
  readonly options?: readonly { readonly name: TemplateWords; readonly tone?: StatusTone }[];
}

/** A link of a template: `fromKey` blocks `toKey`, or the two are related (a pair the same whichever is named first). */
export interface TemplateLink {
  readonly kind: 'blocks' | 'relates';
  readonly fromKey: string;
  readonly toKey: string;
}

/**
 * What the rules of a template read, whatever words it holds: a saved template's plain names, or a shipped one's per language.
 */
export interface TemplateShape {
  readonly types: readonly { readonly key: string; readonly contains: boolean }[];
  readonly statuses: readonly { readonly key: string; readonly category: WorkItemState }[];
  readonly items: readonly {
    readonly key: string;
    readonly typeKey: string;
    readonly parentKey?: string;
    readonly startOffsetDays?: number;
    readonly dueOffsetDays?: number;
    readonly estimateMinutes?: number;
  }[];
  readonly links?: readonly TemplateLink[];
  readonly fields?: readonly TemplateFieldShape[];
}

/** One thing wrong with a template, by name, so a refusal can say which. */
export type TemplateProblem =
  | 'types'
  | 'statuses'
  | 'items'
  | 'size'
  | 'no-open-status'
  | 'no-done-status'
  | 'repeated-key'
  | 'unknown-key'
  | 'container-below-top'
  | 'too-deep'
  | 'offset'
  | 'estimate'
  | 'start-after-due'
  | 'link'
  | 'fields'
  | 'options'
  | 'field-settings'
  | 'field-name'
  | 'repeated-name';

/** An offset that is a whole number of days from the start, not before it. */
const isOffset = (days: number | undefined): boolean =>
  days === undefined || (Number.isInteger(days) && days >= 0);

const hasRepeats = (keys: readonly string[]): boolean => new Set(keys).size !== keys.length;

/**
 * Whether a template's links break a rule a link's write holds (design §6.12): a link to itself, a second link of a pair either
 * way, more than `WORK_ITEM_LINKS_PER_ITEM_MAX` on an item, a blocking link between an item and one above or under it, or a cycle
 * in the wait graph (the blocking links and every child to its parent). Links naming no item are `unknown-key`'s, and skipped.
 */
const hasBadLink = (
  links: readonly TemplateLink[],
  parentOf: ReadonlyMap<string, string | undefined>,
): boolean => {
  const known = links.filter((link) => parentOf.has(link.fromKey) && parentOf.has(link.toKey));
  if (known.some((link) => link.fromKey === link.toKey)) return true;
  if (hasRepeats(known.map((link) => [link.fromKey, link.toKey].toSorted().join('\n'))))
    return true;
  const counts = new Map<string, number>();
  for (const key of known.flatMap((link) => [link.fromKey, link.toKey]))
    counts.set(key, (counts.get(key) ?? 0) + 1);
  if ([...counts.values()].some((count) => count > WORK_ITEM_LINKS_PER_ITEM_MAX)) return true;
  // The wait graph's edges out of each item: the items it blocks, and its parent.
  const next = new Map<string, string[]>();
  for (const [key, parent] of parentOf) next.set(key, parent === undefined ? [] : [parent]);
  const blocking = known.filter((link) => link.kind === 'blocks');
  for (const link of blocking) next.get(link.fromKey)?.push(link.toKey);
  /** Whether `goal` is reached from `start` (a bounded walk: a loop of parents is `too-deep`'s, never walked twice). */
  const reaches = (
    start: string,
    goal: string,
    edges: ReadonlyMap<string, readonly string[]>,
  ): boolean => {
    const seen = new Set<string>();
    const frontier = [start];
    for (let at = frontier.pop(); at !== undefined; at = frontier.pop()) {
      if (at === goal) return true;
      if (seen.has(at)) continue;
      seen.add(at);
      frontier.push(...(edges.get(at) ?? []));
    }
    return false;
  };
  const parentsOnly = new Map(
    [...parentOf].map(([key, parent]) => [key, parent === undefined ? [] : [parent]]),
  );
  return blocking.some(
    (link) =>
      reaches(link.fromKey, link.toKey, parentsOnly) ||
      reaches(link.toKey, link.fromKey, parentsOnly) ||
      reaches(link.toKey, link.fromKey, next),
  );
};

/** The languages a shipped template's words are given in; a saved template's plain words are the same in each. */
const TEMPLATE_LANGUAGES: readonly PushLocale[] = PushLocale.anyOf.map(
  (language) => language.const,
);

const inLanguage = (words: TemplateWords, language: PushLocale): string =>
  typeof words === 'string' ? words : words[language];

/** A name's key as the API keeps it (`savedViewNameKey` of the trimmed name), in one language. */
const nameKeyIn = (words: TemplateWords, language: PushLocale): string =>
  savedViewNameKey(savedViewName(inLanguage(words, language)));

/**
 * Whether a field's or an option's name is one the API takes: of the `name` format, and, as kept, one its table holds
 * (`projects/0031`): 1 to `FIELD_NAME_MAX` characters once its edges are trimmed, and a key of at most `FIELD_NAME_KEY_MAX`.
 */
const fieldNameFits = (words: string): boolean => {
  const kept = savedViewName(words);
  // Code points, as the table's `char_length` counts them.
  const characters = Array.from(kept).length;
  const key = savedViewNameKey(kept);
  return (
    isName(words) &&
    characters >= 1 &&
    characters <= FIELD_NAME_MAX &&
    key.length >= 1 &&
    key.length <= FIELD_NAME_KEY_MAX
  );
};

const CURRENCY_CODE = /^[A-Z]{3}$/;

/**
 * Whether a field holds only the settings its kind takes, as the table's checks hold them: a number its look (whole decimals
 * to `FIELD_NUMBER_DECIMALS_MAX`, a currency's code of three capitals), a select or a multi-select options, no other kind either.
 */
const fieldSettingsFit = (field: TemplateFieldShape): boolean => {
  if (field.options !== undefined && !isOptionFieldKind(field.kind)) return false;
  if (field.kind !== 'number') return field.number === undefined;
  const look = field.number;
  if (look === undefined) return false;
  if (
    !Number.isInteger(look.decimals) ||
    look.decimals < 0 ||
    look.decimals > FIELD_NUMBER_DECIMALS_MAX
  )
    return false;
  return look.style !== 'currency' || CURRENCY_CODE.test(look.currency);
};

/** Whether two fields, or two options of one field, share a name by the API's folding, in any language. */
const hasRepeatedFieldName = (fields: readonly TemplateFieldShape[]): boolean =>
  TEMPLATE_LANGUAGES.some(
    (language) =>
      hasRepeats(fields.map((field) => nameKeyIn(field.name, language))) ||
      fields.some((field) =>
        hasRepeats((field.options ?? []).map((option) => nameKeyIn(option.name, language))),
      ),
  );

/**
 * What is wrong with a template (D-366, design §6.2): more types or statuses than a board has columns, more items than one
 * copy makes, more octets than the column holds, no open or no done status, a key used twice or naming nothing, a container
 * under another item, a fourth level (a loop of parents is deeper than any), an offset before the start or not whole days, an
 * estimate past the bound, a start after the due day, a link naming no item or breaking a link's rules. Of its fields (D-457):
 * more than a project holds, more options than a field holds, a setting its kind does not take, a name its table does not hold,
 * or one name twice by the API's folding (Turkish İ and I one letter). Each problem once, in this order; `[]` for a template that
 * is whole, which a project is made from without a database error.
 */
export const templateDefinitionProblems = (definition: TemplateShape): TemplateProblem[] => {
  const problems = new Set<TemplateProblem>();
  if (definition.types.length > TYPES_PER_PROJECT_MAX) problems.add('types');
  if (definition.statuses.length > STATUSES_PER_PROJECT_MAX) problems.add('statuses');
  if (definition.items.length > TEMPLATE_ITEMS_MAX) problems.add('items');
  if (new TextEncoder().encode(JSON.stringify(definition)).length > TEMPLATE_DEFINITION_MAX_BYTES)
    problems.add('size');
  if (!definition.statuses.some((status) => status.category === 'open'))
    problems.add('no-open-status');
  if (!definition.statuses.some((status) => status.category === 'done'))
    problems.add('no-done-status');
  const { types, statuses, items } = definition;
  if (
    hasRepeats(types.map((type) => type.key)) ||
    hasRepeats(statuses.map((status) => status.key)) ||
    hasRepeats(items.map((item) => item.key))
  )
    problems.add('repeated-key');
  const container = new Map(types.map((type) => [type.key, type.contains]));
  const byKey = new Map(items.map((item) => [item.key, item]));
  for (const item of items) {
    if (
      !container.has(item.typeKey) ||
      (item.parentKey !== undefined && !byKey.has(item.parentKey))
    )
      problems.add('unknown-key');
    if (item.parentKey !== undefined && container.get(item.typeKey) === true)
      problems.add('container-below-top');
    // The item's level, counted up its parents; past three, or round a loop, it is too deep.
    let level = 1;
    for (
      let parent = item.parentKey === undefined ? undefined : byKey.get(item.parentKey);
      parent !== undefined && level <= WORK_ITEM_DEPTH_MAX;
      parent = parent.parentKey === undefined ? undefined : byKey.get(parent.parentKey)
    )
      level += 1;
    if (level > WORK_ITEM_DEPTH_MAX) problems.add('too-deep');
    if (!isOffset(item.startOffsetDays) || !isOffset(item.dueOffsetDays)) problems.add('offset');
    if (
      item.estimateMinutes !== undefined &&
      !(
        Number.isInteger(item.estimateMinutes) &&
        item.estimateMinutes >= 0 &&
        item.estimateMinutes <= ESTIMATE_MAX_MINUTES
      )
    )
      problems.add('estimate');
    if (
      item.startOffsetDays !== undefined &&
      item.dueOffsetDays !== undefined &&
      item.startOffsetDays > item.dueOffsetDays
    )
      problems.add('start-after-due');
  }
  const links = definition.links ?? [];
  if (links.some((link) => !byKey.has(link.fromKey) || !byKey.has(link.toKey)))
    problems.add('unknown-key');
  if (hasBadLink(links, new Map(items.map((item) => [item.key, item.parentKey]))))
    problems.add('link');
  const fields = definition.fields ?? [];
  if (fields.length > FIELDS_PER_PROJECT_MAX) problems.add('fields');
  if (fields.some((field) => (field.options?.length ?? 0) > FIELD_OPTIONS_MAX))
    problems.add('options');
  if (hasRepeats(fields.map((field) => field.key))) problems.add('repeated-key');
  if (!fields.every(fieldSettingsFit)) problems.add('field-settings');
  const names = fields.flatMap((field) => [
    field.name,
    ...(field.options ?? []).map((option) => option.name),
  ]);
  if (names.some((words) => TEMPLATE_LANGUAGES.some((at) => !fieldNameFits(inLanguage(words, at)))))
    problems.add('field-name');
  if (hasRepeatedFieldName(fields)) problems.add('repeated-name');
  const order: readonly TemplateProblem[] = [
    'types',
    'statuses',
    'items',
    'size',
    'no-open-status',
    'no-done-status',
    'repeated-key',
    'unknown-key',
    'container-below-top',
    'too-deep',
    'offset',
    'estimate',
    'start-after-due',
    'link',
    'fields',
    'options',
    'field-settings',
    'field-name',
    'repeated-name',
  ];
  return order.filter((problem) => problems.has(problem));
};

/**
 * The facts projects publishes (`docs/MODULE-GUIDE.md` §5), joined to `FACTS` in `facts.ts` already. Declare each with
 * `defineFact` from `./fact-declaration`: `./facts` imports this file, so a value imported from it here is a cycle. A fact that
 * later gains a required field takes a `shape` and a `reads` for the one before it (§5, "Evolving a fact").
 */
/**
 * A status as the fact names it: as a board's column heading reads, or `null` for an item in no project. The name is held to
 * `PROJECT_SHAPE_NAME_MAX` characters (code points) where it is written; a fact's schema is checked by TypeBox, which counts
 * UTF-16 units, so its bound is the most units that many characters take (two each, outside the basic plane).
 */
const StatusName = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.String({ maxLength: PROJECT_SHAPE_NAME_MAX * 2 }),
  /* @__PURE__ */ Type.Null(),
]);

/**
 * An item's status or state was changed by a person (design §6.8, §6.9): chat posts it as a line in the item's thread, where it
 * has one. The two names are the status's at the moment of the change, so the line reads as it did then. A move into another
 * project that keeps the item's state is not a change of status. Dropped where its consumer is not run: a line nobody could post
 * then is not worth holding.
 */
export const PROJECTS_ITEM_STATUS_CHANGED = /* @__PURE__ */ defineFact({
  type: 'projects.item-status-changed',
  owner: 'projects',
  absent: 'drop',
  schema: /* @__PURE__ */ Type.Object({
    itemId: Uuid,
    /** The project the item is in after the change; `null` for none. */
    projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
    actorId: Uuid,
    fromStatus: StatusName,
    toStatus: StatusName,
    fromState: WorkItemState,
    toState: WorkItemState,
  }),
});

export const PROJECTS_FACTS: readonly FactDeclaration[] = [PROJECTS_ITEM_STATUS_CHANGED];
