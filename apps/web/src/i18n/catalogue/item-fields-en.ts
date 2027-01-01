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
  'projects.menu.estimateTyped': 'Set the estimate to {value}',
  'projects.menu.estimatePlaceholder': 'Like 2h, 90m or 1:30',
  'projects.menu.estimateUnread': 'Write it like 6h or 1h 30m',
  'projects.bulk.estimated': {
    one: 'Estimate set to {value} on {count} item',
    other: 'Estimate set to {value} on {count} items',
  },
  'projects.bulk.unestimated': {
    one: 'Estimate taken off {count} item',
    other: 'Estimate taken off {count} items',
  },
  'projects.bulk.estimateOldServer':
    'The server is still being updated and takes one estimate at a time. Try again shortly.',
  'shortcuts.projects.setStatus': 'Status of the focused item, or of the chosen ones',
  'shortcuts.projects.setPriority': 'Priority of the focused item, or of the chosen ones',
  'shortcuts.projects.setAssignee': 'Assignee of the focused item, or of the chosen ones',
  'shortcuts.projects.setLabels': 'Labels of the focused item, or of the chosen ones',
  'shortcuts.projects.setEstimate': 'Estimate of the focused item, or of the chosen ones',
} as const;
