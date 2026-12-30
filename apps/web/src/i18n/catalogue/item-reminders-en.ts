/** The person's reminders on items in English (D-522), spread into `en.ts`: the window that sets and removes one, and the line on its item. */
export const itemRemindersEn = {
  'projects.itemReminders.open': 'Remind me…',
  'projects.itemReminders.title': 'Remind me',
  'projects.itemReminders.label': 'Reminder',
  'projects.itemReminders.line': '{asked} ({standing})',
  'projects.itemReminders.lineMore': {
    one: '{said}, and {count} more',
    other: '{said}, and {count} more',
  },

  'projects.itemReminders.onDue': 'On the due date',
  'projects.itemReminders.daysBefore': {
    one: '{count} day before the due date',
    other: '{count} days before the due date',
  },
  'projects.itemReminders.weekBefore': '1 week before the due date',
  'projects.itemReminders.rest.told': 'Told for this due date',
  'projects.itemReminders.rest.noDue': 'Waits for a due date',
  'projects.itemReminders.rest.finished': 'Not told while the item is finished',
  'projects.itemReminders.rest.archived': 'Not told while the project is archived',

  'projects.itemReminders.yours': 'Your reminders',
  'projects.itemReminders.remove': 'Remove: {reminder}',
  'projects.itemReminders.when': 'When',
  'projects.itemReminders.another': 'Add another',
  'projects.itemReminders.tomorrow': 'Tomorrow',
  'projects.itemReminders.monday': 'Next Monday',
  'projects.itemReminders.other': 'Another day and time',
  'projects.itemReminders.day': 'Day',
  'projects.itemReminders.time': 'Time',
  'projects.itemReminders.notTold':
    'Only you are reminded. If the item is finished, in the trash or in an archived project by then, you are not.',
  'projects.itemReminders.follows': 'A reminder set by the due date moves with it.',
  'projects.itemReminders.workspaceClock':
    'Those set by the due date come at {time} in the workspace’s time zone ({zone}). The days and times here are yours.',
  'projects.itemReminders.wrong.missing': 'Choose a day and a time.',
  'projects.itemReminders.wrong.past': 'Choose a time at least a minute from now.',
  'projects.itemReminders.wrong.far': 'Choose a time within the next year.',
  'projects.itemReminders.set': 'Set reminder',

  'projects.itemReminders.finished': 'This item is finished. Open it again to set a reminder.',
  'projects.itemReminders.archived': 'This project is archived. Restore it to set a reminder.',
  'projects.itemReminders.limit.item':
    'You have {max} reminders on this item, the most there can be. Remove one to set another.',
  'projects.itemReminders.limit.open':
    'You have {max} reminders on open items in this workspace, the most there can be. Remove one to set another.',
  'projects.itemReminders.limit.kept':
    'You have {max} reminders in this workspace, those on finished items among them, the most there can be. Remove one to set another.',

  'projects.itemReminders.done.set': 'Reminder set: {when}',
  'projects.itemReminders.done.setOnly': 'Reminder set',
  'projects.itemReminders.done.removed': 'Reminder removed',
  'projects.itemReminders.failed.set': 'The reminder was not set.',
  'projects.itemReminders.failed.removed': 'The reminder was not removed.',
  'projects.itemReminders.failed.moment':
    'That moment has passed or the due date has moved. Choose another.',
  'projects.itemReminders.loading': 'Loading your reminders',
  'projects.itemReminders.readFailed': 'Your reminders could not be loaded',
} as const;
