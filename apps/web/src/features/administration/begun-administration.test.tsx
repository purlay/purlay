/**
 * The server's connections and its name begun and left by accident are there again (D-520, #2483): never a client secret, a
 * private key, a webhook's secret or a mail password. Nothing tells the page of another administrator's change, so what is
 * saved is read once more as Save is pressed; where it is another by then, that is said and nothing is sent.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { ServerPreferences, ServerSettingsAnswer } from '@purlay/types';
import { personLeft } from '../../lib/page-person';
import {
  ADMIN_PREFERENCES,
  ADMIN_SETTINGS,
  adminError,
  adminJson,
  renderAdministration,
  type AdministrationCall,
} from '../../testing/administration';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';

installDom();

type View = Awaited<ReturnType<typeof renderAdministration>>;
type Scope = BoundFunctions<typeof queries>;
type Answer = (call: AdministrationCall) => Response | Promise<Response> | undefined;

const BACK = /The draft you closed is back/;
const NOT_SAVED = 'Not saved yet: it changed meanwhile. Look it over, then save again.';
const SECRET = 'never-kept-secret';
const views: View[] = [];
const closed = (view: View): void => {
  view.unmount();
  view.world.client.clear();
  views.splice(views.indexOf(view), 1);
};
beforeEach(personLeft);
afterEach(() => {
  for (const view of [...views]) closed(view);
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};
const open = async (section: string, answer?: Answer): Promise<View> => {
  const view = await renderAdministration(section, answer);
  views.push(view);
  // The console's screens are loaded as they are first opened.
  await view.findAllByRole('region');
  await settle();
  return view;
};
const card = (view: View, name: string): Scope => within(view.getByRole('region', { name }));
const field = (scope: Scope, label: string): HTMLInputElement =>
  scope.getByLabelText<HTMLInputElement>(label);
/** Pasted whole, as a person does: these are long, and typing one key by key says nothing more. */
const fill = (scope: Scope, label: string, value: string): void => {
  fireEvent.change(field(scope, label), { target: { value } });
};
const writes = (view: View): AdministrationCall[] =>
  view.calls.filter((call) => call.method !== 'GET');
const press = async (scope: Scope, name: string): Promise<void> => {
  await person().click(scope.getByRole('button', { name }));
  await settle();
};
/** The server's settings as `saved` gives them, and `put` for a save. */
const serving =
  (
    saved: () => ServerSettingsAnswer,
    put: () => Response | Promise<Response> = () => adminJson({ ok: true }),
  ): Answer =>
  (call) =>
    call.path === '/api/server/settings' && call.method === 'GET'
      ? adminJson(saved())
      : call.method === 'GET'
        ? undefined
        : put();
const relayed = (host: string, from = 'a@b.test'): ServerSettingsAnswer =>
  withSettings({ smtp: { address: { set: true, host }, from, allowPlaintext: false } });
const withSettings = (over: Partial<ServerSettingsAnswer['settings']>): ServerSettingsAnswer => ({
  ...ADMIN_SETTINGS,
  settings: { ...ADMIN_SETTINGS.settings, ...over },
});

