/** A project's Templates window in a test's page: opened from the project's menu, and what is done in it (D-516). */
import { within } from '@testing-library/react';
import { person } from '../../../testing/user';
import type { ItemTemplatesServer } from './item-templates-server';
import { open, settle, type World } from './project-world';

export const templatesOf = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
  await person().click(await world.view.findByRole('menuitem', { name: 'Item templates…' }));
  const dialog = await world.view.findByRole('dialog', { name: 'Item templates' });
  await settle();
  return dialog;
};
export const openedOnTemplates = async (
  server: ItemTemplatesServer,
  over: Parameters<typeof open>[0] = {},
): Promise<{ readonly world: World; readonly dialog: HTMLElement }> => {
  const world = await open({ over: server.api, ...over });
  return { world, dialog: await templatesOf(world) };
};
export const templateNames = (dialog: HTMLElement): readonly (string | null | undefined)[] =>
  within(dialog)
    .getAllByRole('listitem', { hidden: true })
    .map((row) => row.querySelector('.text-row')?.textContent);
export const actOnTemplate = async (world: World, name: string, action: string): Promise<void> => {
  await person().click(world.view.getByRole('button', { name: `Actions for “${name}”` }));
  await person().click(await world.view.findByRole('menuitem', { name: action }));
  await settle();
};
export const editTemplate = async (world: World, name: string): Promise<HTMLElement> => {
  await actOnTemplate(world, name, 'Edit…');
  return await world.view.findByRole('dialog', { name: 'Edit template' });
};
export const saveTemplate = async (dialog: HTMLElement): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name: 'Save template' }));
  await settle();
};
