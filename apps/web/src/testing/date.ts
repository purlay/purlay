/**
 * Driving the product's date field as a person does: open it, turn to the month, press the day.
 *
 * The field is a button and a calendar, not a text box, so a test cannot type a date into it. The
 * label is the field's own; the day is `YYYY-MM-DD`, and the day buttons are named in English long form.
 */
import { expect } from 'bun:test';
import { fireEvent, waitFor, within, type RenderResult } from '@testing-library/react';
import { person } from './user';

type Scope = Pick<RenderResult, 'getByRole'>;

const longDay = (day: string): string =>
  new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

const openField = async (scope: Scope, label: string): Promise<HTMLElement> => {
  fireEvent.click(scope.getByRole('button', { name: new RegExp(`^${label}`) }));
  return await waitFor(() => within(document.body).getByRole('grid'));
};

/** Opens the field named `label`, turns to the month of `day`, and presses it. */
export const pickDay = async (scope: Scope, label: string, day: string): Promise<void> => {
  const grid = await openField(scope, label);
  for (let turns = 0; turns < 120; turns++) {
    const target = within(grid).queryByLabelText(longDay(day));
    if (target !== null && !(target as HTMLButtonElement).disabled) {
      const inMonth = target.textContent === String(Number(day.slice(8)));
      if (inMonth) {
        fireEvent.click(target);
        await waitFor(() => {
          expect(within(document.body).queryByRole('grid')).toBeNull();
        });
        return;
      }
    }
    const first = grid.querySelector<HTMLElement>('[data-day]')?.dataset['day'] ?? day;
    const button = within(document.body).getByRole('button', {
      name: day < first ? 'Previous month' : 'Next month',
    });
    fireEvent.click(button);
  }
  throw new Error(`the calendar never showed ${day}`);
};

/** Opens the field named `label` and clears it. */
export const clearDay = async (scope: Scope, label: string): Promise<void> => {
  await openField(scope, label);
  fireEvent.click(within(document.body).getByRole('button', { name: 'Clear' }));
  await waitFor(() => {
    expect(within(document.body).queryByRole('grid')).toBeNull();
  });
};

/**
 * Projects' day picker (`features/projects/parts/day-picker.tsx`), by the keyboard: the field named `label` opened with Enter,
 * the day typed as a person types it (`24.12.2026`, `Dec 24`) and taken with Enter. Returns the picker, still open when the
 * day was refused (it says why), closed otherwise.
 */
export const typeDay = async (scope: Scope, label: string, typed: string): Promise<HTMLElement> => {
  // A field's button is named with its day ("Due: Dec 24, 2026"), the bar's for chosen rows by its label alone.
  scope.getByRole('button', { name: new RegExp(`^${label}(: |$)`) }).focus();
  await person().keyboard('{Enter}');
  const picker = await waitFor(() => within(document.body).getByRole('dialog', { name: label }));
  within(picker).getByRole('textbox', { name: label }).focus();
  await person().keyboard(`${typed}{Enter}`);
  return picker;
};

/** What the field says its day is, in English long form, or its placeholder when empty. */
export const dayShown = (scope: Scope, label: string): string =>
  scope.getByRole('button', { name: new RegExp(`^${label}`) }).textContent;
