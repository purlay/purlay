/**
 * The words of a project's fields on the Board (D-457, F7), spread into `en.ts`: the fields its cards show, chosen in Card
 * options, and its columns by a select field, a card carried between them setting the field.
 */
export const fieldBoardEn = {
  'projects.board.cardFieldsHeading': 'This project’s fields ({count}/{max})',
  'projects.board.cardFieldsNote': 'Only in this view. An empty value takes no room on a card.',
  'projects.board.cardField': '{field}: {value}',
} as const;
