/**
 * The Updates section of the inbox (D-286) as a person meets it: a list of its own beside the conversations', offered only where
 * a running module writes notices, with the rail's dot, reading that paints at once, a kind the page does not know said plainly,
 * and the states every list has.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { InboxEntry, InboxPage, MarkInboxReadRequest, MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { ALICE, IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { settle } from '../../testing/channel-harness';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';

installDom();

const id = (n: number): string =>
  `00000000-0000-4000-8000-${(0xe00 + n).toString(16).padStart(12, '0')}`;

const entry = (n: number, over: Partial<InboxEntry> = {}): InboxEntry => ({
  id: id(n),
  module: 'projects',
  kind: 'work_item_assigned',
  actorId: ALICE.id,
  subject: { type: 'work_item', id: id(100 + n) },
  params: { title: 'Renew the domain' },
  readAt: null,
  createdAt: '2026-09-09T08:00:00.000Z',
  ...over,
});

const page = (data: readonly InboxEntry[], unreadCount?: number): InboxPage => ({
  data: [...data],
  nextCursor: null,
  unreadCount: unreadCount ?? data.filter((one) => one.readAt === null).length,
});

/** A server that runs projects beside chat, or chat alone. */
const session = (modules: MeResponse['modules'] = ['chat', 'projects']): MeResponse => ({
  ...aSession(),
  modules,
});

/** A member of a workspace with chat alone: the one report notices are not written to (D-479). */
const chatMember = (): MeResponse => {
  const { memberships, ...rest } = session(['chat']);
  return { ...rest, memberships: memberships.map((m) => ({ ...m, role: 'member' })) };
};

const visit = async (
  api: Partial<Api>,
  path = `/w/acme/c/${IDS.api}`,
  modules?: MeResponse['modules'],
  locale: 'en' | 'tr' = 'en',
): ReturnType<typeof renderApp> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    { path, locale, api: aSignedInApi({ me: () => Promise.resolve(session(modules)), ...api }) },
  );
  await settle();
  return view;
};

type View = Awaited<ReturnType<typeof visit>>;

/** The rail's Inbox: the link to the inbox's page (D-208, amended). */
const inboxButton = (view: View): HTMLElement =>
  within(view.getByRole('navigation', { name: 'Places' })).getByRole('link', { name: /Inbox/ });

/** The inbox's page, from the rail, on its Updates category. */
const openUpdates = async (view: View): Promise<HTMLElement> => {
  await person().click(inboxButton(view));
  await settle();
  const page = view.getByRole('main');
  await person().click(
    within(within(page).getByRole('tablist', { name: 'Category' })).getByRole('tab', {
      name: 'Updates',
    }),
  );
  await settle();
  return page;
};

