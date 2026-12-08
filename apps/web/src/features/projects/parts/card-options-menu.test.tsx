/**
 * The Board's card options, as its toolbar offers them: the fields a card shows, each on or off with the menu kept open, the
 * colour of a card's edge, and the cards' size, which is the one density every Projects table shares.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { CardOptionsMenu } from './card-options-menu';
import { cardOptionsKey, readCardOptions } from './card-options';
import { setDensity } from './density';

installDom();

afterEach(() => {
  localStorage.clear();
  setDensity('comfortable');
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const draw = async (): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <CardOptionsMenu />
    </SessionGate>,
    { api: aSignedInApi() },
  );
  await settle();
  return view;
};

const kept = (): ReturnType<typeof readCardOptions> =>
  readCardOptions(localStorage.getItem(cardOptionsKey(IDS.me)));

describe('the card options', () => {
  test('lists every field shown, and a field turned off is kept for this person, the menu still open for the next', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    const fields = await view.findAllByRole('menuitemcheckbox');
    expect(fields.map((field) => [field.textContent, field.getAttribute('aria-checked')])).toEqual([
      ['Assignee', 'true'],
      ['Due date', 'true'],
      ['Priority', 'true'],
      ['Sub-items', 'true'],
      ['Dependencies', 'true'],
      ['Comments', 'true'],
    ]);
    await person().click(view.getByRole('menuitemcheckbox', { name: 'Assignee' }));
    expect([...kept().hidden]).toEqual(['assignee']);
    // The page behind the open menu is hidden from the tree; the button's name is read there all the same.
    expect(view.getByRole('button', { name: 'Card options, changed', hidden: true })).toBeDefined();
    // Still open: a second field in the same visit.
    await person().click(view.getByRole('menuitemcheckbox', { name: 'Comments' }));
    expect([...kept().hidden]).toEqual(['assignee', 'comments']);
    expect(
      view.getByRole('menuitemcheckbox', { name: 'Assignee' }).getAttribute('aria-checked'),
    ).toBe('false');
  });

  test('the edge’s colour is one of nothing, status and priority, nothing until chosen', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    const colours = await view.findAllByRole('menuitemradio');
    expect(colours.map((choice) => choice.textContent)).toEqual([
      'None',
      'Status',
      'Priority',
      'Comfortable',
      'Compact',
    ]);
    await person().click(view.getByRole('menuitemradio', { name: 'Priority' }));
    expect(kept().accent).toBe('priority');
    // The menu stays open, so the next colour is compared on the board at once.
    await person().click(view.getByRole('menuitemradio', { name: 'Status' }));
    expect(kept().accent).toBe('status');
    expect(view.getByRole('menuitemradio', { name: 'Status' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  test('changed from the defaults, the button says so and the menu ends with Reset, which brings today’s card back', async () => {
    const view = await draw();
    expect(view.getByRole('button', { name: 'Card options' })).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    expect(view.queryByRole('menuitem', { name: 'Reset card options' })).toBeNull();
    await person().click(await view.findByRole('menuitemcheckbox', { name: 'Comments' }));
    await person().click(view.getByRole('menuitem', { name: 'Reset card options' }));
    expect(kept()).toEqual({ hidden: new Set(), accent: 'none' });
    expect(view.getByRole('button', { name: 'Card options', hidden: true })).toBeDefined();
  });

  test('the cards’ size is the shared density: compact here is compact in every table', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Compact' }));
    expect(localStorage.getItem('purlay.projects.density')).toBe('compact');
  });
});
