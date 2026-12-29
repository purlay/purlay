/**
 * The Board's card options, as its toolbar offers them (Board design v1, D-394): the view's density and fields, kept with the
 * view, and the colour of a card's edge, the person's on this device; each choice keeping the menu open.
 */
import { groupNameOf } from '../../../testing/group-name';
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { CardOptionsMenu } from './card-options-menu';
import { cardOptionsKey, readCardOptions, writeCardOptions, type CardAccent } from './card-options';
import type { SavedViewDensity } from '@purlay/types';
import { BOARD_FIELDS } from './view-fields';

installDom();

afterEach(() => {
  localStorage.clear();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

interface Drawn {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly densities: SavedViewDensity[];
  readonly hiddens: (readonly string[])[];
}

const draw = async (
  columnsSay: CardAccent = 'status',
  density: SavedViewDensity = 'comfortable',
  hidden: ReadonlySet<string> = new Set(['createdBy', 'edited', 'editedBy']),
): Promise<Drawn> => {
  const densities: SavedViewDensity[] = [];
  const hiddens: (readonly string[])[] = [];
  const view = await renderApp(
    <SessionGate>
      <CardOptionsMenu
        fields={BOARD_FIELDS}
        hidden={hidden}
        onHidden={(next) => hiddens.push(next)}
        card={new Set()}
        onCard={() => undefined}
        density={density}
        onDensity={(next) => densities.push(next)}
        columnsSay={columnsSay}
      />
    </SessionGate>,
    { api: aSignedInApi() },
  );
  await settle();
  return { view, densities, hiddens };
};

const kept = (): ReturnType<typeof readCardOptions> =>
  readCardOptions(localStorage.getItem(cardOptionsKey(IDS.me)));

describe('the card options', () => {
  test('holds the view’s density and fields, then the person’s colour, each under its own heading', async () => {
    const { view } = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await view.findAllByRole('menuitemradio');
    expect(
      view
        .getAllByRole('menuitemradio')
        .map((choice) => [choice.textContent, choice.getAttribute('aria-checked')]),
    ).toEqual([
      ['Compact', 'false'],
      ['Comfortable', 'true'],
      ['Spacious', 'false'],
      ['None', 'true'],
      ['Priority', 'false'],
    ]);
    expect(view.getAllByRole('menuitemcheckbox').map((choice) => choice.textContent)).toEqual([
      'Assignee',
      'Due',
      'Priority',
      'Estimate',
      'Sub-items',
      'Dependencies',
      'Comments',
    ]);
    expect(view.getByText('Density, saved with the view')).toBeDefined();
    expect(view.getByText('Shown on the card')).toBeDefined();
    expect(view.getAllByRole('menuitemradio').map(groupNameOf)).toEqual([
      'Density, saved with the view',
      'Density, saved with the view',
      'Density, saved with the view',
      'Colour cards by',
      'Colour cards by',
    ]);
    expect(new Set(view.getAllByRole('menuitemcheckbox').map(groupNameOf))).toEqual(
      new Set(['Shown on the card']),
    );
  });

  test('a density chosen is the view’s; the menu stays open', async () => {
    const { view, densities } = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Spacious' }));
    expect(densities).toEqual(['spacious']);
    expect(view.getByRole('menu')).toBeDefined();
  });

  test('a field turned off is the view’s, and the default fields come back from the menu', async () => {
    const { view, hiddens } = await draw(
      'status',
      'comfortable',
      new Set(['createdBy', 'due', 'edited', 'editedBy']),
    );
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemcheckbox', { name: 'Comments' }));
    expect(hiddens).toEqual([['comments', 'createdBy', 'due', 'edited', 'editedBy']]);
    await person().click(view.getByRole('menuitem', { name: 'Show the default fields' }));
    expect(hiddens.at(-1)).toEqual(['createdBy', 'edited', 'editedBy', 'labels', 'start']);
  });

  test('on columns of statuses the colour is none or priority: a status colour would repeat its column', async () => {
    const { view } = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    await person().click(await view.findByRole('menuitemradio', { name: 'Priority' }));
    expect(kept().accent).toBe('priority');
    await person().click(view.getByRole('menuitemradio', { name: 'None' }));
    expect(kept().accent).toBe('none');
  });

  test('a Status kept from before reads as None there: none ticked, nothing said changed', async () => {
    localStorage.setItem(cardOptionsKey(IDS.me), writeCardOptions({ accent: 'status' }));
    const { view } = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    expect(
      (await view.findByRole('menuitemradio', { name: 'None' })).getAttribute('aria-checked'),
    ).toBe('true');
    expect(view.queryByRole('menuitem', { name: 'Reset card options' })).toBeNull();
  });

  test('where columns are something other than statuses, Status is offered', async () => {
    const { view } = await draw('none');
    await person().click(view.getByRole('button', { name: 'Card options' }));
    expect(
      (await view.findAllByRole('menuitemradio')).slice(3).map((choice) => choice.textContent),
    ).toEqual(['None', 'Status', 'Priority']);
  });

  test('on columns of priorities Priority is not offered, and a kept Priority reads as None (#2209)', async () => {
    localStorage.setItem(cardOptionsKey(IDS.me), writeCardOptions({ accent: 'priority' }));
    const { view } = await draw('priority');
    await person().click(view.getByRole('button', { name: 'Card options' }));
    expect(
      (await view.findAllByRole('menuitemradio')).slice(3).map((choice) => choice.textContent),
    ).toEqual(['None', 'Status']);
    expect(view.getByRole('menuitemradio', { name: 'None' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  test('a colour changed from the default: the button says so and the menu ends with Reset, which brings it back', async () => {
    const { view } = await draw();
    await person().click(view.getByRole('button', { name: 'Card options' }));
    expect(view.queryByRole('menuitem', { name: 'Reset card options' })).toBeNull();
    await person().click(await view.findByRole('menuitemradio', { name: 'Priority' }));
    expect(view.getByRole('button', { name: 'Card options, changed', hidden: true })).toBeDefined();
    await person().click(view.getByRole('menuitem', { name: 'Reset card options' }));
    expect(kept()).toEqual({ accent: 'none' });
    expect(view.getByRole('button', { name: 'Card options', hidden: true })).toBeDefined();
  });
});
