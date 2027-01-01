/**
 * ⌘K's fields of an item (D-531): Status…, Priority…, Assignee… and Labels… go on to their choices, Estimate… opens the panel's
 * field, and is not offered for the rows chosen. Each is the mouse's change: guarded, said with its Undo, refused beside its
 * row. No menu holds them, and a guest has none.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { LABELS_PER_ITEM_MAX, type ProjectLabel } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { IDS } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import type { PaletteItem, PaletteStep } from '../palette/rank';
import type { ItemActionId } from './item-actions';
import { paletteGroups, publishedNow, type ActionGroup } from './palette-actions';
import { ACIL, DEPO, IZMIR, labelsServer } from './testing/labels-server';
import {
  DOING,
  DONE,
  ITEMS,
  TODO,
  clearToasts,
  id,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  wholeLine,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const FIELDS: readonly ItemActionId[] = [
  'set-status',
  'set-priority',
  'set-assignee',
  'set-labels',
  'set-estimate',
];

const groupAt = (from: Element | null): ActionGroup =>
  must(paletteGroups(publishedNow(), { from, query: '' })[0]);

const stepOf = (group: ActionGroup, action: ItemActionId): PaletteStep => must(group.steps[action]);

const labelsOf = (choices: readonly PaletteItem[]): string[] => choices.map((each) => each.label);
const checkedOf = (choices: readonly PaletteItem[]): string[] =>
  labelsOf(choices.filter((each) => each.checked === true));

/** Takes a choice of a step, as Enter in the palette does. */
const take = async (choice: PaletteItem | undefined): Promise<void> => {
  await act(async () => {
    await must(choice).run();
  });
  await settle();
};

const pick = (step: PaletteStep, label: string): Promise<void> =>
  take(step.items().find((each) => each.label === label));

const choose = async (world: World, ...titles: readonly string[]): Promise<void> => {
  for (const title of titles) {
    act(() => {
      rowOf(world, title).focus();
    });
    await person().keyboard(' ');
    await settle();
  }
};

const undoByKey = async (): Promise<void> => {
  fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
  await settle();
};

const RAF = 'Raf montajı';
const KIRA = 'Kira sözleşmesi';

