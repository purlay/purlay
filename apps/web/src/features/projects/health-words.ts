/**
 * A project's health in words (design §6.4–§6.5): the days beside the health, naming whose date they count from, and the reason
 * the health function gave. The Overview's table and a project's header say it the same way.
 */
import type { OverviewRow } from '@purlay/types';
import type { Locale, Translate } from '../../i18n/types';
import { HEALTH_WORD } from './health';

/** A due date as the calendar day it names, short ("Nov 21", "21 Kas"): read as UTC both ways, so no zone moves it. */
export const shortDay = (locale: Locale, day: string): string => {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(year, month - 1, date));
};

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

/** The days beside the health, naming whose date they count from, so they never read against the project's Due. */
export const daysWords = (t: Translate, row: OverviewRow): string => {
  if (row.health === 'done') return t(HEALTH_WORD.done);
  if (row.daysOver === null) return t('projects.overview.days.none');
  const words = DAYS[countsFrom(row)];
  if (row.daysOver > 0) return t(words.late, { count: row.daysOver });
  if (row.daysOver === 0) return t(words.today);
  return t(words.left, { count: -row.daysOver });
};

/** The reason the health function gave, in words (design §6.4); an empty project says so, any other none is a dash. */
export const reasonWords = (t: Translate, locale: Locale, row: OverviewRow): string => {
  const reason = row.reason;
  if (reason === null) return row.openItems === 0 ? t('projects.overview.reason.noItems') : '—';
  switch (reason.code) {
    case 'stage_overdue':
      return t('projects.overview.reason.stageOverdue', {
        stage: reason.stage,
        date: shortDay(locale, reason.date),
      });
    case 'project_overdue':
      return t('projects.overview.reason.projectOverdue', { date: shortDay(locale, reason.date) });
    case 'items_overdue':
      return t('projects.overview.reason.itemsOverdue', { count: reason.count });
    case 'stage_due_soon':
      return reason.days === 0
        ? t('projects.overview.reason.stageDueToday', { stage: reason.stage, open: reason.open })
        : t('projects.overview.reason.stageDueSoon', {
            stage: reason.stage,
            count: reason.days,
            open: reason.open,
          });
    case 'project_due_soon':
      return reason.days === 0
        ? t('projects.overview.reason.projectDueToday', { open: reason.open })
        : t('projects.overview.reason.projectDueSoon', { count: reason.days, open: reason.open });
    case 'all_done':
      return t('projects.overview.reason.allDone');
  }
};
