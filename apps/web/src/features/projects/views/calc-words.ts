/** A calculation's words, alike at the List's foot, in its menu and in a group's head: in the screen's language. */
import type { I18n } from '../../../i18n/i18n-provider';
import { timeWords } from '../estimate';
import { numberShown } from '../fields/field-text';
import type { CalcColumnModel } from './calc-columns';
import type { ShownCalc } from './calc-tally';
import { columnOf } from './list-columns';

/** A column's name, as its head says it. */
export const calcColumnName = (column: CalcColumnModel, { t }: Pick<I18n, 't'>): string => {
  if (column.field !== undefined) return column.field.name;
  const builtIn = columnOf(column.key);
  return builtIn === undefined ? column.key : t(builtIn.label);
};

/**
 * A calculation's number: a count as the language writes numbers, a field's amount in the field's format, an estimate as time
 * (an average's to the minute, which is the estimate's own step).
 */
export const amountWords = (
  column: CalcColumnModel,
  calc: ShownCalc,
  value: number,
  { t, locale, format }: Pick<I18n, 't' | 'locale' | 'format'>,
): string => {
  if (calc === 'filled' || calc === 'empty') return format.number(value);
  // Past the counts, only a column of numbers is offered a calculation: the estimate, or a number field.
  return column.field?.kind === 'number'
    ? numberShown(value, column.field.number, locale)
    : timeWords(t, Math.round(value));
};
