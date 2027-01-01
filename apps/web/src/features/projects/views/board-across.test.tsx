/**
 * Cards moved between the bands of a Board cut across its columns (D-542, #2286), by the pointer, the keys, the menu and a band's +:
 * a card takes the band's value, and the column's with it, as one change with one Undo; where it can't, why is said and nothing is
 * sent. Each value alone, and two put side by side, is `band-value.test.ts`'s.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ProjectField } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { ACIL, DEPO, labelsServer } from '../testing/labels-server';
import {
  DOING,
  DONE,
  PROJECT,
  PROJECT_ID,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  for (const by of ['assignee', 'priority', 'label'])
    localStorage.removeItem(`purlay.projects.folds.${IDS.me}.${PROJECT_ID}.board:${by}`);
});
afterEach(async () => {
  await clearToasts();
});

const BY_PERSON = '?view=board&subgroup=assignee';
const FORMER = id(990);
// Dogancan: 1 to do, 4 in progress. Ayşe: 3 done. Nobody: 2 and 5 to do.
const ITEMS = [
  item(1, { rank: 'a', title: 'Kira sözleşmesi', assigneeId: IDS.me }),
  item(2, { rank: 'b', title: 'Raf montajı' }),
  item(3, { rank: 'c', title: 'Tabela', assigneeId: IDS.alice, statusId: DONE, state: 'done' }),
  item(4, { rank: 'd', title: 'Kasa kurulumu', assigneeId: IDS.me, statusId: DOING }),
  item(5, { rank: 'e', title: 'Stok sayımı' }),
];

const bands = (world: World): HTMLElement[] => [
  ...world.main().querySelectorAll<HTMLElement>('[data-board-band]'),
];
const band = (world: World, name: string): HTMLElement =>
  must(bands(world).find((each) => each.getAttribute('aria-label') === name));
const head = (world: World, name: string): HTMLElement =>
  must(band(world, name).querySelector<HTMLElement>('[data-band-head] button'));
const cell = (world: World, name: string, column: string): HTMLElement =>
  must(band(world, name).querySelector<HTMLElement>(`[data-board-cell="${column}"]`));
const cardsIn = (box: Element): string[] =>
  [...box.querySelectorAll<HTMLElement>('[data-item-id]')].map(
    (card) => card.dataset['itemId'] ?? '',
  );
const card = (world: World, n: number): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-item-id="${id(n)}"]`));
const landings = (world: World): Element[] => [
  ...world.main().querySelectorAll('[data-board-landing]'),
];
/** The words on the screen's polite line. */
const said = (world: World): string =>
  [...world.view.baseElement.querySelectorAll('[role="status"]')]
    .map((each) => each.textContent)
    .join('\n');
const cantGo = (): string | undefined =>
  document.querySelector('[data-cant-go]')?.textContent ?? undefined;
/** What each change asked for, but the guard it carries as any change does. */
const asked = (world: World): [string, object][] =>
  world.updated.map(({ itemId, request }) => [
    itemId,
    Object.fromEntries(Object.entries(request).filter(([field]) => field !== 'expectedUpdatedAt')),
  ]);

const place = (element: Element | null, box: DOMRect): void => {
  if (element === null) return;
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => box });
};
/** The board 900 by 1000, its three columns 300 wide side by side, and the bands one under another, 300 tall from 40 down. */
const layOut = (world: World): void => {
  const row = must(world.main().querySelector('[data-board-row]'));
  place(row.parentElement, new DOMRect(0, 0, 900, 1000));
  place(world.main().querySelector('[data-board-heads]'), new DOMRect(0, 0, 900, 40));
  world
    .main()
    .querySelectorAll('section[data-board-column]')
    .forEach((column, at) => {
      place(column, new DOMRect(at * 300, 0, 280, 40));
    });
  bands(world).forEach((each, at) => {
    place(each, new DOMRect(0, 40 + at * 300, 900, 300));
  });
};
/** Where a column and a band cross. */
const at = (column: number, bandAt: number): { readonly x: number; readonly y: number } => ({
  x: column * 300 + 40,
  y: 100 + bandAt * 300,
});
type Spot = ReturnType<typeof at>;
const pointer = (type: 'pointermove' | 'pointerup' | 'pointercancel', { x, y }: Spot): void => {
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));
  });
};
const lift = async (world: World, n: number, from: Spot): Promise<void> => {
  layOut(world);
  fireEvent.pointerDown(card(world, n), {
    button: 0,
    pointerType: 'mouse',
    clientX: from.x,
    clientY: from.y,
  });
  pointer('pointermove', { x: from.x + 20, y: from.y + 10 });
  await settle();
};
const over = async (to: Spot): Promise<void> => {
  pointer('pointermove', to);
  await settle();
};
const letGo = async (to: Spot): Promise<void> => {
  pointer('pointerup', to);
  await settle();
};
const press = async (key: string): Promise<void> => {
  act(() => {
    fireEvent.keyDown(must(document.activeElement), { key });
  });
  await settle();
};
const focus = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};