describe('one item', () => {
  test('its fields stand after Change due date, each with the choices its own picker has, what it is now checked', async () => {
    const world = await open({ over: labelsServer().over });
    const group = groupAt(rowOf(world, KIRA));
    const at = group.actions.findIndex((action) => action.id === 'change-due');
    expect(group.actions.slice(at + 1, at + 6).map((action) => action.label)).toEqual([
      'Status…',
      'Priority…',
      'Assignee…',
      'Labels…',
      'Estimate…',
    ]);
    const status = stepOf(group, 'set-status');
    expect([status.title, status.subject]).toEqual(['Status…', 'IZM-3']);
    expect(labelsOf(status.items())).toEqual(['To do', 'In progress', 'Done']);
    expect(checkedOf(status.items())).toEqual(['Done']);
    const priority = stepOf(group, 'set-priority').items();
    expect(labelsOf(priority)).toEqual(['Urgent', 'High', 'Medium', 'Low', 'No priority']);
    expect(checkedOf(priority)).toEqual(['High']);
    const assignee = stepOf(group, 'set-assignee').items();
    // Nobody, then the person themself, then the rest by name, as every picker of a person.
    expect(labelsOf(assignee)).toEqual(['Nobody', 'Dogancan', 'Ayşe Yılmaz']);
    expect(checkedOf(assignee)).toEqual(['Ayşe Yılmaz']);
    const labels = stepOf(group, 'set-labels').items();
    expect(labelsOf(labels)).toEqual(['Acil', 'Depo', 'İzmir']);
    expect(checkedOf(labels)).toEqual(['Acil', 'Depo']);
    // Each runs once the focus is back on the row.
    for (const choice of [...status.items(), ...priority, ...assignee, ...labels])
      expect(choice.after).toBe('return');
    await leave(world);
  });

  test('a choice is the mouse’s change: guarded by what was read, said, and taken back by Cmd+Z', async () => {
    const world = await open();
    const row = rowOf(world, RAF);
    await pick(stepOf(groupAt(row), 'set-status'), 'In progress');
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { status: DOING, expectedUpdatedAt: must(ITEMS[5]).updatedAt },
    });
    expect(world.view.getByText('Moved IZM-6 to In progress')).toBeDefined();
    await undoByKey();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: TODO } });

    await pick(stepOf(groupAt(row), 'set-priority'), 'Urgent');
    expect(world.updated.at(-1)?.request).toMatchObject({ priority: 'urgent' });
    await undoByKey();
    expect(world.updated.at(-1)?.request).toMatchObject({ priority: 'none' });

    await pick(stepOf(groupAt(row), 'set-assignee'), 'Ayşe Yılmaz');
    expect(world.updated.at(-1)?.request).toMatchObject({ assigneeId: IDS.alice });
    await pick(stepOf(groupAt(row), 'set-assignee'), 'Nobody');
    expect(world.updated.at(-1)?.request).toMatchObject({ assigneeId: null });
    await undoByKey();
    expect(world.updated.at(-1)?.request).toMatchObject({ assigneeId: IDS.alice });
    await leave(world);
  });

  test('what it is already sends nothing', async () => {
    const world = await open();
    const group = groupAt(rowOf(world, KIRA));
    await pick(stepOf(group, 'set-status'), 'Done');
    await pick(stepOf(group, 'set-priority'), 'High');
    await pick(stepOf(group, 'set-assignee'), 'Ayşe Yılmaz');
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a label is put on last or taken off, the others as they were, and Cmd+Z puts it back', async () => {
    const server = labelsServer();
    const world = await open({ over: server.over });
    await pick(stepOf(groupAt(rowOf(world, KIRA)), 'set-labels'), 'İzmir');
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id, IZMIR.id]);
    await pick(stepOf(groupAt(rowOf(world, KIRA)), 'set-labels'), 'Acil');
    expect(server.wornBy(id(3))).toEqual([DEPO.id, IZMIR.id]);
    await undoByKey();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id, IZMIR.id]);
    await leave(world);
  });

  test('an item that wears the most labels is offered no more, with why; what it wears can still be taken off', async () => {
    const many: ProjectLabel[] = Array.from({ length: LABELS_PER_ITEM_MAX + 1 }, (_, n) => ({
      id: id(910 + n),
      name: `Etiket ${String(n)}`,
      tone: 'blue',
    }));
    const server = labelsServer();
    const world = await open({
      over: {
        ...server.over,
        projectSnapshot: async (...asked) => ({
          ...(await must(server.over.projectSnapshot)(...asked)),
          labels: many,
          items: ITEMS.map((each) =>
            each.id === id(6)
              ? { ...each, labelRefs: many.slice(0, LABELS_PER_ITEM_MAX).map((_, n) => n) }
              : each,
          ),
        }),
      },
    });
    const choices = stepOf(groupAt(rowOf(world, RAF)), 'set-labels').items();
    expect(choices.at(-1)?.off).toEqual({
      reason: `An item wears at most ${String(LABELS_PER_ITEM_MAX)} labels`,
      said: true,
    });
    expect(choices.slice(0, -1).every((each) => each.off === undefined)).toBe(true);
    await leave(world);
  });

  test('a project with no labels says so on Labels…', async () => {
    const world = await open();
    const labels = groupAt(rowOf(world, RAF)).actions.find((each) => each.id === 'set-labels');
    expect(labels?.state).toEqual({ on: false, reason: 'This project has no labels yet' });
    await leave(world);
  });

  test('Estimate… opens the panel with the estimate’s field open, the focus in it', async () => {
    const world = await open();
    const estimate = must(
      groupAt(rowOf(world, RAF)).actions.find((each) => each.id === 'set-estimate'),
    );
    expect(estimate.afterClose).toBe(true);
    act(() => {
      estimate.run();
    });
    const field = await world.view.findByRole('textbox', { name: 'Estimate' });
    expectFocusOn(field);
    await person().keyboard('1h 30m{Enter}');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(6),
      request: { estimateMinutes: 90 },
    });
    await leave(world);
  });

  test('a refusal is said beside the row, and nothing is left to undo', async () => {
    const world = await open({
      refuse: () => new ApiError(403, 'FORBIDDEN', 'no'),
    });
    await pick(stepOf(groupAt(rowOf(world, RAF)), 'set-priority'), 'Low');
    expect(world.updated).toHaveLength(1);
    expect(world.view.queryByText(/Priority of IZM-6 set/)).toBeNull();
    await undoByKey();
    expect(world.updated).toHaveLength(1);
    await leave(world);
  });

  test('a value somebody else set while the choices were open is not written over, and is said', async () => {
    const seenAt = must(ITEMS[5]).updatedAt;
    let changed = false;
    const world = await open({
      // As the server does: a change guarded by a time that is no longer the item's is refused.
      refuse: (_itemId, request) =>
        changed &&
        request.expectedUpdatedAt === seenAt &&
        new ApiError(409, 'WORK_ITEM_CHANGED', 'changed'),
    });
    const step = stepOf(groupAt(rowOf(world, RAF)), 'set-priority');
    changed = true;
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(6)
          ? {
              ...each,
              priority: 'urgent',
              updatedAt: '2026-12-02T09:00:00.000Z',
              updatedBy: IDS.alice,
            }
          : each,
      ),
    );
    await pick(step, 'Low');
    expect(must(world.items().find((each) => each.id === id(6))).priority).toBe('urgent');
    expect(world.view.getAllByText(/Ayşe Yılmaz/).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('the item’s menus do not grow by them', async () => {
    const world = await open();
    await person().click(within(rowOf(world, RAF)).getByRole('button', { name: /^More/ }));
    const menu = await world.view.findByRole('menu');
    for (const name of ['Status…', 'Priority…', 'Assignee…', 'Labels…', 'Estimate…'])
      expect(within(menu).queryByRole('menuitem', { name })).toBeNull();
    await leave(world);
  });
});

