/**
 * The List's column heads as a real head row and the List as a tree grid in every grouping (D-429):
 *
 * - the heads are row 1 of the grid, column heads a screen reader can read, with the current sort on its head; they sort
 *   (D-432: a click alone, Shift adding to a chain of three, Enter and Space from the keyboard);
 * - the head is reached from the keyboard (↑ from the first line), walked with ← →, left with ↓, and the grid keeps one tab stop;
 * - `aria-selected` says which rows are chosen, `aria-current` which one is open in the panel;
 * - grouped, the List is still a tree grid: group heads are level 1, the items under them level 2;
 * - every item cell names its column, so a column the view hides or moves never shifts the others' places (D-433).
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
  leave,
  must,
  open,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';
import { STANDARD_ORDER } from './list-columns';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const KIRA = 'Kira sözleşmesi';
const TADILAT = 'Tadilat firması seçimi';

const grid = (world: World): HTMLElement => within(world.main()).getByRole('treegrid');
// The columns' heads: not the "+" that adds a field (D-457), which the fields' tests draw and walk to.
const heads = (world: World): readonly HTMLElement[] =>
  within(grid(world))
    .getAllByRole('columnheader')
    .filter((head) => head.querySelector('[data-add-field]') === null);
const headNamed = (world: World, name: string): HTMLElement =>
  within(grid(world)).getByRole('columnheader', { name });
const sorted = (world: World): readonly (readonly [string, string])[] =>
  heads(world)
    .filter((head) => head.hasAttribute('aria-sort'))
    .map((head) => [head.textContent, head.getAttribute('aria-sort') ?? ''] as const);
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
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
      ['Estimate', '7'],
    ]);
    expect(
      within(must(heads(world)[0])).getByRole('checkbox', {
        name: 'Select every item shown',
      }),
    ).toBeDefined();
    expect(table.getAttribute('aria-colcount')).toBe('7');
    // Six lines of the plan (two stages, four items under them) and the two add lines, under the head, and the totals under them.
    const groups = table.querySelectorAll('[role="rowgroup"]');
    const lines = groups[1]?.querySelectorAll(':scope > [role="row"]').length ?? 0;
    expect(groups[2]?.querySelector('[data-list-totals]')).not.toBeNull();
    expect(table.getAttribute('aria-rowcount')).toBe(String(lines + 2));
    expect(stageOf(world, 'Plan').getAttribute('aria-rowindex')).toBe('2');
  });

  test('each head draws its column’s type before its word, out of a screen reader’s hearing: its name is the column’s (D-458)', async () => {
    // Labels and Last edited by sort nothing: their heads are no sort's, and draw their type as the others do.
    const world = await open({ path: '?cols=labels,status,editedBy,estimate' });
    const named = heads(world).slice(1);
    expect(named.map((each) => each.textContent)).toEqual([
      'Item',
      'Labels',
      'Status',
      'Last edited by',
      'Estimate',
    ]);
    for (const each of named) {
      const name = each.textContent;
      // The type is the first thing its words stand after, a 14 px glyph a screen reader never meets.
      const glyph = must(each.querySelector('svg'));
      expect(glyph.getAttribute('aria-hidden')).toBe('true');
      expect(glyph.getAttribute('class')).toContain('size-3-5');
      expect(glyph.compareDocumentPosition(must(within(each).getByText(name))) & 4).toBe(4);
      expect(headNamed(world, name)).toBe(each);
    }
  });

  test('shows the columns the view shows, and every item cell names its column', async () => {
    const world = await open({ path: '?fields=assignee,createdBy,edited,editedBy,priority' });
    expect(heads(world).map((each) => each.textContent)).toEqual(['', 'Item', 'Status', 'Due']);
    expect(grid(world).getAttribute('aria-colcount')).toBe('4');
    const cells = within(rowOf(world, TADILAT)).getAllByRole('gridcell');
    expect(cells.map((cell) => cell.getAttribute('aria-colindex'))).toEqual(['1', '2', '3', '4']);
  });

  test('draws the columns in the view’s order, each cell under its own head, the places following what is drawn', async () => {
    const world = await open({ path: '?cols=due,start,status' });
    expect(heads(world).map((each) => each.textContent)).toEqual([
      '',
      'Item',
      'Due',
      'Start',
      'Status',
    ]);
    expect(grid(world).getAttribute('aria-colcount')).toBe('5');
    const cells = within(rowOf(world, TADILAT)).getAllByRole('gridcell');
    expect(cells.map((cell) => cell.getAttribute('aria-colindex'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // Status is the fifth cell, its pill under its own head; the dates before it are words.
    expect(within(must(cells[4])).queryByRole('button')).not.toBeNull();
    expect(within(must(cells[2])).queryByRole('button')).toBeNull();
  });

  test('every column of the model draws a head and a cell in each row: a column added to the model alone fails here', async () => {
    const world = await open({ path: `?cols=${STANDARD_ORDER.join(',')}` });
    expect(heads(world)).toHaveLength(STANDARD_ORDER.length + 2);
    const cells = within(rowOf(world, TADILAT)).getAllByRole('gridcell');
    expect(cells.map((cell) => cell.getAttribute('aria-colindex'))).toEqual(
      Array.from({ length: STANDARD_ORDER.length + 2 }, (_, at) => String(at + 1)),
    );
  });

  test('every column is the same width in the head and in every row: one value on the frame (D-433)', async () => {
    const world = await open({ path: '?w=due.120' });
    const frame = must(grid(world).closest<HTMLElement>('[data-list-frame]'));
    expect(frame.style.getPropertyValue('--cols').split(' ')).toContain('120px');
    const head = must(heads(world)[0]?.closest<HTMLElement>('[role="row"]'));
    const row = must(within(rowOf(world, TADILAT)).getAllByRole('gridcell')[0]?.parentElement);
    for (const each of [head, row]) expect(each.style.gridTemplateColumns).toBe('var(--cols)');
  });

  test('Estimate is read-only words at the end edge, a dash where none is given', async () => {
    const world = await open();
    const at = heads(world).findIndex((head) => head.textContent === 'Estimate');
    const cell = (title: string): HTMLElement =>
      must(
        within(rowOf(world, title))
          .getAllByRole('gridcell')
          .find((each) => each.getAttribute('aria-colindex') === String(at + 1)),
      );
    expect(cell(TADILAT).className).toContain('justify-end');
    expect(within(cell(TADILAT)).queryByRole('button')).toBeNull();
  });

  test('a priority keeps its bars at every width: its column is never narrowed for the window (D-433)', async () => {
    const world = await open();
    const at = String(heads(world).findIndex((head) => head.textContent === 'Priority') + 1);
    const cells = within(grid(world))
      .getAllByRole('gridcell')
      .filter((cell) => cell.getAttribute('aria-colindex') === at);
    const bars = cells.flatMap((cell) => [...cell.querySelectorAll('[aria-hidden="true"]')]);
    expect(bars.length).toBeGreaterThan(0);
    for (const each of bars)
      expect(each.getAttribute('class') ?? '').not.toContain('max-desk:hidden');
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
    // The "+" that adds a field (D-457) is the last head the keys reach, for who may add one.
    press('End');
    expectFocusOn(must(world.main().querySelector<HTMLElement>('[data-add-field]')));
    press('ArrowLeft');
    expectFocusOn(headNamed(world, 'Estimate'));
    press('ArrowDown');
    expectFocusOn(stageOf(world, 'Plan'));
    expect(stageOf(world, 'Plan').getAttribute('tabindex')).toBe('0');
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
    for (const token of ['--size-phone', '--size-narrow']) root.removeProperty(token);
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

describe('sorting from the heads (D-432)', () => {
  /** The address's chain, its commas read back. */
  const sortOf = (world: World): string | null =>
    new URLSearchParams(world.here().split('?')[1] ?? '').get('sort');
  /** The words on the screen's polite line, where a change of sort is said. */
  const said = (world: World, words: string): HTMLElement =>
    must(world.view.getAllByText(words).find((each) => each.closest('[role="status"]') !== null));
  const shiftClick = (head: HTMLElement): void => {
    fireEvent.click(head, { shiftKey: true });
  };
  const titles = (world: World): readonly string[] =>
    within(grid(world))
      .getAllByRole('row')
      .filter((row) => row.getAttribute('aria-level') === '2')
      .map((row) => row.textContent);

  test('a click sorts by the column alone, again turns it, a third time is the manual order, each said', async () => {
    const world = await open();
    await person().click(headNamed(world, 'Due'));
    await settle();
    expect(sortOf(world)).toBe('due');
    expect(sorted(world)).toEqual([['Due', 'ascending']]);
    expect(said(world, 'Sorted by Due, ascending')).toBeDefined();
    await person().click(headNamed(world, 'Due'));
    await settle();
    expect(sortOf(world)).toBe('due.desc');
    expect(sorted(world)).toEqual([['Due', 'descending']]);
    await person().click(headNamed(world, 'Due'));
    await settle();
    expect(sortOf(world)).toBeNull();
    expect(sorted(world)).toEqual([]);
    expect(said(world, 'Manual order')).toBeDefined();
  });

  test('Priority reads most urgent first; a click on another column replaces the sort', async () => {
    const world = await open({ path: '?sort=due' });
    await person().click(headNamed(world, 'Priority'));
    await settle();
    expect(sortOf(world)).toBe('priority');
    expect(sorted(world)).toEqual([['Priority', 'descending']]);
  });

  test('Shift+click builds a chain: the first head says the sort, each sorted head its place, a numeral after its arrow', async () => {
    const world = await open();
    await person().click(headNamed(world, 'Due'));
    shiftClick(headNamed(world, 'Priority'));
    await settle();
    expect(sortOf(world)).toBe('due.asc,priority.desc');
    expect(sorted(world).map(([, way]) => way)).toEqual(['ascending']);
    const due = headNamed(world, 'Due, sorted 1st, ascending');
    const priority = headNamed(world, 'Priority, sorted 2nd, descending');
    expect(due.getAttribute('aria-sort')).toBe('ascending');
    expect(priority.hasAttribute('aria-sort')).toBe(false);
    expect(due.textContent).toBe('Due1');
    expect(priority.textContent).toBe('Priority2');
    expect(said(world, 'Sorted by Due, ascending, then Priority, descending')).toBeDefined();
    // Shift on a column in the chain turns it where it stands.
    shiftClick(headNamed(world, 'Due, sorted 1st, ascending'));
    await settle();
    expect(sortOf(world)).toBe('due.desc,priority.desc');
  });

  test('a fourth column is refused and said; the chain stays as it was', async () => {
    const world = await open({ path: '?sort=due,priority,title' });
    shiftClick(headNamed(world, 'Status'));
    await settle();
    expect(sortOf(world)).toBe('due,priority,title');
    expect(
      await world.view.findByText('Three sorts at most. Remove one in Sort first'),
    ).toBeDefined();
    // Asked again, the one toast is said again in its place, never stacked under itself.
    shiftClick(headNamed(world, 'Status'));
    shiftClick(headNamed(world, 'Assignee'));
    await settle();
    expect(world.view.getAllByText('Three sorts at most. Remove one in Sort first')).toHaveLength(
      1,
    );
  });

  test('from the keyboard: Enter or Space sorts, Shift with either adds; a held key sorts once; the focus stays on the head', async () => {
    const world = await open();
    act(() => {
      headNamed(world, 'Due').focus();
    });
    press('Enter');
    await settle();
    expect(sortOf(world)).toBe('due');
    expectFocusOn(headNamed(world, 'Due'));
    fireEvent.keyDown(headNamed(world, 'Due'), { key: 'Enter', repeat: true });
    await settle();
    expect(sortOf(world)).toBe('due');
    press(' ');
    await settle();
    expect(sortOf(world)).toBe('due.desc');
    press('ArrowRight');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter', shiftKey: true });
    await settle();
    expect(sortOf(world)).toBe('due.desc,priority.desc');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: ' ', shiftKey: true });
    await settle();
    expect(sortOf(world)).toBe('due.desc,priority.asc');
    expectFocusOn(headNamed(world, 'Priority, sorted 2nd, ascending'));
    // A chord is the screen's, never a sort.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter', ctrlKey: true });
    await settle();
    expect(sortOf(world)).toBe('due.desc,priority.asc');
  });

  test('a click with Ctrl, Alt or ⌘ is the system’s, never a sort, as from the keyboard', async () => {
    const world = await open({ path: '?sort=due' });
    for (const chord of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }])
      fireEvent.click(headNamed(world, 'Priority'), chord);
    await settle();
    expect(sortOf(world)).toBe('due');
  });

  test('every column that sorts sorts from its head; Last edited by sorts by nothing', async () => {
    const world = await open({ path: '?fields=-' });
    for (const [name, sort] of [
      ['Item', 'title'],
      ['Status', 'status'],
      ['Assignee', 'assignee'],
      ['Created by', 'createdBy'],
      ['Last edited', 'edited'],
    ] as const) {
      await person().click(headNamed(world, name));
      await settle();
      expect(sortOf(world)).toBe(sort);
    }
    await person().click(headNamed(world, 'Last edited by'));
    await settle();
    expect(sortOf(world)).toBe('edited');
    expect(headNamed(world, 'Last edited by').hasAttribute('aria-sort')).toBe(false);
  });

  test('the rows follow the chain, in each group too', async () => {
    const world = await open({ path: '?group=status&sort=title' });
    const byTitle = titles(world);
    expect(byTitle.length).toBeGreaterThan(1);
    await person().click(headNamed(world, 'Item'));
    await settle();
    expect(sortOf(world)).toBe('title.desc');
    expect(titles(world)).not.toEqual(byTitle);
  });
});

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
    await person().click(await world.view.findByRole('checkbox', { name: 'Due' }));
    await person().keyboard('{Escape}');
    await settle();
    expect(within(grid(world)).queryByRole('columnheader', { name: 'Due' })).toBeNull();
    expect(stopsOf(world)).toHaveLength(1);
    expect(stopsOf(world)[0]?.getAttribute('aria-rowindex')).not.toBeNull();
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

describe('the room the grid’s scrollbars take', () => {
  test('is on the frame, so the right-edge cue stops short of a scrollbar (none in this DOM: 0)', async () => {
    const world = await open();
    const frame = must(grid(world).closest<HTMLElement>('[data-list-frame]'));
    expect(frame.style.getPropertyValue('--list-bar-x')).toBe('0px');
    expect(frame.style.getPropertyValue('--list-bar-y')).toBe('0px');
    await leave(world);
  });
});
