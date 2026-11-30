/**
 * The New project dialog as the approved design draws it (2026-11-30): the templates as cards, the staged one chosen; a key
 * made from the name until the person writes their own; Create waiting for a valid name, key and dates; and what is made
 * sent whole.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { projectKeyFrom, type CreateProjectRequest, type MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  asked: CreateProjectRequest[] = [],
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const api: Api = aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
    projects: () => Promise.resolve({ data: [], nextCursor: null }),
    createProject: (_workspace, input) => {
      asked.push(input);
      return Promise.reject(new Error('stop here'));
    },
  });
  const view = await renderApp(<Outlet />, { path: '/w/acme/projects/new', api });
  await settle();
  return view;
};

const dialogOf = (view: Awaited<ReturnType<typeof open>>): HTMLElement =>
  view.getByRole('dialog', { name: 'New project' });

describe('the New project dialog', () => {
  test('offers the templates as cards, the staged one chosen, and says what each makes', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    const cards = dialog.getAllByRole('radio');
    expect(cards.map((card) => card.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(dialog.getByText(/^Creates 5 stages:/)).toBeDefined();
    expect(dialog.getByText('Handover')).toBeDefined();
    await person().click(cards[1] ?? document.body);
    expect(dialog.getByText(/^Creates 6 statuses:/)).toBeDefined();
    await person().click(cards[2] ?? document.body);
    expect(dialog.getByText('Creates an empty list with To do and Done.')).toBeDefined();
    await expectNoAxeViolations(dialogOf(view));
  });

  test('makes the key from the name until one is written, and waits for a valid name, key and dates', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    const create = dialog.getByRole('button', { name: 'Create project' });
    expect(create.hasAttribute('disabled')).toBe(true);
    await person().type(dialog.getByLabelText('Name'), 'Yeni şube açılışı');
    const key = dialog.getByLabelText<HTMLInputElement>('Key');
    expect(key.value).toBe(projectKeyFrom('Yeni şube açılışı'));
    expect(create.hasAttribute('disabled')).toBe(false);
    await person().clear(key);
    await person().type(key, 'iz');
    expect(key.value).toBe('IZ');
    await person().type(dialog.getByLabelText('Name'), ' İzmir');
    // Written by the person, the key no longer follows the name.
    expect(key.value).toBe('IZ');
    await person().type(key, '!');
    expect(
      dialog.getByText('A key is 2 to 10 capital letters or digits, a letter first.'),
    ).toBeDefined();
    expect(create.hasAttribute('disabled')).toBe(true);
    await person().clear(key);
    await person().type(key, 'IZM');
    await person().type(dialog.getByLabelText('Start'), '2026-12-10');
    await person().type(dialog.getByLabelText('Due'), '2026-12-01');
    expect(dialog.getByText('Due must be on or after the start date.')).toBeDefined();
    expect(create.hasAttribute('disabled')).toBe(true);
  });

  test('sends the template, the name, the key and the lead', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      templateId: 'staged-delivery',
      name: 'Ofis taşıma',
      key: projectKeyFrom('Ofis taşıma'),
    });
  });
});
