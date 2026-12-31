/**
 * The words of the List filtered, grouped and sorted by a project's own fields (D-457, F6), spread into `en.ts`. A field's own
 * values (Empty, Nobody, Yes, No) are the cells' words (`field-cells-en.ts`).
 */
export const fieldViewsEn = {
  'projects.fieldViews.heading': 'Fields',
  'projects.fieldViews.groupNote':
    'Multi-select, number, date, text, link and email fields sort, but do not group.',
  'projects.fieldViews.sortEmptyLast': 'Empty values stay last either way.',

  'projects.fieldViews.filled': 'Filled',
  'projects.fieldViews.atLeast': 'At least',
  'projects.fieldViews.atMost': 'At most',
  'projects.fieldViews.atLeastOf': '{field}: at least',
  'projects.fieldViews.atMostOf': '{field}: at most',
  'projects.fieldViews.reversed': 'The least cannot be greater than the most',
  'projects.fieldViews.date.past': 'Past',
  'projects.fieldViews.date.today': 'Today',
  'projects.fieldViews.date.this_week': 'This week',
  'projects.fieldViews.date.next_week': 'Next week',
  'projects.fieldViews.date.this_month': 'This month',
} as const;
