/**
 * The Board's columns by a single-select field (D-457, F7, the approved `board-group` screen): Group offers the project's single
 * selects; a column per option in its order and tone, Empty last; a card carried to a column takes its option (Empty's clears it),
 * through the screen's one change, said with Undo; many carried together, one toast. The field is not repeated on the cards, an
 * option's column makes no card (a new item is made without a value), and a field gone since leaves the statuses' columns.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  ChangedWorkItem,
  FieldValue,
  ProjectField,
  ProjectSnapshot,
  ProjectViewsReceived,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const SEGMENT: ProjectField = {
  id: id(950),
  name: 'Segment',
  kind: 'select',
  options: [
    { id: id(951), name: 'Kurumsal', tone: 'blue' },
    { id: id(952), name: 'KOBİ', tone: 'green' },
  ],
};
const LEGAL: ProjectField = { id: id(970), name: 'Hukuk onayı', kind: 'checkbox' };
const TAGS: ProjectField = {
  id: id(980),
  name: 'Etiket',
  kind: 'multi_select',
  options: [{ id: id(981), name: 'Acil', tone: 'red' }],
};
const FIELDS = [SEGMENT, LEGAL, TAGS];
const SEGMENT_REF = `f:${SEGMENT.id}`;

/** Raf montajı is a KOBİ's; Kira sözleşmesi holds an option taken away since; every other card holds nothing. */
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(6)
    ? { ...each, values: { '0': 1 } }
    : each.id === id(3)
      ? { ...each, values: { '0': 7 } }
      : each,
);

interface Server {
  readonly over: Partial<Api>;
  readonly sent: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
}

/**
 * A server that keeps the items' values by field id, answers a change with all of them, as the API does, and reads them back
 * into the snapshot it serves (a Segment option by its place in the field).
 */
const serving = (fields: readonly ProjectField[] = FIELDS): Server => {
  const sent: Server['sent'] = [];
  const values = new Map<string, Record<string, FieldValue>>([[id(6), { [SEGMENT.id]: id(952) }]]);
  const segmentOf = (item: SnapshotItem): SnapshotItem => {
    const held = values.get(item.id);
    if (held === undefined) return item;
    const option = SEGMENT.options.findIndex((each) => each.id === held[SEGMENT.id]);
    return { ...item, values: option === -1 ? {} : { '0': option } };
  };
  return {
    sent,
    over: {
      projectSnapshot: () =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: HELD.map(segmentOf),
          links: [],
          linkedItems: [],
          fields: [...fields],
        }),
      updateWorkItem: (_workspace, itemId, request): Promise<ChangedWorkItem> => {
        sent.push({ itemId, request });
        const asked = request.fieldValues ?? {};
        const kept = Object.entries(values.get(itemId) ?? {}).filter(
          ([fieldId]) => !(fieldId in asked),
        );
        const set = Object.entries(asked).flatMap(([fieldId, value]) =>
          value === null || value === false ? [] : [[fieldId, value] as const],
        );
        const held: Record<string, FieldValue> = Object.fromEntries([...kept, ...set]);
        values.set(itemId, held);
        const was = must(HELD.find((each) => each.id === itemId));
        return Promise.resolve<ChangedWorkItem>({
          ...recordOf({ ...was, updatedAt: '2026-12-01T09:00:00.000Z' }),
          fieldValues: held,
          previousUpdatedBy: null,
        });
      },
    },
  };
};

/** What each change sent set of the fields, by item: the guard it carries too is the screen's, as for any change. */
const fieldsSent = (server: Server): [string, UpdateWorkItemRequest['fieldValues']][] =>
  server.sent.map((each) => [each.itemId, each.request.fieldValues]);

const STATUS_COLUMNS = ['To do, 2 items', 'In progress, 1 item', 'Done, 1 item'];

const columnNames = (world: World): string[] =>
  [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')].map(
    (column) => column.getAttribute('aria-label') ?? '',
  );
