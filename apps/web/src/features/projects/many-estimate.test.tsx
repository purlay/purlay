/**
 * An estimate for the rows chosen (#2939, D-511): typed in ⌘K and read by the rule of an item's own field, reached by the bar, by G
 * and by the palette, said once with one Undo.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../data/errors';
import { tr } from '../../i18n/catalogue/tr';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  clearToasts,
  id,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const RAF = 'Raf montajı';
const KIRA = 'Kira sözleşmesi';
const STEP = 'Estimate…';

const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};

const choose = async (world: World, ...titles: readonly string[]): Promise<void> => {
  for (const title of titles) {
    act(() => {
      rowOf(world, title).focus();
    });
    await press(' ');
  }
};

const stepField = (world: World, title = STEP): Promise<HTMLElement> =>
  waitFor(() => world.view.getByRole('combobox', { name: title }));

const optionNames = (world: World): readonly string[] =>
  world.view.getAllByRole('option').map((option) => option.textContent.trim());

const estimates = (world: World): readonly (number | null)[] =>
  [id(6), id(3)].map(
    (itemId) => world.items().find((item) => item.id === itemId)?.estimateMinutes ?? null,
  );

/** Chooses both rows, opens the step by G and types `typed`. */
const typeFor = async (world: World, typed: string): Promise<void> => {
  await choose(world, RAF, KIRA);
  await press('g');
  await stepField(world);
  if (typed !== '') await press(typed);
};