describe('the Updates section', () => {
  test('is offered where a running module writes notices, and asked for nothing where none does', async () => {
    let asked = 0;
    const inbox = (): Promise<InboxPage> => {
      asked += 1;
      return Promise.resolve(page([]));
    };
    const alone = await visit({ inbox, me: () => Promise.resolve(chatMember()) });
    await person().click(inboxButton(alone));
    await settle();
    const categories = within(await alone.findByRole('tablist', { name: 'Category' }));
    // A count, not the element: a failed assertion on a node would print the whole page.
    expect(categories.queryAllByRole('tab', { name: 'Updates' }).length).toBe(0);
    expect(asked).toBe(0);
    alone.unmount();

    const both = await visit({ inbox });
    await person().click(inboxButton(both));
    await settle();
    expect(
      within(both.getByRole('tablist', { name: 'Category' })).getByRole('tab', {
        name: 'Updates',
      }),
    ).toBeDefined();
    both.unmount();
  });

  test('counts on the rail’s Inbox an update that waits, and not in Deep Work, which holds the badges back', async () => {
    const waiting = await visit({ inbox: () => Promise.resolve(page([entry(1)])) });
    expect(inboxButton(waiting).textContent.trim()).toBe('Inbox1');
    waiting.unmount();

    const none = await visit({ inbox: () => Promise.resolve(page([])) });
    expect(inboxButton(none).textContent.trim()).toBe('Inbox');
    none.unmount();

    const quiet = {
      ...session(),
      memberships: session().memberships.map((m) => ({
        ...m,
        deepWorkUntil: '2026-09-09T13:00:00.000Z',
      })),
    };
    const held = await visit({
      me: () => Promise.resolve(quiet),
      inbox: () => Promise.resolve(page([entry(1)])),
    });
    expect(inboxButton(held).textContent.trim()).toBe('Inbox');
    held.unmount();
  });

  test('says an assignment in the person’s words, naming the item, and opening it reads it, opens that item and takes the count away', async () => {
    const reads: MarkInboxReadRequest[] = [];
    let read = false;
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page(read ? [entry(1, { readAt: '2026-09-09T08:01:00.000Z' })] : [entry(1)]),
        ),
      readInbox: (_workspace, input) => {
        reads.push(input);
        read = true;
        return Promise.resolve();
      },
    });
    expect(inboxButton(view).textContent.trim()).toBe('Inbox1');
    const panel = await openUpdates(view);
    const row = await within(panel).findByRole('button', {
      name: /Alice assigned you “Renew the domain”/,
    });
    await expectNoAxeViolations(panel);

    await person().click(row);
    await settle();
    expect(reads).toEqual([{ ids: [id(1)] }]);
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${id(101)}`);
    // The inbox is chat's place on the rail (D-438): back in chat, its count is gone.
    act(() => {
      view.world.history.back();
    });
    await settle();
    expect(inboxButton(view).textContent.trim()).toBe('Inbox');
    view.unmount();
  });

  test('on a phone the sentence wraps to two lines, so the item it names is still read, and the time stays on its first line', async () => {
    const view = await visit({ inbox: () => Promise.resolve(page([entry(1)])) });
    const panel = await openUpdates(view);
    const row = await within(panel).findByRole('button', { name: /Renew the domain/ });
    const sentence = row.querySelector('span.min-w-0.flex-1 span.min-w-0');
    expect(sentence).not.toBeNull();
    // At a desk it is one line with an ellipsis; at a phone it wraps and clamps at two lines.
    expect(sentence?.className).toContain('truncate');
    expect(sentence?.className).toContain('max-phone:line-clamp-2');
    expect(sentence?.className).toContain('max-phone:whitespace-normal');
    // The line it sits on may wrap; the time may not.
    expect(row.querySelector('time')?.className).toContain('whitespace-nowrap');
    view.unmount();
  });

  test('a notice that carries no title is still said, by who did it, and still opens its item', async () => {
    const view = await visit({
      inbox: () => Promise.resolve(page([entry(1, { params: {} })])),
      readInbox: () => Promise.resolve(),
    });
    const panel = await openUpdates(view);
    const row = await within(panel).findByRole('button', { name: /Alice assigned an item to you/ });
    await person().click(row);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${id(101)}`);
    view.unmount();
  });

  test('Mark all read reads every update of the workspace, and is drawn only while one waits', async () => {
    const reads: MarkInboxReadRequest[] = [];
    const view = await visit({
      inbox: () => Promise.resolve(page([entry(1), entry(2)])),
      readInbox: (_workspace, input) => {
        reads.push(input);
        return Promise.resolve();
      },
    });
    const panel = await openUpdates(view);
    await person().click(await within(panel).findByRole('button', { name: 'Mark all read' }));
    await settle();
    expect(reads).toEqual([{ all: true }]);
    view.unmount();

    const quiet = await visit({
      inbox: () => Promise.resolve(page([entry(1, { readAt: '2026-09-09T08:01:00.000Z' })])),
    });
    const calm = await openUpdates(quiet);
    expect(within(calm).queryAllByRole('button', { name: 'Mark all read' }).length).toBe(0);
    quiet.unmount();
  });

  test('a kind this page does not know is said plainly by its module, opens nothing, and is still read', async () => {
    const reads: MarkInboxReadRequest[] = [];
    const view = await visit({
      inbox: () => Promise.resolve(page([entry(7, { module: 'wiki', kind: 'page_edited' })])),
      readInbox: (_workspace, input) => {
        reads.push(input);
        return Promise.resolve();
      },
    });
    const panel = await openUpdates(view);
    const row = await within(panel).findByRole('button', { name: /wiki has an update for you/ });
    await person().click(row);
    await settle();
    expect(reads).toEqual([{ ids: [id(7)] }]);
    // Nothing to open: the person stays where they were, on the inbox's Updates.
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/inbox?category=updates');
    view.unmount();
  });

  test('a person whose account is gone is still a sentence, and the list is the page’s too, a page at a time', async () => {
    let before: string | undefined;
    const view = await visit(
      {
        inbox: (_workspace, at = {}) => {
          before = at.before;
          return Promise.resolve(
            at.before === undefined
              ? { ...page([entry(1, { actorId: null })]), nextCursor: id(1) }
              : page([entry(2)]),
          );
        },
      },
      '/w/acme/inbox?category=updates',
    );
    const onPage = await view.findByRole('button', { name: /assigned you “/ });
    expect(onPage.textContent).toContain('Deleted user');
    await person().click(view.getByRole('button', { name: 'Load more' }));
    await settle();
    expect(before).toBe(id(1));
    expect(view.getAllByRole('button', { name: /assigned you “/ })).toHaveLength(2);
    view.unmount();
  });

  test('is loading, failed and empty in words of its own, and a failed one tries again', async () => {
    let calls = 0;
    const view = await visit({
      inbox: (_workspace, at = {}) => {
        // The rail's dot asks for a page of one; the list is the one asking without `unreadOnly`.
        if (at.unreadOnly === true) return Promise.resolve(page([]));
        calls += 1;
        return calls === 1 ? Promise.reject(new Error('down')) : Promise.resolve(page([]));
      },
    });
    const panel = await openUpdates(view);
    expect(await within(panel).findByText('Couldn’t load your inbox')).toBeDefined();
    await person().click(await within(panel).findByRole('button', { name: 'Retry' }));
    await settle();
    expect(await within(panel).findByText('No updates')).toBeDefined();
    view.unmount();
  });

  test('a read the server refuses is said, and the list is read again from the server', async () => {
    let asked = 0;
    const view = await visit({
      inbox: () => {
        asked += 1;
        return Promise.resolve(page([entry(1)]));
      },
      readInbox: () => Promise.reject(new Error('refused')),
    });
    const panel = await openUpdates(view);
    const before = asked;
    await person().click(await within(panel).findByRole('button', { name: /Alice assigned you/ }));
    await settle();
    expect(view.getByText(/Not marked read\./)).toBeDefined();
    // The item opened in Projects, where the inbox is not drawn (D-438); back in chat the list is read again from the server.
    act(() => {
      view.world.history.back();
    });
    await settle();
    expect(asked).toBeGreaterThan(before);
    view.unmount();
  });
});

