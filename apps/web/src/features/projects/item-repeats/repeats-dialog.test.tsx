/** All repeats of a project in one window (D-521): read, changed, paused, given another copy and deleted, by who may, whatever became of their items. */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { act as actInReact, fireEvent, within } from '@testing-library/react';
import type { ItemRepeat, MeResponse, ProjectDetail } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS, WHEN } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { aRepeat, itemRepeatsServer, type ItemRepeatsServer } from '../testing/item-repeats-server';
import {
  ITEMS,
  PROJECT,
  STAGE,
  clearToasts,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  snapshotChangedUnseen,
  tallViewports,
  type World,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';

installDom();
tallViewports();
beforeEach(() => {
  // A Wednesday.
  setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
});
afterEach(async () => {
  setSystemTime();
  await clearToasts();
  personLeft();
});

const TITLE = 'Tadilat firması seçimi';
const BACKUP = 'Yedekleri denetle';
/** One whose item is nowhere in the project any more. */
const backup = (over: Partial<ItemRepeat> = {}): ItemRepeat =>
  aRepeat({
    id: id(1200),
    title: BACKUP,
    setBy: IDS.alice,
    parentId: null,
    rule: { unit: 'day', every: 1 },
    nextOn: '2026-12-31',
    madeOn: '2026-12-30',
    ...over,
  });
const refused = (status: number, code: ApiError['code']): ApiError =>
  new ApiError(status, code, 'No.');

const windowOf = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
  await person().click(await world.view.findByRole('menuitem', { name: 'Repeating items…' }));
  const dialog = await world.view.findByRole('dialog', { name: 'Repeating items' });
  await settle();
  return dialog;
};
const opened = async (
  server: ItemRepeatsServer,
  over: Parameters<typeof open>[0] = {},
): Promise<{ readonly world: World; readonly dialog: HTMLElement }> => {
  const world = await open({ ...over, over: { ...server.api, ...over.over } });
  return { world, dialog: await windowOf(world) };
};
const press = async (dialog: HTMLElement, name: string): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
const menuOf = (world: World, title: string): HTMLElement =>
  world.view.getByRole('button', { name: `Actions for “${title}”` });
const act = async (world: World, title: string, action: string): Promise<void> => {
  await person().click(menuOf(world, title));
  await person().click(await world.view.findByRole('menuitem', { name: action }));
  await settle();
};
const edit = async (world: World, title: string): Promise<HTMLElement> => {
  await act(world, title, 'Edit');
  return await world.view.findByRole('dialog', { name: 'Repeat' });
};
const replace = async (world: World, title: string, by: string): Promise<HTMLElement> => {
  await act(world, title, 'Replace with an item…');
  await person().click(await world.view.findByRole('option', { name: new RegExp(by) }));
  await settle();
  return await world.view.findByRole('dialog', { name: 'Replace the copy it keeps?' });
};
const confirmDelete = async (world: World): Promise<void> => {
  await press(
    await world.view.findByRole('dialog', { name: 'Delete this repeat?' }),
    'Delete repeat',
  );
};
const rows = (dialog: HTMLElement): readonly HTMLElement[] => [
  ...dialog.querySelectorAll<HTMLElement>('[data-window-row]'),
];
const everyIn = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Every how many' });
const write = async (field: HTMLInputElement, words: string): Promise<void> => {
  await person().clear(field);
  await person().type(field, words);
};
const listAgain = (world: World): Promise<HTMLElement> =>
  world.view.findByRole('dialog', { name: 'Repeating items' });

