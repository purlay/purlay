/**
 * The words of a project's labels past the picker (D-528), spread into `en.ts`: the Board's columns by label, and the dialog in
 * which the lead or an admin renames, recolours, orders, adds and deletes them.
 */
export const labelsEn = {
  'projects.bulk.labelled': {
    one: '{count} item moved to the label “{label}”',
    other: '{count} items moved to the label “{label}”',
  },
  'projects.bulk.unlabelled': {
    one: 'Labels taken off {count} item',
    other: 'Labels taken off {count} items',
  },
  'projects.labels.manage': 'Manage labels…',
  'projects.labels.unavailable':
    'The label dialog did not open. Check your connection and try again.',
  'projects.labels.dialog.title': 'Labels',
  'projects.labels.dialog.about': 'Everyone who edits this project’s items picks from these.',
  'projects.labels.dialog.list': 'This project’s labels',
  'projects.labels.dialog.add': 'Add label',
  'projects.labels.dialog.keys': 'Drag to reorder, or press Alt+↑ ↓ on a label.',
  'projects.labels.dialog.hint': 'The List and the Board group by label in this order.',
  'projects.labels.dialog.nameless': 'Label {at}',
  'projects.labels.dialog.row': 'Label {at} of {count}',
  'projects.labels.dialog.remove': 'Delete {name}',
  'projects.labels.dialog.confirmRemove': 'Delete label',
  'projects.labels.dialog.up': 'Move {name} up',
  'projects.labels.dialog.down': 'Move {name} down',
  'projects.labels.dialog.used': {
    one: '“{name}” is on {count} item. Saving deletes it and takes it off that item, and this cannot be undone.',
    other:
      '“{name}” is on {count} items. Saving deletes it and takes it off them, and this cannot be undone.',
  },
  'projects.labels.problem.empty': 'Name the label, or delete it with ✕',
  'projects.labels.problem.repeated': 'This project already has a label with this name',
  'projects.labels.done.saved': 'Labels saved',
  'projects.labels.failure.taken': 'Another label of this project already has one of these names.',
  'projects.labels.failure.changed':
    'The project’s labels changed meanwhile and were read again. Check them and try again.',
  'projects.labels.failure.save': 'The labels were not saved.',
} as const;