interface Connection {
  readonly section: string;
  readonly title: string;
  readonly connect: string;
  readonly kept: Readonly<Record<string, string>>;
  readonly secrets: readonly string[];
  /** What another administrator saves in its place, and how the form says so. */
  readonly theirs: Partial<ServerSettingsAnswer['settings']>;
  readonly said: RegExp;
}
const CONNECTIONS: readonly Connection[] = [
  {
    section: 'security',
    title: 'Sign in with GitHub',
    connect: 'Connect GitHub',
    kept: { 'Client ID': 'github-client' },
    secrets: ['Client secret'],
    theirs: { github: { clientId: 'theirs', clientSecret: { set: true } } },
    said: /Changed meanwhile: Client ID\./,
  },
  {
    section: 'security',
    title: 'Sign in with Google',
    connect: 'Connect Google',
    kept: { 'Client ID': 'google-client' },
    secrets: ['Client secret'],
    theirs: { google: { clientId: 'theirs', clientSecret: { set: true } } },
    said: /Changed meanwhile: Client ID\./,
  },
  {
    section: 'security',
    title: 'Single sign-on',
    connect: 'Connect single sign-on',
    kept: {
      Issuer: 'https://kimlik.example',
      'Client ID': 'oidc-client',
      'Button label': 'Şirket',
    },
    secrets: ['Client secret'],
    theirs: {
      oidc: {
        issuer: 'https://theirs.example',
        clientId: 'theirs',
        clientSecret: { set: true },
        name: 'Theirs',
      },
    },
    said: /Changed meanwhile: Issuer, Client ID,? and Button label\./,
  },
  {
    section: 'integrations',
    title: 'GitHub App for issues',
    connect: 'Connect the GitHub App',
    kept: { 'App ID': '42', 'App slug': 'purlay-app', 'Client ID': 'app-client' },
    secrets: ['Client secret', 'Private key', 'Webhook secret'],
    theirs: {
      githubApp: {
        appId: 7,
        slug: 'theirs',
        clientId: 'theirs',
        clientSecret: { set: true },
        privateKey: { set: true },
        webhookSecret: { set: true },
      },
    },
    said: /Changed meanwhile: App ID, App slug,? and Client ID\./,
  },
];

