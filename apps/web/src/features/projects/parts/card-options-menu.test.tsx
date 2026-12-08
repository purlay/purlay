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
      ['Blockers', 'true'],
      ['Comments', 'true'],
    ]);
    await person().click(view.getByRole('menuitemcheckbox', { name: 'Assignee' }));
    expect([...kept().hidden]).toEqual(['assignee']);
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
      'Nothing',
      'Status',
      'Priority',
      'Comfortable',
      'Compact',
    ]);
    await person().click(view.getByRole('menuitemradio', { name: 'Priority' }));
    expect(kept().accent).toBe('priority');
  });

  test('the cards’ size is the shared density: compact here is compact in every table', async () => {
    const view = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Compact' }));
    expect(localStorage.getItem('purlay.projects.density')).toBe('compact');
  });
});
