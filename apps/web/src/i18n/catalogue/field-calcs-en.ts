/**
 * The words of the List's calculations under its columns (D-457 F8, D-542), spread into `en.ts`: what each calculation is
 * called in its menu and beside its number, and what a screen reader hears of the cell.
 */
export const fieldCalcsEn = {
  'projects.fields.calc.none': 'None',
  'projects.fields.calc.sum': 'Sum',
  'projects.fields.calc.average': 'Average',
  'projects.fields.calc.min': 'Min',
  'projects.fields.calc.max': 'Max',
  'projects.fields.calc.filled': 'Filled',
  'projects.fields.calc.empty': 'Empty',
  'projects.fields.calc.own.status': 'Share done',
  'projects.fields.calc.own.assignee': 'People',
  'projects.fields.calc.own.due': 'Late',
  'projects.fields.calc.choose': 'Calculate',
  'projects.fields.calc.menu': 'Calculate {name}',
  'projects.fields.calc.cell': '{name}: {words}',
  'projects.fields.calc.noValue': 'no value',
  'projects.fields.calc.said': '{name}: {calc}',
} as const;
