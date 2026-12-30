/**
 * The people's page makes, lists and withdraws the links by which a person chooses a password (D-503): whom one is offered for,
 * what is said of each refusal, and that the link itself is shown once, copied by a press that says so, and kept nowhere.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
  type BoundFunctions,
  type queries,
} from '@testing-library/react';
import type { AuthMethods, MySignIn, ServerPasswordLink, ServerUser } from '@purlay/types';
import type { Api } from '../../data/api';
import {
  ADMIN_USER,
  adminJson,
  chooseAct,
  renderAdministration,
  type AdministrationCall,
} from '../../testing/administration';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { anApi } from '../../testing/fake-api';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { Announcer } from '../../ui/announcer';
import { MAIN_ID } from '../../ui/main';

installDom();

const TOKEN = '5e'.repeat(32);
const URL_MADE = `https://purlay.test/sign-in/password#${TOKEN}`;
const ENDS = '2026-12-31T14:20:00.000Z';
const COPY = { delivery: 'copy', url: URL_MADE, expiresAt: ENDS } as const;
const MAILED = { delivery: 'mailed', expiresAt: ENDS } as const;
const ELIF: ServerUser = {
  ...ADMIN_USER,
  id: '00000000-0000-4000-8000-0000000000b1',
  username: 'elif',
  displayName: 'Elif Şahin',
  email: 'elif@example.test',
};
const LINK: ServerPasswordLink = {
  id: '00000000-0000-4000-8000-0000000000c1',
  email: 'selin@example.test',
  name: 'Selin Aydın',
  userId: null,
  madeBy: { id: ADMIN_USER.id, displayName: 'Ada Lovelace' },
  expiresAt: ENDS,
};

type View = Awaited<ReturnType<typeof renderAdministration>>;
type Scope = BoundFunctions<typeof queries>;

const refusedWith = (code: string, details?: unknown, status = 409): Response =>
  adminJson(
    { error: { code, message: 'No.', ...(details === undefined ? {} : { details }) } },
    status,
  );

const open = async ({
  answer = (): undefined => undefined,
  users = [ELIF],
  links = [],
  mail,
  signIn,
}: {
  readonly answer?: (call: AdministrationCall) => Response | Promise<Response> | undefined;
  readonly users?: readonly ServerUser[];
  readonly links?: readonly ServerPasswordLink[];
  readonly mail?: boolean;
  readonly signIn?: Partial<MySignIn>;
} = {}): Promise<View> => {
  const api: Partial<Api> = {
    authMethods: async (): Promise<AuthMethods> => ({
      ...(await anApi().authMethods()),
      password: true,
      ...(mail === undefined ? {} : { passwordReset: mail }),
    }),
    ...(signIn === undefined
      ? {}
      : {
          mySignIn: async (): Promise<MySignIn> => ({ ...(await anApi().mySignIn()), ...signIn }),
        }),
  };
  const view = await renderAdministration(
    'users',
    (call) =>
      answer(call) ??
      (call.path.startsWith('/api/server/users?')
        ? adminJson({ data: users, nextCursor: null })
        : call.path.startsWith('/api/server/password-links?')
          ? adminJson({ data: links, nextCursor: null })
          : undefined),
    { api },
  );
  render(<Announcer />);
  await view.findByRole('button', { name: 'Add a person' });
  if (users.length > 0) await view.findAllByRole('heading', { name: users[0]?.displayName ?? '' });
  return view;
};

const posts = (view: View): AdministrationCall[] =>
  view.calls.filter((call) => call.method === 'POST');
const dialogOf = (view: View): Scope => within(view.getByRole('dialog'));

const typed = async (view: View, email: string, name = ''): Promise<Scope> => {
  await person().click(view.getByRole('button', { name: 'Add a person' }));
  const dialog = dialogOf(view);
  await person().type(dialog.getByLabelText('Email address'), email);
  if (name !== '') await person().type(dialog.getByLabelText('Name'), name);
  return dialog;
};
const make = async (dialog: Scope): Promise<void> => {
  await person().click(dialog.getByRole('button', { name: 'Make link' }));
};
const makes =
  (made: unknown) =>
  (call: AdministrationCall): Response | undefined =>
    call.method === 'POST' ? adminJson(made) : undefined;

const clipboard = navigator.clipboard;
const clipboardIs = (writeText: (text: string) => Promise<void>): void => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
};
afterEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
});

describe('a person is added on a server that sends no mail', () => {
  test('the link is shown once, copied by a press that says so, and left nowhere', async () => {
    const copied: string[] = [];
    const said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      spyOn(console, level),
    );
    const view = await open({ answer: makes(COPY), mail: false });
    const dialog = await typed(view, '  Yeni.Kisi@Example.test ', 'Yeni Kişi');
    // Chosen after `user-event` put a clipboard of its own.
    clipboardIs((text) => {
      copied.push(text);
      return Promise.resolve();
    });
    expect(
      dialog.getByText(/This server sends no email, so the link is shown here once/),
    ).toBeDefined();
    const form = dialog.getByLabelText('Email address').closest('form');
    if (form === null) throw new Error('no form');
    // Enter in the field asks as the button does, also while the first press is on its way.
    fireEvent.submit(form);
    fireEvent.submit(form);
    const field = await dialog.findByLabelText('Link');
    expect(
      await view.findByText(/^It is shown only this once/, {
        selector: '[aria-live] *, [aria-live]',
      }),
    ).toBeDefined();
    expect(posts(view)).toMatchObject([
      {
        path: '/api/server/people',
        body: { email: 'yeni.kisi@example.test', name: 'Yeni Kişi', locale: 'en' },
      },
    ]);
    expect((field as HTMLInputElement).value).toBe(URL_MADE);
    expectFocusOn(dialog.getByRole('button', { name: 'Copy link' }));
    await expectNoAxeViolations(view.getByRole('dialog'));

    // Not lost to a stray press.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(
      dialog.getByText(
        'You have not copied the link, and it is not shown again. If you close, you can make a new one.',
      ),
    ).toBeDefined();
    fireEvent.click(dialog.getByRole('button', { name: 'Copy link' }));
    expect(await dialog.findByRole('button', { name: 'Link copied' })).toBeDefined();
    expect(copied).toEqual([URL_MADE]);
    expect(dialog.queryByText(/You have not copied/)).toBeNull();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    const { client } = view.world;
    const kept = JSON.stringify([
      client
        .getQueryCache()
        .getAll()
        .map(({ state, queryKey }) => [queryKey, state.data]),
      client
        .getMutationCache()
        .getAll()
        .map(({ state }) => state),
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      said.map((spy) => spy.mock.calls.map((call) => call.map(String))),
      document.body.innerHTML,
      window.location.href,
    ]);
    for (const spy of said) spy.mockRestore();
    expect(kept).not.toContain(TOKEN);
    view.unmount();
  });

  test('closed without copying only by the button that says so', async () => {
    const view = await open({ answer: makes(COPY) });
    const dialog = await typed(view, 'yeni@example.test');
    // The server has not said how it travels, so neither does the page.
    expect(dialog.queryByText(/This server/)).toBeNull();
    await make(dialog);
    await dialog.findByLabelText('Link');
    const [close] = dialog.getAllByRole('button', { name: 'Close' });
    if (close === undefined) throw new Error('no way to close');
    await person().click(close);
    await person().click(dialog.getByRole('button', { name: 'Close anyway' }));
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('a browser that does not copy is said, and a copy by hand counts', async () => {
    const view = await open({ answer: makes(COPY) });
    const dialog = await typed(view, 'yeni@example.test');
    clipboardIs(() => Promise.reject(new Error('refused')));
    fireEvent.click(dialog.getByRole('button', { name: 'Make link' }));
    const field = await dialog.findByLabelText('Link');
    fireEvent.click(dialog.getByRole('button', { name: 'Copy link' }));
    expect(await dialog.findByText(/Your browser did not copy it/)).toBeDefined();
    if (!(field instanceof HTMLInputElement)) throw new Error('no field');
    field.setSelectionRange(0, 20);
    fireEvent.copy(field);
    expect(dialog.getByRole('button', { name: 'Copy link' })).toBeDefined();
    field.setSelectionRange(0, field.value.length);
    fireEvent.copy(field);
    expect(dialog.getByRole('button', { name: 'Link copied' })).toBeDefined();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
});

test('a server that sends mail says that the link is on its way, and shows none', async () => {
  const view = await open({ answer: makes(MAILED), mail: true });
  const dialog = await typed(view, 'yeni@example.test');
  expect(dialog.getByText(/This server emails them the link/)).toBeDefined();
  await make(dialog);
  expect(await dialog.findByText(/It is being emailed to yeni@example.test/)).toBeDefined();
  expect(posts(view)[0]?.body).toEqual({ email: 'yeni@example.test', locale: 'en' });
  expect(dialog.queryByRole('textbox')).toBeNull();
  expectFocusOn(dialog.getAllByRole('button', { name: 'Close' })[0] ?? null);
  await person().keyboard('{Escape}');
  expect(view.queryByRole('dialog')).toBeNull();
  view.unmount();
});

describe('what is refused', () => {
  test('an address no letter could go to is said beside it, and nothing is sent', async () => {
    const view = await open();
    const dialog = await typed(view, 'nobody');
    await make(dialog);
    const field = dialog.getByLabelText('Email address');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.getByText('Enter an address that email can be sent to.')).toBeDefined();
    expect(posts(view)).toEqual([]);
    await person().type(field, '@example.test');
    expect(field.getAttribute('aria-invalid')).not.toBe('true');
    view.unmount();
  });

  test('a taken address leads to the account that has it, whatever the list was narrowed to', async () => {
    const view = await open({
      answer: (call) => (call.method === 'POST' ? refusedWith('EMAIL_TAKEN') : undefined),
    });
    await person().selectOptions(view.getByLabelText('Status'), 'suspended');
    const dialog = await typed(view, 'elif@example.test');
    await make(dialog);
    expect(await dialog.findByText('An account has this address already.')).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Show the account' }));
    expect(view.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(view.calls.at(-1)?.path).toContain('/api/server/users?q=elif%40example.test');
    });
    expect(view.getByLabelText('Search by name, username or email')).toHaveProperty(
      'value',
      'elif@example.test',
    );
    expect(view.getByLabelText('Status')).toHaveProperty('value', '');
    view.unmount();
  });

  test.each([
    [refusedWith('VALIDATION_FAILED', { fields: { email: 'no' } }, 400), 'Enter an address'],
    [
      refusedWith('VALIDATION_FAILED', { fields: { name: 'no' } }, 400),
      'This name cannot be used.',
    ],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'domain-not-allowed' }), 'does not admit'],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'passwords-off' }), 'Password sign-in is off'],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'needs-mail' }), 'Connect a mail server first'],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'administrator' }), 'for an administrator'],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'suspended' }), 'Lift the suspension first'],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'not-approved' }), 'Approve it first'],
    [
      refusedWith('PASSWORD_LINK_REFUSED', { reason: 'other-sign-in' }),
      'This account has no password',
    ],
    [refusedWith('PASSWORD_LINK_REFUSED', { reason: 'one of a later server' }), 'refused this'],
    [refusedWith('USER_NOT_FOUND', undefined, 404), 'This account is no longer there.'],
    [
      refusedWith('RATE_LIMITED', { reason: 'links-by-maker' }, 429),
      'You have made as many links as an hour allows.',
    ],
    [
      refusedWith('RATE_LIMITED', { reason: 'links-for-address' }, 429),
      'This address has had as many links as an hour allows.',
    ],
    // The console's own limit is on requests, not on links.
    [refusedWith('RATE_LIMITED', undefined, 429), 'Too many tries from this browser.'],
    [adminJson({ delivery: 'copy' }), ''],
  ])('is said once, and what was typed stays (%#)', async (response, words) => {
    const view = await open({
      answer: (call) => (call.method === 'POST' ? response.clone() : undefined),
    });
    const dialog = await typed(view, 'yeni@example.test', 'Yeni');
    await make(dialog);
    const alerts = await dialog.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain(words);
    expect(dialog.getByLabelText('Email address')).toHaveProperty('value', 'yeni@example.test');
    expect(dialog.getByRole('button', { name: 'Make link' }).getAttribute('aria-busy')).toBeNull();
    view.unmount();
  });

  test('while it is being made the dialog stays, and Cancel leaves it afterwards', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const view = await open({
      answer: (call) => (call.method === 'POST' ? promise : undefined),
    });
    const dialog = await typed(view, 'yeni@example.test');
    await make(dialog);
    await person().keyboard('{Escape}');
    expect(view.getByRole('dialog')).toBeDefined();
    await act(async () => {
      resolve(refusedWith('INTERNAL', undefined, 500));
      await Promise.resolve();
    });
    await dialog.findByRole('alert');
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
});

describe('a link for an account there is', () => {
  test('is offered for who may have one, and made for that account', async () => {
    const view = await open({
      answer: makes(MAILED),
      users: [
        ELIF,
        { ...ELIF, id: ADMIN_USER.id, displayName: 'Admin', isServerAdmin: true },
        { ...ELIF, id: LINK.id, displayName: 'Suspended', suspendedAt: ENDS },
        {
          ...ELIF,
          id: LINK.madeBy.id.replace(/.$/, '9'),
          displayName: 'Pending',
          admissionState: 'pending',
        },
      ],
    });
    // Of the four, only the first row's menu offers it.
    const offered: boolean[] = [];
    for (const more of await view.findAllByRole('button', { name: /^More for / })) {
      await person().click(more);
      offered.push(view.queryByRole('menuitem', { name: 'Password link' }) !== null);
      await person().keyboard('{Escape}');
    }
    expect(offered).toEqual([true, false, false, false]);
    await chooseAct(view, 'Password link');
    const dialog = dialogOf(view);
    expect(dialog.getByText(/^Elif Şahin chooses a new password through the link/)).toBeDefined();
    expect(dialog.getByText(/A link made for this address before stops working/)).toBeDefined();
    await make(dialog);
    await dialog.findByText(/It is being emailed to elif@example.test/);
    expect(posts(view)).toMatchObject([
      { path: `/api/server/users/${ELIF.id}/password-link`, body: { locale: 'en' } },
    ]);
    view.unmount();
  });

  test('one to be copied asks an old sign-in to sign in again first; one that is mailed does not', async () => {
    for (const mail of [false, true]) {
      const view = await open({ mail, signIn: { recentSignInSeconds: 0 } });
      await waitFor(() => {
        expect(view.world.client.getQueryData(['my-sign-in'])).toBeDefined();
      });
      await chooseAct(view, 'Password link');
      const dialog = dialogOf(view);
      expect(dialog.queryByRole('button', { name: 'Sign in again' }) === null).toBe(mail);
      expect(dialog.queryByRole('button', { name: 'Make link' }) === null).toBe(!mail);
      await person().click(dialog.getByRole('button', { name: 'Cancel' }));
      // Somebody new has nothing yet that an old sign-in could take.
      await person().click(view.getByRole('button', { name: 'Add a person' }));
      expect(dialogOf(view).getByRole('button', { name: 'Make link' })).toBeDefined();
      view.unmount();
    }
  });

  test('refused for an old sign-in, it leads to a new one', async () => {
    const view = await open({
      answer: (call) =>
        call.method === 'POST'
          ? refusedWith('REAUTHENTICATION_REQUIRED', undefined, 403)
          : undefined,
    });
    await chooseAct(view, 'Password link');
    const dialog = dialogOf(view);
    await make(dialog);
    expect(await dialog.findByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Make link' })).toBeNull();
    view.unmount();
  });
});

describe('the open links', () => {
  const FOR_ELIF: ServerPasswordLink = {
    ...LINK,
    id: '00000000-0000-4000-8000-0000000000c2',
    email: ELIF.email,
    name: ELIF.displayName,
    userId: ELIF.id,
  };

  test('take no room while there are none, nor while they are read', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const view = await open({
      answer: (call) => (call.path.startsWith('/api/server/password-links?') ? promise : undefined),
    });
    expect(view.queryByRole('region', { name: 'Open links' })).toBeNull();
    await act(async () => {
      resolve(adminJson({ data: [], nextCursor: null }));
      await promise;
    });
    expect(view.queryByRole('region', { name: 'Open links' })).toBeNull();
    view.unmount();
  });

  test('however many there are, five are drawn: a page takes the place of the one before, and one emptied gives way', async () => {
    let links = Array.from({ length: 11 }, (_, index) => ({
      ...LINK,
      id: `00000000-0000-4000-8000-0000000001${String(index + 10)}`,
      name: `Person ${String(index + 1)}`,
    }));
    const view = await open({
      answer: (call) => {
        if (call.method === 'DELETE') {
          links = links.filter(({ id }) => !call.path.endsWith(id));
          return new Response(null, { status: 204 });
        }
        if (!call.path.startsWith('/api/server/password-links?')) return undefined;
        const query = new URL(call.path, 'https://purlay.test').searchParams;
        const from = links.findIndex(({ id }) => id === query.get('after')) + 1;
        const to = from + Number(query.get('limit') ?? 50);
        const data = links.slice(from, to);
        return adminJson({ data, nextCursor: to < links.length ? data.at(-1)?.id : null });
      },
    });
    const drawn = (): (string | null)[] =>
      within(view.getByRole('list', { name: 'Open links' }))
        .getAllByRole('heading')
        .map(({ textContent }) => textContent);
    const people = (from: number, to: number): string[] =>
      Array.from({ length: to - from + 1 }, (_, index) => `Person ${String(from + index)}`);
    await view.findByRole('region', { name: 'Open links' });
    expect(drawn()).toEqual(people(1, 5));
    for (const [from, to] of [
      [6, 10],
      [11, 11],
    ] as const) {
      fireEvent.click(view.getByRole('button', { name: 'Next page' }));
      // The page before stands until the next one is here, so nothing under it jumps.
      expect(drawn()).toHaveLength(5);
      await waitFor(() => {
        expect(drawn()).toEqual(people(from, to));
      });
    }
    await person().click(view.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => {
      expect(view.queryByText('Person 10')).not.toBeNull();
    });
    expect(drawn()).toEqual(people(6, 10));
    expectFocusOn(view.getByRole('list', { name: 'Open links' }));
    view.unmount();
  });

  test('say whose they are, who made them and until when, and a new one is made for the same person', async () => {
    const view = await open({
      answer: makes(MAILED),
      links: [LINK, FOR_ELIF, { ...LINK, id: ELIF.id, email: 'adsiz@example.test', name: null }],
    });
    const card = await view.findByRole('region', { name: 'Open links' });
    const rows = within(card).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('h3')?.textContent)).toEqual([
      'Selin Aydın',
      'Elif Şahin',
      'adsiz@example.test',
    ]);
    expect(rows[0]?.textContent).toContain('selin@example.test · New person');
    expect(rows[0]?.textContent).toContain('Made by Ada Lovelace, open until');
    expect(rows[1]?.textContent).not.toContain('New person');
    await expectNoAxeViolations(view.container);

    for (const row of rows) {
      await person().click(within(row).getByRole('button', { name: 'New link' }));
      const dialog = dialogOf(view);
      expect(dialog.queryByRole('textbox')).toBeNull();
      await make(dialog);
      await dialog.findByText('The link is on its way');
      await person().keyboard('{Escape}');
    }
    expect(posts(view).map(({ path, body }) => [path, body])).toEqual([
      ['/api/server/people', { email: 'selin@example.test', name: 'Selin Aydın', locale: 'en' }],
      [`/api/server/users/${ELIF.id}/password-link`, { locale: 'en' }],
      ['/api/server/people', { email: 'adsiz@example.test', locale: 'en' }],
    ]);
    view.unmount();
  });

  test('one made is in the list at once; one its person has used says so and leads to their account', async () => {
    let links: ServerPasswordLink[] = [];
    let used = false;
    const view = await open({
      answer: (call) => {
        if (call.path.startsWith('/api/server/password-links?'))
          return adminJson({ data: links, nextCursor: null });
        if (call.method !== 'POST') return undefined;
        if (used) {
          links = [];
          return refusedWith('EMAIL_TAKEN');
        }
        links = [LINK];
        return adminJson(MAILED);
      },
    });
    const adding = await typed(view, LINK.email);
    await make(adding);
    await adding.findByText('The link is on its way');
    await person().keyboard('{Escape}');
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    expect(card.getByRole('heading', { name: 'Selin Aydın' })).toBeDefined();

    used = true;
    await person().click(card.getByRole('button', { name: 'New link' }));
    const dialog = dialogOf(view);
    await make(dialog);
    expect((await dialog.findByRole('alert')).textContent).toBe(
      'This person has made their account. To give them another link, use Password link on their account.',
    );
    expect(dialog.queryByRole('button', { name: 'Make link' })).toBeNull();
    await waitFor(() => {
      expect(view.queryByText('Selin Aydın')).toBeNull();
    });
    await person().click(dialog.getByRole('button', { name: 'Show the account' }));
    await waitFor(() => {
      expect(view.calls.at(-1)?.path).toContain('/api/server/users?q=selin%40example.test');
    });
    expect(view.queryByRole('dialog')).toBeNull();
    expect(document.activeElement === document.body).toBe(false);
    expect(posts(view)).toHaveLength(2);
    view.unmount();
  });

  test('others end the pages before while one is withdrawn: the focus still finds what is left', async () => {
    const eleven = Array.from({ length: 11 }, (_, index) => ({
      ...LINK,
      id: `00000000-0000-4000-8000-0000000002${String(index + 10)}`,
      name: `Person ${String(index + 1)}`,
    }));
    for (const left of [5, 0]) {
      let links = eleven;
      const view = await open({
        answer: (call) => {
          if (call.method === 'DELETE') {
            links = eleven.slice(0, left);
            return new Response(null, { status: 204 });
          }
          if (!call.path.startsWith('/api/server/password-links?')) return undefined;
          const after = new URL(call.path, 'https://purlay.test').searchParams.get('after');
          const data = links.filter(({ id }) => after === null || id > after).slice(0, 5);
          const last = data.at(-1)?.id;
          return adminJson({ data, nextCursor: last === links.at(-1)?.id ? null : (last ?? null) });
        },
      });
      for (const first of ['Person 6', 'Person 11']) {
        await person().click(await view.findByRole('button', { name: 'Next page' }));
        await view.findByText(first);
      }
      await person().click(view.getByRole('button', { name: 'Withdraw' }));
      if (left === 0) {
        await waitFor(() => {
          expect(view.queryByText('Open links') === null).toBe(true);
          expectFocusOn(document.getElementById(MAIN_ID));
        });
      } else {
        await view.findByText('Person 1');
        await waitFor(() => {
          expectFocusOn(view.getByRole('list', { name: 'Open links' }));
        });
      }
      view.unmount();
    }
  });

  test('while one is being withdrawn the others wait, and then it is said', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const view = await open({
      links: [LINK, FOR_ELIF],
      answer: (call) => (call.method === 'DELETE' ? promise : undefined),
    });
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    const [first, second] = card.getAllByRole('button', { name: 'Withdraw' });
    if (first === undefined || second === undefined) throw new Error('no two links');
    fireEvent.click(first);
    await waitFor(() => {
      expect(second.getAttribute('aria-disabled')).toBe('true');
    });
    fireEvent.click(second);
    await act(async () => {
      resolve(new Response(null, { status: 204 }));
      await promise;
    });
    expect(await view.findByText('Link withdrawn')).toBeDefined();
    expect(view.calls.filter(({ method }) => method === 'DELETE')).toHaveLength(1);
    view.unmount();
  });

  test('one is withdrawn, and the focus goes on to the rest, then to the page', async () => {
    let links = [LINK, FOR_ELIF];
    const view = await open({
      answer: (call) => {
        if (call.path.startsWith('/api/server/password-links?'))
          return adminJson({ data: links, nextCursor: null });
        if (call.method !== 'DELETE') return undefined;
        links = links.filter(({ id }) => !call.path.endsWith(id));
        return new Response(null, { status: 204 });
      },
    });
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    for (const name of ['Selin Aydın', 'Elif Şahin']) {
      const row = card.getByRole('heading', { name }).closest('li');
      if (row === null) throw new Error('no row');
      await person().click(within(row).getByRole('button', { name: 'Withdraw' }));
      await waitFor(() => {
        expect(view.queryAllByRole('button', { name: 'Withdraw' })).toHaveLength(links.length);
      });
      if (links.length > 0) expectFocusOn(card.getByRole('list', { name: 'Open links' }));
    }
    expect(view.queryByRole('region', { name: 'Open links' })).toBeNull();
    expectFocusOn(view.getByRole('main'));
    expect(view.calls.filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual([
      `/api/server/password-links/${LINK.id}`,
      `/api/server/password-links/${FOR_ELIF.id}`,
    ]);
    view.unmount();
  });

  test('somebody who has gone on to another field while one is withdrawn is left there', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    let links = [LINK, FOR_ELIF];
    const view = await open({
      answer: (call) => {
        if (call.path.startsWith('/api/server/password-links?'))
          return adminJson({ data: links, nextCursor: null });
        return call.method === 'DELETE' ? promise : undefined;
      },
    });
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    const [first] = card.getAllByRole('button', { name: 'Withdraw' });
    if (first === undefined) throw new Error('nothing to withdraw');
    await person().click(first);
    const search = view.getByLabelText('Search by name, username or email');
    await person().click(search);
    await act(async () => {
      links = [FOR_ELIF];
      resolve(new Response(null, { status: 204 }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(card.queryByRole('heading', { name: 'Selin Aydın' })).toBeNull();
    });
    expectFocusOn(search);
    view.unmount();
  });

  test('a withdrawal that failed is said, and the link is still there', async () => {
    const view = await open({
      links: [LINK],
      answer: (call) =>
        call.method === 'DELETE' ? refusedWith('INTERNAL', undefined, 500) : undefined,
    });
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    await person().click(card.getByRole('button', { name: 'Withdraw' }));
    expect(await card.findByRole('alert')).toBeDefined();
    expect(card.getByRole('heading', { name: 'Selin Aydın' })).toBeDefined();
    view.unmount();
  });

  test('that did not load say so, and are asked for again; more of them are a page on', async () => {
    let down = true;
    const view = await open({
      answer: (call) => {
        if (!call.path.startsWith('/api/server/password-links?')) return undefined;
        if (down) return refusedWith('INTERNAL', undefined, 500);
        return call.path.includes('after=')
          ? adminJson({ data: [FOR_ELIF], nextCursor: null })
          : adminJson({ data: [LINK], nextCursor: LINK.id });
      },
    });
    const card = within(await view.findByRole('region', { name: 'Open links' }));
    expect(card.getByText('The open links did not load.')).toBeDefined();
    down = false;
    await person().click(card.getByRole('button', { name: 'Retry' }));
    expect(await card.findByRole('heading', { name: 'Selin Aydın' })).toBeDefined();
    await person().click(card.getByRole('button', { name: 'Next page' }));
    expect(await card.findByRole('heading', { name: 'Elif Şahin' })).toBeDefined();
    view.unmount();
  });
});

describe('a search and the open links', () => {
  test('the accounts come first, and the links are out of the way while a search is typed', async () => {
    const view = await open({ links: [LINK] });
    const links = await view.findByRole('region', { name: 'Open links' });
    const accounts = view.getByRole('region', { name: 'Users and administrators' });
    expect(accounts.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const search = view.getByRole('textbox', { name: 'Search by name, username or email' });
    await person().type(search, 'elif');
    expect(view.queryByRole('region', { name: 'Open links' })).toBeNull();
    await person().clear(search);
    expect(await view.findByRole('region', { name: 'Open links' })).toBeDefined();
    view.unmount();
  });
});
