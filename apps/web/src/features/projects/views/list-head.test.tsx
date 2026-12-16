/**
 * The List's column heads as a real head row and the List as a tree grid in every grouping (D-428):
 *
 * - the heads are row 1 of the grid, column heads a screen reader can read, with the current sort on its head;
 * - the head is reached from the keyboard (↑ from the first line), walked with ← →, left with ↓, and the grid keeps one tab stop;
 * - `aria-selected` says which rows are chosen, `aria-current` which one is open in the panel;
 * - grouped, the List is still a tree grid: group heads are level 1, the items under them level 2;
 * - every item cell names its column, so a column hidden at a narrow width or by the view never shifts the others' places.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  clearToasts,
  id,
  must,
  open,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const KIRA = 'Kira sözleşmesi';
const TADILAT = 'Tadilat firması seçimi';

const grid = (world: World): HTMLElement => within(world.main()).getByRole('treegrid');
const heads = (world: World): readonly HTMLElement[] =>
  within(grid(world)).getAllByRole('columnheader');
const headNamed = (world: World, name: string): HTMLElement =>
  within(grid(world)).getByRole('columnheader', { name });
const sorted = (world: World): readonly (readonly [string, string])[] =>
  heads(world)
    .filter((head) => head.hasAttribute('aria-sort'))
    .map((head) => [head.textContent, head.getAttribute('aria-sort') ?? ''] as const);
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
};

/** Runs `body` with the window narrower than the laptop line (1180), where the List draws no Priority column. */
const onLaptop = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  document.documentElement.style.setProperty('--size-laptop', '1180px');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query === '(width < 1180px)',
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList,
  });
  try {
    await body();
  } finally {
    document.documentElement.style.removeProperty('--size-laptop');
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

describe('the head row', () => {
  test('is row 1 of the grid: column heads, each with its place, none hidden from a screen reader', async () => {
    const world = await open();
    const table = grid(world);
    const head = must(heads(world)[0]?.closest('[role="row"]'));
    expect(head.getAttribute('aria-rowindex')).toBe('1');
    expect(head.closest('[aria-hidden="true"]')).toBeNull();
    expect(
      heads(world).map((each) => [each.textContent, each.getAttribute('aria-colindex')]),
    ).toEqual([
      ['', '1'],
      ['Item', '2'],
      ['Status', '3'],
      ['Assignee', '4'],
      ['Due', '5'],
      ['Priority', '6'],
    ]);
    expect(
      within(must(heads(world)[0])).getByRole('checkbox', {
        name: 'Select every item shown',
      }),
    ).toBeDefined();
    expect(table.getAttribute('aria-colcount')).toBe('6');
    // Six lines of the plan (two stages, four items under them) and the two add lines, under the head.
    const lines = table.querySelectorAll('[role="rowgroup"]:last-child > [role="row"]').length;
    expect(table.getAttribute('aria-rowcount')).toBe(String(lines + 1));
    expect(stageOf(world, 'Plan').getAttribute('aria-rowindex')).toBe('2');
  });

  test('shows the columns the view shows, and every item cell names its column', async () => {
    const world = await open({ path: '?fields=assignee,createdBy,edited,editedBy,priority' });
    expect(heads(world).map((each) => each.textContent)).toEqual(['', 'Item', 'Status', 'Due']);
    expect(grid(world).getAttribute('aria-colcount')).toBe('4');
    const cells = within(rowOf(world, TADILAT)).getAllByRole('gridcell');
    expect(cells.map((cell) => cell.getAttribute('aria-colindex'))).toEqual(['1', '2', '3', '4']);
  });

  test('narrower than a laptop, Priority is not a column at all: the count and the places agree with what is drawn', async () => {
    await onLaptop(async () => {
      const world = await open();
      expect(heads(world).map((each) => each.textContent)).toEqual([
        '',
        'Item',
        'Status',
        'Assignee',
        'Due',
      ]);
      expect(grid(world).getAttribute('aria-colcount')).toBe('5');
      expect(within(rowOf(world, TADILAT)).getAllByRole('gridcell')).toHaveLength(5);
    });
  });

  test('names the Assignee head even where its word is drawn only for a wide window', async () => {
    const world = await open();
    expect(headNamed(world, 'Assignee')).toBeDefined();
  });

  test('marks the head of the current sort, and none when the sort has no column', async () => {
    const manual = await open();
    expect(sorted(manual)).toEqual([]);
    manual.view.unmount();
    for (const [sort, head] of [
      ['due', ['Due', 'ascending']],
      ['priority', ['Priority', 'descending']],
      ['title', ['Item', 'ascending']],
    ] as const) {
      const world = await open({ path: `?sort=${sort}` });
      expect(sorted(world)).toEqual([head]);
      world.view.unmount();
    }
    const start = await open({ path: '?sort=start' });
    expect(sorted(start)).toEqual([]);
  });
});

describe('the keyboard reaches the head', () => {
  test('↑ from the first line lands on Item; → walks the heads; ↓ goes back; the grid holds one tab stop', async () => {
    const world = await open();
    const stops = (): number => grid(world).querySelectorAll('[tabindex="0"]').length;
    act(() => {
      stageOf(world, 'Plan').focus();
    });
    press('ArrowUp');
    expectFocusOn(headNamed(world, 'Item'));
    // The head now holds the grid's one stop: no row and no control of a row keeps another.
    expect(stops()).toBe(1);
    press('ArrowRight');
    press('ArrowRight');
    press('ArrowRight');
    expectFocusOn(headNamed(world, 'Due'));
    expect(headNamed(world, 'Due').getAttribute('tabindex')).toBe('0');
    press('ArrowLeft');
    press('Home');
    expectFocusOn(
      within(must(heads(world)[0])).getByRole('checkbox', {
        name: 'Select every item shown',
      }),
    );
    press('End');
    expectFocusOn(headNamed(world, 'Priority'));
    press('ArrowDown');
    expectFocusOn(stageOf(world, 'Plan'));
    expect(stageOf(world, 'Plan').getAttribute('tabindex')).toBe('0');
  });

  test('Enter on a head sorts nothing yet: the address keeps its sort', async () => {
    const world = await open();
    act(() => {
      headNamed(world, 'Due').focus();
    });
    press('Enter');
    expect(world.here()).not.toContain('sort=');
    expectFocusOn(headNamed(world, 'Due'));
  });

  test('Space on the head’s box chooses every row, from the keyboard alone', async () => {
    const world = await open();
    const all = within(must(heads(world)[0])).getByRole('checkbox', {
      name: 'Select every item shown',
    });
    act(() => {
      stageOf(world, 'Plan').focus();
    });
    press('ArrowUp');
    press('Home');
    expectFocusOn(all);
    await person().keyboard(' ');
    expect(all.getAttribute('aria-checked')).toBe('true');
  });
});

/**
 * Runs `body` with a window whose width the test moves (`resize`), as a browser's media queries answer it: the lines are the
 * stylesheet's own (`width < N` for the tokens, `max-width` for anything older).
 */
const withWindow = async (
  body: (resize: (width: number) => void) => Promise<void>,
  width = 1440,
): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const root = document.documentElement.style;
  root.setProperty('--size-laptop', '1180px');
  root.setProperty('--size-phone', '720px');
  root.setProperty('--size-narrow', '900px');
  let now = width;
  const told = new Set<() => void>();
  const answer = (query: string): boolean => {
    const below = /\(width < (\d+)px\)/.exec(query);
    if (below !== null) return now < Number(below[1]);
    const most = /\(max-width: (\d+)px\)/.exec(query);
    if (most !== null) return now <= Number(most[1]);
    return false;
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        media: query,
        get matches(): boolean {
          return answer(query);
        },
        addEventListener: (_type: string, listener: () => void): void => {
          told.add(listener);
        },
        removeEventListener: (_type: string, listener: () => void): void => {
          told.delete(listener);
        },
      }) as unknown as MediaQueryList,
  });
  try {
    await body((next) => {
      now = next;
      act(() => {
        for (const listener of told) listener();
      });
    });
  } finally {
    for (const token of ['--size-laptop', '--size-phone', '--size-narrow'])
      root.removeProperty(token);
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

describe('the grid is never left without a tab stop when the head that held it goes', () => {
  /**
   * The grid's roving stop, on a row or a head: there is always exactly one. (A stage row's own buttons are stops of their own
   * until cells take the focus, PR 7; they are not the roving stop.)
   */
  const stopsOf = (world: World): readonly Element[] => [
    ...grid(world).querySelectorAll(
      '[tabindex="0"][aria-rowindex], [tabindex="0"][data-head-cell]',
    ),
  ];
  const toHead = (world: World, name: string): void => {
    act(() => {
      stageOf(world, 'Plan').focus();
    });
    press('ArrowUp');
    act(() => {
      headNamed(world, name).focus();
    });
  };

  test('Due’s head held it, then Fields hid Due', async () => {
    const world = await open();
    toHead(world, 'Due');
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    await person().click(await world.view.findByRole('menuitemcheckbox', { name: 'Due' }));
    await person().keyboard('{Escape}');
    await settle();
    expect(within(grid(world)).queryByRole('columnheader', { name: 'Due' })).toBeNull();
    expect(stopsOf(world)).toHaveLength(1);
    expect(stopsOf(world)[0]?.getAttribute('aria-rowindex')).not.toBeNull();
  });

  test('Priority’s head held it (End), then the window narrowed past a laptop’s', async () => {
    await withWindow(async (resize) => {
      const world = await open();
      act(() => {
        stageOf(world, 'Plan').focus();
      });
      press('ArrowUp');
      press('End');
      expectFocusOn(headNamed(world, 'Priority'));
      resize(1100);
      await settle();
      expect(within(grid(world)).queryByRole('columnheader', { name: 'Priority' })).toBeNull();
      expect(stopsOf(world)).toHaveLength(1);
      expect(stopsOf(world)[0]?.getAttribute('aria-rowindex')).not.toBeNull();
    });
  });

  test('a head held it, then the window became a phone’s, which draws no head', async () => {
    await withWindow(async (resize) => {
      const world = await open();
      toHead(world, 'Status');
      resize(390);
      await settle();
      expect(within(grid(world)).queryAllByRole('columnheader')).toHaveLength(0);
      expect(stopsOf(world)).toHaveLength(1);
    });
  });

  test('the box’s head held it, then every item went and the box with them', async () => {
    const world = await open();
    act(() => {
      stageOf(world, 'Plan').focus();
    });
    press('ArrowUp');
    press('Home');
    await world.elsewhere((items) => items.filter((each) => each.parentId === null));
    expect(
      within(must(heads(world)[0])).queryByRole('checkbox', { name: 'Select every item shown' }),
    ).toBeNull();
    expect(stopsOf(world)).toHaveLength(1);
  });
});

describe('the phone’s line is the stylesheet’s (max-phone: is width < 720px)', () => {
  for (const [width, phone] of [
    [719, true],
    [720, false],
    [721, false],
  ] as const)
    test(`at ${String(width)} px the List is ${phone ? 'a phone’s, two lines a row and no head' : 'a table, with its head'}`, async () => {
      await withWindow(async () => {
        const world = await open();
        expect(within(grid(world)).queryAllByRole('columnheader').length > 0).toBe(!phone);
      }, width);
    });
});

describe('what a row says it is', () => {
  test('chosen rows are selected; the row open in the panel is current, not selected', async () => {
    const world = await open({ path: `?item=${id(4)}` });
    expect(grid(world).getAttribute('aria-multiselectable')).toBe('true');
    expect(rowOf(world, TADILAT).getAttribute('aria-current')).toBe('true');
    expect(rowOf(world, TADILAT).getAttribute('aria-selected')).toBe('false');
    expect(rowOf(world, KIRA).getAttribute('aria-selected')).toBe('false');
    expect(rowOf(world, KIRA).getAttribute('aria-current')).toBeNull();
    await person().click(
      within(rowOf(world, KIRA)).getByRole('checkbox', { name: `Select ${KIRA}` }),
    );
    expect(rowOf(world, KIRA).getAttribute('aria-selected')).toBe('true');
    expect(rowOf(world, TADILAT).getAttribute('aria-selected')).toBe('false');
  });

  test('a stage open in the panel is current, as an item is; the other stages are not', async () => {
    const world = await open({ path: `?item=${id(1)}` });
    expect(stageOf(world, 'Plan').getAttribute('aria-current')).toBe('true');
    expect(stageOf(world, 'Hazırlık').getAttribute('aria-current')).toBeNull();
    expect(rowOf(world, TADILAT).getAttribute('aria-current')).toBeNull();
  });

  test('where nothing can be chosen (a guest), no row claims to be selectable', async () => {
    const world = await open({ guest: true });
    expect(grid(world).getAttribute('aria-multiselectable')).toBeNull();
    expect(rowOf(world, KIRA).getAttribute('aria-selected')).toBeNull();
  });

  test('grouped, the List is a tree grid: each group head is level 1 and open, the items under it level 2', async () => {
    const world = await open({ path: '?group=status' });
    const table = grid(world);
    const groupRows = [...table.querySelectorAll<HTMLElement>('[role="row"]')].filter(
      (row) => row.querySelector('[data-group-pill]') !== null,
    );
    expect(groupRows.length).toBeGreaterThan(0);
    for (const row of groupRows) {
      expect(row.getAttribute('aria-level')).toBe('1');
      expect(row.getAttribute('aria-expanded')).toBe('true');
    }
    expect(rowOf(world, KIRA).getAttribute('aria-level')).toBe('2');
    expect(rowOf(world, TADILAT).getAttribute('aria-level')).toBe('2');
  });

  test('in the plan, a stage is level 1 and the items under it follow the tree', async () => {
    const world = await open();
    expect(stageOf(world, 'Plan').getAttribute('aria-level')).toBe('1');
    expect(rowOf(world, TADILAT).getAttribute('aria-level')).toBe('2');
    await person().click(
      within(rowOf(world, TADILAT)).getByRole('button', { name: `Show what is under ${TADILAT}` }),
    );
    expect(rowOf(world, 'Açılış daveti').getAttribute('aria-level')).toBe('3');
  });
});

describe('axe', () => {
  test('passes the plan, a chosen row and the open row, with the head reached from the keyboard', async () => {
    const world = await open({ path: `?item=${id(4)}` });
    await person().click(
      within(rowOf(world, KIRA)).getByRole('checkbox', { name: `Select ${KIRA}` }),
    );
    act(() => {
      headNamed(world, 'Due').focus();
    });
    await expectNoAxeViolations(grid(world));
  });

  test('passes every grouping: no level or expanded state a grid row cannot carry', async () => {
    for (const group of ['status', 'assignee', 'stage']) {
      const world = await open({ path: `?group=${group}&sort=due` });
      await expectNoAxeViolations(grid(world));
      world.view.unmount();
    }
  });
});