describe('a card let go in another band', () => {
  test('takes the band’s person and the column’s status in one change, is shown there at once, and one Undo puts both back', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world, 1, at(0, 0));
    await over(at(1, 1));
    expect(landings(world)).toHaveLength(1);
    expect(cell(world, 'Ayşe Yılmaz', DOING).contains(must(landings(world)[0]))).toBe(true);
    await letGo(at(1, 1));
    expect(cardsIn(cell(world, 'Ayşe Yılmaz', DOING))).toEqual([id(1)]);
    expect(asked(world)).toEqual([[id(1), { status: DOING, assigneeId: IDS.alice }]]);
    await world.view.findByText(/^Moved IZM-1 to In progress in the Ayşe Yılmaz group$/);
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(asked(world)[1]).toEqual([id(1), { status: TODO, assigneeId: IDS.me }]);
    expect(world.updated).toHaveLength(2);
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    await leave(world);
  });

  test('in its own column it takes the band’s value alone; nobody’s takes it from its person', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world, 1, at(0, 0));
    await letGo(at(0, 2));
    expect(asked(world)).toEqual([[id(1), { assigneeId: null }]]);
    await world.view.findByText(/^Moved IZM-1 to the Nobody group$/);
    await leave(world);
  });

  test('in its own band it changes the column alone, and over its own place nothing', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world, 1, at(0, 0));
    await letGo(at(0, 0));
    expect(world.updated).toEqual([]);
    await lift(world, 1, at(0, 0));
    await letGo(at(1, 0));
    expect(asked(world)).toEqual([[id(1), { status: DOING }]]);
    await leave(world);
  });

  test('a former member’s card is given away for good: the move is said with why it has no Undo', async () => {
    const world = await open({
      path: BY_PERSON,
      items: [...ITEMS, item(6, { rank: 'f', title: 'Eski iş', assigneeId: FORMER })],
    });
    const former = bands(world).findIndex((each) => cardsIn(each).includes(id(6)));
    await lift(world, 6, at(0, former));
    await letGo(at(1, 1));
    expect(asked(world)).toEqual([[id(6), { status: DOING, assigneeId: IDS.alice }]]);
    await world.view.findByText(/^Moved IZM-6 to In progress in the Ayşe Yılmaz group$/);
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await leave(world);
  });

  test('refused by the server, it is back whole and that is said', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS, refuse: () => true });
    await lift(world, 1, at(0, 0));
    await letGo(at(1, 1));
    expect(world.updated).toHaveLength(1);
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await leave(world);
  });

  test('a folded band takes it by its head, whatever column it is over, and stays folded: its own value alone', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Ayşe Yılmaz'));
    await lift(world, 1, at(0, 0));
    await over(at(1, 1));
    const row = must(band(world, 'Ayşe Yılmaz').querySelector('[data-band-head]'));
    expect(row.className).toContain('bg-board-tint');
    await letGo(at(1, 1));
    expect(asked(world)).toEqual([[id(1), { assigneeId: IDS.alice }]]);
    expect(head(world, 'Ayşe Yılmaz').getAttribute('aria-expanded')).toBe('false');
    await leave(world);
  });

  test('a former member’s band says why it takes none, shows no place and sends nothing', async () => {
    const world = await open({
      path: BY_PERSON,
      items: [...ITEMS, item(6, { rank: 'f', title: 'Eski iş', assigneeId: FORMER })],
    });
    const former = bands(world).findIndex((each) => cardsIn(each).includes(id(6)));
    await lift(world, 1, at(0, 0));
    await over(at(1, former));
    expect(cantGo()).toMatch(/^Can’t go to .+: a former member takes no new work$/);
    expect(landings(world)).toHaveLength(0);
    await letGo(at(1, former));
    expect(world.updated).toEqual([]);
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    expect(must(bands(world)[former]).querySelector('[data-band-add]')).toBeNull();
    await leave(world);
  });

  test('what somebody else changes meanwhile stays: a title is kept, and the band is read from where the card stands then', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await lift(world, 1, at(0, 0));
    await over(at(1, 1));
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(1) ? { ...each, title: 'Yeni kira', assigneeId: IDS.alice } : each,
      ),
    );
    await settle();
    layOut(world);
    const ayse = bands(world).indexOf(band(world, 'Ayşe Yılmaz'));
    await over(at(1, ayse));
    await letGo(at(1, ayse));
    expect(asked(world)).toEqual([[id(1), { status: DOING }]]);
    expect(card(world, 1).getAttribute('aria-label')).toContain('Yeni kira');
    await leave(world);
  });

  test('by label, a card of one label takes the band’s in its place; one of several says why and takes nothing', async () => {
    const server = labelsServer();
    const world = await open({ path: '?view=board&subgroup=label', over: server.over });
    const names = bands(world).map((each) => each.getAttribute('aria-label'));
    const [acil, depo] = [names.indexOf('Acil'), names.indexOf('Depo')];
    // Kira sözleşmesi (3) wears Acil and Depo.
    await lift(world, 3, at(0, acil));
    await over(at(0, depo));
    expect(cantGo()).toBe('Can’t go to Depo: it has more than one label');
    await letGo(at(0, depo));
    expect(server.sent).toEqual([]);
    await lift(world, 6, at(0, depo));
    await letGo(at(0, acil));
    expect(server.sent.map((each) => each.request.labelIds)).toEqual([[ACIL.id]]);
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    await leave(world);
  });

  test('chosen cards go together, each in one change, with one Undo', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    for (const n of [2, 5]) fireEvent.click(card(world, n), { metaKey: true });
    await settle();
    await lift(world, 2, at(0, 2));
    await letGo(at(1, 1));
    expect(new Map(asked(world))).toEqual(
      new Map([2, 5].map((n) => [id(n), { status: DOING, assigneeId: IDS.alice }])),
    );
    await world.view.findByText(/^Moved 2 items to In progress in the Ayşe Yılmaz group$/);
    expect(world.view.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    await leave(world);
  });
});