const columnOf = (world: World, at: number): HTMLElement =>
  must([...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')][at]);
const titlesIn = (column: HTMLElement): string[] =>
  within(column)
    .queryAllByRole('listitem')
    .map((card) => card.getAttribute('aria-label')?.split(', ')[0] ?? '');

/**
 * Carries a card by the pointer from one column to another: each column side by side, 300 wide, as the board measures them; one
 * event a turn, as `board-grouping.test.tsx` carries one.
 */
const carry = async (world: World, card: RegExp, from: number, to: number): Promise<void> => {
  const sections = [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')];
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect');
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement): DOMRect {
      const column = sections.findIndex((section) => section.contains(this));
      return new DOMRect(column === -1 ? 0 : column * 300, 0, column === -1 ? 0 : 280, 40);
    },
  });
  try {
    const pressed = within(world.main()).getByRole('listitem', { name: card });
    fireEvent.pointerDown(pressed, {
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

const byField = async (server: Server = serving()): Promise<World> =>
  await open({ path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`, over: server.over });

describe('Group by a field', () => {
  test('offers the project’s single selects alone, after Status, Assignee and Priority, and writes the field to the address', async () => {
    const world = await open({ path: '?view=board', over: serving().over });
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((choice) => choice.textContent),
    ).toEqual(['Status', 'Assignee', 'Priority', 'Segment']);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Segment' }));
    await settle();
    expect(world.here()).toContain(`group=${encodeURIComponent(SEGMENT_REF)}`);
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toContain(
      'Segment',
    );
    await leave(world);
  });

  test('a column per option in its order, Empty last; a value whose option is gone stands in Empty', async () => {
    const world = await byField();
    expect(columnNames(world)).toEqual(['Kurumsal, 0 items', 'KOBİ, 1 item', 'Empty, 3 items']);
    expect(titlesIn(columnOf(world, 2))).toContain('IZM-3 Kira sözleşmesi');
    // Its column says the option: the card does not repeat it, even where the view shows the field on its cards.
    await leave(world);
    const shown = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}&cols=${encodeURIComponent(SEGMENT_REF)}`,
      over: serving().over,
    });
    expect(shown.main().querySelector('[data-card-values]')).toBeNull();
    await leave(shown);
  });

  test('Status in the menu takes the columns back to the statuses', async () => {
    const world = await byField();
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Segment' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Status' }));
    await settle();
    expect(world.here()).not.toContain('group=');
    expect(columnNames(world)).toEqual(STATUS_COLUMNS);
    await leave(world);
  });

  test('a field deleted since, or not a single select, leaves the statuses’ columns', async () => {
    const world = await open({
      path: `?view=board&group=${encodeURIComponent(`f:${TAGS.id}`)}`,
      over: serving().over,
    });
    expect(columnNames(world)).toEqual(STATUS_COLUMNS);
    await leave(world);
    const gone = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`,
      over: serving([LEGAL]).over,
    });
    expect(columnNames(gone)).toEqual(STATUS_COLUMNS);
    await leave(gone);
  });

  test('an option’s column makes no card, a new item holding no value; Empty’s does', async () => {
    const world = await byField();
    const adds = (at: number): boolean =>
      [...columnOf(world, at).querySelectorAll('button')].some(
        (button) => button.getAttribute('aria-label')?.startsWith('Add') === true,
      );
    expect([adds(0), adds(1), adds(2)]).toEqual([false, false, true]);
    await leave(world);
  });

  test('a saved Board view by a field opens by it', async () => {
    const views: ProjectViewsReceived = {
      views: [
        {
          id: id(520),
          projectId: PROJECT_ID,
          name: 'Segmentler',
          kind: 'board',
          visibility: 'personal',
          definition: { v: 1, group: SEGMENT_REF },
          createdBy: IDS.me,
          position: 0,
          createdAt: '2026-12-04T10:00:00.000Z',
          updatedAt: '2026-12-04T10:00:00.000Z',
        },
      ],
      defaults: { project: null, mine: null },
    };
    const server = serving();
    const world = await open({
      path: `?view=${id(520)}`,
      over: { ...server.over, projectViews: () => Promise.resolve(views) },
    });
    expect(columnNames(world)).toEqual(['Kurumsal, 0 items', 'KOBİ, 1 item', 'Empty, 3 items']);
    await leave(world);
  });
});

describe('a card carried between a field’s columns', () => {
  test('takes the option, one request with its id, said with Undo, which puts back the value it held', async () => {
    const server = serving();
    const world = await byField(server);
    await carry(world, /Raf montajı/, 1, 0);
    expect(fieldsSent(server)).toEqual([[id(6), { [SEGMENT.id]: id(951) }]]);
    expect(titlesIn(columnOf(world, 0))).toEqual(['IZM-6 Raf montajı']);
    expect(world.view.getAllByText('Segment of IZM-6 set to Kurumsal').length).toBeGreaterThan(0);
    await person().click(must(world.view.getAllByRole('button', { name: 'Undo' })[0]));
    await settle();
    expect(fieldsSent(server).at(-1)).toEqual([id(6), { [SEGMENT.id]: id(952) }]);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-6 Raf montajı']);
    await leave(world);
  });

  test('to Empty clears its value; dropped back where it was, nothing is sent', async () => {
    const server = serving();
    const world = await byField(server);
    await carry(world, /Raf montajı/, 1, 1);
    expect(server.sent).toEqual([]);
    await carry(world, /Raf montajı/, 1, 2);
    expect(fieldsSent(server)).toEqual([[id(6), { [SEGMENT.id]: null }]]);
    expect(titlesIn(columnOf(world, 2))).toContain('IZM-6 Raf montajı');
    await leave(world);
  });

  test('a refused change puts the card back in its column', async () => {
    const server = serving();
    const world = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`,
      over: { ...server.over, updateWorkItem: () => Promise.reject(new Error('refused')) },
    });
    await carry(world, /Raf montajı/, 1, 0);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-6 Raf montajı']);
    await leave(world);
  });

  test('cards chosen together go together, said once', async () => {
    const server = serving();
    const world = await byField(server);
    const empty = columnOf(world, 2);
    for (const title of ['Tadilat firması seçimi', 'Açılış daveti'])
      fireEvent.click(within(empty).getByRole('listitem', { name: new RegExp(title) }), {
        metaKey: true,
      });
    await settle();
    await carry(world, /Tadilat firması seçimi/, 2, 1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(fieldsSent(server).map(([, values]) => values)).toEqual([
      { [SEGMENT.id]: id(952) },
      { [SEGMENT.id]: id(952) },
    ]);
    expect(world.view.getByText('Set Segment of 2 items to KOBİ')).toBeDefined();
    await leave(world);
  });

  test('a card chosen with them that holds the option already is skipped, nothing sent for it', async () => {
    const server = serving();
    const world = await byField(server);
    fireEvent.click(within(columnOf(world, 1)).getByRole('listitem', { name: /Raf montajı/ }), {
      metaKey: true,
    });
    fireEvent.click(
      within(columnOf(world, 2)).getByRole('listitem', { name: /Tadilat firması seçimi/ }),
      { metaKey: true },
    );
    await settle();
    await carry(world, /Tadilat firması seçimi/, 2, 1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(fieldsSent(server)).toEqual([[id(4), { [SEGMENT.id]: id(952) }]]);
    expect(titlesIn(columnOf(world, 1))).toContain('IZM-6 Raf montajı');
    await leave(world);
  });

  test('changed by someone since: refused as stale, read again and sent again over theirs, as a status drag is', async () => {
    const server = serving();
    let tries = 0;
    const world = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`,
      over: {
        ...server.over,
        updateWorkItem: (workspace, itemId, request) => {
          tries += 1;
          if (tries === 1) return Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'stale'));
          return must(server.over.updateWorkItem)(workspace, itemId, request);
        },
        workItem: () =>
          Promise.resolve(
            recordOf({
              ...must(HELD.find((each) => each.id === id(6))),
              updatedAt: '2026-12-01T08:00:00.000Z',
            }),
          ),
      },
    });
    await carry(world, /Raf montajı/, 1, 0);
    expect(tries).toBe(2);
    expect(fieldsSent(server)).toEqual([[id(6), { [SEGMENT.id]: id(951) }]]);
    expect(titlesIn(columnOf(world, 0))).toEqual(['IZM-6 Raf montajı']);
    await leave(world);
  });

  test('of many carried together, one refused goes back and the rest stay moved', async () => {
    const server = serving();
    const world = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`,
      over: {
        ...server.over,
        updateWorkItem: (workspace, itemId, request) =>
          itemId === id(4)
            ? Promise.reject(new ApiError(409, 'CONTAINER_DONE', 'refused'))
            : must(server.over.updateWorkItem)(workspace, itemId, request),
      },
    });
    const empty = columnOf(world, 2);
    for (const title of ['Tadilat firması seçimi', 'Açılış daveti'])
      fireEvent.click(within(empty).getByRole('listitem', { name: new RegExp(title) }), {
        metaKey: true,
      });
    await settle();
    await carry(world, /Tadilat firması seçimi/, 2, 1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    const kobi = titlesIn(columnOf(world, 1));
    expect(kobi.some((title) => title.includes('Açılış daveti'))).toBe(true);
    expect(kobi.some((title) => title.includes('Tadilat firması seçimi'))).toBe(false);
    expect(
      titlesIn(columnOf(world, 2)).some((title) => title.includes('Tadilat firması seçimi')),
    ).toBe(true);
    await leave(world);
  });

  test('a guest, who changes nothing in the project, carries no card to another column', async () => {
    const server = serving();
    const world = await open({
      path: `?view=board&group=${encodeURIComponent(SEGMENT_REF)}`,
      guest: true,
      over: server.over,
    });
    await carry(world, /Raf montajı/, 1, 0);
    expect(server.sent).toEqual([]);
    expect(titlesIn(columnOf(world, 1))).toEqual(['IZM-6 Raf montajı']);
    await leave(world);
  });
});
