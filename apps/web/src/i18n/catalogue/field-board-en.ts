/**
 * The words of a project's fields on the Board (D-457, F7), spread into `en.ts`: the fields its cards show, chosen in Card
 * options, and its columns by a select field, a card carried between them setting the field.
 */
export const fieldBoardEn = {
  'projects.board.cardFieldsHeading': 'This project’s fields ({count}/{max})',
  'projects.board.cardFieldsNote': 'Only in this view. An empty value takes no room on a card.',
  'projects.board.cardField': '{field}: {value}',
  'projects.board.emptyOption': 'Empty',
  'projects.bulk.fieldSet': {
    one: 'Set {field} of {count} item to {value}',
    other: 'Set {field} of {count} items to {value}',
  },
  'projects.bulk.fieldCleared': {
    one: 'Cleared {field} of {count} item',
    other: 'Cleared {field} of {count} items',
  },
} as const;
