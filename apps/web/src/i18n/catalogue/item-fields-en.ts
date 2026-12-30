/** The words of an item's fields changed from the keyboard (D-531), spread into `en.ts`: ⌘K's rows, the keys, and what many changed says. */
export const itemFieldsEn = {
  'projects.menu.setStatus': 'Status…',
  'projects.menu.setPriority': 'Priority…',
  'projects.menu.setAssignee': 'Assignee…',
  'projects.menu.setLabels': 'Labels…',
  'projects.menu.setEstimate': 'Estimate…',
  'projects.menu.noLabelsYet': 'This project has no labels yet',
  'projects.menu.makeLabelFirst': 'Make one in the Labels field of a single item',
  'projects.menu.dueWords': 'deadline, end date',
  'projects.bulk.labelOn': {
    one: 'Label “{label}” put on {count} item',
    other: 'Label “{label}” put on {count} items',
  },
  'projects.bulk.labelOff': {
    one: 'Label “{label}” taken off {count} item',
    other: 'Label “{label}” taken off {count} items',
  },
  'projects.menu.estimateOne': 'An estimate is given to one item at a time',
  'shortcuts.projects.setStatus': 'Status of the focused item, or of the chosen ones',
  'shortcuts.projects.setPriority': 'Priority of the focused item, or of the chosen ones',
  'shortcuts.projects.setAssignee': 'Assignee of the focused item, or of the chosen ones',
  'shortcuts.projects.setLabels': 'Labels of the focused item, or of the chosen ones',
  'shortcuts.projects.setEstimate': 'Estimate of the focused item',
} as const;