describe('chosen cards that stand in different places', () => {
  const chosen = async (world: World, cards: readonly number[]): Promise<void> => {
    for (const n of cards) fireEvent.click(card(world, n), { metaKey: true });
    await settle();
  };

  test('all reach the cell the held one is let go in, those of another column too', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await chosen(world, [1, 4]);
    await lift(world, 1, at(0, 0));
    await letGo(at(0, 1));
    expect(new Map(asked(world))).toEqual(
      new Map<string, object>([
        [id(1), { assigneeId: IDS.alice }],
        [id(4), { status: TODO, assigneeId: IDS.alice }],
      ]),
    );
    expect(cardsIn(cell(world, 'Ayşe Yılmaz', TODO)).toSorted()).toEqual([id(1), id(4)].toSorted());
    await leave(world);
  });

  test('all reach it, those of another band too, by the mouse and by the keys', async () => {
    const wanted = new Map<string, object>([
      [id(1), { status: DOING }],
      [id(2), { status: DOING, assigneeId: IDS.me }],
    ]);
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await chosen(world, [1, 2]);
    await lift(world, 1, at(0, 0));
    await letGo(at(1, 0));
    expect(new Map(asked(world))).toEqual(wanted);
    await leave(world);
    await clearToasts();
    const byKeys = await open({ path: BY_PERSON, items: ITEMS });
    await chosen(byKeys, [1, 2]);
    focus(card(byKeys, 1));
    await press('m');
    await press('ArrowRight');
    await press('Enter');
    expect(new Map(asked(byKeys))).toEqual(wanted);
    await leave(byKeys);
  });

  test('a folded band gives each its value and no column', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Ayşe Yılmaz'));
    await chosen(world, [1, 4]);
    await lift(world, 1, at(0, 0));
    await letGo(at(0, 1));
    expect(new Map(asked(world))).toEqual(
      new Map([1, 4].map((n) => [id(n), { assigneeId: IDS.alice }])),
    );
    await leave(world);
  });

  test('let go over the held one’s own place, they all stay', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await chosen(world, [1, 4]);
    await lift(world, 1, at(0, 0));
    await letGo(at(0, 0));
    expect(world.updated).toEqual([]);
    await leave(world);
  });
});