describe('an estimate for the rows chosen', () => {
  for (const [typed, minutes, words] of [
    ['2sa', 120, '2h'],
    ['30dk', 30, '30m'],
    ['1,5sa', 90, '1h 30m'],
    ['6h', 360, '6h'],
    ['1:30', 90, '1h 30m'],
  ] as const)
    test(`${typed} is given to each of them, in one request, and Undo puts back what each had`, async () => {
      const world = await open();
      const before = estimates(world);
      await typeFor(world, typed);
      expect(optionNames(world)).toEqual([`Set the estimate to ${words}`]);
      await press('{Enter}');
      await waitFor(() => {
        expect(estimates(world)).toEqual([minutes, minutes]);
      });
      expect(world.manyRequests).toEqual([2]);
      await person().click(world.view.getByRole('button', { name: 'Undo' }));
      await waitFor(() => {
        expect(estimates(world)).toEqual(before);
      });
      await leave(world);
    });

  test('nothing typed, and zero, clear it', async () => {
    const world = await open();
    await typeFor(world, '3h');
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)).toEqual([180, 180]);
    });
    await press('g');
    await stepField(world);
    expect(optionNames(world)).toEqual(['No estimate']);
    await press('0');
    expect(optionNames(world)).toEqual(['No estimate']);
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)).toEqual([null, null]);
    });
    await leave(world);
  });

  for (const [typed, why] of [
    ['2s', 'Write it like 6h or 1h 30m'],
    ['yarın', 'Write it like 6h or 1h 30m'],
    ['-2h', 'Write it like 6h or 1h 30m'],
    ['1000h', 'An estimate can be at most 999 hours.'],
  ] as const)
    test(`${typed} says why and changes nothing`, async () => {
      const world = await open();
      await typeFor(world, typed);
      expect(optionNames(world)).toEqual([why]);
      await press('{Enter}');
      expect(world.updated).toEqual([]);
      expect(await stepField(world)).toBeDefined();
      await leave(world);
    });

  const status = (world: World): HTMLElement =>
    within(world.view.getByRole('dialog')).getByRole('status');
  const row = (world: World): HTMLElement => world.view.getByRole('option');

  test('a screen reader is told the value as it was read, and what to write where it is none', async () => {
    const world = await open();
    await typeFor(world, '1,5sa');
    const field = await stepField(world);
    expect(status(world).textContent).toBe('Set the estimate to 1h 30m');
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(field.hasAttribute('aria-describedby')).toBe(false);
    await person().clear(field);
    await press('yarın');
    expect(status(world).textContent).toBe('Write it like 6h or 1h 30m');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Write it like 6h or 1h 30m',
    );
    // Said again on Enter: a live region tells only what is put into it anew.
    const said = status(world).firstElementChild;
    await press('{Enter}');
    expect(status(world).textContent).toBe('Write it like 6h or 1h 30m');
    expect(status(world).firstElementChild).not.toBe(said);
    await leave(world);
  });

  test('why words are no estimate is written in an ink that is read, not a closed row’s', async () => {
    const world = await open();
    await typeFor(world, 'yarın');
    expect(row(world).className).toContain('text-ink-muted');
    expect(row(world).className).not.toContain('text-ink-faint');
    await leave(world);
  });

  /** Both rows with an estimate, and the step open on them again with nothing typed. */
  const estimatedThenAsked = async (world: World): Promise<HTMLElement> => {
    await typeFor(world, '3h');
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)).toEqual([180, 180]);
    });
    await press('g');
    return await stepField(world);
  };

  test('Enter on an empty field clears nothing of several that have estimates, until the row is gone to', async () => {
    const world = await open();
    const field = await estimatedThenAsked(world);
    expect(optionNames(world)).toEqual(['No estimate']);
    expect(field.hasAttribute('aria-activedescendant')).toBe(false);
    expect(row(world).getAttribute('aria-selected')).toBe('false');
    // The foot promises nothing Enter would not do.
    expect(within(world.view.getByRole('dialog')).queryByText('Enter')).toBeNull();
    await press('{Enter}');
    expect(world.manyRequests).toEqual([2]);
    expect(estimates(world)).toEqual([180, 180]);
    await press('{ArrowUp}');
    expect(row(world).getAttribute('aria-selected')).toBe('true');
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)).toEqual([null, null]);
    });
    await leave(world);
  });

  test('a press on “No estimate” clears them', async () => {
    const world = await open();
    await estimatedThenAsked(world);
    await person().click(row(world));
    await waitFor(() => {
      expect(estimates(world)).toEqual([null, null]);
    });
    await leave(world);
  });

  test('one chosen item’s estimate is cleared by Enter on the empty field, as its own field’s is', async () => {
    const world = await open();
    await choose(world, RAF);
    // One row’s G opens the item’s panel; its step is the bar’s.
    const askByBar = async (): Promise<void> => {
      const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
      await person().click(within(bar).getByRole('button', { name: 'More' }));
      await person().click(await world.view.findByRole('menuitem', { name: 'Estimate' }));
      await stepField(world);
    };
    await askByBar();
    await press('3h');
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)[0]).toBe(180);
    });
    await askByBar();
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)[0]).toBeNull();
    });
    await leave(world);
  });

  test('a refused value is not taken for a server still being updated', async () => {
    const world = await open({
      over: {
        changeWorkItems: () =>
          Promise.reject(
            new ApiError(400, 'VALIDATION_FAILED', 'The request did not match the contract.', {
              'changes/0/set/estimateMinutes': 'Expected integer to be less or equal to 59940',
            }),
          ),
      },
    });
    await typeFor(world, '2h');
    await press('{Enter}');
    await waitFor(() => {
      expect(world.view.getAllByText(/could not be changed|Nothing/i)).not.toHaveLength(0);
    });
    expect(world.view.queryByText(/still being updated/)).toBeNull();
    await leave(world);
  });

  test('the bar’s “⋯” opens the same step, and Escape leaves the rows chosen', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    expect(within(bar).queryByRole('button', { name: 'Estimate' })).toBeNull();
    await person().click(within(bar).getByRole('button', { name: 'More' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Estimate' }));
    await stepField(world);
    await press('{Escape}');
    expect(world.view.queryByRole('combobox') === null).toBe(true);
    expect(world.updated).toEqual([]);
    expect(within(rowOf(world, KIRA)).getByRole('checkbox').getAttribute('aria-checked')).toBe(
      'true',
    );
    await leave(world);
  });

  test('one refused is named and the others done, and Undo takes back only those', async () => {
    const world = await open({ refuse: (itemId) => itemId === id(3) });
    await typeFor(world, '2h');
    await press('{Enter}');
    await waitFor(() => {
      expect(estimates(world)[0]).toBe(120);
    });
    expect(estimates(world)[1]).toBeNull();
    expect(world.view.getByText(/Not changed:/)).toBeDefined();
    const asked = world.updated.length;
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(estimates(world)[0]).toBeNull();
    });
    expect(world.updated.slice(asked).map(({ itemId }) => itemId)).toEqual([id(6)]);
    await leave(world);
  });

  test('a server from before this refuses the whole request, and the person is told what to do', async () => {
    const world = await open({
      over: {
        changeWorkItems: () =>
          Promise.reject(
            new ApiError(400, 'VALIDATION_FAILED', 'The request did not match the contract.', {
              'changes/0/set/estimateMinutes': 'Unexpected property',
            }),
          ),
      },
    });
    await typeFor(world, '2h');
    await press('{Enter}');
    await waitFor(() => {
      expect(
        world.view.getByText(/The server is still being updated and takes one estimate/),
      ).toBeDefined();
    });
    expect(estimates(world)).toEqual([null, null]);
    await leave(world);
  });

  test('it is said in Turkish', async () => {
    const world = await open({ locale: 'tr' });
    await choose(world, RAF, KIRA);
    await press('g');
    await stepField(world, tr['projects.menu.setEstimate']);
    await press('2sa');
    expect(optionNames(world)).toEqual(['Tahmini 2 sa yap']);
    await press('{Enter}');
    await waitFor(() => {
      expect(world.view.getByText('2 işe 2 sa tahmin verildi')).toBeDefined();
    });
    await leave(world);
  });
});
