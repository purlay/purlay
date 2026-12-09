/**
 * The Board's card options, as its toolbar offers them: the colour of a card's edge and the density every Projects table
 * shares, each choice keeping the menu open. The fields a card shows are the view's Fields (`fields-picker.tsx`).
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
  test('holds the colour and the density, not the fields: those are the view’s own Fields, shared with the List', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await view.findAllByRole('menuitemradio');
    expect(view.queryAllByRole('menuitemcheckbox')).toEqual([]);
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
    await person().click(await view.findByRole('menuitemradio', { name: 'Priority' }));
    // The page behind the open menu is hidden from the tree; the button's name is read there all the same.
    expect(view.getByRole('button', { name: 'Card options, changed', hidden: true })).toBeDefined();
    await person().click(view.getByRole('menuitem', { name: 'Reset card options' }));
    expect(kept()).toEqual({ accent: 'none' });
    expect(view.getByRole('button', { name: 'Card options', hidden: true })).toBeDefined();
  });

  test('the cards’ size is the shared density: compact here is compact in every table', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Compact' }));
    expect(localStorage.getItem('purlay.projects.density')).toBe('compact');
  });
});
