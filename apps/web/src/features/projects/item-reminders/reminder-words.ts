/** The person's reminders on an item in words (D-522): when each is told, or why it is not, for the window and the item's line. */
import type { ItemReminder, WorkItemState } from '@purlay/types';
import type { Formatters } from '../../../i18n/format';
import type { Locale, Translate } from '../../../i18n/types';
import { describeWhen } from '../../../lib/remind-times';
import { DAY_MS, dayAfter } from '../../../lib/time';

const WEEK = 7;
const HALF_A_YEAR_MS = 183 * DAY_MS;

/** What of the item decides whether a reminder on it is told. */
export interface RemindedItem {
  readonly id: string;
  readonly title: string;
  readonly state: WorkItemState;
  readonly dueOn: string | null;
  /** Its project is archived. */
  readonly archived: boolean;
  /** When it was last changed, as the server answered. */
  readonly updatedAt: string;
}

export const remindedItem = (
  { id, title, state, dueOn, updatedAt }: Omit<RemindedItem, 'archived'>,
  project: { readonly archivedAt: string | null },
): RemindedItem => ({ id, title, state, dueOn, updatedAt, archived: project.archivedAt !== null });

/** What a moment is said with: the viewer's clock and zone. */
export interface Saying {
  readonly t: Translate;
  readonly locale: Locale;
  readonly format: Formatters;
  readonly now: Date;
}

/** A moment by its date, whose weekday is what a person plans by; its year where it is half a year away or more. */
export const dateWords = ({ t, locale, format, now }: Saying, at: string): string => {
  const moment = new Date(at);
  const day = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(moment.getTime() - now.getTime() < HALF_A_YEAR_MS ? {} : { year: 'numeric' }),
    timeZone: format.zone,
  }).format(moment);
  return t('scheduled.when.on', { day, time: format.inputValue(moment).slice(-5) });
};

/** A moment as it is said on its own: today and tomorrow by their names. */
export const momentWords = (saying: Saying, at: string): string => {
  const { t, format, now } = saying;
  const today = format.isoDay(now);
  return [today, dayAfter(today)].includes(format.isoDay(at))
    ? describeWhen(new Date(at), now, format, t)
    : dateWords(saying, at);
};

/** "2 days before the due date"; a week is said as one. */
export const daysBeforeWords = (t: Translate, days: number): string => {
  if (days === 0) return t('projects.itemReminders.onDue');
  if (days === WEEK) return t('projects.itemReminders.weekBefore');
  return t('projects.itemReminders.daysBefore', { count: days });
};

/** What was asked for: a moment, or days before the due date. */
export const askedWords = (saying: Saying, reminder: ItemReminder): string => {
  if (reminder.daysBefore !== null) return daysBeforeWords(saying.t, reminder.daysBefore);
  return reminder.remindAt === null ? '' : momentWords(saying, reminder.remindAt);
};

export const sleeps = (item: RemindedItem): boolean => item.archived || item.state !== 'open';

/** In the list of them all, on an item that is open: when it comes first, for that is their order; or what was asked and why it waits. */
export const listedWords = (
  saying: Saying,
  reminder: ItemReminder,
  dueOn: string | null,
): string => {
  const { t } = saying;
  const asked = askedWords(saying, reminder);
  if (reminder.daysBefore === null) return asked;
  if (reminder.tellsAt === null)
    return t('projects.itemReminders.line', { asked, standing: waitsWords(t, dueOn) });
  return t('projects.itemReminders.mine.listed', {
    when: momentWords(saying, reminder.tellsAt),
    asked,
  });
};

/** On an open item, why one before the due date has no moment to come. */
const waitsWords = (t: Translate, dueOn: string | null): string =>
  t(dueOn === null ? 'projects.itemReminders.rest.noDue' : 'projects.itemReminders.rest.told');

/** Why it has no moment to come: the item sleeps, has no due date, or it was told for the one it has. */
const restWords = (t: Translate, item: RemindedItem): string => {
  if (item.archived) return t('projects.itemReminders.rest.archived');
  if (item.state !== 'open') return t('projects.itemReminders.rest.finished');
  return waitsWords(t, item.dueOn);
};

/** Under what was asked for: the moment it comes to, or why there is none; null where it was a moment, which is said already. */
export const standingWords = (
  saying: Saying,
  reminder: ItemReminder,
  item: RemindedItem,
): string | null => {
  if (reminder.tellsAt === null) return restWords(saying.t, item);
  return reminder.daysBefore === null ? null : momentWords(saying, reminder.tellsAt);
};

/** The one line on the item: the soonest, and how many more there are. */
export const lineWords = (
  saying: Saying,
  reminders: readonly [ItemReminder, ...ItemReminder[]],
  item: RemindedItem,
): string => {
  const { t } = saying;
  const [first, ...others] = reminders;
  const standing = standingWords(saying, first, item);
  const asked = askedWords(saying, first);
  const said = standing === null ? asked : t('projects.itemReminders.line', { asked, standing });
  return others.length === 0
    ? said
    : t('projects.itemReminders.lineMore', { said, count: others.length });
};

/** When those set by the due date come. */
export const momentsByDue = (set: readonly ItemReminder[]): readonly string[] =>
  set.flatMap(({ daysBefore, tellsAt }) =>
    daysBefore === null || tellsAt === null ? [] : [tellsAt],
  );

/**
 * What those set by the due date come at where the workspace is, whose day that is; null where its clocks say what the person's do.
 * Said in the window alone: "on the due date" may be the day before where the person is.
 */
export const workspaceClockWords = (
  { t, format }: Saying,
  workspace: Formatters,
  moments: readonly string[],
): string | null => {
  const elsewhere = moments.find((at) => format.inputValue(at) !== workspace.inputValue(at));
  return elsewhere === undefined
    ? null
    : t('projects.itemReminders.workspaceClock', {
        time: workspace.inputValue(elsewhere).slice(-5),
        zone: workspace.zone,
      });
};
