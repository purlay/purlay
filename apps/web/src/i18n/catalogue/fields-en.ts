/**
 * The words of making, changing and deleting a project's own fields (D-457, F4), spread into `en.ts`: one block, so the
 * dialog's, the menus' and the refusals' copy is read and reviewed together.
 */
export const fieldsEn = {
  'projects.fields.kind.select': 'Select',
  'projects.fields.kind.select.about': 'One option from a list',
  'projects.fields.kind.multi_select': 'Multi-select',
  'projects.fields.kind.multi_select.about': 'Several options from a list',
  'projects.fields.kind.number': 'Number',
  'projects.fields.kind.number.about': 'A number, an amount or a percentage',
  'projects.fields.kind.date': 'Date',
  'projects.fields.kind.date.about': 'One day',
  'projects.fields.kind.person': 'Person',
  'projects.fields.kind.person.about': 'Someone from the workspace',
  'projects.fields.kind.checkbox': 'Checkbox',
  'projects.fields.kind.checkbox.about': 'Yes or no',
  'projects.fields.kind.text': 'Text',
  'projects.fields.kind.text.about': 'One line of text',
  'projects.fields.kind.url': 'Link',
  'projects.fields.kind.url.about': 'A web address',
  'projects.fields.kind.email': 'Email',
  'projects.fields.kind.email.about': 'An email address',
  'projects.fields.group.choices': 'Choices',
  'projects.fields.group.numbersDates': 'Numbers and dates',
  'projects.fields.group.people': 'People and contact',
  'projects.fields.group.text': 'Text',

  'projects.fields.add': 'Add field',
  'projects.fields.kindMenu': 'Kind of field',
  'projects.fields.used': '{used}/{max} fields in use',
  'projects.fields.limit': 'This project uses all {max} of its fields. Delete one to add another.',
  'projects.fields.manage': 'Manage fields…',
  'projects.fields.unavailable':
    'The field dialog did not open. Check your connection and try again.',

  'projects.fields.popover.title': 'This project’s fields',
  'projects.fields.popover.none': 'No fields yet.',
  'projects.fields.popover.full': 'Limit reached',
  'projects.fields.popover.readOnly': 'The project’s lead, owners and admins change its fields.',
  'projects.fields.rowMenu': 'Options for {name}',
  'projects.fields.edit': 'Edit field…',
  'projects.fields.delete': 'Delete field…',

  'projects.fields.dialog.titleCreate': 'New field',
  'projects.fields.dialog.titleEdit': 'Edit field',
  'projects.fields.dialog.aboutCreate':
    'Shown on every item in the project: a column in the List, a row in the panel.',
  'projects.fields.dialog.aboutEdit': 'Name, format and options change on every item at once.',
  'projects.fields.dialog.kind': 'Kind',
  'projects.fields.dialog.kindLocked': 'The kind cannot be changed later',
  'projects.fields.dialog.name': 'Name',
  'projects.fields.dialog.namePlaceholderNumber': 'Contract value',
  'projects.fields.dialog.personNote':
    'A person field does not change who an item is assigned to; My work shows only the assignee.',
  'projects.fields.dialog.save': 'Save',
  'projects.fields.dialog.add': 'Add field',
  'projects.fields.dialog.saving': 'Saving…',

  'projects.fields.problem.empty': 'Give the field a name',
  'projects.fields.problem.taken':
    'This project already has a “{name}” field; capital letters and the dotted and dotless I are not told apart',
  'projects.fields.problem.unfit': 'This name is too long once its characters are normalised',

  'projects.fields.number.format': 'Format',
  'projects.fields.number.plain': 'Number',
  'projects.fields.number.currency': 'Currency',
  'projects.fields.number.percent': 'Percent',
  'projects.fields.number.unit': 'Currency unit',
  'projects.fields.number.other': 'Other…',
  'projects.fields.number.search': 'Search by code or name',
  'projects.fields.number.noCurrency': 'No currency matches',
  'projects.fields.number.decimals': 'Decimals',
  'projects.fields.number.decimalsLabel': 'Decimal places',
  'projects.fields.number.preview': 'Preview',
  'projects.fields.number.note':
    'Format and decimals can change later; values already entered stay as they are.',

  'projects.fields.options.title': 'Options',
  'projects.fields.options.count': '{used}/{max}',
  'projects.fields.options.add': 'Add option',
  'projects.fields.options.hint':
    'Drag to reorder, or press Alt+↑ ↓ on an option. This order is used in grouping and sorting.',
  'projects.fields.option.placeholder': 'Option {at}',
  'projects.fields.option.label': 'Option {at} of {count}',
  'projects.fields.option.colour': 'Colour: {tone}',
  'projects.fields.option.colourMenu': 'Colour of {name}',
  'projects.fields.option.remove': 'Remove {name}',
  'projects.fields.option.moved': '{name} moved to position {place}',
  'projects.fields.option.nameless': 'Option {at}',
  'projects.fields.option.problem.empty': 'Name the option, or remove it with ✕',
  'projects.fields.option.problem.repeated': 'This field already has an option with this name',
  'projects.fields.option.problem.unfit':
    'This name is too long once its characters are normalised',
  'projects.fields.option.used': {
    one: '“{name}” is chosen on {count} item. Saving removes it from there, and this cannot be undone.',
    other:
      '“{name}” is chosen on {count} items. Saving removes it from them, and this cannot be undone.',
  },
  'projects.fields.option.keep': 'Keep it',
  'projects.fields.option.confirmRemove': 'Remove option',

  'projects.fields.deleteTitle': 'Delete “{name}”?',
  'projects.fields.deleteSome': {
    one: 'The field and its value on {count} item will be deleted. This cannot be undone.',
    other: 'The field and its values on {count} items will be deleted. This cannot be undone.',
  },
  'projects.fields.deleteNone':
    'No item has a value in this field yet. The field will be deleted, and this cannot be undone.',
  'projects.fields.deleteConfirm': 'Delete field',

  'projects.fields.done.created': '“{name}” added',
  'projects.fields.done.madeEarlier': '“{name}” had been made already',
  'projects.fields.done.madeEarlierKept':
    'It is as you first asked. What you changed since is kept in New field.',
  'projects.fields.done.madeEarlierAsFirst': 'It is as you first asked.',
  'projects.fields.done.saved': '“{name}” saved',
  'projects.fields.done.deleted': '“{name}” deleted',

  'projects.fields.failure.optionTaken':
    'Another option of this field already has one of these names.',
  'projects.fields.failure.limit': 'A project holds at most {max} fields. Delete one first.',
  'projects.fields.failure.optionsLimit': 'A field holds at most {max} options.',
  'projects.fields.failure.changed':
    'The project’s fields changed meanwhile and were read again. Check them and try again.',
  'projects.fields.failure.save': 'The field was not saved.',
  'projects.fields.failure.delete': 'The field was not deleted.',
} as const;
