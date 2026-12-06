/**
 * The Overview's dashboard (G0b, approved design v1.5): what the server answers beyond the overview's rows, per project, so a
 * filter in the browser narrows every widget the same way. Health stays the overview's (`ProjectOverview`): this answer holds
 * no health and no judgement, only counts by day, by status and by person, and the stages with their work.
 *
 * - **Work** is what holds no others, tasks and sub-tasks, as everywhere in projects: every count here is of tasks.
 * - **Days are the viewer's.** Due dates are calendar days; a moment (`completedAt`, `createdAt`) is put on the day it was where
 *   the viewer is, by the zone the client names, so "finished this week" means the same week for the person reading it.
 * - **No history is kept.** What happened in the past is read from the dates the items carry: finished from `completedAt`,
 *   scope from `createdAt` (approximate: a deleted item, or one moved between projects, leaves no trace). Health a week ago is
 *   not known, and the dashboard says so instead of guessing.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, User, Uuid } from './models';
import { BlockedBy } from './projects';
import { daysBetween, isIsoDate } from './projects-health';

const Day = /* @__PURE__ */ Type.String({ format: 'date' });

/** How far back the done-against-scope history reads: the dashboard's longest trend range. */
export const DASHBOARD_HISTORY_WEEKS = 12;
/** The week the dashboard reviews: this many calendar days, today the last of them. */
export const DASHBOARD_WEEK_DAYS = 7;
/** The due-date calendar's length: six weeks from the Monday of today's week. */
export const DASHBOARD_CALENDAR_WEEKS = 6;
/** The longest zone name the dashboard takes; IANA's longest is 32. */
const ZONE_MAX = 64;
const ZONE_PATTERN = /^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;

/**
 * Whether a zone is one the runtime knows by its IANA name (`Europe/Istanbul`), or `UTC`: a moment is put on a day in it. An
 * offset (`+03:00`) is not a zone, since it does not follow summer time across the twelve weeks of history.
 */
