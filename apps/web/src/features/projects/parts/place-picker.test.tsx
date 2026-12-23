/** The place picker's keys (`place-picker.tsx`): the shared walk (`active-option.ts`), and what Enter does in it. */
import { expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { PlacePicker } from './place-picker';

installDom();

test('Enter takes the active place and closes; one that ends a composition takes none', async () => {
  const changed: (string | null)[] = [];
  const view = await renderApp(
    <PlacePicker
      label="Stage"
      projectKey="IZM"
      places={[]}
      outLabel="No stage"
      value="held"
      onChange={(next) => changed.push(next)}
      trigger={<button type="button">Stage: Plan</button>}
    />,
  );
  await person().click(view.getByRole('button', { name: 'Stage: Plan' }));
  const field = await within(document.body).findByRole('combobox', { name: 'Stage' });
  // In Safari's order: the Enter comes after the composition says it ended.
  fireEvent.compositionStart(field);
  fireEvent.compositionEnd(field);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(changed).toEqual([]);
  expect(within(document.body).getByRole('listbox')).toBeDefined();
  await person().keyboard('{Enter}');
  expect(changed).toEqual([null]);
  expect(within(document.body).queryByRole('listbox')).toBeNull();
});
