/**
 * The Board's columns by label (D-528): a column per label of the project in its order, No label last; a card stands under its
 * first label, as in the List's groups. Moved to another label's column, by the pointer, its menu or a digit, it takes that
 * label in the first one's place and keeps the others; No label's takes them all off. A column's Add makes an item that wears it.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { ACIL, DEPO, IZMIR, labelsServer, type LabelsServer } from '../testing/labels-server';
import {
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const BY_LABEL = '?view=board&group=label';
const KIRA = /Kira sözleşmesi/;
const RAF = /Raf montajı/;

const sections = (world: World): HTMLElement[] => [
  ...world.main().querySelectorAll<HTMLElement>('section[data-board-column]'),
];
const columnNames = (world: World): string[] =>
  sections(world).map((column) => column.getAttribute('aria-label') ?? '');
const cardIn = (world: World, at: number, name: RegExp): HTMLElement =>
  within(must(sections(world)[at])).getByRole('listitem', { name });
const labelsSent = (server: LabelsServer): [string, readonly string[] | undefined][] =>
  server.sent.map((each) => [each.itemId, each.request.labelIds]);

/** Carries a card by the pointer between columns 300 wide side by side (`board-priority-lanes.test.tsx`). */
const carry = async (world: World, card: RegExp, from: number, to: number): Promise<void> => {
  const columns = sections(world);
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect');
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement): DOMRect {
      const column = columns.findIndex((section) => section.contains(this));
      return new DOMRect(column === -1 ? 0 : column * 300, 0, column === -1 ? 0 : 280, 40);
    },
  });
  try {
    fireEvent.pointerDown(cardIn(world, from, card), {
      button: 0,
      pointerType: 'mouse',
      clientX: from * 300 + 40,
      clientY: 20,
    });
    for (const [type, x] of [
      ['pointermove', from * 300],
      ['pointermove', to * 300 + 40],
      ['pointerup', to * 300 + 40],
    ] as const)
      act(() => {
        window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 30 }));
      });
    await settle();
  } finally {
    if (measured === undefined)
      Reflect.deleteProperty(HTMLElement.prototype, 'getBoundingClientRect');
    else Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', measured);
  }
};

describe('Group by label', () => {
  test('offered with what it does to an item of several; chosen, a column per label in the project’s order, No label last', async () => {
    const world = await open({ path: '?view=board', over: labelsServer().over });
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    const choice = within(menu).getByRole('menuitemradio', { name: /^Label/ });
    expect(choice.textContent).toContain('An item with several labels sits under its first');
    await person().click(choice);
    await settle();
    expect(world.here()).toContain('group=label');
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toContain(
      'Label',
    );
    // Kira sözleşmesi wears Acil and Depo, and stands once, under Acil; İzmir has no card and keeps its column.
    expect(columnNames(world)).toEqual([
      'Acil, 1 item',
      'Depo, 1 item',
      'İzmir, 0 items',
      'No label, 2 items',
    ]);
    await leave(world);
  });

  test('a column’s Add makes an item that wears its label; No label’s one that wears none', async () => {
    const world = await open({ path: BY_LABEL, over: labelsServer().over });
    for (const [column, title] of [
      ['Depo', 'Çatı onarımı'],
      ['No label', 'Boya'],
    ] as const) {
      await person().click(
        within(world.main()).getByRole('button', { name: `Add an item to ${column}` }),
      );
      await person().keyboard(`${title}{Enter}{Escape}`);
      await settle();
    }
    expect(world.created.map((made) => [made.title, made.labelIds])).toEqual([
      ['Çatı onarımı', [DEPO.id]],
      ['Boya', undefined],
    ]);
    await leave(world);
  });

  test('a column hidden in the view is hidden by the label’s id, and the Group button counts it', async () => {
    const world = await open({
      path: `${BY_LABEL}&lanes=${DEPO.id},unlabelled`,
      over: labelsServer().over,
    });
    expect(columnNames(world)).toEqual(['Acil, 1 item', 'İzmir, 0 items']);
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toContain('2');
    await leave(world);
  });
});

describe('a card moved to another label’s column', () => {
  test('carried, it takes the label in its first one’s place and keeps the others; Undo puts back what it wore', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, over: server.over });
    await carry(world, KIRA, 0, 2);
    expect(labelsSent(server)).toEqual([[id(3), [IZMIR.id, DEPO.id]]]);
    expect(cardIn(world, 2, KIRA)).toBeDefined();
    await person().click(must(world.view.getAllByRole('button', { name: 'Undo' })[0]));
    await settle();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    expect(cardIn(world, 0, KIRA)).toBeDefined();
    await leave(world);
  });

  test('Cmd+Z takes back the last move to a column, then the one before it (D-530)', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, over: server.over });
    await carry(world, RAF, 1, 2);
    await carry(world, KIRA, 0, 2);
    expect(server.sent).toHaveLength(2);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    expect(server.wornBy(id(6))).toEqual([IZMIR.id]);
    expect(world.view.getByText(/^Undone: .*IZM-3/)).toBeDefined();
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(server.wornBy(id(6))).toEqual([DEPO.id]);
    await leave(world);
  });

  test('to a label it wears already, it wears it once; dropped back where it was, nothing is sent', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, over: server.over });
    await carry(world, KIRA, 0, 0);
    expect(server.sent).toEqual([]);
    await carry(world, KIRA, 0, 1);
    expect(labelsSent(server)).toEqual([[id(3), [DEPO.id]]]);
    await leave(world);
  });

  test('by a digit and by its menu, the focus with it; No label takes them all off', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, over: server.over });
    act(() => {
      cardIn(world, 1, RAF).focus();
    });
    await person().keyboard('3');
    await settle();
    expect(labelsSent(server)).toEqual([[id(6), [IZMIR.id]]]);
    const card = cardIn(world, 2, RAF);
    expectFocusOn(card);
    await person().click(within(card).getByRole('button', { name: 'More for IZM-6' }));
    const group = within(await world.view.findByRole('group', { name: 'Move to' }));
    expect(group.getAllByRole('menuitemradio').map((choice) => choice.textContent)).toEqual([
      'Acil1',
      'Depo2',
      'İzmir',
      'No label4',
    ]);
    await person().click(group.getByRole('menuitemradio', { name: /^No label/ }));
    await settle();
    expect(labelsSent(server).at(-1)).toEqual([id(6), []]);
    expect(cardIn(world, 3, RAF)).toBeDefined();
    await leave(world);
  });

  test('cards chosen together go together, said once, one under the label already skipped', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, over: server.over });
    fireEvent.click(cardIn(world, 0, KIRA), { metaKey: true });
    fireEvent.click(cardIn(world, 1, RAF), { metaKey: true });
    await settle();
    await carry(world, KIRA, 0, 1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(labelsSent(server)).toEqual([[id(3), [DEPO.id]]]);
    expect(world.view.getByText('1 item moved to the label “Depo”')).toBeDefined();
    await leave(world);
  });

  test('a guest carries no card, and a column’s menu offers no labels to manage', async () => {
    const server = labelsServer();
    const world = await open({ path: BY_LABEL, guest: true, over: server.over });
    await carry(world, KIRA, 0, 2);
    expect(server.sent).toEqual([]);
    await person().click(
      must(sections(world)[0]?.querySelector<HTMLElement>('[data-column-menu]')),
    );
    const menu = await world.view.findByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: 'Manage labels…' })).toBeNull();
    await leave(world);
  });
});