describe('the rows chosen', () => {
  test('a choice is every row’s, said once with one Undo; what they all are is checked', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    const group = groupAt(null);
    expect(group.actions.map((action) => action.label)).toEqual([
      'Assign to me',
      'Status…',
      'Priority…',
      'Assignee…',
      'Labels…',
      'Estimate…',
      'Copy IDs',
      'Copy links',
      'Delete',
    ]);
    const status = stepOf(group, 'set-status');
    expect(status.subject).toBe('2 selected');
    expect(checkedOf(status.items())).toEqual([]);
    await pick(status, 'Done');
    // One was done already.
    expect(world.updated.map((each) => [each.itemId, each.request.status])).toEqual([
      [id(6), DONE],
    ]);
    expect(world.view.getByText('Moved 1 item to Done')).toBeDefined();
    expect(checkedOf(stepOf(groupAt(null), 'set-status').items())).toEqual(['Done']);
    await pick(stepOf(groupAt(null), 'set-priority'), 'Low');
    await undoByKey();
    expect(
      world.updated
        .slice(-2)
        .map((each) => [each.itemId, each.request.priority])
        .toSorted(),
    ).toEqual([
      [id(3), 'high'],
      [id(6), 'none'],
    ]);
    await leave(world);
  });

  test('a label not all of them wear goes on those without it', async () => {
    const server = labelsServer();
    const world = await open({ over: server.over });
    await choose(world, RAF, KIRA);
    expect(checkedOf(stepOf(groupAt(null), 'set-labels').items())).toEqual(['Depo']);
    await pick(stepOf(groupAt(null), 'set-labels'), 'Acil');
    expect(server.wornBy(id(6))).toEqual([DEPO.id, ACIL.id]);
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    expect(world.view.getByText('Label “Acil” put on 1 item')).toBeDefined();
    await leave(world);
  });

  test('one that wears the most labels is named with why, and nothing is sent for it', async () => {
    const many: ProjectLabel[] = Array.from({ length: LABELS_PER_ITEM_MAX + 1 }, (_, n) => ({
      id: id(910 + n),
      name: `Etiket ${String(n)}`,
      tone: 'blue',
    }));
    const server = labelsServer();
    const world = await open({
      over: {
        ...server.over,
        projectSnapshot: async (...asked) => ({
          ...(await must(server.over.projectSnapshot)(...asked)),
          labels: many,
          items: ITEMS.map((each) =>
            each.id === id(6)
              ? { ...each, labelRefs: many.slice(0, LABELS_PER_ITEM_MAX).map((_, n) => n) }
              : each,
          ),
        }),
      },
    });
    await choose(world, RAF, KIRA);
    await pick(stepOf(groupAt(null), 'set-labels'), `Etiket ${String(LABELS_PER_ITEM_MAX)}`);
    expect(server.sent.map((each) => each.itemId)).toEqual([id(3)]);
    expect(world.view.getAllByText(/IZM-6/).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('a label they all wear comes off them all, and Cmd+Z puts it back', async () => {
    const server = labelsServer();
    const world = await open({ over: server.over });
    await choose(world, RAF, KIRA);
    await pick(stepOf(groupAt(null), 'set-labels'), 'Depo');
    expect([server.wornBy(id(3)), server.wornBy(id(6))]).toEqual([[ACIL.id], []]);
    expect(world.view.getByText('Label “Depo” taken off 2 items')).toBeDefined();
    await undoByKey();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    await leave(world);
  });

  test('one refused is named with why, the others kept', async () => {
    const world = await open({
      refuse: (itemId) => itemId === id(3) && new ApiError(403, 'FORBIDDEN', 'no'),
    });
    await choose(world, RAF, KIRA);
    await pick(stepOf(groupAt(null), 'set-assignee'), 'Dogancan');
    expect(world.view.getByText('Assigned 1 item to Dogancan')).toBeDefined();
    expect(world.view.getByText(wholeLine(/IZM-3/))).toBeDefined();
    await leave(world);
  });
});

describe('who and where', () => {
  test('a guest has none of them', async () => {
    const guest = await open({ guest: true });
    const offered = groupAt(rowOf(guest, RAF));
    expect(offered.actions.some((action) => FIELDS.includes(action.id))).toBe(false);
    await leave(guest);
  });

  test('the open panel, a card and a Timeline row offer them too', async () => {
    for (const path of [`?item=${id(6)}`, '?view=board', '?view=timeline']) {
      const world = await open({ path });
      const from = path.startsWith('?item')
        ? world.view.container.querySelector('[data-item-panel]')
        : world.main().querySelector(`[data-item-id="${id(6)}"]`);
      expect(
        groupAt(from)
          .actions.filter((action) => FIELDS.includes(action.id))
          .map((action) => action.id),
      ).toEqual([...FIELDS]);
      await leave(world);
    }
  });

  test('in Turkish', async () => {
    const world = await open({ locale: 'tr', over: labelsServer().over });
    const group = groupAt(rowOf(world, RAF));
    expect(
      group.actions.filter((action) => FIELDS.includes(action.id)).map((action) => action.label),
    ).toEqual(['Durum…', 'Öncelik…', 'Atanan kişi…', 'Etiketler…', 'Tahmin…']);
    // The due date has one name, "son tarih", and is found by the other word people use for it.
    const due = must(group.actions.find((action) => action.id === 'change-due'));
    expect(due.label).toContain('on tarih');
    expect(due.keywords?.some((word) => word.startsWith('bitiş'))).toBe(true);
    await choose(world, RAF, KIRA);
    await pick(stepOf(groupAt(null), 'set-labels'), 'Acil');
    expect(world.view.getByText('1 işe “Acil” etiketi eklendi')).toBeDefined();
    await leave(world);
  });
});