describe('the window of a project’s repeats', () => {
  test('says of each how often, when next, for whom and by whom, though its item is gone', async () => {
    const { world, dialog } = await opened(itemRepeatsServer(aRepeat(), { beside: [backup()] }));
    const [first, second] = rows(dialog);
    expect(first?.textContent).toContain(`${TITLE}Every Monday, next January\u00a04`);
    expect(first?.textContent).toContain('Given to Dogancan · Set by Dogancan');
    expect(second?.textContent).toContain(`${BACKUP}Every day, next December\u00a031`);
    expect(second?.textContent).toContain('Set by Ayşe Yılmaz');
    await expectNoAxeViolations(dialog);
    await leave(world);
  });

  test('says why one could not be made and what to do, and what is paused, over, left out or without its place', async () => {
    const stands: readonly (readonly [Partial<ItemRepeat>, string])[] = [
      [
        { nextOn: '2026-12-28', refusal: { at: WHEN, reason: 'PROJECT_ITEMS_LIMIT' } },
        'It couldn’t be made on December\u00a028. The project is full: delete items it no longer needs. It is tried again by itself.',
      ],
      [
        { refusal: { at: WHEN, reason: 'OF_A_LATER_RELEASE' } },
        'Something went wrong on the server.',
      ],
      [{ nextOn: null, pausedAt: WHEN }, 'Every day, paused'],
      [{ nextOn: null, endsOn: '2026-12-20' }, 'Every day, ended, last day December\u00a020'],
      [{ endsOn: '2027-01-08' }, ', last day January\u00a08'],
      [{ parentLeft: true }, 'The item it was set under is finished, moved or deleted'],
      [{ left: [{ kind: 'label', count: 2 }] }, '2 labels'],
      [{ assigneeId: null, setBy: null }, 'Given to nobody · Set by a former member'],
      [{ nextOn: '2026-12-29' }, 'next today'],
    ];
    const { world, dialog } = await opened(
      itemRepeatsServer(null, {
        beside: stands.map(([over], at) => backup({ id: id(1200 + at), ...over })),
      }),
    );
    for (const [at, [, words]] of stands.entries())
      expect(rows(dialog)[at]?.textContent).toContain(words);
    // Those that could not be made are in sight.
    expect(dialog.textContent).not.toContain('of these couldn’t be made');
    await leave(world);
  });

  test('one paused says no more why it could not be made: nobody waits for it', async () => {
    const refusal = { at: WHEN, reason: 'PROJECT_ITEMS_LIMIT' } as const;
    const paused = backup({ nextOn: null, pausedAt: WHEN, refusal });
    const { world, dialog } = await opened(itemRepeatsServer(null, { beside: [paused] }));
    expect(rows(dialog)[0]?.textContent).toContain('Every day, paused');
    expect(within(dialog).queryByRole('status')).toBeNull();
    await leave(world);
  });

  test('two hundred are read, and one far down that could not be made is said over them', async () => {
    const many = Array.from({ length: 200 }, (_, at) =>
      backup({
        id: id(2000 + at),
        title: `Tekrar ${String(at + 1)}`,
        refusal: at === 150 ? { at: WHEN, reason: 'BUSY' } : null,
      }),
    );
    const { world, dialog } = await opened(itemRepeatsServer(null, { beside: many }));
    expect(rows(dialog)).toHaveLength(200);
    expect(within(dialog).getByText('1 of these couldn’t be made. It says why.')).toBeDefined();
    await leave(world);
  });

  test('with none it says how one is set; one not read is said, and read again', async () => {
    const none = await opened(itemRepeatsServer(null));
    expect(within(none.dialog).getByText('Nothing repeats yet')).toBeDefined();
    expect(none.dialog.textContent).toContain('choose Repeat…');
    await leave(none.world);

    let refusing = true;
    const { world, dialog } = await opened(
      itemRepeatsServer(aRepeat(), {
        refuse: (call) => (call === 'itemRepeats' && refusing ? refused(500, 'INTERNAL') : null),
      }),
    );
    expect(await within(dialog).findByText('The items that repeat couldn’t be read')).toBeDefined();
    refusing = false;
    await press(dialog, 'Retry');
    expect(rows(dialog)).toHaveLength(1);
    await leave(world);
  });

  test('a rhythm of a later release says only that it repeats, and can only be deleted', async () => {
    const later = { ...backup(), rule: { unit: 'moon' } } as unknown as ItemRepeat;
    const { world, dialog } = await opened(itemRepeatsServer(null, { beside: [later] }));
    expect(dialog.textContent).toContain('Repeats, next December\u00a031');
    await person().click(menuOf(world, BACKUP));
    const entries = (await world.view.findAllByRole('menuitem')).map((each) => each.textContent);
    expect(entries).toEqual(['Delete repeat']);
    await leave(world);
  });

  test('in Turkish', async () => {
    const world = await open({
      over: itemRepeatsServer(aRepeat(), { beside: [backup()] }).api,
      locale: 'tr',
    });
    await person().click(within(world.main()).getByRole('button', { name: 'Proje işlemleri' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Tekrarlayan işler…' }));
    const dialog = await world.view.findByRole('dialog', { name: 'Tekrarlayan işler' });
    await settle();
    expect(rows(dialog)[1]?.textContent).toContain('Her gün, sıradaki 31\u00a0Aralık');
    expect(rows(dialog)[1]?.textContent).toContain('Atanan: Dogancan · Kuran: Ayşe Yılmaz');
    await leave(world);
  });
});

describe('who may', () => {
  test('a member changes the one they set and reads the other, with who may said once', async () => {
    const { world, dialog } = await opened(itemRepeatsServer(aRepeat(), { beside: [backup()] }), {
      role: 'member',
    });
    expect(menuOf(world, TITLE)).toBeDefined();
    expect(world.view.queryByRole('button', { name: `Actions for “${BACKUP}”` })).toBeNull();
    expect(
      within(dialog).getByText('Who set one, the project’s lead and admins change it'),
    ).toBeDefined();
    await leave(world);
  });

  test('the project’s lead changes any, though a member', async () => {
    const { world, dialog } = await opened(itemRepeatsServer(null, { beside: [backup()] }), {
      role: 'member',
      project: { ...PROJECT, leadId: IDS.me },
    });
    expect(menuOf(world, BACKUP)).toBeDefined();
    expect(within(dialog).queryByText(/project’s lead/)).toBeNull();
    await leave(world);
  });

  test('a guest and an archived project have no way in', async () => {
    const guest = await open({ guest: true });
    expect(within(guest.main()).queryByRole('button', { name: 'Project actions' })).toBeNull();
    await leave(guest);
    const world = await open({ project: { ...PROJECT, archivedAt: WHEN } });
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    expect(await world.view.findByRole('menuitem', { name: 'Item templates…' })).toBeDefined();
    expect(world.view.queryByRole('menuitem', { name: 'Repeating items…' })).toBeNull();
    await leave(world);
  });

  test('made a guest while the window stands: it is gone', async () => {
    const { world } = await opened(itemRepeatsServer(aRepeat()));
    const { client } = world.view.world;
    await actInReact(async () => {
      client.setQueryData<MeResponse>(keys.me, (me) =>
        me === undefined
          ? me
          : {
              ...me,
              memberships: me.memberships.map((membership) => ({
                ...membership,
                role: 'member' as const,
                access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null },
              })),
            },
      );
      await Promise.resolve();
    });
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Repeating items' })).toBeNull();
    await leave(world);
  });

  test('archived while the window stands: it is said, and nothing is offered', async () => {
    const { world, dialog } = await opened(itemRepeatsServer(aRepeat()));
    const { client } = world.view.world;
    await actInReact(async () => {
      client.setQueryData<ProjectDetail>(keys.project(IDS.workspace, PROJECT.id), (project) =>
        project === undefined ? project : { ...project, archivedAt: WHEN },
      );
      await Promise.resolve();
    });
    await settle();
    expect(dialog.textContent).toContain('This project is archived');
    expect(world.view.queryByRole('button', { name: `Actions for “${TITLE}”` })).toBeNull();
    await leave(world);
  });

  test('a right lost while the window stands: said, nothing is changed, and the list is read again', async () => {
    let reads = 0;
    const server = itemRepeatsServer(null, {
      beside: [backup()],
      refuse: (call) => {
        if (call === 'itemRepeats') reads += 1;
        return call === 'updateItemRepeat' ? refused(403, 'FORBIDDEN') : null;
      },
    });
    const { world, dialog } = await opened(server);
    const before = reads;
    await act(world, BACKUP, 'Pause');
    expect(
      world.view.getByText(/^Only who set it, the project’s lead, or an owner or an admin/),
    ).toBeDefined();
    expect(reads).toBe(before + 1);
    expect(dialog.textContent).toContain('Every day, next December\u00a031');
    await leave(world);
  });
});

describe('from its row', () => {
  test('one is paused and resumed at once, and the focus stays on its menu', async () => {
    const server = itemRepeatsServer(null, { beside: [backup()] });
    const { world, dialog } = await opened(server);
    await act(world, BACKUP, 'Pause');
    expect(dialog.textContent).toContain('Every day, paused');
    expect(world.view.getByText(`“${BACKUP}” is paused`)).toBeDefined();
    expectFocusOn(menuOf(world, BACKUP));
    await act(world, BACKUP, 'Resume');
    expect(dialog.textContent).toContain('Every day, next December\u00a031');
    expect(server.one(id(1200))?.pausedAt).toBeNull();
    await leave(world);
  });

  test('a second pause before the first is answered is not sent', async () => {
    const server = itemRepeatsServer(null, { beside: [backup()] });
    const answer = Promise.withResolvers<undefined>();
    const updateItemRepeat: typeof server.api.updateItemRepeat = async (...asked) => {
      const written = server.api.updateItemRepeat(...asked);
      await answer.promise;
      return await written;
    };
    const { world } = await opened({ ...server, api: { ...server.api, updateItemRepeat } });
    await act(world, BACKUP, 'Pause');
    await act(world, BACKUP, 'Pause');
    expect(server.changed).toHaveLength(1);
    answer.resolve(undefined);
    await settle();
    await leave(world);
  });

  test('somebody else’s change stands in no pause’s way; one they deleted leaves the list, and is said', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const { world, dialog } = await opened(server);
    server.elsewhere((was) => (was === null ? null : { ...was, rule: { unit: 'day', every: 3 } }));
    await act(world, TITLE, 'Pause');
    expect(rows(dialog)[0]?.textContent).toContain('Every 3 days, paused');
    server.elsewhere(() => null);
    await act(world, TITLE, 'Resume');
    expect(rows(dialog)).toHaveLength(1);
    expect(world.view.getByText(`Somebody has deleted the repeat of “${TITLE}”.`)).toBeDefined();
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeating items' }));
    await leave(world);
  });

  test('paused by somebody else a moment before: it is paused, and theirs stands', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    server.elsewhere((was) => (was === null ? null : { ...was, pausedAt: WHEN, nextOn: null }));
    await act(world, TITLE, 'Pause');
    expect(world.view.getByText(`“${TITLE}” is paused`)).toBeDefined();
    expect(rows(dialog)[0]?.textContent).toContain('Every Monday, paused');
    expect(server.now()?.pausedAt).toBe(WHEN);
    await leave(world);
  });

  test('resumed past its last day, it says that it is over', async () => {
    const server = itemRepeatsServer(null, {
      beside: [backup({ pausedAt: WHEN, nextOn: null, endsOn: '2026-12-20' })],
    });
    const { world, dialog } = await opened(server);
    await act(world, BACKUP, 'Resume');
    expect(rows(dialog)[0]?.textContent).toContain('Every day, ended');
    await leave(world);
  });

  test('deleted once it is asked again, its row goes and the focus is on the window’s name', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const { world, dialog } = await opened(server);
    await act(world, BACKUP, 'Delete repeat');
    expect(server.deleted).toEqual([]);
    await confirmDelete(world);
    expect(server.deleted).toEqual([id(1200)]);
    expect(rows(dialog)).toHaveLength(1);
    expect(world.view.getByText(`“${BACKUP}” no longer repeats`)).toBeDefined();
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeating items' }));
    await leave(world);
  });

  test.each([
    ['at once', false],
    ['late', true],
  ])('the last one deleted, answered %s: the window’s name has the focus', async (_, late) => {
    const server = itemRepeatsServer(null, { beside: [backup()] });
    const answer = Promise.withResolvers<undefined>();
    if (!late) answer.resolve(undefined);
    const deleteItemRepeat: typeof server.api.deleteItemRepeat = async (...asked) => {
      await answer.promise;
      await server.api.deleteItemRepeat(...asked);
    };
    const { world, dialog } = await opened({ ...server, api: { ...server.api, deleteItemRepeat } });
    await act(world, BACKUP, 'Delete repeat');
    await confirmDelete(world);
    answer.resolve(undefined);
    await settle();
    expect(rows(dialog)).toHaveLength(0);
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeating items' }));
    await leave(world);
  });

  test('a delete answered late takes the focus from nobody who has gone on', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const answer = Promise.withResolvers<undefined>();
    const deleteItemRepeat: typeof server.api.deleteItemRepeat = async (...asked) => {
      await answer.promise;
      await server.api.deleteItemRepeat(...asked);
    };
    const { world } = await opened({ ...server, api: { ...server.api, deleteItemRepeat } });
    await act(world, BACKUP, 'Delete repeat');
    await confirmDelete(world);
    menuOf(world, TITLE).focus();
    answer.resolve(undefined);
    await settle();
    expect(world.view.queryByRole('button', { name: `Actions for “${BACKUP}”` })).toBeNull();
    expectFocusOn(menuOf(world, TITLE));
    await leave(world);
  });

  test('a pause and a delete refused are said, and the row stays as it was', async () => {
    const server = itemRepeatsServer(null, {
      beside: [backup()],
      refuse: (call) =>
        call === 'updateItemRepeat' || call === 'deleteItemRepeat'
          ? refused(500, 'INTERNAL')
          : null,
    });
    const { world, dialog } = await opened(server);
    await act(world, BACKUP, 'Pause');
    expect(world.view.getByText(/^It wasn’t paused\./)).toBeDefined();
    await act(world, BACKUP, 'Delete repeat');
    await confirmDelete(world);
    expect(world.view.getByText(/^The repeat wasn’t deleted\./)).toBeDefined();
    expect(rows(dialog)).toHaveLength(1);
    await leave(world);
  });

  test('one that is over has no pause to offer', async () => {
    const { world } = await opened(
      itemRepeatsServer(null, { beside: [backup({ nextOn: null, endsOn: '2026-12-20' })] }),
    );
    await person().click(menuOf(world, BACKUP));
    expect(await world.view.findByRole('menuitem', { name: 'Edit' })).toBeDefined();
    expect(world.view.queryByRole('menuitem', { name: /^(?:Pause|Resume)$/ })).toBeNull();
    await leave(world);
  });

  test('what it says on its item’s page is read again after a pause', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server, { path: `?item=${id(4)}` });
    await act(world, TITLE, 'Pause');
    await person().keyboard('{Escape}');
    await settle();
    expect(await world.view.findByRole('button', { name: 'Every Monday, paused' })).toBeDefined();
    await leave(world);
  });
});

