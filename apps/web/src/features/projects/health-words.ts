/**
 * A project's health in words (design §6.4–§6.5): the days beside the health, naming whose date they count from, and the reason
 * the health function gave. The Overview's table and a project's header say it the same way.
 */
import type { OverviewCause, OverviewRow } from '@purlay/types';
import type { Locale, Translate } from '../../i18n/types';
import { timeWords } from './estimate';
import { HEALTH_WORD } from './health';

/**
 * One formatter per locale, with the year and without, made once: making an `Intl.DateTimeFormat` costs far more than formatting with one, and every
 * drawn row of a List or a Board asks for its due day each time it is drawn.
 */
const dayFormats = new Map<string, Intl.DateTimeFormat>();
const dayFormat = (
  locale: Locale,
  withYear: boolean,
  month: 'short' | 'long' = 'short',
): Intl.DateTimeFormat => {
  const key = `${locale}${withYear ? ' year' : ''} ${month}`;
  const known = dayFormats.get(key);
  if (known !== undefined) return known;
  const made = new Intl.DateTimeFormat(locale, {
    month,
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
  dayFormats.set(key, made);
  return made;
};
const asUtcDay = (day: string): number => {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
};

/** A due date as the calendar day it names, short ("Nov 21", "21 Kas"): read as UTC both ways, so no zone moves it. */
export const shortDay = (locale: Locale, day: string): string =>
  dayFormat(locale, false).format(asUtcDay(day));

/**
 * Days from one to another as their language joins them ("4–10 Oca"), a shared month said once. Over the turn of a year the
 * language would add both years; the days are said without, as every short day is ("28 Ara – 3 Oca").
 */
export const dayRangeWords = (locale: Locale, from: string, to: string): string =>
  from.slice(0, 4) === to.slice(0, 4)
    ? dayFormat(locale, false).formatRange(asUtcDay(from), asUtcDay(to))
    : `${shortDay(locale, from)} – ${shortDay(locale, to)}`;

/** A day with its month in full ("December 17", "17 Aralık"), as a sentence names it, with its year where that is asked for. */
export const longDay = (locale: Locale, day: string, withYear = false): string =>
  dayFormat(locale, withYear, 'long').format(asUtcDay(day));

/**
 * A day with its year ("Apr 20, 2027", "20 Nis 2027"), as a form's day field shows it: a project's dates are often months
 * away and may be next year's, which the short day leaves to guessing.
 */
export const dayWithYear = (locale: Locale, day: string): string =>
  dayFormat(locale, true).format(asUtcDay(day));

/** Whose date the days count from: the current stage's or the project's own, which the Due column shows. */
const countsFrom = (row: OverviewRow): 'stage' | 'project' => {
  const code = row.reason?.code;
  if (code === 'project_overdue' || code === 'project_due_soon') return 'project';
  if (code === 'stage_overdue' || code === 'stage_due_soon') return 'stage';
  return row.stageDueOn !== null && row.date === row.stageDueOn ? 'stage' : 'project';
};

const DAYS = {
  stage: {
    late: 'projects.overview.days.stageLate',
    left: 'projects.overview.days.stageLeft',
    today: 'projects.overview.days.stageToday',
  },
  project: {
    late: 'projects.overview.days.projectLate',
    left: 'projects.overview.days.projectLeft',
    today: 'projects.overview.days.projectToday',
  },
} as const;

/** Whole days from one calendar day to another (`YYYY-MM-DD`), read as UTC so no zone moves them. */
export const daysFrom = (from: string, to: string): number => {
  const at = (day: string): number => {
    const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((at(to) - at(from)) / 86_400_000);
};

/**
 * The calendar day of an instant in the workspace's zone (`useWorkspaceDays`, D-375): what "finished on" means. Every word about
 * a finish takes it, so the screen, the Table, the export and the server's log date a finish one way.
 */
export type DayOfInstant = (instant: string) => string;

/** The days beside the health, naming whose date they count from, so they never read against the project's Due. */
const daysWords = (t: Translate, row: OverviewRow): string => {
  if (row.health === 'done') return t(HEALTH_WORD.done);
  if (row.daysOver === null) return t('projects.overview.days.none');
  const words = DAYS[countsFrom(row)];
  if (row.daysOver > 0) return t(words.late, { count: row.daysOver });
  if (row.daysOver === 0) return t(words.today);
  return t(words.left, { count: -row.daysOver });
};

/**
 * A project with no work yet, as its pill says it: "No tasks yet" when it has stages (or epics, milestones) and no task under
 * them, "No items yet" when it has nothing; `null` for a project with work, one that is done, or one whose health has a
 * reason (a stage or the project past or near its date), which its words say instead.
 */
export const noWorkWord = (
  row: OverviewRow,
): 'projects.health.noTasks' | 'projects.health.empty' | null => {
  // A missed or near date says so first: a project of stages left with no task for weeks is late, not merely empty.
  if (row.totalItems > 0 || row.health === 'done' || row.reason !== null) return null;
  return row.containerItems > 0 ? 'projects.health.noTasks' : 'projects.health.empty';
};

/**
 * The health's pill, in words (approved design, 2026-11-30): a project with no items says so; a finished one says when;
 * items past their dates say how many; otherwise the days against the date that set it, or the health's own word.
 */
export const healthWords = (
  t: Translate,
  locale: Locale,
  row: OverviewRow,
  dayOf: DayOfInstant,
): string => {
  const noWork = noWorkWord(row);
  if (noWork !== null) return t(noWork);
  if (row.health === 'done') {
    return row.finishedAt === null
      ? t(HEALTH_WORD.done)
      : t('projects.overview.health.finished', { date: shortDay(locale, dayOf(row.finishedAt)) });
  }
  if (row.reason?.code === 'items_overdue') {
    return t('projects.overview.health.itemsOverdue', { count: row.reason.count });
  }
  if (row.reason?.code === 'blocked_by_late') return t('projects.overview.health.blockedByLate');
  if (row.reason?.code === 'short_of_time') return t('projects.overview.health.shortOfTime');
  if (row.health === 'on_track' && row.reason === null) return t(HEALTH_WORD.on_track);
  return daysWords(t, row);
};

/** The line under the project's Due: how far it is from today, or how a finished project met it. */
export const dueWords = (
  t: Translate,
  row: OverviewRow,
  today: string,
  dayOf: DayOfInstant,
): string | null => {
  if (row.dueOn === null) return null;
  if (row.health === 'done') {
    if (row.finishedAt === null) return null;
    const early = daysFrom(dayOf(row.finishedAt), row.dueOn);
    if (early > 0) return t('projects.overview.due.early');
    return t(early < 0 ? 'projects.overview.due.late' : 'projects.overview.due.onTime');
  }
  const left = daysFrom(today, row.dueOn);
  if (left === 0) return t('projects.overview.due.today');
  return left > 0
    ? t('projects.overview.due.in', { count: left })
    : t('projects.overview.due.ago', { count: -left });
};

/** A blocker's project in words: its name, "archived" beside it when it is; "no project" for an item in none. */
const blockerProjectWords = (t: Translate, project: string | null, archived: boolean): string => {
  if (project === null) return t('projects.overview.cause.noProject');
  return archived ? t('projects.overview.cause.archived', { project }) : project;
};

/** What one blocked item waits on, in words: the blocker, its project, how late or when due, and the steps before it. */
export const waitingWords = (t: Translate, locale: Locale, cause: OverviewCause): string => {
  const { blocker } = cause;
  const named = {
    blocker: blocker.title,
    project: blockerProjectWords(t, blocker.projectName, blocker.projectArchived),
  };
  const said =
    blocker.dueOn === null || cause.daysLate === null
      ? t('projects.overview.cause.undated', named)
      : cause.daysLate > 0
        ? t('projects.overview.cause.late', { ...named, count: cause.daysLate })
        : cause.daysLate === 0
          ? t('projects.overview.cause.today', named)
          : t('projects.overview.cause.due', { ...named, date: shortDay(locale, blocker.dueOn) });
  return cause.via === 0 ? said : t('projects.overview.cause.via', { said, count: cause.via });
};

/**
 * The cause as a line of its own, under the reason of a late or at-risk row (design §6.15): `null` with no cause read or none to
 * read, on an On-track row (whose Why it is, `reasonWords`), and when the reason itself is the late item it waits on.
 */
export const causeWords = (t: Translate, locale: Locale, row: OverviewRow): string | null => {
  const cause = row.cause ?? null;
  if (cause === null || row.reason === null || row.reason.code === 'blocked_by_late') return null;
  if (row.health !== 'late' && row.health !== 'at_risk') return null;
  return waitingWords(t, locale, cause);
};

/** `short_of_time`'s words: the hours needed and left (design §6.31), and the open items no estimate counts. */
const shortOfTimeWords = (
  t: Translate,
  reason: Extract<NonNullable<OverviewRow['reason']>, { readonly code: 'short_of_time' }>,
): string => {
  const hours = { need: timeWords(t, reason.needMinutes), have: timeWords(t, reason.haveMinutes) };
  const said =
    reason.stage === null
      ? t('projects.overview.reason.shortOfTimeProject', hours)
      : t('projects.overview.reason.shortOfTimeStage', { ...hours, stage: reason.stage });
  if (reason.unestimated === 0) return said;
  return t('projects.overview.reason.withUnestimated', {
    said,
    unestimated: t('projects.overview.reason.unestimated', { count: reason.unestimated }),
  });
};

/**
 * The reason the health function gave, in words (design §6.4, approved design's Why): which stage or item, its date and how
 * many are open; on track, the next stage's date; done, how the finish met the due date; an empty project, what to do.
 */
export const reasonWords = (
  t: Translate,
  locale: Locale,
  row: OverviewRow,
  dayOf: DayOfInstant,
): string => {
  const reason = row.reason;
  const noWork = noWorkWord(row);
  if (noWork !== null) {
    return t(
      noWork === 'projects.health.noTasks'
        ? 'projects.overview.reason.noTasks'
        : 'projects.overview.reason.noItems',
    );
  }
  if (row.health === 'done' || reason?.code === 'all_done') {
    const items = row.doneItems;
    if (row.finishedAt === null || row.dueOn === null)
      return t('projects.overview.reason.finished', { items });
    const early = daysFrom(dayOf(row.finishedAt), row.dueOn);
    if (early === 0) return t('projects.overview.reason.finishedOnTime', { items });
    return early > 0
      ? t('projects.overview.reason.finishedEarly', { items, count: early })
      : t('projects.overview.reason.finishedLate', { items, count: -early });
  }
  if (reason === null && row.cause != null) {
    // On track with an item waiting: what it waits on is the Why, in the quiet ink (design §6.31).
    return waitingWords(t, locale, row.cause);
  }
  if (reason === null) {
    // No stage to name: the work still open and the date it is due by say why it is on track.
    if (row.stage === null || row.stageDueOn === null) {
      if (row.openItems === 0) return '—';
      return row.dueOn === null
        ? t('projects.overview.reason.openNoDate', { count: row.openItems })
        : t('projects.overview.reason.openDue', {
            count: row.openItems,
            date: shortDay(locale, row.dueOn),
          });
    }
    return t('projects.overview.reason.nextStage', {
      stage: row.stage,
      date: shortDay(locale, row.stageDueOn),
    });
  }
  switch (reason.code) {
    case 'stage_overdue':
      return t('projects.overview.reason.stageOverdue', {
        stage: reason.stage,
        date: shortDay(locale, reason.date),
        count: reason.open,
      });
    case 'project_overdue':
      return t('projects.overview.reason.projectOverdue', {
        date: shortDay(locale, reason.date),
        count: row.openItems,
      });
    case 'items_overdue':
      return reason.title === null
        ? t('projects.overview.reason.itemsOverdue', { count: reason.count })
        : t('projects.overview.reason.itemNamed', {
            title: reason.title,
            date: shortDay(locale, reason.date),
          });
    case 'stage_due_soon':
      if (reason.days === 0) {
        return t('projects.overview.reason.stageDueToday', {
          stage: reason.stage,
          count: reason.open,
        });
      }
      return row.stageDueOn === null
        ? t('projects.overview.reason.stageDueSoon', {
            stage: reason.stage,
            count: reason.days,
            open: reason.open,
          })
        : t('projects.overview.reason.stageDueOn', {
            stage: reason.stage,
            date: shortDay(locale, row.stageDueOn),
            count: reason.open,
          });
    case 'blocked_by_late':
      return t('projects.overview.reason.blockedByLate', {
        item: reason.item,
        blocker: reason.blocker,
        project: blockerProjectWords(t, reason.project, reason.archived),
        count: reason.days,
      });
    case 'short_of_time':
      return shortOfTimeWords(t, reason);
    case 'project_due_soon':
      if (reason.days === 0)
        return t('projects.overview.reason.projectDueToday', { count: reason.open });
      return row.dueOn === null
        ? t('projects.overview.reason.projectDueSoon', { count: reason.days, open: reason.open })
        : t('projects.overview.reason.projectDueOn', {
            date: shortDay(locale, row.dueOn),
            count: reason.open,
          });
  }
};

/** Whether the reason is read as a warning (late, at risk) or as a quiet note (on track, done, empty). */
export const reasonIsQuiet = (row: OverviewRow): boolean =>
  row.health === 'on_track' || row.health === 'done' || noWorkWord(row) !== null;
