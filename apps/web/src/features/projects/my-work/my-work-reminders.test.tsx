/** The person's reminders in My work (D-522): all of them listed, opened and taken away, and one set from a row. */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { fireEvent, renderHook, within } from '@testing-library/react';
import type { MeResponse, MyItemReminder, MyWorkPage, WorkItem } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS, WHEN, aSession, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { onPhone } from '../testing/idea-screen-world';
import {
  REMINDED,
  aReminder,
  itemRemindersServer,
  type ItemRemindersServer,
} from '../testing/item-reminders-server';
import {
  PROJECT,
  PROJECT_ID,
  ROW,
  TODO,
  clearToasts,
  id,
  must,
  settle,
  tallViewports,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';
import { useMyReminders } from './my-work-reminders';

installDom();
tallViewports();
beforeEach(() => {
  // A Wednesday.
  setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
});
afterEach(async () => {
  setSystemTime();
  await clearToasts();
});

const TITLE = 'Tadilat firması seçimi';
const WORK: WorkItem = {
  id: REMINDED,
  title: TITLE,
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  priority: 'none',
  assigneeId: IDS.me,
  createdBy: IDS.me,
  createdAt: WHEN,
  updatedAt: WHEN,
  updatedBy: null,
  projectId: PROJECT_ID,
  typeId: null,
  statusId: TODO,
  parentId: null,
  number: 4,
  depth: 1,
  rank: 'V',
  startsOn: null,
  dueOn: '2027-01-08',
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  commentCount: 0,
};

const listed = (
  n: number,
  item: Partial<NonNullable<MyItemReminder['item']>> | null,
  over: Partial<MyItemReminder> = {},
): MyItemReminder => ({
  ...aReminder({ id: id(950 + n), itemId: id(n) }),
  item:
    item === null ? null : { title: TITLE, projectId: PROJECT_ID, number: n, dueOn: null, ...item },
  ...over,
});

/** The soonest first, as the server lists them; those with no moment to come last. */
const OPEN: readonly MyItemReminder[] = [
  listed(
    4,
    { dueOn: '2027-01-03' },
    { remindAt: null, daysBefore: 2, tellsAt: '2027-01-01T09:00:00.000Z' },
  ),
  listed(5, { title: 'Kişisel not', projectId: null, number: null }),
  listed(6, { title: 'Açılış', dueOn: null }, { remindAt: null, daysBefore: 0, tellsAt: null }),
  listed(
    7,
    { title: 'Tabela', dueOn: '2026-12-31' },
    { remindAt: null, daysBefore: 7, tellsAt: null },
  ),
];
const FINISHED: readonly MyItemReminder[] = [
  listed(
    8,
    { title: 'Bitmiş iş', dueOn: '2027-01-08' },
    { remindAt: null, daysBefore: 1, tellsAt: null },
  ),
  listed(9, null, { tellsAt: null }),
];

interface Visit {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly leave: () => Promise<void>;
}

const visit = async (
  server: ItemRemindersServer,
  {
    items = [WORK],
    guest = false,
    zone,
    locale,
    over = {},
  }: {
    readonly items?: readonly WorkItem[];
    readonly guest?: boolean;
    /** The workspace's; UTC where none is given. */
    readonly zone?: string;
    readonly locale?: 'tr';
    readonly over?: Partial<Api>;
  } = {},
): Promise<Visit> => {
  // Chunks of the screen's own, read before it is drawn: a cold run finds the screen, not its skeleton.
  await Promise.all([
    import('./my-work-screen'),
    import('../item-reminders/my-reminders-dialog'),
    import('../item-reminders/remind-dialog'),
  ]);
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({
      ...membership,
      role: 'member',
      ...(zone === undefined ? {} : { effectiveTimeZone: zone }),
      ...(guest ? { access: { kind: 'guest' as const, historySince: WHEN, expiresAt: null } } : {}),
    })),
  };
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/projects/mine',
    ...(locale === undefined ? {} : { locale }),
    api: aSignedInApi({
      me: () => Promise.resolve(me),
      project: () => Promise.resolve(PROJECT),
      projects: () => Promise.resolve({ data: [], nextCursor: null }),
      projectOverview: () =>
        Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: items.length }),
      myWork: (_workspace, { state, limit }) => {
        const shown = limit === 1 || (state !== undefined && state !== 'open') ? [] : [...items];
        return Promise.resolve({
          data: shown,
          nextCursor: null,
          placements: Object.fromEntries(shown.map((each) => [each.id, null])),
          blocked: {},
        } satisfies MyWorkPage);
      },
      ...server.api,
      ...over,
    }),
  });
  await settle();
  await view.findByRole('button', { name: locale === 'tr' ? 'Hatırlatmalar' : 'Reminders' });
  return {
    view,
    leave: async (): Promise<void> => {
      view.unmount();
      await settle();
    },
  };
};