export const isTimeZone = (zone: string): boolean => {
  if (zone.length > ZONE_MAX || !ZONE_PATTERN.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** A day `days` after `day` (before when negative). */
export const addDays = (day: string, days: number): string => {
  const at = new Date(`${day}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

/** The Monday of the ISO week a day is in. */
export const mondayOf = (day: string): string => {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
};

/**
 * The days the dashboard reads against `today`: history `from` (twelve weeks back), the week reviewed `since` (the first of
 * the last seven days, today the seventh: "Last 7 days" counts seven calendar days, never eight), and the due calendar's last
 * day `dueTo` (the sixth Sunday from today's Monday).
 */
export const dashboardWindow = (
  today: string,
): { readonly from: string; readonly since: string; readonly dueTo: string } => ({
  from: addDays(today, -DASHBOARD_HISTORY_WEEKS * DASHBOARD_WEEK_DAYS),
  since: addDays(today, 1 - DASHBOARD_WEEK_DAYS),
  dueTo: addDays(mondayOf(today), DASHBOARD_CALENDAR_WEEKS * 7 - 1),
});

/** Whether `day` is within `[from, to]`, both days. */
export const dayWithin = (day: string, from: string, to: string): boolean =>
  isIsoDate(day) && daysBetween(from, day) >= 0 && daysBetween(day, to) >= 0;

/**
 * Where an open item stands, across projects whose statuses are their own: the first open status, and any other with the
 * not-started look (a backlog before a to do column), is **to do**; of the rest the last of three or more open is **in review**,
 * any other is **in progress** — the places `statusLooks` gives their looks by, so a project's
 * "Sürüyor" and another's "Doing" count together whatever they are called.
 */
export const DashboardStatusKind = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('todo'),
  /* @__PURE__ */ Type.Literal('doing'),
  /* @__PURE__ */ Type.Literal('review'),
]);
export type DashboardStatusKind = Static<typeof DashboardStatusKind>;

/** The glyph a status that is waiting, not started, wears (`statusLooks`). */
const NOT_STARTED_GLYPH = 'dashed';

/** Each open status's kind, by its place among its project's open statuses; a done status has none. */
export const statusKinds = (
  statuses: readonly {
    readonly id: string;
    readonly position: number;
    readonly category: 'open' | 'done';
    readonly glyph: string;
  }[],
): ReadonlyMap<string, DashboardStatusKind> => {
  const open = statuses
    .filter((status) => status.category === 'open')
    .toSorted((a, b) => a.position - b.position);
  return new Map(
    open.map((status, index): [string, DashboardStatusKind] => [
      status.id,
      index === 0 || status.glyph === NOT_STARTED_GLYPH
        ? 'todo'
        : index === open.length - 1 && open.length >= 3
          ? 'review'
          : 'doing',
    ]),
  );
};

/**
 * `GET /api/workspaces/:workspaceId/project-dashboard?today=&zone=` — `today` is the viewer's own date, as the overview's;
 * `zone` is where they are, the IANA name the browser reports, which puts a moment on its day.
 */
export const DashboardQuery = /* @__PURE__ */ FromClient({
  today: Day,
  zone: /* @__PURE__ */ Type.String({ minLength: 1, maxLength: ZONE_MAX }),
});
export type DashboardQuery = Static<typeof DashboardQuery>;

/** How many tasks fell on one day. */
export const DayCount = /* @__PURE__ */ Type.Object({
  day: Day,
  count: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
});
export type DayCount = Static<typeof DayCount>;

/** A container of a project (a stage), with its work at both levels below it. */
export const DashboardStage = /* @__PURE__ */ Type.Object({
  id: Uuid,
  number: /* @__PURE__ */ Type.Integer(),
  title: /* @__PURE__ */ Type.String(),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** The viewer's day it was closed on; `null` while it is open. */
  closedOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  tasks: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  doneTasks: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  openTasks: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
});
export type DashboardStage = Static<typeof DashboardStage>;

/** An open task due after the stage it is in, which cannot both be met (G5.1 makes it a reason of health). */
export const DashboardLateForStage = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.String(),
  title: /* @__PURE__ */ Type.String(),
  dueOn: Day,
  stage: /* @__PURE__ */ Type.String(),
  stageDueOn: Day,
});
export type DashboardLateForStage = Static<typeof DashboardLateForStage>;

/** The open task a project's meeting starts with: the one due first, the undated after every dated one, then by number. */
export const DashboardNextTask = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.String(),
  title: /* @__PURE__ */ Type.String(),
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
});
export type DashboardNextTask = Static<typeof DashboardNextTask>;

/**
 * A blocked task the dashboard names (plan G2): open, with an open blocker, its key, title and due day, and its first open blocker
 * by due day (the undated last) by key and title (`key` `null` for an item in no project).
 */
export const DashboardBlockedTask = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.String(),
  title: /* @__PURE__ */ Type.String(),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  blocker: /* @__PURE__ */ Type.Object({
    id: Uuid,
    key: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
    title: /* @__PURE__ */ Type.String(),
  }),
});
export type DashboardBlockedTask = Static<typeof DashboardBlockedTask>;

/** One project's part of the dashboard. A project with no tasks has empty lists and zeros, never a missing field. */
export const DashboardProject = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  /** The template it was made from, in the words it had then, or `null`: the Type filter's value. */
  templateName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  /**
   * The shipped template's key that name belongs to, in either language (`simple-list`…), so one template is one Type
   * whatever language a project was made in; `null` with no template or a name no shipped template has.
   */
  templateId: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** Tasks done now, by the viewer's day they were finished on, from `window.from` to today. */
  finished: /* @__PURE__ */ Type.Array(DayCount),
  /** Tasks there now, by the viewer's day they were made on, from `window.from` to today: the scope's history, approximate. */
  created: /* @__PURE__ */ Type.Array(DayCount),
  /** Open tasks due on each day from today to `window.dueTo`. */
  due: /* @__PURE__ */ Type.Array(DayCount),
  /** Open tasks with no due date: they can never be late, so health cannot see them. */
  noDue: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  /** Open tasks by where they stand (`statusKinds`). Their sum is the overview row's `openItems`. */
  status: /* @__PURE__ */ Type.Object({
    todo: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    doing: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    review: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  }),
  /** Open tasks due before today, by assignee (`null`: nobody). Their sum is the overview row's `overdueItems`. */
  overdue: /* @__PURE__ */ Type.Array(
    /* @__PURE__ */ Type.Object({
      assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
      count: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
    }),
  ),
  /** Every stage, open and closed, by number. */
  stages: /* @__PURE__ */ Type.Array(DashboardStage),
  /** Its open task due first, which Needs attention says to start with; `null` with no open task. */
  next: /* @__PURE__ */ Type.Union([DashboardNextTask, /* @__PURE__ */ Type.Null()]),
  /** Open tasks due after their stage: how many, and the one due latest past it. */
  lateForStage: /* @__PURE__ */ Type.Object({
    count: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
    first: /* @__PURE__ */ Type.Union([DashboardLateForStage, /* @__PURE__ */ Type.Null()]),
  }),
  /**
   * Open tasks with an open blocker (plan G2): how many, and the one due first (the undated last, then by number) with what
   * blocks it. Always sent by the server; optional so an answer a client builds of its own needs none.
   */
  blocked: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Object({
      count: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
      first: /* @__PURE__ */ Type.Union([DashboardBlockedTask, /* @__PURE__ */ Type.Null()]),
    }),
  ),
});
export type DashboardProject = Static<typeof DashboardProject>;

/**
 * The dashboard's answer: the days it was read against, and every project in use, in no order the browser relies on (it
 * follows the overview's rows). `people`: the assignees named in `overdue` and `next` who are current members.
 */
export const ProjectDashboard = /* @__PURE__ */ Type.Object({
  today: Day,
  zone: /* @__PURE__ */ Type.String(),
  window: /* @__PURE__ */ Type.Object({ from: Day, since: Day, dueTo: Day }),
  projects: /* @__PURE__ */ Type.Array(DashboardProject),
  people: /* @__PURE__ */ Type.Array(User),
});
export type ProjectDashboard = Static<typeof ProjectDashboard>;

/** What a number on the dashboard counts, which its list (`project-dashboard/items`) lists. */
export const DashboardDrillKind = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('overdue'),
  /* @__PURE__ */ Type.Literal('no_due'),
  /* @__PURE__ */ Type.Literal('status'),
  /* @__PURE__ */ Type.Literal('due'),
  /* @__PURE__ */ Type.Literal('person'),
  /* @__PURE__ */ Type.Literal('finished'),
  /* @__PURE__ */ Type.Literal('due7'),
  /* @__PURE__ */ Type.Literal('blocked'),
]);
export type DashboardDrillKind = Static<typeof DashboardDrillKind>;

/** The longest page of a drill list. */
export const DASHBOARD_ITEMS_PAGE_MAX = 200;

/**
 * `GET /api/workspaces/:workspaceId/project-dashboard/items` — the open tasks a number counts, in projects in use: `overdue`
 * (due before `today`), `person` (those of them given to `person`, or to nobody with `none`), `no_due`, `status` (of `status`'s
 * kind), `due` (due on `due`) and `due7` (due from `today` through the six days after it). Longest late first, then by due day,
 * the undated last, then by id; `after` goes on from a page.
 *
 * `blocked` lists the open tasks Blocked work counts (`DashboardProject.blocked`): an open task that waits on open work, a
 * blocked stage never, in the open tasks' order, with each one's blockers in `blocked`.
 *
 * `finished` (dashboard v1.7 §2) lists the tasks done since the start of the viewer's day six days before `today` in `zone`, the
 * week the hero's "Finished, last 7 days" counts: newest day first, then by id.
 */
export const DashboardItemsQuery = /* @__PURE__ */ FromClient({
  today: Day,
  kind: DashboardDrillKind,
  status: /* @__PURE__ */ Type.Optional(DashboardStatusKind),
  due: /* @__PURE__ */ Type.Optional(Day),
  person: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Literal('none')]),
  ),
  /** Where the viewer is, which puts a finish on its day: needed with `finished`, refused with any other kind. */
  zone: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ minLength: 1, maxLength: ZONE_MAX }),
  ),
  after: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ pattern: '^(\\d{4}-\\d{2}-\\d{2}|-)_[0-9a-f-]{36}$' }),
  ),
  limit: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: DASHBOARD_ITEMS_PAGE_MAX }),
  ),
});
export type DashboardItemsQuery = Static<typeof DashboardItemsQuery>;

/** One task of a drill list, as its row draws it. */
export const DashboardItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  projectId: Uuid,
  key: /* @__PURE__ */ Type.String(),
  title: /* @__PURE__ */ Type.String(),
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  status: /* @__PURE__ */ Type.String(),
  /** Where an open task stands; a finished one, whose row says when it finished instead, is `todo`. */
  kind: DashboardStatusKind,
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  /** The viewer's day it was finished on, in a `finished` list; `null` in every other. */
  completedOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
});
export type DashboardItem = Static<typeof DashboardItem>;

export const DashboardItemPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(DashboardItem),
  /** The cursor the next page starts after; `null` on the last. */
  nextCursor: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  /** The people the page names, who are current members. */
  people: /* @__PURE__ */ Type.Array(User),
  /** In a `blocked` list, each task's open blockers: their count and the first by due day. Absent in every other. */
  blocked: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Record(/* @__PURE__ */ Type.String(), BlockedBy),
  ),
});
export type DashboardItemPage = Static<typeof DashboardItemPage>;
