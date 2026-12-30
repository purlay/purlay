/** The words of an item's fields changed from the keyboard (D-531), spread into `en.ts`: ⌘K's rows, and what many changed says. */
export const itemFieldsEn = {
  'projects.menu.setStatus': 'Status…',
  'projects.menu.setPriority': 'Priority…',
  'projects.menu.setAssignee': 'Assignee…',
  'projects.menu.setLabels': 'Labels…',
  'projects.menu.setEstimate': 'Estimate…',
  'projects.menu.noLabelsYet': 'This project has no labels yet',
  'projects.bulk.labelOn': {
    one: 'Label “{label}” put on {count} item',
    other: 'Label “{label}” put on {count} items',
  },
  'projects.bulk.labelOff': {
    one: 'Label “{label}” taken off {count} item',
    other: 'Label “{label}” taken off {count} items',
  },
} as const;
