/**
 * The words of a project's fields as the List's columns and the item panel draw and edit their values (D-457, D-458, F5), spread
 * into `en.ts`. An empty cell's hint names what goes in; a screen reader hears what it lacks.
 */
export const fieldCellsEn = {
  'projects.work.field.fields': 'a field',

  'projects.fields.hint.select': 'Choose an option',
  'projects.fields.hint.multi_select': 'Add options',
  'projects.fields.hint.amount': 'Enter an amount',
  'projects.fields.hint.rate': 'Enter a rate',
  'projects.fields.hint.number': 'Enter a number',
  'projects.fields.hint.date': 'Pick a date',
  'projects.fields.hint.person': 'Choose a person',
  'projects.fields.hint.checkbox': 'Tick',
  'projects.fields.hint.text': 'Write text',
  'projects.fields.hint.url': 'Add a link',
  'projects.fields.hint.email': 'Add an e-mail',

  'projects.fields.value.none': 'Empty',
  'projects.fields.value.nobody': 'Nobody',
  'projects.fields.value.left': '{name} (former member)',
  'projects.fields.value.yes': 'Yes',
  'projects.fields.value.no': 'No',
  'projects.fields.value.more': {
    one: 'and {count} more option',
    other: 'and {count} more options',
  },

  'projects.fields.open.url': 'Open link',
  'projects.fields.open.email': 'Write an e-mail',

  'projects.fields.editor.name': '{field} of {key}',
  'projects.fields.editor.clear': 'Clear choice',
  'projects.fields.editor.options': 'Edit options…',
  'projects.fields.editor.find': 'Find an option',
  'projects.fields.editor.none': 'This field has no options yet',
  'projects.fields.editor.noMatch': 'No option by that name',
  'projects.fields.editor.found': { one: '{count} option', other: '{count} options' },
  'projects.fields.editor.gone': '“{option}” was removed from {field}.',
  'projects.fields.editor.goneMany': {
    one: '{count} option was removed from {field}.',
    other: '{count} options were removed from {field}.',
  },
  'projects.fields.editor.save': 'saves',
  'projects.fields.editor.cancel': 'cancels',

  'projects.fields.problem.number': 'Write a number, like 412500 or 412,500.50',
  'projects.fields.problem.tooBig': 'At most 11 digits before the decimal point',
  'projects.fields.problem.decimals': 'At most 4 decimals',
  'projects.fields.problem.url': 'Write an address that starts with http:// or https://',
  'projects.fields.problem.email': 'Write an address like name@example.com',
  'projects.fields.problem.text': 'At most {max} characters, on one line',

  'projects.fields.save.set': '{field} of {key} set to {value}',
  'projects.fields.save.cleared': '{field} of {key} cleared',
  'projects.fields.save.unsent': 'Couldn’t save {field} of {key}. Check your connection.',
  'projects.fields.save.dropped': '{field} of {key} wasn’t saved',

  'projects.fields.conflict.changed':
    '{name} changed the {field} field to {value} while you were editing.',
  'projects.fields.conflict.cleared': '{name} cleared the {field} field while you were editing.',
  'projects.fields.conflict.mineCleared': 'Your change to clear the {field} field wasn’t saved.',
  'projects.fields.conflict.gone':
    '{name} changed this item while you were editing; this field is gone.',
  'projects.fields.conflict.selfField': '{field} field',
  'projects.fields.conflict.selfGone':
    'While you were editing, this item changed; this field is gone.',
  'projects.fields.conflict.mineGone': 'Your change to this field wasn’t saved.',

  'projects.fields.panel.title': 'Fields',
  'projects.fields.panel.invite':
    'This project has no fields of its own. Add one to keep a customer, an amount or an approval on every item.',
} as const;