describe('changed in the same window', () => {
  test('one with no item left is changed, and the list comes back to its row with the new days', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const { world } = await opened(server);
    const dialog = await edit(world, BACKUP);
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeat' }));
    expect(dialog.textContent).toContain(
      'Next: December\u00a031, January\u00a01, and January\u00a02',
    );
    await write(everyIn(dialog), '2');
    await expectNoAxeViolations(dialog);
    await press(dialog, 'Save');
    await settleHold();
    const list = await listAgain(world);
    expect(rows(list)[1]?.textContent).toContain('Every 2 days, next');
    expectFocusOn(menuOf(world, BACKUP));
    expect(server.one(id(1200))?.rule).toEqual({ unit: 'day', every: 2 });
    await leave(world);
  });

  test('left by the way back it is kept as it was typed, by Cancel it is not', async () => {
    const { world } = await opened(itemRepeatsServer(null, { beside: [backup()] }));
    const dialog = await edit(world, BACKUP);
    await write(everyIn(dialog), '4');
    await press(dialog, 'All repeating items');
    const again = await edit(world, BACKUP);
    expect(everyIn(again).value).toBe('4');
    await press(again, 'Cancel');
    expect(everyIn(await edit(world, BACKUP)).value).toBe('1');
    await leave(world);
  });

  test('written on while a save is answered, the form stays with what was written', async () => {
    const server = itemRepeatsServer(null, { beside: [backup()] });
    const answer = Promise.withResolvers<undefined>();
    const updateItemRepeat: typeof server.api.updateItemRepeat = async (...asked) => {
      const written = await server.api.updateItemRepeat(...asked);
      await answer.promise;
      return written;
    };
    const { world } = await opened({ ...server, api: { ...server.api, updateItemRepeat } });
    const dialog = await edit(world, BACKUP);
    await write(everyIn(dialog), '2');
    await press(dialog, 'Save');
    await write(everyIn(dialog), '7');
    answer.resolve(undefined);
    await settle();
    await settleHold();
    expect(everyIn(dialog).value).toBe('7');
    expect(server.one(id(1200))?.rule).toEqual({ unit: 'day', every: 2 });
    await press(dialog, 'All repeating items');
    const again = await edit(world, BACKUP);
    expect(everyIn(again).value).toBe('7');
    await press(again, 'Save');
    expect(server.one(id(1200))?.rule).toEqual({ unit: 'day', every: 7 });
    await leave(world);
  });

  test('changed by somebody else meanwhile, theirs is shown before it is replaced', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server);
    const dialog = await edit(world, TITLE);
    await write(everyIn(dialog), '2');
    server.elsewhere((was) =>
      was === null ? null : { ...was, rule: { unit: 'week', every: 5, weekdays: [1] } },
    );
    await press(dialog, 'Save');
    expect(dialog.textContent).toContain('Somebody changed it since you opened this.');
    expect(server.now()?.rule).toMatchObject({ every: 5 });
    await press(dialog, 'Save');
    expect(server.now()?.rule).toMatchObject({ every: 2 });
    await leave(world);
  });

  test('deleted by somebody else meanwhile, the list comes back without it and says so', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server);
    const dialog = await edit(world, TITLE);
    await write(everyIn(dialog), '2');
    server.elsewhere(() => null);
    await press(dialog, 'Save');
    expect(rows(await listAgain(world))).toHaveLength(0);
    expect(world.view.getByText(`Somebody has deleted the repeat of “${TITLE}”.`)).toBeDefined();
    await leave(world);
  });

  test('deleted there, the list comes back without it, the focus on its name', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const { world } = await opened(server);
    await press(await edit(world, BACKUP), 'Delete repeat');
    await confirmDelete(world);
    const list = await listAgain(world);
    expect(rows(list)).toHaveLength(1);
    expectFocusOn(within(list).getByRole('heading', { name: 'Repeating items' }));
    await leave(world);
  });

  test('the last one deleted there: the empty list’s name has the focus', async () => {
    const { world } = await opened(itemRepeatsServer(null, { beside: [backup()] }));
    await press(await edit(world, BACKUP), 'Delete repeat');
    await confirmDelete(world);
    const list = await listAgain(world);
    expect(rows(list)).toHaveLength(0);
    expectFocusOn(within(list).getByRole('heading', { name: 'Repeating items' }));
    await leave(world);
  });

  test('gone or not read as it is opened: said, and the list stays', async () => {
    let failing = true;
    const server = itemRepeatsServer(aRepeat(), {
      beside: [backup()],
      refuse: (call) => (call === 'itemRepeat' && failing ? refused(500, 'INTERNAL') : null),
    });
    const { world, dialog } = await opened(server);
    await act(world, BACKUP, 'Edit');
    expect(world.view.getByText(/^How it repeats couldn’t be read\./)).toBeDefined();
    expectFocusOn(menuOf(world, BACKUP));
    failing = false;
    server.elsewhere(() => null);
    await act(world, TITLE, 'Edit');
    expect(world.view.getByText(`Somebody has deleted the repeat of “${TITLE}”.`)).toBeDefined();
    expect(rows(dialog)).toHaveLength(1);
    await leave(world);
  });

  test('left while one is being read, what became of the read is said to nobody', async () => {
    const server = itemRepeatsServer(aRepeat());
    const slow = Promise.withResolvers<undefined>();
    const itemRepeat: typeof server.api.itemRepeat = async () => {
      await slow.promise;
      throw refused(500, 'INTERNAL');
    };
    const { world } = await opened({ ...server, api: { ...server.api, itemRepeat } });
    await act(world, TITLE, 'Edit');
    await person().keyboard('{Escape}');
    slow.resolve(undefined);
    await settle();
    expect(world.view.queryByText(/^How it repeats couldn’t be read/)).toBeNull();
    await leave(world);
  });

  test('a slow opening does not take the window from the one asked for after it', async () => {
    const server = itemRepeatsServer(aRepeat(), { beside: [backup()] });
    const slow = Promise.withResolvers<undefined>();
    const itemRepeat: typeof server.api.itemRepeat = async (...asked) => {
      if (asked[2] === id(1200)) await slow.promise;
      return await server.api.itemRepeat(...asked);
    };
    const { world } = await opened({ ...server, api: { ...server.api, itemRepeat } });
    await act(world, BACKUP, 'Edit');
    const dialog = await edit(world, TITLE);
    slow.resolve(undefined);
    await settle();
    expect(dialog.textContent).toContain(TITLE);
    expect(dialog.textContent).not.toContain(BACKUP);
    await leave(world);
  });
});