const openList = async (
  { view }: Visit,
  button = 'Reminders',
  title = 'Your reminders',
): Promise<HTMLElement> => {
  await person().click(view.getByRole('button', { name: button }));
  const dialog = await view.findByRole('dialog', { name: title });
  await settle();
  return dialog;
};
const press = async (dialog: HTMLElement, name: string | RegExp): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
const rowsOf = (dialog: HTMLElement): readonly string[] =>
  within(dialog)
    .queryAllByRole('listitem')
    .map((row) =>
      [...row.querySelectorAll(':scope > div > span > *')].map((part) => part.textContent),
    )
    .map((parts) => parts.join(' | '));
const rowOf = (visited: Visit): HTMLElement =>
  must(
    [...visited.view.getByRole('main').querySelectorAll<HTMLElement>('[data-item-row]')].find(
      (row) => row.textContent.includes(TITLE),
    ),
  );

describe('all of the person’s reminders', () => {
  test('each says its item, when it comes and the project; one with no moment says why', async () => {
    const visited = await visit(itemRemindersServer(OPEN));
    const dialog = await openList(visited);
    expect(rowsOf(dialog)).toEqual([
      `${TITLE} | Fri, Jan 1 at 09:00 (2 days before the due date) | ${ROW.name}`,
      'Kişisel not | Sat, Jan 2 at 09:00',
      `Açılış | On the due date (Waits for a due date) | ${ROW.name}`,
      `Tabela | 1 week before the due date (Told for this due date) | ${ROW.name}`,
    ]);
    expect(dialog.textContent).toContain('Only you see them.');
    expect(dialog.textContent).not.toContain('time zone');
    await expectNoAxeViolations(dialog);
    await visited.leave();
  });

  test('those on finished items are a press away, one in the trash without a name or a page', async () => {
    const visited = await visit(itemRemindersServer(OPEN, { finished: FINISHED }));
    const dialog = await openList(visited);
    expect(within(dialog).queryByText('Bitmiş iş')).toBeNull();
    await press(dialog, 'Finished items');
    expect(rowsOf(dialog)).toEqual([
      `Bitmiş iş | 1 day before the due date | ${ROW.name}`,
      'An item in the trash | Sat, Jan 2 at 09:00',
    ]);
    expect(within(dialog).queryByRole('button', { name: 'An item in the trash' })).toBeNull();
    expect(
      within(dialog).getByRole('button', { name: 'Finished items' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await expectNoAxeViolations(dialog);
    await visited.leave();
  });

  test('an item’s title closes the window and opens the item, in its project or in none', async () => {
    const visited = await visit(itemRemindersServer(OPEN));
    await press(await openList(visited), TITLE);
    expect(visited.view.queryByRole('dialog', { name: 'Your reminders' })).toBeNull();
    expect(visited.view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${PROJECT_ID}?item=${id(4)}`,
    );
    await visited.leave();

    const again = await visit(itemRemindersServer(OPEN));
    await press(await openList(again), 'Kişisel not');
    expect(again.view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${id(5)}`);
    await again.leave();
  });

  test('one taken away gives the focus to the one in its place, the last to the window’s name', async () => {
    const server = itemRemindersServer(OPEN.slice(0, 3));
    const visited = await visit(server);
    const dialog = await openList(visited);
    const remover = (name: RegExp): HTMLElement => within(dialog).getByRole('button', { name });
    await press(dialog, /^Remove: Kişisel not/);
    expect(server.removed).toEqual([id(955)]);
    expect(rowsOf(dialog)).toHaveLength(2);
    expect(visited.view.getByText('Reminder removed')).toBeDefined();
    expectFocusOn(remover(/^Remove: Açılış/));
    // The last row's place is taken by none: the one over it.
    await press(dialog, /^Remove: Açılış/);
    expectFocusOn(remover(/^Remove: Tadilat/));
    await press(dialog, /^Remove: Tadilat/);
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Your reminders' }));
    expect(within(dialog).getByText('No reminders')).toBeDefined();
    expect(server.now()).toEqual([]);
    await visited.leave();
  });

  test('one told a moment before is gone as asked; a refusal is said and the row stays', async () => {
    const server = itemRemindersServer(OPEN, {
      refuse: (call, times) => {
        if (call !== 'removeItemReminder') return null;
        return times === 1
          ? new ApiError(0, 'NETWORK', 'Down.')
          : new ApiError(404, 'ITEM_REMINDER_NOT_FOUND', 'Gone.');
      },
    });
    const visited = await visit(server);
    const dialog = await openList(visited);
    await press(dialog, /^Remove: Kişisel not/);
    expect(within(dialog).getByRole('alert').textContent).toContain(
      'The reminder was not removed.',
    );
    expect(rowsOf(dialog)).toHaveLength(4);
    server.elsewhere(OPEN.filter((each) => each.itemId !== id(5)));
    await press(dialog, /^Remove: Kişisel not/);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(rowsOf(dialog)).toHaveLength(3);
    await visited.leave();
  });

  test('a second press waits for the first; an earlier refusal goes as another is asked for', async () => {
    let refused = true;
    const answer = Promise.withResolvers<undefined>();
    const server = itemRemindersServer(OPEN, {
      refuse: (call) =>
        call === 'removeItemReminder' && refused ? new ApiError(0, 'NETWORK', 'Down.') : null,
    });
    const asked: string[] = [];
    const visited = await visit(server, {
      over: {
        removeItemReminder: async (workspaceId, itemId, reminderId) => {
          asked.push(reminderId);
          if (!refused) await answer.promise;
          await server.api.removeItemReminder(workspaceId, itemId, reminderId);
        },
      },
    });
    const dialog = await openList(visited);
    await press(dialog, /^Remove: Kişisel not/);
    // By its own row, however long the list is.
    expect(within(dialog).getByRole('alert').closest('li')?.textContent).toContain('Kişisel not');
    refused = false;
    asked.length = 0;
    const other = within(dialog).getByRole('button', { name: /^Remove: Tadilat/ });
    fireEvent.click(other);
    fireEvent.click(other);
    fireEvent.click(within(dialog).getByRole('button', { name: /^Remove: Tabela/ }));
    await settle();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    answer.resolve(undefined);
    await settle();
    expect(asked).toEqual([id(954)]);
    await visited.leave();
  });

  test.each([
    ['refused', new ApiError(0, 'NETWORK', 'Down.')],
    ['done', null],
  ])(
    'a removal %s with the other list on screen is said there, the focus left where it is',
    async (_, failure) => {
      const answer = Promise.withResolvers<undefined>();
      const server = itemRemindersServer(OPEN, {
        finished: FINISHED,
        refuse: (call) => (call === 'removeItemReminder' ? failure : null),
      });
      const visited = await visit(server, {
        over: {
          removeItemReminder: async (...asked) => {
            await answer.promise;
            await server.api.removeItemReminder(...asked);
          },
        },
      });
      const dialog = await openList(visited);
      await press(dialog, /^Remove: Kişisel not/);
      await press(dialog, 'Finished items');
      answer.resolve(undefined);
      await settle();
      expectFocusOn(within(dialog).getByRole('button', { name: 'Finished items' }));
      if (failure === null)
        expect(visited.view.getAllByText('Reminder removed').length).toBeGreaterThan(0);
      else
        expect(within(dialog).getByRole('alert').textContent).toContain(
          'Kişisel not: The reminder was not removed.',
        );
      await press(dialog, 'Open items');
      expect(rowsOf(dialog)).toHaveLength(failure === null ? 3 : 4);
      if (failure !== null)
        expect(within(dialog).getByRole('alert').closest('li')?.textContent).toContain(
          'Kişisel not',
        );
      await visited.leave();
    },
  );

  test('a removal refused after the window was closed is said on the page', async () => {
    const answer = Promise.withResolvers<undefined>();
    const visited = await visit(itemRemindersServer(OPEN), {
      over: {
        removeItemReminder: async () => {
          await answer.promise;
          throw new ApiError(0, 'NETWORK', 'Down.');
        },
      },
    });
    const dialog = await openList(visited);
    await press(dialog, /^Remove: Kişisel not/);
    await person().keyboard('{Escape}');
    await settle();
    answer.resolve(undefined);
    await settle();
    expect(visited.view.getByText(/^The reminder was not removed/)).toBeDefined();
    await visited.leave();
  });

  test('opened again it is read anew: an answer of before is never drawn, though the reading fails', async () => {
    let down = false;
    const server = itemRemindersServer([], {
      refuse: (call) =>
        call === 'myItemReminders' && down ? new ApiError(0, 'NETWORK', 'Down.') : null,
    });
    const visited = await visit(server);
    expect((await openList(visited)).textContent).toContain('No reminders');
    await person().keyboard('{Escape}');
    await settle();
    server.elsewhere(OPEN);
    down = true;
    const dialog = await openList(visited);
    expect(dialog.textContent).not.toContain('No reminders');
    expect(within(dialog).getByText('Your reminders could not be loaded')).toBeDefined();
    down = false;
    await press(dialog, 'Retry');
    expect(rowsOf(dialog)).toHaveLength(4);
    await visited.leave();
  });

  test('a reading that fails under an open list says it may be old, with Retry; under an empty one, that it is not known', async () => {
    let down = false;
    const refuse = (call: string): Error | null =>
      call === 'myItemReminders' && down ? new ApiError(0, 'NETWORK', 'Down.') : null;
    const server = itemRemindersServer(OPEN, { refuse });
    const visited = await visit(server);
    const dialog = await openList(visited);
    down = true;
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(rowsOf(dialog)).toHaveLength(4);
    expect(within(dialog).getByRole('alert').textContent).toContain('may be old');
    await expectNoAxeViolations(dialog);
    down = false;
    server.elsewhere([]);
    await press(dialog, 'Retry');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(dialog.textContent).toContain('No reminders');
    down = true;
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(dialog.textContent).not.toContain('No reminders');
    expect(within(dialog).getByText('Your reminders could not be loaded')).toBeDefined();
    await visited.leave();
  });

  test('as many as are listed at most: it says there may be more, and how they are seen', async () => {
    const many = Array.from({ length: 200 }, (_, n) =>
      listed(10 + n, { title: `İş ${String(n)}` }, { id: id(1000 + n) }),
    );
    const words = 'The first 200 are listed.';
    const full = await visit(itemRemindersServer(many));
    expect((await openList(full)).textContent).toContain(words);
    await full.leave();
    const one = await visit(itemRemindersServer(many.slice(1)));
    expect((await openList(one)).textContent).not.toContain(words);
    await one.leave();
  });

  test('a list that is not read is said with Retry; none says how one is set', async () => {
    const server = itemRemindersServer([], {
      refuse: (call, times) =>
        call === 'myItemReminders' && times === 1 ? new ApiError(500, 'INTERNAL', 'Down.') : null,
    });
    const visited = await visit(server);
    const dialog = await openList(visited);
    expect(within(dialog).getByText('Your reminders could not be loaded')).toBeDefined();
    await press(dialog, 'Retry');
    expect(within(dialog).getByText('No reminders')).toBeDefined();
    expect(dialog.textContent).toContain('Remind me…');
    await press(dialog, 'Finished items');
    expect(within(dialog).getByText('None on finished items')).toBeDefined();
    await expectNoAxeViolations(dialog);
    await visited.leave();
  });

  test('it is read again as the page gets the focus back: another device took one away', async () => {
    const server = itemRemindersServer(OPEN);
    const visited = await visit(server);
    const dialog = await openList(visited);
    server.elsewhere(OPEN.slice(1));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(rowsOf(dialog)).toHaveLength(3);
    await visited.leave();
  });

  test('its own words turn with the day, and the workspace’s time is said where it is another', async () => {
    const visited = await visit(itemRemindersServer(OPEN), { zone: 'Pacific/Auckland' });
    const dialog = await openList(visited);
    expect(dialog.textContent).toContain(
      'come at 22:00 in the workspace’s time zone (Pacific/Auckland)',
    );
    setSystemTime(new Date('2027-01-01T08:00:00.000Z'));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(rowsOf(dialog)[0]).toContain('Today at 09:00');
    await visited.leave();
  });

  test('a guest with no open work has the list too, in Turkish by its one name', async () => {
    const visited = await visit(itemRemindersServer(OPEN.slice(0, 1)), {
      items: [],
      guest: true,
      locale: 'tr',
    });
    const dialog = await openList(visited, 'Hatırlatmalar', 'Hatırlatmalarınız');
    expect(rowsOf(dialog)).toEqual([
      `${TITLE} | 1 Oca Cum 09:00 (Son tarihten 2 gün önce) | ${ROW.name}`,
    ]);
    await visited.leave();
  });
});

describe('on a phone', () => {
  test('the button stands beside the search; with no list to search, in the head', async () => {
    await onPhone(async () => {
      const visited = await visit(itemRemindersServer(OPEN));
      const search = visited.view.getByRole('searchbox');
      const button = visited.view.getByRole('button', { name: 'Reminders' });
      expect(search.closest('div')?.contains(button)).toBe(true);
      expect(rowsOf(await openList(visited))).toHaveLength(4);
      await visited.leave();

      const none = await visit(itemRemindersServer(), { items: [] });
      expect(none.view.queryByRole('searchbox')).toBeNull();
      expect(rowsOf(await openList(none))).toEqual([]);
      await none.leave();
    });
  });

  test('a row’s sheet offers Remind me, which opens the item’s own window', async () => {
    await onPhone(async () => {
      const visited = await visit(itemRemindersServer());
      fireEvent.keyDown(rowOf(visited), { key: 'F10', shiftKey: true });
      await settle();
      const sheet = await visited.view.findByRole('dialog', { name: 'IZM-4' });
      await press(sheet, 'Remind me…');
      const dialog = await visited.view.findByRole('dialog', { name: 'Remind me' });
      expect(dialog.textContent).toContain(TITLE);
      await visited.leave();
    });
  });
});

test('Remind me in a row’s menu sets one on its item, and the list has it', async () => {
  const server = itemRemindersServer([], { dueOn: WORK.dueOn });
  const visited = await visit(server);
  fireEvent.contextMenu(rowOf(visited));
  await person().click(await visited.view.findByRole('menuitem', { name: 'Remind me…' }));
  const dialog = await visited.view.findByRole('dialog', { name: 'Remind me' });
  await settle();
  await person().click(within(dialog).getByRole('radio', { name: /^2 days before/ }));
  await press(dialog, 'Set reminder');
  await settleHold();
  expect(server.now()).toMatchObject([{ itemId: REMINDED, daysBefore: 2 }]);
  expect(rowsOf(await openList(visited))).toEqual([
    `${TITLE} | Wed, Jan 6 at 09:00 (2 days before the due date) | ${ROW.name}`,
  ]);
  await visited.leave();
});

test('the window follows the item: its due date gone, no day before it is offered; the item gone, it closes', async () => {
  let work: readonly WorkItem[] = [WORK];
  const visited = await visit(itemRemindersServer([], { dueOn: WORK.dueOn }), {
    over: {
      myWork: (_workspace, { limit, state }) => {
        const data = limit === 1 || state !== 'open' ? [] : [...work];
        const placements = Object.fromEntries(data.map((each) => [each.id, null]));
        return Promise.resolve({ data, nextCursor: null, placements, blocked: {} });
      },
    },
  });
  fireEvent.contextMenu(rowOf(visited));
  await person().click(await visited.view.findByRole('menuitem', { name: 'Remind me…' }));
  const dialog = await visited.view.findByRole('dialog', { name: 'Remind me' });
  await settle();
  expect(within(dialog).getByRole('radio', { name: /^On the due date/ })).toBeDefined();
  work = [{ ...WORK, dueOn: null, updatedAt: '2026-12-30T10:01:00.000Z' }];
  window.dispatchEvent(new Event('focus'));
  await settle();
  expect(within(dialog).queryByRole('radio', { name: /^On the due date/ })).toBeNull();
  work = [];
  window.dispatchEvent(new Event('focus'));
  await settle();
  expect(visited.view.queryByRole('dialog')).toBeNull();
  await visited.leave();
});

test('what opens the window from a row is one function at every drawing, so no row is drawn again for it', () => {
  const { result, rerender } = renderHook(({ items }) => useMyReminders({ items }), {
    initialProps: { items: [WORK] },
  });
  const { remind } = result.current;
  rerender({ items: [{ ...WORK, title: 'Başka' }] });
  expect(result.current.remind).toBe(remind);
});
