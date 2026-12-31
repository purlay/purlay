/** The words of a card moved between the groups a Board is cut across by (D-542), spread into `en.ts`. */
export const boardAcrossEn = {
  'projects.board.across.addTo': 'Add an item to the {group} group',
  'projects.board.across.moveTo': 'Move to group',
  'projects.board.across.movedTo': 'Moved {key} to the {group} group',
  'projects.board.across.movedBoth': 'Moved {key} to {column} in the {group} group',
  'projects.board.across.bulkMovedTo': {
    one: 'Moved {count} item to the {group} group',
    other: 'Moved {count} items to the {group} group',
  },
  'projects.board.across.bulkMovedBoth': {
    one: 'Moved {count} item to {column} in the {group} group',
    other: 'Moved {count} items to {column} in the {group} group',
  },
  'projects.board.across.cantGo': 'Can’t go to {group}: {reason}',
  'projects.board.across.manyLabels': 'it has more than one label',
  'projects.board.across.former': 'a former member takes no new work',
  'projects.board.across.place': 'Move under… changes where it belongs',
  'projects.board.across.readOnly': 'you can’t change items here now',
  'projects.board.across.oneField': 'cards carried together change one field at a time',
  'projects.board.across.carrying':
    'Carrying {key}, in {column}, {group}. Arrow keys move it, Enter drops it, Escape puts it back.',
  'projects.board.across.over': '{column}, {group}',
  'projects.board.across.putBack': '{key} is back where it was',
  'projects.board.across.drop': 'to drop',
  'projects.board.across.back': 'to put back',
  'shortcuts.projects.carry': 'Carry the focused card to another group or column',
  'shortcuts.projects.carryScope': 'On a Board with a sub-group',
} as const;