describe('chosen cards of which the held one wears several labels', () => {
  /** 1 wears Acil and Depo, 2 Depo, 3 none; `now` is what the server holds. */
  const labelled = async (): Promise<{
    readonly world: World;
    readonly unlabel: (n: number) => Promise<void>;
  }> => {
    let now = [
      item(1, { rank: 'a', title: 'Kira', labelRefs: [0, 1] }),
      item(2, { rank: 'b', title: 'Raf', labelRefs: [1] }),
      item(3, { rank: 'c', title: 'Tabela' }),
    ];
    const world = await open({
      path: '?view=board&subgroup=label',
      items: now,
      over: {
        projectSnapshot: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            items: now,
            links: [],
            linkedItems: [],
            labels: [ACIL, DEPO],
          }),
      },
    });
    for (const n of [1, 2]) fireEvent.click(card(world, n), { metaKey: true });
    await settle();
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    return {
      world,
      unlabel: async (n): Promise<void> => {
        now = now.map((each) => (each.id === id(n) ? { ...each, labelRefs: [] } : each));
        await world.elsewhere((items) => items);
      },
    };
  };

  test('over a band the other is in already, the place is refused: there is nothing it would write', async () => {
    const { world } = await labelled();
    expect(landings(world)[0]?.textContent).toContain('it has more than one label');
    await press('Enter');
    expect(world.updated).toEqual([]);
    expect(landings(world)).toHaveLength(1);
    await press('Escape');
    await leave(world);
  });

  test('let go where only the other can go, it does not take the focus as somebody else moves it there later', async () => {
    const { world, unlabel } = await labelled();
    await press('ArrowDown');
    await press('Enter');
    expect(asked(world)).toEqual([[id(2), { labelIds: [] }]]);
    const group = within(world.main()).getByRole('button', { name: /^Group/ });
    focus(group);
    await unlabel(1);
    await settle();
    expect(cardsIn(band(world, 'No label'))).toContain(id(1));
    expectFocusOn(group);
    await leave(world);
  });
});

describe('many cards where the columns and the bands are both the project’s fields', () => {
  test('are refused as one change holds one field of each; a card alone is not', async () => {
    const options = [
      { id: id(951), name: 'Kurumsal', tone: 'blue' },
      { id: id(952), name: 'KOBİ', tone: 'green' },
    ] as const;
    const fields: ProjectField[] = [
      { id: id(950), name: 'Segment', kind: 'select', options: [...options] },
      {
        id: id(960),
        name: 'Bölge',
        kind: 'select',
        options: [{ id: id(961), name: 'Ege', tone: 'teal' }],
      },
    ];
    const held = ITEMS.map((each) => ({
      ...each,
      values: each.id === id(4) ? { '1': 0 } : { '0': 0 },
    }));
    const world = await open({
      path: `?view=board&group=f:${id(950)}&subgroup=f:${id(960)}`,
      items: held,
      over: {
        projectSnapshot: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            items: held,
            links: [],
            linkedItems: [],
            fields,
          }),
      },
    });
    const ege = bands(world).indexOf(band(world, 'Ege'));
    const none = 1 - ege;
    for (const n of [1, 2]) fireEvent.click(card(world, n), { metaKey: true });
    await settle();
    await lift(world, 1, at(0, none));
    await over(at(1, ege));
    expect(cantGo()).toBe('Can’t go to Ege: cards carried together change one field at a time');
    // One of the two alone goes for many too.
    await over(at(0, ege));
    expect(cantGo()).toBeUndefined();
    await letGo(at(1, ege));
    expect(world.updated).toEqual([]);
    await person().keyboard('{Escape}');
    await settle();
    await lift(world, 5, at(0, none));
    await over(at(1, ege));
    expect(cantGo()).toBeUndefined();
    await letGo(at(1, ege));
    expect(asked(world)).toEqual([
      [id(5), { fieldValues: { [id(950)]: id(952), [id(960)]: id(961) } }],
    ]);
    await leave(world);
  });
});

