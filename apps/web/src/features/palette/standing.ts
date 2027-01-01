/**
 * What the command palette makes of the rows it shows: which the arrows stop on, which is current before any was gone to, how
 * the field is marked and what a screen reader is told.
 */
import type { Translate } from '../../i18n/types';
import type { PaletteStep, Shown } from './rank';

/** A row the arrows stop on: an off row stops only where it has a reason to say, as a menu's disabled item does. */
export const reachable = (entry: Shown): boolean => entry.item.off?.reason !== null;

/**
 * The row that is current while none was gone to: the first the arrows stop on that does not wait to be gone to. None where
 * only such a one is left, so Enter does nothing.
 */
export const restingRow = (shown: readonly Shown[]): number => {
  const first = shown.findIndex((entry) => reachable(entry) && entry.item.held !== true);
  if (first !== -1) return first;
  return shown.some((entry) => entry.item.held === true) ? -1 : 0;
};

/** The field's marks while what is typed is no value: wrong, and described by the row that says why. */
export const wrongMarks = (
  shown: readonly Shown[],
  optionId: (index: number) => string,
): { 'aria-invalid'?: true; 'aria-describedby'?: string } => {
  const why = shown.findIndex((entry) => entry.item.invalid === true);
  return why === -1 ? {} : { 'aria-invalid': true, 'aria-describedby': optionId(why) };
};

/** A second list's name within a sentence: the row that opens it ends on "…", which means it goes on. */
export const named = (step: PaletteStep): string => step.title.replace(/…$/, '');

/**
 * What a screen reader is told as the list changes: a second list's name and its count, or what the words typed left. Where
 * the words are a value the list reads, its one row's own words: the value as it was read, or what to write.
 */
export const saidOf = (
  t: Translate,
  step: PaletteStep | null,
  query: string,
  shown: readonly Shown[],
): string => {
  const count = shown.filter((entry) => entry.item.group !== 'search').length;
  if (query.trim() === '')
    return step === null ? '' : t('palette.step', { title: named(step), count });
  if (step?.reads === true) return shown[0]?.item.label ?? '';
  if (count > 0) return t('palette.results', { count });
  return t(step === null ? 'palette.empty' : 'palette.stepEmpty', { query: query.trim() });
};