describe('the copy it keeps', () => {
  test('is replaced with an item, what goes beside what comes, its days as they were', async () => {
    const server = itemRepeatsServer(null, { beside: [backup()] });
    const { world, dialog } = await opened(server);
    const replacing = await replace(world, BACKUP, TITLE);
    const [goes, comes] = [...replacing.querySelectorAll('section')];
    expect(goes?.textContent).toContain(BACKUP);
    expect(goes?.textContent).toContain('At the top of the project');
    expect(comes?.textContent).toContain(`IZM-4 ${TITLE}`);
    expect(comes?.textContent).toContain('1 sub-item');
    expect(comes?.textContent).toContain('Under “Plan”');
    await expectNoAxeViolations(replacing);
    await press(replacing, 'Replace copy');
    expect(server.changed).toEqual([
      { fromItemId: id(4), expectedUpdatedAt: '2026-12-07T09:00:00.000Z' },
    ]);
    expect(rows(dialog)[0]?.textContent).toContain(`${TITLE}Every day, next December\u00a031`);
    expect(world.view.getByText(`“${BACKUP}” is made from IZM-4 from now on`)).toBeDefined();
    await settleHold();
    expectFocusOn(menuOf(world, TITLE));
    await leave(world);
  });

  test('somebody else’s other days stand in nobody’s way; what they made of the copy is shown first', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server);
    const replacing = await replace(world, TITLE, 'Raf montajı');
    server.elsewhere((was) => (was === null ? null : { ...was, rule: { unit: 'day', every: 3 } }));
    await press(replacing, 'Replace copy');
    expect(server.now()?.title).toBe('Raf montajı');
    expect(server.now()?.rule).toEqual({ unit: 'day', every: 3 });
    await settleHold();

    const again = await replace(world, 'Raf montajı', TITLE);
    server.elsewhere((was) =>
      was === null
        ? null
        : { ...backup({ id: was.id, title: 'Onların işi' }), parentId: was.parentId },
    );
    await press(again, 'Replace copy');
    expect(server.now()?.title).toBe('Onların işi');
    expect(within(again).getByRole('alert').textContent).toContain('has changed meanwhile');
    expect(again.querySelector('section')?.textContent).toContain('Onların işi');
    await press(again, 'Replace copy');
    expect(server.now()?.title).toBe(TITLE);
    await leave(world);
  });

  test('what comes is the item as it is now, whatever the page still shows of it', async () => {
    const seen = snapshotChangedUnseen();
    const { world } = await opened(itemRepeatsServer(aRepeat()), {
      over: { projectSnapshot: seen.projectSnapshot },
    });
    seen.change([
      ...ITEMS.map((each) =>
        each.id === id(6)
          ? { ...each, title: 'Yeni ad', assigneeId: IDS.alice, dueOn: '2026-12-31' }
          : each,
      ),
      item(90, { parentId: id(6), depth: 3 }),
    ]);
    const comes = (await replace(world, TITLE, 'Raf montajı')).querySelectorAll('section')[1];
    for (const words of ['IZM-6 Yeni ad', '1 sub-item', 'Ayşe Yılmaz', 'it is made'])
      expect(comes?.textContent).toContain(words);
    await leave(world);
  });

  test('a lost answer: the copy it made is shown, nobody is blamed, and pressed again it is done', async () => {
    const server = itemRepeatsServer(aRepeat(), {
      lose: (call, time) => call === 'updateItemRepeat' && time === 1,
    });
    const { world } = await opened(server);
    const replacing = await replace(world, TITLE, 'Raf montajı');
    await press(replacing, 'Replace copy');
    expect(within(replacing).getByRole('alert').textContent).toContain('The copy wasn’t replaced.');
    await press(replacing, 'Replace copy');
    expect(replacing.querySelector('section')?.textContent).toContain('Raf montajı');
    expect(within(replacing).getByRole('alert').textContent).toContain('has changed meanwhile');
    expect(replacing.textContent).not.toContain('Somebody');
    await press(replacing, 'Replace copy');
    expect(world.view.getByText('“Raf montajı” is made from IZM-6 from now on')).toBeDefined();
    await leave(world);
  });

  test('a press that never arrived, then somebody’s copy that looks the same: theirs is shown, not replaced', async () => {
    let down = true;
    const server = itemRepeatsServer(aRepeat(), {
      refuse: (call) => (call === 'updateItemRepeat' && down ? refused(0, 'NETWORK') : null),
    });
    const { world } = await opened(server);
    const replacing = await replace(world, TITLE, 'Raf montajı');
    await press(replacing, 'Replace copy');
    down = false;
    server.elsewhere((was) => {
      if (was === null) return null;
      const { v, contains, items } = was.definition;
      const [root] = items;
      if (root === undefined) return was;
      return {
        ...was,
        title: 'Raf montajı',
        itemsUnder: 0,
        definition: { v, contains, items: [{ ...root, title: 'Raf montajı', body: 'Onların' }] },
      };
    });
    await press(replacing, 'Replace copy');
    expect(server.now()?.definition.items[0]?.body).toBe('Onların');
    expect(within(replacing).getByRole('alert').textContent).toContain('has changed meanwhile');
    await press(replacing, 'Replace copy');
    expect(server.now()?.definition.items[0]?.body).toBe('');
    await leave(world);
  });

  test('somebody’s other place for the same copy is shown before it is replaced', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server);
    const replacing = await replace(world, TITLE, 'Raf montajı');
    server.elsewhere((was) => (was === null ? null : { ...was, parentId: null }));
    await press(replacing, 'Replace copy');
    expect(server.now()?.title).toBe(TITLE);
    expect(replacing.querySelector('section')?.textContent).toContain('At the top of the project');
    await leave(world);
  });

  test('more under it than one makes is said before it is sent', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world } = await opened(server, {
      items: [
        ...ITEMS,
        ...Array.from({ length: 51 }, (_, at) => item(100 + at, { parentId: id(6), depth: 3 })),
      ],
    });
    const replacing = await replace(world, TITLE, 'Raf montajı');
    expect(replacing.textContent).toContain(
      'At most 50 sub-items are made with it, and this item has 51.',
    );
    expect(within(replacing).getByRole('button', { name: 'Replace copy' })).toHaveProperty(
      'disabled',
      true,
    );
    await leave(world);
  });

  test('each refusal is said as what it is, never as a rhythm that would not come again', async () => {
    for (const [failure, by, words] of [
      [refused(400, 'VALIDATION_FAILED'), 'Raf montajı', 'The copy wasn’t replaced.'],
      [refused(404, 'WORK_ITEM_NOT_FOUND'), 'Raf montajı', 'no longer in this project'],
      [refused(403, 'FORBIDDEN'), 'Raf montajı', 'Only who set it'],
      [refused(403, 'FORBIDDEN'), 'Hazırlık', 'can have this kind of item made'],
    ] as const) {
      const server = itemRepeatsServer(aRepeat(), {
        refuse: (call) => (call === 'updateItemRepeat' ? failure : null),
      });
      const { world } = await opened(server);
      const replacing = await replace(world, TITLE, by);
      await press(replacing, 'Replace copy');
      const said = within(replacing).getByRole('alert').textContent;
      expect(said).toContain(words);
      expect(said).not.toContain('It doesn’t come again');
      await leave(world);
    }
  });

  test('one deleted meanwhile closes the question, says so and leaves the list', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    const replacing = await replace(world, TITLE, 'Raf montajı');
    server.elsewhere(() => null);
    await press(replacing, 'Replace copy');
    expect(world.view.queryByRole('dialog', { name: 'Replace the copy it keeps?' })).toBeNull();
    expect(world.view.getByText(`Somebody has deleted the repeat of “${TITLE}”.`)).toBeDefined();
    expect(rows(dialog)).toHaveLength(0);
    await leave(world);
  });

  test('a member is offered no item that holds others: that is the lead’s to have made', async () => {
    const { world } = await opened(itemRepeatsServer(aRepeat()), { role: 'member' });
    await act(world, TITLE, 'Replace with an item…');
    expect(await world.view.findByRole('option', { name: /Raf montajı/ })).toBeDefined();
    const stages = ITEMS.filter(({ typeId }) => typeId === STAGE).map(({ title }) => title);
    for (const title of stages)
      expect(world.view.queryByRole('option', { name: new RegExp(`${title}$`) })).toBeNull();
    await leave(world);
  });
});

describe('a refused write that cannot be read again either', () => {
  test('says that it was not done, in the item’s own window too', async () => {
    let down = false;
    const server = itemRepeatsServer(aRepeat(), {
      refuse: (call) => (down && call === 'workItem' ? refused(0, 'NETWORK') : null),
    });
    const world = await open({ over: server.api });
    fireEvent.contextMenu(rowOf(world, TITLE));
    await person().click(await world.view.findByRole('menuitem', { name: 'Repeat…' }));
    const dialog = await world.view.findByRole('dialog', { name: 'Repeat' });
    await settle();
    await write(everyIn(dialog), '2');
    server.elsewhere((was) => was);
    down = true;
    await press(dialog, 'Save');
    expect(within(dialog).getByRole('alert').textContent).toContain('It wasn’t saved.');
    await leave(world);
  });
});
