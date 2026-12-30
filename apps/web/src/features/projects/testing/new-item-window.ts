/** A project's New item in a test's page: its button, its menu, its window, and the template chosen there (D-516). */
import { act, within } from '@testing-library/react';
import { person } from '../../../testing/user';
import { settle, type World } from './project-world';

const buttonsOf = (world: World): readonly HTMLElement[] =>
  within(within(world.main()).getByRole('group', { name: 'New item' })).getAllByRole('button');

export const newItemMore = (world: World): HTMLElement => {
  const [, more] = buttonsOf(world);
  if (more === undefined) throw new Error('no menu of New item');
  return more;
};
export const newItemMenu = async (world: World): Promise<HTMLElement> => {
  await person().click(newItemMore(world));
  return await world.view.findByRole('menu');
};
export const newItemWindow = async (world: World): Promise<HTMLElement> => {
  const [main] = buttonsOf(world);
  if (main === undefined) throw new Error('no New item');
  await person().click(main);
  return await world.view.findByRole('dialog', { name: 'New item' });
};
export const chooseTemplate = async (
  world: World,
  dialog: HTMLElement,
  name: string,
): Promise<void> => {
  await person().click(
    within(dialog).getByRole('button', { name: /^(Use a template|Template: )/ }),
  );
  await person().click(await world.view.findByRole('menuitemradio', { name }));
  await settle();
};
export const newItemTitle = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' });

/** The Overview, reached from its place on the rail as a person would (D-437), its heading drawn (its screen is a lazy one). */
export const toOverview = async (world: World): Promise<void> => {
  const rail = await world.view.findByRole('navigation', { name: 'Places' });
  await person().click(within(rail).getByRole('link', { name: 'Overview' }));
  await world.view.findByRole('heading', { level: 1, name: 'Overview' });
  act(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
};
