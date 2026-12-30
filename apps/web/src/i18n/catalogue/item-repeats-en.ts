/** A project's items that repeat in English (D-521), spread into `en.ts`: the window that sets and changes one, and the line on its item. */
export const itemRepeatsEn = {
  'projects.itemRepeats.open': 'Repeat…',
  'projects.itemRepeats.title': 'Repeat',
  'projects.itemRepeats.label': 'Repeats',
  'projects.itemRepeats.repeats': 'Repeats',
  'projects.itemRepeats.everyDay': 'Every day',
  'projects.itemRepeats.days': 'Every {every} days',
  'projects.itemRepeats.everyWeekday': 'Every weekday',
  'projects.itemRepeats.weekly': 'Every {days}',
  'projects.itemRepeats.weeks': 'Every {every} weeks on {days}',
  'projects.itemRepeats.weeksWorking': 'Every {every} weeks on each weekday',
  'projects.itemRepeats.weeksAll': 'Every {every} weeks on each day of the week',
  'projects.itemRepeats.monthly': 'Every month on the {day}',
  'projects.itemRepeats.months': 'Every {every} months on the {day}',
  'projects.itemRepeats.orLastDay': '{said}, or on the last day of a shorter month',
  'projects.itemRepeats.yearly': 'Every year on {day}',
  'projects.itemRepeats.yearlyLeap': 'Every year on {day}, or on {otherwise} outside a leap year',
  'projects.itemRepeats.today': 'today',
  'projects.itemRepeats.next': 'Next: {days}',
  'projects.itemRepeats.nextDays': 'Next: {days}',
  'projects.itemRepeats.nextResumed': 'If it is resumed today: {days}',
  'projects.itemRepeats.lastDay': 'Last day: {day}',
  'projects.itemRepeats.line.next': '{rhythm}, next {day}',
  'projects.itemRepeats.line.paused': '{rhythm}, paused',
  'projects.itemRepeats.line.ended': '{rhythm}, ended',
  'projects.itemRepeats.line.until': '{said}, last day {day}',

  'projects.itemRepeats.howOften': 'How often',
  'projects.itemRepeats.every': 'Every',
  'projects.itemRepeats.everyHowMany': 'Every how many',
  'projects.itemRepeats.unit': 'Days, weeks or months',
  'projects.itemRepeats.unit.day': 'day',
  'projects.itemRepeats.units.day': 'days',
  'projects.itemRepeats.unit.week': 'week',
  'projects.itemRepeats.units.week': 'weeks',
  'projects.itemRepeats.unit.month': 'month',
  'projects.itemRepeats.units.month': 'months',
  'projects.itemRepeats.weekdays': 'On',
  'projects.itemRepeats.day': 'Day of the month',
  'projects.itemRepeats.endsOn': 'Last day',
  'projects.itemRepeats.never': 'None, it goes on',
  'projects.itemRepeats.wrong.number': 'Write a whole number from 1 to {max}.',
  'projects.itemRepeats.wrong.weekdays': 'Choose at least one day.',
  'projects.itemRepeats.wrong.neverAgain':
    'It would not come again by its last day. Choose a later one, or none.',
  'projects.itemRepeats.skips':
    'A new rhythm is counted from today: it comes {day}, and no longer {was}.',

  'projects.itemRepeats.makes': 'What is made',
  'projects.itemRepeats.givenTo': 'Given to {name}',
  'projects.itemRepeats.givenToNobody': 'Given to nobody',
  'projects.itemRepeats.with': 'With {things}',
  'projects.itemRepeats.due': {
    one: 'Due {count} day after it is made',
    other: 'Due {count} days after it is made',
  },
  'projects.itemRepeats.dueSameDay': 'Due on the day it is made',
  'projects.itemRepeats.noDue': 'No due date',
  'projects.itemRepeats.copyDates.same': 'Dates: the day it is made',
  'projects.itemRepeats.copyDates.after': {
    one: 'Dates: {count} day after it is made',
    other: 'Dates: {count} days after it is made',
  },
  'projects.itemRepeats.copyDates.range': {
    one: 'Dates: {first} to {count} day after it is made',
    other: 'Dates: {first} to {count} days after it is made',
  },
  'projects.itemRepeats.copyNew':
    'Each one is a copy of this item as it is now. Later changes to this item don’t reach the next ones.',
  'projects.itemRepeats.copyKept':
    'Each one is made from the copy that was kept. Later changes to an item don’t reach the next ones.',
  'projects.itemRepeats.evenIfOpen': 'The next is made even if the last is still open.',
  'projects.itemRepeats.setBy': 'Set by {name}',
  'projects.itemRepeats.setByFormer': 'Set by a former member',

  'projects.itemRepeats.paused': 'Paused since {day}. What falls while it is paused is not made.',
  'projects.itemRepeats.ended':
    'It has ended: its last day was {day}. Choose a later one, or none, to go on.',
  'projects.itemRepeats.endedReadOnly': 'It has ended: its last day was {day}.',
  'projects.itemRepeats.notMade': 'It couldn’t be made on {day}.',
  'projects.itemRepeats.triedAgain': 'It is tried again by itself.',
  'projects.itemRepeats.refusal.projectFull':
    'The project is full: delete items it no longer needs.',
  'projects.itemRepeats.refusal.workspaceFull':
    'The workspace is full: delete items it no longer needs.',
  'projects.itemRepeats.refusal.statusFull':
    'Its status is at its limit: move an item out of it, or raise its limit.',
  'projects.itemRepeats.refusal.noType':
    'The project no longer has a type it can take: add one in Edit project.',
  'projects.itemRepeats.refusal.unreadable':
    'A newer version of Purlay set it, and this one can’t read it: ask who runs the server to update it.',
  'projects.itemRepeats.refusal.busy': 'The project was busy at that moment.',
  'projects.itemRepeats.refusal.other':
    'Something went wrong on the server. If it stays so, tell who runs it.',

  'projects.itemRepeats.notYours':
    'Only who set it, the project’s lead, or an owner or an admin can change it.',
  'projects.itemRepeats.unreadable':
    'This item repeats in a way this version of Purlay doesn’t know, so it can’t be shown or changed here.',
  'projects.itemRepeats.loading': 'Reading how it repeats',
  'projects.itemRepeats.readFailed': 'How it repeats couldn’t be read',

  'projects.itemRepeats.set': 'Set repeat',
  'projects.itemRepeats.save': 'Save',
  'projects.itemRepeats.pause': 'Pause',
  'projects.itemRepeats.resume': 'Resume',
  'projects.itemRepeats.deleteTitle': 'Delete this repeat?',
  'projects.itemRepeats.deleteAbout': '“{title}” is not made again. The items it made so far stay.',
  'projects.itemRepeats.deleteNow': 'Delete repeat',

  'projects.itemRepeats.done.set': '“{title}” repeats. Next: {day}',
  'projects.itemRepeats.done.saved': 'Saved. Next: {day}',
  'projects.itemRepeats.done.savedPaused': 'Saved. It is still paused',
  'projects.itemRepeats.done.paused': '“{title}” is paused',
  'projects.itemRepeats.done.resumed': '“{title}” goes on. Next: {day}',
  'projects.itemRepeats.done.resumedEnded': '“{title}” is resumed, and its last day has passed',
  'projects.itemRepeats.done.deleted': '“{title}” no longer repeats',

  'projects.itemRepeats.failed.set': 'It wasn’t set to repeat.',
  'projects.itemRepeats.failed.saved': 'It wasn’t saved.',
  'projects.itemRepeats.failed.paused': 'It wasn’t paused.',
  'projects.itemRepeats.failed.resumed': 'It wasn’t resumed.',
  'projects.itemRepeats.failed.deleted': 'The repeat wasn’t deleted.',
  'projects.itemRepeats.failed.limit':
    'There is no room for one more: a project has at most {project} items that repeat, and a workspace {workspace}. Delete one first.',
  'projects.itemRepeats.failed.container':
    'Only the project’s lead, or an owner or an admin, can have this kind of item made.',
  'projects.itemRepeats.failed.tooManyUnder':
    'At most {max} sub-items are made with it, and this item has {count}.',
  'projects.itemRepeats.failed.itemGone': 'That item is no longer in this project.',
  'projects.itemRepeats.failed.replaced': 'The copy wasn’t replaced.',
  'projects.itemRepeats.elsewhere.set':
    'Somebody has just set this item to repeat. This is how it does now.',
  'projects.itemRepeats.elsewhere.changed':
    'Somebody changed it since you opened this. Save again to put yours in its place.',
  'projects.itemRepeats.elsewhere.deleted':
    'Somebody has deleted the repeat. You can set it again.',

  'projects.itemRepeats.list.open': 'Repeating items…',
  'projects.itemRepeats.list.title': 'Repeating items',
  'projects.itemRepeats.list.about':
    'Each is made on its day from the copy it keeps, even once the item it was set on is finished or deleted.',
  'projects.itemRepeats.list.none': 'Nothing repeats yet',
  'projects.itemRepeats.list.noneHow':
    'Open an item’s menu and choose Repeat… to have it made again on its days.',
  'projects.itemRepeats.list.loading': 'Reading the items that repeat',
  'projects.itemRepeats.list.failed': 'The items that repeat couldn’t be read',
  'projects.itemRepeats.list.back': 'All repeating items',
  'projects.itemRepeats.list.whoChanges': 'Who set one, the project’s lead and admins change it',
  'projects.itemRepeats.list.notMade': {
    one: '{count} of these couldn’t be made. It says why.',
    other: '{count} of these couldn’t be made. Each says why.',
  },
  'projects.itemRepeats.list.gone': 'Somebody has deleted the repeat of “{title}”.',
  'projects.itemRepeats.list.changed':
    'Somebody is changing the repeat of “{title}” right now. Try again.',
  'projects.itemRepeats.parentLeft':
    'The item it was set under is finished, moved or deleted, so it is made at the top of the project.',

  'projects.itemRepeats.replacePick': 'Item to make “{title}” from',
  'projects.itemRepeats.replaceTitle': 'Replace the copy it keeps?',
  'projects.itemRepeats.replaceAbout':
    'Its days stay as they are, and so do the items it made. From the next one on, the new copy is made.',
  'projects.itemRepeats.replaceConfirm': 'Replace copy',
  'projects.itemRepeats.replaceChanged':
    'What it makes has changed meanwhile. What goes is shown above as it is now.',
  'projects.itemRepeats.madeUnder': 'Under “{title}”',
  'projects.itemRepeats.atTop': 'At the top of the project',
  'projects.itemRepeats.done.replaced': '“{title}” is made from {key} from now on',
} as const;
