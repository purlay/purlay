/**
 * A control on a message row's bar, pressed the way a person reaches it: the pointer on the row first,
 * which makes its bar the shown one (D-150), then the control. A bar that is not shown is inert and
 * passes the pointer through, and its menus are not mounted yet (`Menu`'s `dormant`): its React and More
 * are buttons that open nothing. This test DOM honours neither `inert` nor `pointer-events`, so a test
 * that pressed the hidden button pressed one a person cannot reach.
 */
import { within } from '@testing-library/react';
import type { person } from './user';

type Person = ReturnType<typeof person>;

export const pressOnBar = async (control: HTMLElement, user: Person): Promise<void> => {
  const row = control.closest<HTMLElement>('[data-message-row]');
  const name = control.getAttribute('aria-label');
  if (row === null || name === null) throw new Error('not a named control on a message row');
  await user.hover(row);
  // Shown, its menus are mounted: the button that opens one is drawn anew.
  const bar = row.querySelector<HTMLElement>(':scope > [data-hover-controls]');
  if (bar === null) throw new Error('the row has no bar');
  await user.click(within(bar).getByRole('button', { name }));
};
