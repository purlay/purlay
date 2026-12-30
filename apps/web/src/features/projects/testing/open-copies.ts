/** The copies of an item's menu, held under its Copy entry (D-529): opened, for a test to read or press one. */
import { fireEvent, within } from '@testing-library/react';

export const openCopies = async (menu: HTMLElement): Promise<HTMLElement> => {
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy' }));
  return await within(document.body).findByRole('menu', { name: 'Copy' });
};