describe('a connection of the server', () => {
  test.each(CONNECTIONS)(
    '$title: what it is registered as is there again, no secret is, and Cancel ends it',
    async ({ section, title, connect, kept, secrets }) => {
      const first = await open(section);
      await person().click(card(first, title).getByRole('button', { name: connect }));
      for (const [label, value] of Object.entries(kept)) fill(card(first, title), label, value);
      for (const label of secrets) fill(card(first, title), label, SECRET);
      closed(first);

      const again = await open(section);
      await person().click(card(again, title).getByRole('button', { name: connect }));
      for (const [label, value] of Object.entries(kept))
        expect(field(card(again, title), label).value).toBe(value);
      for (const label of secrets) expect(field(card(again, title), label).value).toBe('');
      expect(card(again, title).getByText(BACK)).toBeDefined();
      await expectNoAxeViolations(again.getByRole('region', { name: title }));
      const [firstLabel] = Object.keys(kept);
      await person().click(card(again, title).getByRole('button', { name: 'Clear' }));
      expect(field(card(again, title), firstLabel ?? '').value).toBe('');
      expectFocusOn(field(card(again, title), firstLabel ?? ''));

      fill(card(again, title), firstLabel ?? '', '7');
      await person().click(card(again, title).getByRole('button', { name: 'Cancel' }));
      closed(again);
      const third = await open(section);
      await person().click(card(third, title).getByRole('button', { name: connect }));
      expect(field(card(third, title), firstLabel ?? '').value).toBe('');
    },
  );

  test.each(CONNECTIONS)(
    '$title: one that another administrator set up meanwhile is said field by field, and nothing is tried until Save is pressed again',
    async ({ section, title, connect, kept, secrets, theirs, said }) => {
      let settings = ADMIN_SETTINGS;
      const view = await open(section, (call) =>
        call.path === '/api/server/settings' && call.method === 'GET'
          ? adminJson(settings)
          : call.method === 'GET'
            ? undefined
            : adminJson({ ok: true }),
      );
      const form = (): Scope => card(view, title);
      const save = async (): Promise<void> => {
        await person().click(form().getByRole('button', { name: 'Try the connection and save' }));
        await settle();
      };
      await person().click(form().getByRole('button', { name: connect }));
      for (const [label, value] of Object.entries(kept)) fill(form(), label, value);
      for (const label of secrets) fill(form(), label, SECRET);
      settings = withSettings(theirs);
      await save();
      expect(writes(view)).toEqual([]);
      expect(form().getByText(NOT_SAVED)).toBeDefined();
      expect(form().getByText(said)).toBeDefined();
      for (const label of secrets) expect(field(form(), label).value).toBe(SECRET);
      await save();
      expect(writes(view)).toHaveLength(1);
      for (const value of [...Object.values(kept), SECRET])
        expect(Object.values(writes(view)[0]?.body as object).map(String)).toContain(value);
    },
  );

  test('its own save, taken though the answer was lost, is done as Save is pressed again', async () => {
    let settings = ADMIN_SETTINGS;
    const view = await open(
      'security',
      serving(
        () => settings,
        () => {
          settings = withSettings({ google: { clientId: 'mine', clientSecret: { set: true } } });
          return Promise.reject(new TypeError('network'));
        },
      ),
    );
    const google = (): Scope => card(view, 'Sign in with Google');
    await press(google(), 'Connect Google');
    fill(google(), 'Client ID', 'mine');
    fill(google(), 'Client secret', SECRET);
    await press(google(), 'Try the connection and save');
    await press(google(), 'Try the connection and save');
    expect(google().queryByText(NOT_SAVED)).toBeNull();
    expect(writes(view)).toHaveLength(1);
    expect(google().queryByLabelText('Client secret')).toBeNull();
    expect(google().getByRole('button', { name: 'Replace credentials' })).toBeDefined();
  });

  test('written on after a lost answer, it is sent, and its own first save is not called somebody else’s', async () => {
    let settings = ADMIN_SETTINGS;
    let lost = true;
    const answer = serving(
      () => settings,
      () => {
        if (!lost) return adminJson({ ok: true });
        lost = false;
        settings = withSettings({ google: { clientId: 'mine', clientSecret: { set: true } } });
        return Promise.reject(new TypeError('network'));
      },
    );
    const first = await open('security', answer);
    const google = card(first, 'Sign in with Google');
    await press(google, 'Connect Google');
    fill(google, 'Client ID', 'mine');
    fill(google, 'Client secret', SECRET);
    await press(google, 'Try the connection and save');
    fill(google, 'Client ID', 'mine-2');
    closed(first);
    const view = await open('security', answer);
    const again = card(view, 'Sign in with Google');
    await press(again, 'Replace credentials');
    expect(field(again, 'Client ID').value).toBe('mine-2');
    expect(again.queryByText(/Changed meanwhile/)).toBeNull();
    fill(again, 'Client secret', SECRET);
    await press(again, 'Try the connection and save');
    expect(writes(view).map((call) => call.body)).toEqual([
      { clientId: 'mine-2', clientSecret: SECRET },
    ]);
  });

  test('disconnected, nothing that was begun over it comes back', async () => {
    let settings = withSettings({ google: { clientId: 'mine', clientSecret: { set: true } } });
    const view = await open(
      'security',
      serving(
        () => settings,
        () => {
          settings = ADMIN_SETTINGS;
          return adminJson({ ok: true });
        },
      ),
    );
    const google = card(view, 'Sign in with Google');
    await press(google, 'Replace credentials');
    fill(google, 'Client ID', 'begun');
    await person().click(view.getByRole('link', { name: 'Overview' }));
    await settle();
    await person().click(view.getByRole('link', { name: 'Identity and security' }));
    await settle();
    const again = card(view, 'Sign in with Google');
    await press(again, 'Disconnect');
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: /^Disconnect/ }),
    );
    await settle();
    await press(again, 'Connect Google');
    expect(field(again, 'Client ID').value).toBe('');
    expect(again.queryByText(BACK)).toBeNull();
  });

  test('what is saved is read anew as its page is opened again', async () => {
    let settings = ADMIN_SETTINGS;
    const view = await open(
      'security',
      serving(() => settings),
    );
    settings = withSettings({ google: { clientId: 'theirs', clientSecret: { set: true } } });
    await person().click(view.getByRole('link', { name: 'Overview' }));
    await settle();
    await person().click(view.getByRole('link', { name: 'Identity and security' }));
    await settle();
    expect(card(view, 'Sign in with Google').getByText(/theirs/)).toBeDefined();
  });

  test('a secret alone replaced and its answer lost is sent again, for nobody can say whether it was taken', async () => {
    const view = await open(
      'security',
      serving(
        () => withSettings({ google: { clientId: 'mine', clientSecret: { set: true } } }),
        () => Promise.reject(new TypeError('network')),
      ),
    );
    const google = card(view, 'Sign in with Google');
    await press(google, 'Replace credentials');
    fill(google, 'Client secret', SECRET);
    await press(google, 'Try the connection and save');
    await press(google, 'Try the connection and save');
    expect(writes(view)).toHaveLength(2);
  });

  test('an address with a password in it is not kept from any field', async () => {
    const first = await open('security');
    const typing = card(first, 'Single sign-on');
    await press(typing, 'Connect single sign-on');
    fill(typing, 'Issuer', `https://me:${SECRET}@kimlik.example`);
    fill(typing, 'Client ID', `https://me:${SECRET}@kimlik.example`);
    fill(typing, 'Button label', 'Şirket');
    closed(first);
    const again = card(await open('security'), 'Single sign-on');
    await press(again, 'Connect single sign-on');
    expect(field(again, 'Issuer').value).toBe('');
    expect(field(again, 'Client ID').value).toBe('');
    expect(field(again, 'Button label').value).toBe('Şirket');
    expect(
      again.getByText(/Enter again, as secrets are not kept: Issuer and Client ID$/),
    ).toBeDefined();
  });

  test('saved, nothing of it comes back, though the page was left before the answer', async () => {
    const answer = Promise.withResolvers<Response>();
    const first = await open('security', (call) =>
      call.method === 'GET' ? undefined : answer.promise,
    );
    const google = card(first, 'Sign in with Google');
    await person().click(google.getByRole('button', { name: 'Connect Google' }));
    fill(google, 'Client ID', 'mine');
    fill(google, 'Client secret', SECRET);
    await person().click(google.getByRole('button', { name: 'Try the connection and save' }));
    await settle();
    expect(writes(first)).toHaveLength(1);
    closed(first);
    answer.resolve(adminJson({ ok: true }));
    await settle();
    const again = card(await open('security'), 'Sign in with Google');
    await person().click(again.getByRole('button', { name: 'Connect Google' }));
    expect(field(again, 'Client ID').value).toBe('');
    expect(again.queryByText(BACK)).toBeNull();
  });
});

