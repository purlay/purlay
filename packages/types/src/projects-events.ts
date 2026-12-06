/**
 * What happened to the workspace's projects, as it happened (dashboard v1.7 §1.2, D-375): the log the Overview's "What changed",
 * the weekly review and the exports read. A line is written when the change is made, in its transaction, or by the daily date
 * check; it is never rebuilt from today's dates, so a project that recovered keeps its scare and its recovery, and a moved date
 * reads as moved.
 *
 * - **Days are the workspace's**, as on the dashboard: the week asked for is the seven days to `today` in `zone`, which a client
 *   sends as the session's `effectiveTimeZone` (the workspace's setting, else UTC), and a line's day is its moment on that calendar.
 * - **Nothing before `recordedSince` exists.** The log began then; a week that starts earlier is a week recorded in part, and the
 *   reader says so rather than filling the gap.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, User, Uuid } from './models';

const Day = /* @__PURE__ */ Type.String({ format: 'date' });
const Timestamp = /* @__PURE__ */ Type.String({ format: 'date-time' });
const UuidOrNull = /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]);

/** The most lines one page holds; a week of a busy workspace is a few hundred. */
export const PROJECT_EVENTS_PAGE_MAX = 500;

/** What a line records. */
export const PROJECT_EVENT_KINDS = [
  'health_changed',
  'finished',
  'reopened',
  'due_moved',
  'stage_due_moved',
  'item_due_moved',
  'archived',
  'restored',
] as const;
export type ProjectEventKind = (typeof PROJECT_EVENT_KINDS)[number];

/** A project's health as a line records it: the overview's, with no work yet (`empty`) told apart from on track. */
export const PROJECT_EVENT_HEALTHS = ['late', 'at_risk', 'on_track', 'empty', 'done'] as const;
export type ProjectEventHealth = (typeof PROJECT_EVENT_HEALTHS)[number];

/**
 * Why the health moved: for a worse health, the rule that set it (`projectHealth`'s reason); for a better one, a finish or a
 * reopen, the change that cleared it.
 */
export const PROJECT_EVENT_CAUSES = [
  'item_overdue',
  'stage_window',
  'stage_overdue',
  'project_window',
  'project_overdue',
  'stage_closed',
  'items_done',
  'item_reopened',
  'due_moved',
  'no_items',
] as const;
export type ProjectEventCause = (typeof PROJECT_EVENT_CAUSES)[number];

const KindSchema = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('health_changed'),
  /* @__PURE__ */ Type.Literal('finished'),
  /* @__PURE__ */ Type.Literal('reopened'),
  /* @__PURE__ */ Type.Literal('due_moved'),
  /* @__PURE__ */ Type.Literal('stage_due_moved'),
  /* @__PURE__ */ Type.Literal('item_due_moved'),
  /* @__PURE__ */ Type.Literal('archived'),
  /* @__PURE__ */ Type.Literal('restored'),
]);
const HealthSchema = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('late'),
  /* @__PURE__ */ Type.Literal('at_risk'),
  /* @__PURE__ */ Type.Literal('on_track'),
  /* @__PURE__ */ Type.Literal('empty'),
  /* @__PURE__ */ Type.Literal('done'),
]);
const CauseSchema = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('item_overdue'),
  /* @__PURE__ */ Type.Literal('stage_window'),
  /* @__PURE__ */ Type.Literal('stage_overdue'),
  /* @__PURE__ */ Type.Literal('project_window'),
  /* @__PURE__ */ Type.Literal('project_overdue'),
  /* @__PURE__ */ Type.Literal('stage_closed'),
  /* @__PURE__ */ Type.Literal('items_done'),
  /* @__PURE__ */ Type.Literal('item_reopened'),
  /* @__PURE__ */ Type.Literal('due_moved'),
  /* @__PURE__ */ Type.Literal('no_items'),
]);

export const ProjectEventsQuery = /* @__PURE__ */ FromClient({
  today: Day,
  zone: /* @__PURE__ */ Type.String({ minLength: 1, maxLength: 64 }),
  /** The page after this line, newest first. */
  before: /* @__PURE__ */ Type.Optional(Uuid),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: PROJECT_EVENTS_PAGE_MAX }),
  ),
});
export type ProjectEventsQuery = Static<typeof ProjectEventsQuery>;

/** Its number in the project its `key` names; `null` for an item in no project. */
const SubjectNumber = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Integer(),
  /* @__PURE__ */ Type.Null(),
]);

