/** The filter card as a person uses it in a test (D-542): opened from Filter, a condition added by its field, its values chosen. */
import { within } from '@testing-library/react';
import { person } from '../../../testing/user';
import { settle, type World } from './project-world';

export const openFilterCard = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
  await person().click(await world.view.findByRole('menuitem', { name: 'More filters…' }));
  return await world.view.findByRole('dialog', { name: 'Filter' });
};

/** The values open on `field`. */
export const valuesOf = async (world: World, field: string): Promise<HTMLElement> =>
  await world.view.findByRole('dialog', { name: field });

/** A condition on `field` added in `where` (the card, or one of its groups); its values, which open with it. */
export const addCondition = async (
  world: World,
  where: HTMLElement,
  field: string,
  button = 'Add condition',
): Promise<HTMLElement> => {
  await person().click(within(where).getByRole('button', { name: button }));
  await person().click(await world.view.findByRole('menuitem', { name: field }));
  await settle();
  return await valuesOf(world, field);
};

/** A condition's value button, whose name says what it asks: "Status: In progress". */
export const valueButton = (where: HTMLElement, field: string): HTMLElement =>
  within(where).getByRole('button', { name: new RegExp(`^${field}: (?!change what)`) });