describe('the mail server', () => {
  const mail = (view: View): Scope => card(view, 'E-mail');
  const connect = async (view: View): Promise<void> => {
    await person().click(mail(view).getByRole('button', { name: 'Connect a mail server' }));
  };

  test('its host, port, security and sender are there again; its user and password are to be typed again', async () => {
    const first = await open('email');
    await connect(first);
    fill(mail(first), 'Mail host', 'posta.example');
    await person().selectOptions(mail(first).getByLabelText('Connection security'), 'tls');
    fill(mail(first), 'Port', '2465');
    fill(mail(first), 'SMTP username', 'me@example.test');
    fill(mail(first), 'SMTP password', SECRET);
    fill(mail(first), 'Sender', 'purlay@example.test');
    closed(first);

    const again = await open('email', (call) =>
      call.method === 'GET' ? undefined : adminJson({ ok: true }),
    );
    await connect(again);
    expect(field(mail(again), 'Mail host').value).toBe('posta.example');
    expect(field(mail(again), 'Port').value).toBe('2465');
    expect(field(mail(again), 'Connection security').value).toBe('tls');
    expect(field(mail(again), 'SMTP username').value).toBe('');
    expect(field(mail(again), 'SMTP password').value).toBe('');
    expect(field(mail(again), 'Sender').value).toBe('purlay@example.test');
    expect(
      mail(again).getByText(
        'The draft you closed is back. Enter again, as secrets are not kept: SMTP username and SMTP password',
      ),
    ).toBeDefined();
    await expectNoAxeViolations(again.getByRole('region', { name: 'E-mail' }));
    fill(mail(again), 'SMTP username', 'me@example.test');
    fill(mail(again), 'SMTP password', 'typed-again');
    expect(mail(again).queryByText(/are not kept/)).toBeNull();
    await person().click(mail(again).getByRole('button', { name: 'Send a test message and save' }));
    await settle();
    expect(writes(again).map((call) => call.body)).toEqual([
      {
        smtpUrl: 'smtps://me%40example.test:typed-again@posta.example:2465',
        from: 'purlay@example.test',
        allowPlaintext: false,
      },
    ]);
    closed(again);
    const third = await open('email');
    await connect(third);
    expect(field(mail(third), 'Mail host').value).toBe('');
  });

  test('Clear empties it, and the focus is in its host', async () => {
    const first = await open('email');
    await connect(first);
    fill(mail(first), 'Mail host', 'posta.example');
    fill(mail(first), 'Sender', 'purlay@example.test');
    closed(first);
    const again = await open('email');
    await connect(again);
    await person().click(mail(again).getByRole('button', { name: 'Clear' }));
    expect(field(mail(again), 'Mail host').value).toBe('');
    expect(field(mail(again), 'Sender').value).toBe('');
    expectFocusOn(field(mail(again), 'Mail host'));
    expect(mail(again).queryByText(BACK)).toBeNull();
  });

  test('another one saved meanwhile is said, though the form shows nothing of its address; its sender by name', async () => {
    const saved = (host: string, from = 'a@b.test'): ServerSettingsAnswer =>
      withSettings({
        smtp: { address: { set: true, host }, from, allowPlaintext: false },
      });
    let settings = saved('smtp://one.example');
    const view = await open('email', (call) =>
      call.path === '/api/server/settings' && call.method === 'GET'
        ? adminJson(settings)
        : call.method === 'GET'
          ? undefined
          : adminJson({ ok: true }),
    );
    await person().click(mail(view).getByRole('button', { name: 'Replace mail server' }));
    fill(mail(view), 'Mail host', 'mine.example');
    settings = saved('smtp://two.example');
    await person().click(mail(view).getByRole('button', { name: 'Send a test message and save' }));
    await settle();
    expect(writes(view)).toEqual([]);
    expect(mail(view).getByText(NOT_SAVED)).toBeDefined();
    expect(mail(view).getByText(/Changed meanwhile: Mail server\./)).toBeDefined();
    fill(mail(view), 'Sender', 'mine@example.test');
    settings = saved('smtp://two.example', 'theirs@example.test');
    await person().click(mail(view).getByRole('button', { name: 'Send a test message and save' }));
    await settle();
    expect(writes(view)).toEqual([]);
    expect(mail(view).getByText(/Changed meanwhile: Mail server and Sender\./)).toBeDefined();
  });

  test.each([
    `smtp://me:${SECRET}@posta.example:587`,
    `me:${SECRET}@posta.example`,
    `me:${SECRET}`,
    `posta.example/${SECRET}`,
  ])('%s in Mail host is not kept, and is asked for again', async (address) => {
    const first = await open('email');
    await connect(first);
    fill(mail(first), 'Mail host', address);
    fill(mail(first), 'Sender', 'purlay@example.test');
    closed(first);
    const again = await open('email');
    await connect(again);
    expect(field(mail(again), 'Mail host').value).toBe('');
    expect(field(mail(again), 'Sender').value).toBe('purlay@example.test');
    expect(mail(again).getByText(/Enter again, as secrets are not kept: Mail host$/)).toBeDefined();
    fill(mail(again), 'Mail host', 'posta.example');
    expect(mail(again).queryByText(/are not kept/)).toBeNull();
  });

  test('an address typed into Mail host and taken out again is not asked for', async () => {
    const first = await open('email');
    await connect(first);
    fill(mail(first), 'Mail host', `smtp://me:${SECRET}@posta.example`);
    fill(mail(first), 'Mail host', '');
    closed(first);
    const again = await open('email');
    await connect(again);
    expect(mail(again).queryByText(BACK)).toBeNull();
  });

  test('an address pasted whole is not kept, for the password is in it, and is asked for again', async () => {
    const first = await open('email');
    await connect(first);
    await press(mail(first), 'Use an SMTP URL');
    fill(mail(first), 'Mail server', `smtp://me:${SECRET}@posta.example:587`);
    closed(first);
    const again = await open('email');
    await connect(again);
    expect(
      mail(again).getByText(/Enter again, as secrets are not kept: Mail server$/),
    ).toBeDefined();
    expect(field(mail(again), 'Mail host').value).toBe('');
    await press(mail(again), 'Use an SMTP URL');
    expect(field(mail(again), 'Mail server').value).toBe('');
  });

  test.each(['12345/secret', '12345?secret', '12345#secret'])(
    'an address whose password is %s leaves no part of it in the fields',
    async (password) => {
      const first = await open('email');
      await connect(first);
      await press(mail(first), 'Use an SMTP URL');
      fill(mail(first), 'Mail server', `smtp://me:${password}@posta.example:587`);
      await press(mail(first), 'Use separate fields');
      expect(field(mail(first), 'Port').value).toBe('587');
      expect(field(mail(first), 'Mail host').value).toBe('');
      closed(first);
      const again = await open('email');
      await connect(again);
      expect(field(mail(again), 'Port').value).toBe('587');
      expect(field(mail(again), 'Mail host').value).toBe('');
    },
  );

  test('one that another administrator moved while these words lay is named, and saved over on the second press only', async () => {
    let settings = relayed('smtp://one.example');
    const answer = serving(() => settings);
    const first = await open('email', answer);
    await press(mail(first), 'Replace mail server');
    fill(mail(first), 'Mail host', 'mine.example');
    closed(first);
    settings = relayed('smtp://two.example');
    const again = await open('email', answer);
    await press(mail(again), 'Replace mail server');
    expect(mail(again).getByText(/Changed meanwhile: Mail server\./)).toBeDefined();
    // Written on, it is over the same one still.
    fill(mail(again), 'SMTP password', SECRET);
    await press(mail(again), 'Send a test message and save');
    expect(writes(again)).toEqual([]);
    expect(mail(again).getByText(NOT_SAVED)).toBeDefined();
    expect(mail(again).getByText(/Changed meanwhile: Mail server\./)).toBeDefined();
    await press(mail(again), 'Send a test message and save');
    expect(writes(again)).toHaveLength(1);
  });

  test('one that is as it was when the words were begun is saved at the first press', async () => {
    const answer = serving(() => relayed('smtp://one.example'));
    const first = await open('email', answer);
    await press(mail(first), 'Replace mail server');
    fill(mail(first), 'Mail host', 'mine.example');
    closed(first);
    const again = await open('email', answer);
    await press(mail(again), 'Replace mail server');
    expect(mail(again).queryByText(/Changed meanwhile/)).toBeNull();
    await press(mail(again), 'Send a test message and save');
    expect(writes(again)).toHaveLength(1);
  });

  test('typed as one address, it says what changed meanwhile too, and Clear leaves the focus in it', async () => {
    let settings = relayed('smtp://one.example');
    const view = await open(
      'email',
      serving(() => settings),
    );
    await press(mail(view), 'Replace mail server');
    fill(mail(view), 'Sender', 'mine@example.test');
    await press(mail(view), 'Use an SMTP URL');
    fill(mail(view), 'Mail server', 'smtp://mine.example:25');
    settings = relayed('smtp://one.example', 'theirs@example.test');
    await press(mail(view), 'Send a test message and save');
    expect(writes(view)).toEqual([]);
    expect(mail(view).getByText(/Changed meanwhile: Sender\./)).toBeDefined();
    await press(mail(view), 'Clear');
    expect(field(mail(view), 'Mail server').value).toBe('');
    expectFocusOn(field(mail(view), 'Mail server'));
    expect(field(mail(view), 'Sender').value).toBe('theirs@example.test');
  });

  test.each(['Cancel', 'Send a test message and save'])(
    'an address pasted whole is gone from the form after %s',
    async (ending) => {
      const view = await open(
        'email',
        serving(() => relayed('smtp://one.example')),
      );
      await press(mail(view), 'Replace mail server');
      await press(mail(view), 'Use an SMTP URL');
      fill(mail(view), 'Mail server', `smtp://me:${SECRET}@mine.example:25`);
      await press(mail(view), ending);
      await press(mail(view), 'Replace mail server');
      expect(field(mail(view), 'Mail host').value).toBe('');
      expect(mail(view).queryByText(BACK)).toBeNull();
    },
  );
});