describe('a card carried by the keys', () => {
  test('M picks it up, the arrows hold it over a place, Enter lets it go there and the focus goes with it', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    expect(said(world)).toContain(
      'Carrying IZM-1, in To do, Dogancan. Arrow keys move it, Enter drops it, Escape puts it back.',
    );
    await press('ArrowRight');
    await press('ArrowDown');
    expect(said(world)).toContain('In progress, Ayşe Yılmaz');
    expect(world.updated).toEqual([]);
    expect(cell(world, 'Ayşe Yılmaz', DOING).contains(must(landings(world)[0]))).toBe(true);
    await press('Enter');
    expect(asked(world)).toEqual([[id(1), { status: DOING, assigneeId: IDS.alice }]]);
    expect(landings(world)).toHaveLength(0);
    expectFocusOn(card(world, 1));
    await leave(world);
  });

  test('Escape puts it back and says so; so does the focus gone elsewhere, which stays there', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    await press('Escape');
    expect(said(world)).toContain('IZM-1 is back where it was');
    expect(landings(world)).toHaveLength(0);
    expectFocusOn(card(world, 1));
    await press('m');
    await press('ArrowDown');
    focus(head(world, 'Nobody'));
    await settle();
    expect(landings(world)).toHaveLength(0);
    expectFocusOn(head(world, 'Nobody'));
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('over a place that takes none it says why there and to a screen reader, and Enter lets nothing go', async () => {
    const world = await open({
      path: BY_PERSON,
      items: [item(1, { title: 'Kira', assigneeId: IDS.me }), item(6, { assigneeId: FORMER })],
    });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    expect(landings(world)[0]?.textContent).toContain('a former member takes no new work');
    await press('Enter');
    expect(world.updated).toEqual([]);
    expect(landings(world)).toHaveLength(1);
    expect(said(world)).toContain('a former member takes no new work');
    await press('Escape');
    await leave(world);
  });

  test('a folded band says on its head what the keys do, and takes it folded; the focus is on that head', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    await person().click(head(world, 'Ayşe Yılmaz'));
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    expect(band(world, 'Ayşe Yılmaz').textContent).toContain('to drop');
    expect(said(world)).toContain('Ayşe Yılmaz');
    expect(said(world)).not.toContain('To do, Ayşe Yılmaz');
    await press(' ');
    expect(asked(world)).toEqual([[id(1), { assigneeId: IDS.alice }]]);
    expectFocusOn(head(world, 'Ayşe Yılmaz'));
    await leave(world);
  });

  test('a key of the browser or a screen reader is left to it, and the card stays where it is held', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    const passes = (init: KeyboardEventInit): boolean =>
      fireEvent.keyDown(must(document.activeElement), init);
    for (const init of [
      { key: 'F5' },
      { key: 'F12' },
      { key: 'ArrowDown', altKey: true },
      { key: 'ArrowRight', altKey: true },
    ]) {
      expect({ init, passes: passes(init) }).toEqual({ init, passes: true });
      await settle();
      expect(landings(world)).toHaveLength(0);
    }
    expect(world.updated).toEqual([]);
    expect(passes({ key: 'x' })).toBe(false);
    await press('ArrowDown');
    expect(landings(world)).toHaveLength(1);
    await press('Escape');
    await leave(world);
  });

  test('a key the card itself answers to does nothing to it while it is carried', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    for (const init of [
      { key: 'F2' },
      { key: 'F10', shiftKey: true },
      { key: 'ContextMenu' },
      { key: 'i' },
      { key: 'd' },
      { key: 'x' },
      { key: '2' },
    ]) {
      act(() => {
        fireEvent.keyDown(must(document.activeElement), init);
      });
      await settle();
      expect({
        init,
        fields: within(card(world, 1)).queryAllByRole('textbox').length,
        menus: world.view.queryAllByRole('menu').length,
        carried: landings(world).length,
      }).toEqual({ init, fields: 0, menus: 0, carried: 1 });
      expectFocusOn(card(world, 1));
    }
    expect(world.updated).toEqual([]);
    await press('Enter');
    expect(asked(world)).toEqual([[id(1), { assigneeId: IDS.alice }]]);
    await leave(world);
  });

  test('a chord is the browser’s or the app’s, never the carried card’s own', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    document.addEventListener('keydown', hear);
    const chords = [
      { key: 'Enter', metaKey: true },
      { key: 'Enter', ctrlKey: true },
      { key: 'F2', ctrlKey: true },
      { key: 'F10', ctrlKey: true, shiftKey: true },
      { key: 'ContextMenu', ctrlKey: true },
      { key: 'ArrowDown', metaKey: true },
      { key: 'ArrowRight', ctrlKey: true },
      { key: 'a', metaKey: true },
      { key: 'z', metaKey: true },
    ];
    for (const init of chords) {
      act(() => {
        fireEvent.keyDown(must(document.activeElement), init);
      });
      await settle();
      expect({
        init,
        fields: within(card(world, 1)).queryAllByRole('textbox').length,
        menus: world.view.queryAllByRole('menu').length,
        chosen: within(card(world, 1)).queryAllByRole('checkbox', { checked: true }).length,
        carried: landings(world).length,
      }).toEqual({ init, fields: 0, menus: 0, chosen: 0, carried: 1 });
      expectFocusOn(card(world, 1));
    }
    document.removeEventListener('keydown', hear);
    expect(heard).toEqual(chords.map(({ key }) => key));
    await press('Enter');
    expect(asked(world)).toEqual([[id(1), { assigneeId: IDS.alice }]]);
    // Let go, it answers to its keys again.
    act(() => {
      fireEvent.keyDown(card(world, 1), { key: 'F10', shiftKey: true });
    });
    await settle();
    expect(world.view.queryAllByRole('menu')).toHaveLength(1);
    await press('Escape');
    await leave(world);
  });

  test('refused by the server, the card and the focus are back where they were', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS, refuse: () => true });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    await press('Enter');
    expect(cardsIn(cell(world, 'Dogancan', TODO))).toEqual([id(1)]);
    expectFocusOn(card(world, 1));
    await leave(world);
  });

  test('taken away by somebody else, it is carried no more, and the arrows walk again', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    focus(card(world, 1));
    await press('m');
    await press('ArrowDown');
    await world.elsewhere((items) => items.filter((each) => each.id !== id(1)));
    await settle();
    expect(landings(world)).toHaveLength(0);
    focus(card(world, 2));
    await press('ArrowDown');
    expectFocusOn(card(world, 5));
    await leave(world);
  });

  test('M does nothing on a Board that nothing cuts, nor for who can’t change it', async () => {
    for (const asks of [
      { path: '?view=board' },
      { path: BY_PERSON, project: { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' } },
    ]) {
      const world = await open({ ...asks, items: ITEMS });
      focus(card(world, 1));
      await press('m');
      await press('Enter');
      expect(said(world)).not.toContain('Carrying');
      expect(world.updated).toEqual([]);
      await leave(world);
    }
  });
});

