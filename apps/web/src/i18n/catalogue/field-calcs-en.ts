/**
 * The words of the List's bottom row under a project's fields (D-457, F8), spread into `en.ts`: what each calculation is called
 * in its menu and beside its number, and what a screen reader hears of the cell.
 */
export const fieldCalcsEn = {
  'projects.fields.calc.none': 'None',
  'projects.fields.calc.sum': 'Sum',
  'projects.fields.calc.average': 'Average',
  'projects.fields.calc.min': 'Min',
  'projects.fields.calc.max': 'Max',
  'projects.fields.calc.filled': 'Filled',
  'projects.fields.calc.empty': 'Empty',
  'projects.fields.calc.choose': 'Calculate',
  'projects.fields.calc.menu': 'Calculate {name}',
  'projects.fields.calc.cell': '{name}: {words}',
  'projects.fields.calc.noValue': 'no value',
  'projects.fields.calc.said': '{name}: {calc}',
} as const;