describe('what the server is called', () => {
  const identity = (view: View): Scope => card(view, 'Server identity');
  const servingPreferences =
    (preferences: () => ServerPreferences, save: () => Response): Answer =>
    (call) =>
      call.path !== '/api/server/preferences'
        ? undefined
        : call.method === 'GET'
          ? adminJson(preferences())
          : save();
  const ok = (): Response => new Response(null, { status: 204 });

  test('is there again, sent once, and ended by the save', async () => {
    const first = await open('overview');
    await person().type(field(identity(first), 'Server display name'), ' Türkiye');
    closed(first);
    const again = await open('overview');
    expect(field(identity(again), 'Server display name').value).toBe('Purlay Türkiye');
    expect(identity(again).getByText(BACK)).toBeDefined();
    await person().click(identity(again).getByRole('button', { name: 'Save settings' }));
    await settle();
    expect(writes(again).map((call) => call.body)).toEqual([
      { displayName: 'Purlay Türkiye', supportUrl: null },
    ]);
    expect(identity(again).queryByText(BACK)).toBeNull();
    closed(again);
    expect(field(identity(await open('overview')), 'Server display name').value).toBe('Purlay');
  });

  test('a refused save keeps it', async () => {
    const first = await open(
      'overview',
      servingPreferences(() => ADMIN_PREFERENCES, adminError),
    );
    await person().type(field(identity(first), 'Server display name'), '!');
    await person().click(identity(first).getByRole('button', { name: 'Save settings' }));
    await settle();
    closed(first);
    expect(field(identity(await open('overview')), 'Server display name').value).toBe('Purlay!');
  });

  test('Clear lets go why it was not saved too', async () => {
    const first = await open('overview');
    await person().type(field(identity(first), 'Server display name'), '!');
    closed(first);
    const again = identity(
      await open(
        'overview',
        servingPreferences(() => ADMIN_PREFERENCES, adminError),
      ),
    );
    await press(again, 'Save settings');
    expect(again.getByRole('alert')).toBeDefined();
    await press(again, 'Clear');
    expect(again.queryAllByRole('alert').length).toBe(0);
  });

  test('another administrator’s change is said before anything is sent, and a field not touched is theirs', async () => {
    let preferences: ServerPreferences = ADMIN_PREFERENCES;
    const view = await open(
      'overview',
      servingPreferences(() => preferences, ok),
    );
    await person().type(field(identity(view), 'Server display name'), '!');
    preferences = {
      ...ADMIN_PREFERENCES,
      displayName: 'Theirs',
      supportUrl: 'https://help.example',
    };
    await person().click(identity(view).getByRole('button', { name: 'Save settings' }));
    await settle();
    expect(writes(view)).toEqual([]);
    expect(identity(view).getByText(NOT_SAVED)).toBeDefined();
    expect(field(identity(view), 'Server display name').value).toBe('Purlay!');
    await person().click(identity(view).getByRole('button', { name: 'Save settings' }));
    await settle();
    expect(writes(view).map((call) => call.body)).toEqual([
      { displayName: 'Purlay!', supportUrl: 'https://help.example' },
    ]);
  });

  test('is read anew as its page is opened again', async () => {
    let preferences: ServerPreferences = ADMIN_PREFERENCES;
    const view = await open(
      'overview',
      servingPreferences(() => preferences, ok),
    );
    preferences = { ...ADMIN_PREFERENCES, displayName: 'Theirs' };
    await person().click(view.getByRole('link', { name: 'Identity and security' }));
    await settle();
    await person().click(view.getByRole('link', { name: 'Overview' }));
    await settle();
    expect(field(identity(view), 'Server display name').value).toBe('Theirs');
  });

  test('who may sign up is not kept: it decides who gets in', async () => {
    const domains = 'Allowed email domains';
    const policy = (view: View): Scope => card(view, 'New account admission');
    const first = await open('security');
    fill(policy(first), domains, 'elsewhere.example');
    closed(first);
    const again = await open('security');
    expect(field(policy(again), domains).value).toBe('');
    expect(policy(again).queryByText(BACK)).toBeNull();
  });
});