describe('a band', () => {
  test('its + makes an item that starts with its value, shown in it; Escape gives the focus back to the +', async () => {
    const world = await open({ path: BY_PERSON, items: ITEMS });
    const add = within(world.main()).getByRole('button', {
      name: 'Add an item to the Ayşe Yılmaz group',
    });
    await person().click(add);
    await person().type(
      within(world.main()).getByRole('textbox', { name: 'New item title' }),
      'Yeni iş{Enter}',
    );
    await settle();
    expect(world.created.map((made) => [made.title, made.assigneeId])).toEqual([
      ['Yeni iş', IDS.alice],
    ]);
    expect(cardsIn(cell(world, 'Ayşe Yılmaz', TODO))).toHaveLength(1);
    await person().keyboard('{Escape}');
    await settle();
    expect(within(world.main()).queryByRole('textbox', { name: 'New item title' })).toBeNull();
    expectFocusOn(add);
    await leave(world);
  });

  test('is a place to move a card to in the card’s menu, its own checked, one that takes none saying why', async () => {
    const world = await open({
      path: BY_PERSON,
      items: [...ITEMS, item(6, { rank: 'f', title: 'Eski iş', assigneeId: FORMER })],
    });
    fireEvent.contextMenu(card(world, 1));
    await person().click(await world.view.findByRole('menuitem', { name: /^Move to group/ }));
    const own = await world.view.findByRole('menuitemradio', { name: 'Dogancan' });
    expect(own.getAttribute('aria-checked')).toBe('true');
    expect(
      world.view
        .getAllByRole('menuitemradio')
        .filter((each) => each.getAttribute('aria-disabled') === 'true')
        .map((each) => each.textContent),
    ).toEqual([expect.stringContaining('A former member takes no new work') as never]);
    await person().click(world.view.getByRole('menuitemradio', { name: 'Ayşe Yılmaz' }));
    await settle();
    expect(asked(world)).toEqual([[id(1), { assigneeId: IDS.alice }]]);
    expect(cardsIn(cell(world, 'Ayşe Yılmaz', TODO))).toEqual([id(1)]);
    await leave(world);
  });
});