/**
 * Its key as the line names it, worked out by the server: one that exists by its key now, in whichever project it is in now (an
 * item moved since is named by its new key, not by the line's project's key and its new number); a deleted one by the number it
 * had in the line's project when the line was written, with that project's key. `null` when it has no number. Always sent by
 * the server; optional so an older server's line still reads, its key then put together from the line's project and `number`.
 */
const SubjectKey = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.String(),
  /* @__PURE__ */ Type.Null(),
]);

/**
 * The item or stage a line names. One that exists is named as it is called now (a rename shows the new name); a deleted one
 * (`deleted: true`) by its number alone, with the line's project's key (`key`), since a line keeps no title (D-375, projects/0022): a server
 * sends its `title` as `null`, and its `number` too on a line older than that record. Either way it is never read as the
 * project itself, which a line naming no item is (`subject: null`). A `title` string on a deleted one is an older server's.
 */
export const ProjectEventSubject = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({
    id: Uuid,
    deleted: /* @__PURE__ */ Type.Literal(false),
    number: SubjectNumber,
    key: /* @__PURE__ */ Type.Optional(SubjectKey),
    title: /* @__PURE__ */ Type.String(),
  }),
  /* @__PURE__ */ Type.Object({
    id: Uuid,
    deleted: /* @__PURE__ */ Type.Literal(true),
    number: SubjectNumber,
    key: /* @__PURE__ */ Type.Optional(SubjectKey),
    title: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  }),
]);
export type ProjectEventSubject = Static<typeof ProjectEventSubject>;

export const ProjectEvent = /* @__PURE__ */ Type.Object({
  id: Uuid,
  projectId: Uuid,
  occurredAt: Timestamp,
  kind: KindSchema,
  fromHealth: /* @__PURE__ */ Type.Union([HealthSchema, /* @__PURE__ */ Type.Null()]),
  toHealth: /* @__PURE__ */ Type.Union([HealthSchema, /* @__PURE__ */ Type.Null()]),
  cause: /* @__PURE__ */ Type.Union([CauseSchema, /* @__PURE__ */ Type.Null()]),
  subject: /* @__PURE__ */ Type.Union([ProjectEventSubject, /* @__PURE__ */ Type.Null()]),
  /**
   * A moved date's two days (a project's, a stage's or a task's), either `null` for a date set or cleared. A change of health
   * written before a task's moved date had a line of its own (`item_due_moved`, D-375) may carry that task's two days; a newer
   * one does not, as they are on the move's own line. For a finish, `toDate` is the project's due date when it was finished.
   */
  fromDate: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  toDate: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** Who made the change; `null` for the daily date check. */
  actorId: UuidOrNull,
});
export type ProjectEvent = Static<typeof ProjectEvent>;

/** A project a line of the page names, archived ones too, so a filter by lead or type reaches them. */
export const ProjectEventProject = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  key: /* @__PURE__ */ Type.String(),
  leadId: UuidOrNull,
  templateName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  archived: /* @__PURE__ */ Type.Boolean(),
});
export type ProjectEventProject = Static<typeof ProjectEventProject>;

export const ProjectEventPage = /* @__PURE__ */ Type.Object({
  /** When the workspace's log began: a week that starts earlier was recorded in part. */
  recordedSince: Timestamp,
  /** The week's lines, newest first. */
  events: /* @__PURE__ */ Type.Array(ProjectEvent),
  projects: /* @__PURE__ */ Type.Array(ProjectEventProject),
  /** Those who made the changes, as current or former members. */
  people: /* @__PURE__ */ Type.Array(User),
  nextCursor: UuidOrNull,
});
export type ProjectEventPage = Static<typeof ProjectEventPage>;

/**
 * A page as a client receives it, before each line is read on its own: the envelope is held to the contract, a line is not, so
 * a kind added after the client was built (a tab left open across a deploy) passes that one line over and never refuses the
 * week. The client keeps the lines that satisfy `ProjectEvent`.
 */
export const ProjectEventPageReceived = /* @__PURE__ */ Type.Object({
  recordedSince: Timestamp,
  events: /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Unknown()),
  projects: /* @__PURE__ */ Type.Array(ProjectEventProject),
  people: /* @__PURE__ */ Type.Array(User),
  nextCursor: UuidOrNull,
});
export type ProjectEventPageReceived = Static<typeof ProjectEventPageReceived>;