describe('Updates in the core (design §8.1)', () => {
  const projectsOnly = (api: Partial<Api>): Partial<Api> => ({
    projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 1, myOpenCount: 1 }),
    workItems: () => Promise.resolve({ data: [], nextCursor: null }),
    readInbox: () => Promise.resolve(),
    ...api,
  });
  const updatesPlace = (view: View): HTMLElement | null =>
    within(view.getByRole('navigation', { name: 'Places' })).queryByRole('link', {
      name: /^Updates/,
    });

  test('without chat, the rail’s Updates opens them beside projects’ sidebar, in the person’s words, and opens the item’s place', async () => {
    const view = await visit(
      projectsOnly({ inbox: () => Promise.resolve(page([entry(1)])) }),
      '/w/acme/projects',
      ['projects'],
    );
    const place = updatesPlace(view);
    expect(place?.textContent).toContain('unread');
    if (place === null) throw new Error('no Updates on the rail');
    await person().click(place);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/updates');
    expect(await view.findByRole('heading', { level: 1, name: 'Updates' })).toBeDefined();
    await settle();
    const main = view.getByRole('main');
    expect(view.getByRole('navigation', { name: 'Projects' })).toBeDefined();
    const row = within(main).getByRole('button', { name: /assigned you “Renew the domain”/ });
    await expectNoAxeViolations(main);
    await person().click(row);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${id(101)}`);
  });

  test('in Turkish, the place and the sentence are the person’s language', async () => {
    const view = await renderApp(
      <>
        <Outlet />
        <Toaster dismissLabel="Kapat" />
      </>,
      {
        path: '/w/acme/updates',
        locale: 'tr',
        api: aSignedInApi({
          me: () => Promise.resolve(session(['projects'])),
          ...projectsOnly({ inbox: () => Promise.resolve(page([entry(1)])) }),
        }),
      },
    );
    expect(await view.findByRole('heading', { level: 1, name: 'Güncellemeler' })).toBeDefined();
    await settle();
    expect(
      view.getByRole('button', { name: /size bir iş atadı: “Renew the domain”/ }),
    ).toBeDefined();
  });

  test('with chat, the rail has no second place for them, and the address is the same view', async () => {
    const view = await visit(
      projectsOnly({ inbox: () => Promise.resolve(page([entry(1)])) }),
      '/w/acme/updates',
    );
    expect(updatesPlace(view)).toBeNull();
    expect(await view.findByRole('heading', { level: 1, name: 'Updates' })).toBeDefined();
    await settle();
    expect(
      within(view.getByRole('main')).getByRole('button', { name: /assigned you “Renew/ }),
    ).toBeDefined();
  });

  test('where no running module writes them, there is no place and the address is not found', async () => {
    const view = await visit({ me: () => Promise.resolve(chatMember()) }, '/w/acme/updates');
    expect(updatesPlace(view)).toBeNull();
    expect(await view.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
  });
});

describe('the inbox’s Mentions (G0 M5)', () => {
  test('lists a project comment’s mention beside the conversations’, asked of the server by its kind, and opens the item', async () => {
    const asked: (string | undefined)[] = [];
    const view = await visit(
      {
        notifications: () => Promise.resolve({ data: [], nextCursor: null }),
        inbox: (_workspace, at = {}) => {
          asked.push(at.kinds);
          return Promise.resolve(
            page(at.kinds === undefined ? [] : [entry(1, { kind: 'work_item_mentioned' })]),
          );
        },
        readInbox: () => Promise.resolve(),
      },
      '/w/acme/inbox?category=mentions',
    );
    expect(asked).toContain('work_item_mentioned');
    const main = view.getByRole('main');
    const row = within(main).getByRole('button', {
      name: /Alice mentioned you on “Renew the domain”/,
    });
    expect(within(main).queryByText('No mentions')).toBeNull();
    await person().click(row);
    await settle();
    expect(view.world.history.stack.at(-1)).toContain(`item=${id(101)}`);
  });

  test('says No mentions when neither the conversations nor the modules hold one', async () => {
    const view = await visit(
      {
        notifications: () => Promise.resolve({ data: [], nextCursor: null }),
        inbox: () => Promise.resolve(page([])),
      },
      '/w/acme/inbox?category=mentions',
    );
    expect(within(view.getByRole('main')).getByText('No mentions')).toBeDefined();
  });
});

describe('a notice about many items', () => {
  test('says how many more there are, one and many, and one without a count reads as before', async () => {
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page([
            entry(1, { params: { title: 'Kira', others: 39 } }),
            entry(2, { params: { title: 'Afiş', others: 1 } }),
            entry(3, { params: { title: 'Davetiye' } }),
          ]),
        ),
    });
    const main = await openUpdates(view);
    // The count is words of its own, so a clipped sentence never takes it along; both are one name, a pause between.
    for (const [title, more] of [
      ['Kira', 'and 39 more items'],
      ['Afiş', 'and 1 more item'],
    ] as const) {
      const row = within(main).getByRole('button', {
        name: new RegExp(`assigned you “${title}”\\s*, ${more}`),
      });
      expect(within(row).getByText(more)).toBeDefined();
    }
    expect(within(main).getByText('Alice assigned you “Davetiye”')).toBeDefined();
  });
});

describe('a notice that says one of two things', () => {
  test('a finish and a reopen are each said as what happened; an older server’s, without the state, as either', async () => {
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page([
            entry(1, {
              kind: 'work_item_status_changed',
              params: { title: 'Davetiye', state: 'done' },
            }),
            entry(2, {
              kind: 'work_item_status_changed',
              params: { title: 'Kira', state: 'open' },
            }),
            entry(3, { kind: 'work_item_status_changed', params: { title: 'Afiş' } }),
          ]),
        ),
    });
    const main = await openUpdates(view);
    expect(within(main).getByText('Alice finished “Davetiye”')).toBeDefined();
    expect(within(main).getByText('Alice reopened “Kira”')).toBeDefined();
    expect(within(main).getByText('Alice finished or reopened “Afiş”')).toBeDefined();
  });

  test('a decision on an idea is said as the decision made; an older server’s, without it, as before', async () => {
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page([
            entry(1, { kind: 'idea_decided', params: { title: 'Şablon', decision: 'do' } }),
            entry(2, { kind: 'idea_decided', params: { title: 'Takvim', decision: 'later' } }),
            entry(3, { kind: 'idea_decided', params: { title: 'Emoji', decision: 'no' } }),
            entry(4, { kind: 'idea_decided', params: { decision: 'no' } }),
            entry(5, { kind: 'idea_decided', params: { title: 'Arama' } }),
          ]),
        ),
    });
    const main = await openUpdates(view);
    expect(within(main).getByText('Alice chose Do for “Şablon”')).toBeDefined();
    expect(within(main).getByText('Alice chose Later for “Takvim”')).toBeDefined();
    expect(within(main).getByText('Alice chose No for “Emoji”')).toBeDefined();
    expect(within(main).getByText('Alice chose No for an idea you follow')).toBeDefined();
    expect(within(main).getByText('Alice decided on “Arama”')).toBeDefined();
  });

  test('an idea back from a Later its author gave is a reminder naming nobody, with no face; any other return as before', async () => {
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page([
            entry(1, { kind: 'idea_returned', params: { title: 'Karanlık mod', reminder: 'own' } }),
            entry(2, { kind: 'idea_returned', params: { title: 'Çevrimdışı' } }),
            entry(3, { kind: 'idea_returned', params: { reminder: 'own' } }),
          ]),
        ),
    });
    const main = await openUpdates(view);
    expect(within(main).getByText('An idea you put on Later is back for a decision')).toBeDefined();
    const own = within(main).getByRole('button', {
      name: /“Karanlık mod”, which you put on Later, is back for a decision/,
    });
    expect(own.textContent).not.toContain('Alice');
    expect(own.querySelector('[data-avatar]')).toBeNull();
    const other = within(main).getByRole('button', {
      name: /Alice brought “Çevrimdışı” back for a decision/,
    });
    expect(other.querySelector('[data-avatar]')).not.toBeNull();
  });

  test('an item that repeats is the person’s and nobody’s doing; one refused says why, or that it is tried again', async () => {
    const view = await visit({
      inbox: () =>
        Promise.resolve(
          page([
            entry(1, {
              kind: 'work_item_repeated',
              actorId: null,
              params: { title: 'Haftalık rapor', others: 2 },
            }),
            entry(2, {
              kind: 'item_repeat_refused',
              actorId: null,
              params: { title: 'Yedek', reason: 'PROJECT_ITEMS_LIMIT' },
            }),
            entry(3, {
              kind: 'item_repeat_refused',
              actorId: null,
              params: { reason: 'A_LATER_ONE' },
            }),
          ]),
        ),
    });
    const main = await openUpdates(view);
    const made = within(main).getByRole('button', {
      name: /“Haftalık rapor” was made again, and it is yours ?, and 2 more items/,
    });
    expect(made.querySelector('[data-avatar]')).toBeNull();
    expect(
      within(main).getByText(
        '“Yedek” could not be made: its project is full. It is made once there is room',
      ),
    ).toBeDefined();
    expect(
      within(main).getByText(
        'An item that repeats could not be made on its day. It is tried again by itself',
      ),
    ).toBeDefined();
    expect(main.textContent).not.toContain('Erased');
  });

  const REMINDED = [
    {
      locale: 'en',
      heading: 'Updates',
      lines: [
        'Reminder: “Sunum”',
        'due Jan 8, 2027',
        'Reminder: “Fatura”',
        'Reminder: “Bozuk”',
        'You asked to be reminded of an item',
      ],
    },
    {
      locale: 'tr',
      heading: 'Güncellemeler',
      lines: [
        'Hatırlatma: “Sunum”',
        'son tarih 8 Oca 2027',
        'Hatırlatma: “Fatura”',
        'Hatırlatma: “Bozuk”',
        'Bir iş için hatırlatma istemiştiniz',
      ],
    },
  ] as const;
  for (const said of REMINDED)
    test(`a reminder on an item is nobody’s doing, and says when the item is due where it is (${said.locale})`, async () => {
      const params = [
        { title: 'Sunum', dueOn: '2027-01-08' },
        { title: 'Fatura' },
        { title: 'Bozuk', dueOn: 'yarın' },
        {},
      ];
      const view = await visit(
        {
          inbox: () =>
            Promise.resolve(
              page(
                params.map((each, at) =>
                  entry(at + 1, { kind: 'work_item_reminder', actorId: null, params: each }),
                ),
              ),
            ),
        },
        '/w/acme/updates',
        ['projects'],
        said.locale,
      );
      expect(await view.findByRole('heading', { level: 1, name: said.heading })).toBeDefined();
      const main = view.getByRole('main');
      for (const line of said.lines) expect(within(main).getByText(line)).toBeDefined();
      expect(main.querySelector('[data-avatar]')).toBeNull();
      // The clock of every reminder, not the bell of an update.
      expect(main.querySelectorAll('.lucide-alarm-clock')).toHaveLength(params.length);
    });

  // The reason is the named one's; the others may have been refused for another, so theirs is not said.
  const REFUSED = [
    {
      locale: 'en',
      heading: 'Updates',
      full: '“Üç” could not be made: its project is full. It is made once there is room',
      other: 'An item that repeats could not be made on its day. It is tried again by itself',
      one: 'and 1 more item could not be made',
      two: 'and 2 more items could not be made',
      count: /more items?/,
    },
    {
      locale: 'tr',
      heading: 'Güncellemeler',
      full: '“Üç” açılamadı: projesi dolu. Yer açılınca açılacak',
      other: 'Tekrarlanan bir iş gününde açılamadı. Kendiliğinden yeniden denenecek',
      one: 'ayrıca 1 iş daha açılamadı',
      two: 'ayrıca 2 iş daha açılamadı',
      count: /iş daha/,
    },
  ] as const;
  for (const said of REFUSED)
    test(`repeats that could not be made say how many more there are, and the reason of the named one alone (${said.locale})`, async () => {
      const titled = { title: 'Üç', reason: 'PROJECT_ITEMS_LIMIT' };
      const refused = [
        titled,
        { ...titled, others: 0 },
        { ...titled, others: 1 },
        { ...titled, others: 2 },
        { ...titled, others: 'iki' },
        // Folded from two reasons, the server keeps neither.
        { others: 2 },
      ];
      const view = await visit(
        {
          inbox: () =>
            Promise.resolve(
              page(
                refused.map((params, at) =>
                  entry(at + 1, { kind: 'item_repeat_refused', actorId: null, params }),
                ),
              ),
            ),
        },
        '/w/acme/updates',
        ['projects'],
        said.locale,
      );
      expect(await view.findByRole('heading', { level: 1, name: said.heading })).toBeDefined();
      const rows = within(view.getByRole('main'))
        .getAllByRole('listitem')
        .map((row) => ({
          sentence: [said.full, said.other].find((words) => row.textContent.includes(words)),
          count: [said.one, said.two].find((words) => row.textContent.includes(words)),
          counted: said.count.test(row.textContent),
        }));
      expect(rows).toEqual([
        { sentence: said.full, count: undefined, counted: false },
        { sentence: said.full, count: undefined, counted: false },
        { sentence: said.full, count: said.one, counted: true },
        { sentence: said.full, count: said.two, counted: true },
        { sentence: said.full, count: undefined, counted: false },
        { sentence: said.other, count: said.two, counted: true },
      ]);
    });

  test('in Turkish, the reminder of one’s own Later names nobody either, and a decision is said by its name', async () => {
    const view = await renderApp(
      <>
        <Outlet />
        <Toaster dismissLabel="Kapat" />
      </>,
      {
        path: '/w/acme/updates',
        locale: 'tr',
        api: aSignedInApi({
          me: () => Promise.resolve(session(['projects'])),
          projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 1, myOpenCount: 1 }),
          workItems: () => Promise.resolve({ data: [], nextCursor: null }),
          readInbox: () => Promise.resolve(),
          inbox: () =>
            Promise.resolve(
              page([
                entry(1, {
                  kind: 'idea_returned',
                  params: { title: 'Karanlık mod', reminder: 'own' },
                }),
                entry(2, {
                  kind: 'idea_decided',
                  params: { title: 'Takvim', decision: 'later' },
                }),
                entry(3, { kind: 'idea_decided', params: { decision: 'do' } }),
              ]),
            ),
        }),
      },
    );
    expect(await view.findByRole('heading', { level: 1, name: 'Güncellemeler' })).toBeDefined();
    await settle();
    const own = view.getByRole('button', {
      name: /Sonra’ya aldığınız “Karanlık mod” yeniden karara açıldı/,
    });
    expect(own.textContent).not.toContain('Alice');
    expect(own.querySelector('[data-avatar]')).toBeNull();
    expect(view.getByText('Alice, “Takvim” fikri için Sonra kararı verdi')).toBeDefined();
    expect(view.getByText('Alice, takip ettiğiniz bir fikir için Yap kararı verdi')).toBeDefined();
  });
});
