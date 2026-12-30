/**
 * Where the console asks for a recent sign-in (D-517): said when a form or a question opens, before anything is typed, and
 * said again beside a form that keeps what was typed when the server refuses; the ways to take access away are not asked it.
 */
import { describe, expect, test } from 'bun:test';
import { act, within, type BoundFunctions, type queries } from '@testing-library/react';
import type { MySignIn, ServerSettingsAnswer, ServerUser } from '@purlay/types';
import { ApiError } from '../../data/errors';
import {
  ADMIN_SETTINGS,
  ADMIN_USER,
  adminJson,
  renderAdministration,
  type AdministrationCall,
} from '../../testing/administration';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSession } from '../../testing/fixtures';
import { person } from '../../testing/user';

installDom();

type View = Awaited<ReturnType<typeof renderAdministration>>;
type Scope = BoundFunctions<typeof queries>;

const TITLE = 'Sign in again to make this change';
const REFUSED = /^Nothing was changed: you signed in more than 15 minutes ago/;
const WAY_BACK = 'bun run admin:reset-password <your address>';

const signIn = (recentSignInSeconds?: number): MySignIn => ({
  email: 'ada@example.test',
  emailLinks: false,
  hasPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
  ...(recentSignInSeconds === undefined ? {} : { recentSignInSeconds }),
});

const CONNECTED: ServerSettingsAnswer = {
  ...ADMIN_SETTINGS,
  settings: {
    ...ADMIN_SETTINGS.settings,
    github: { clientId: 'Iv1.abc123', clientSecret: { set: true } },
    oidc: {
      issuer: 'https://id.example.test',
      clientId: 'purlay',
      clientSecret: { set: true },
      name: null,
    },
    google: { clientId: 'google-client', clientSecret: { set: true } },
    smtp: {
      address: { set: true, host: 'smtp://mail.example.test:587' },
      from: 'purlay@example.test',
      allowPlaintext: false,
    },
  },
  channels: { github: true, email: true, oidc: true, google: true },
  linksWithoutMail: true,
};

const OTHER: ServerUser = {
  ...ADMIN_USER,
  id: '00000000-0000-4000-8000-0000000000a2',
  displayName: 'Grace Hopper',
  twoFactor: true,
};

const tooOld = (): Response =>
  adminJson({ error: { code: 'REAUTHENTICATION_REQUIRED', message: 'Sign in again.' } }, 403);

const open = async (
  section: string,
  mySignIn: () => Promise<MySignIn>,
  {
    settings = CONNECTED,
    refuse = false,
  }: { readonly settings?: ServerSettingsAnswer; readonly refuse?: boolean } = {},
): Promise<View> =>
  await renderAdministration(
    section,
    (call: AdministrationCall) => {
      if (call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [OTHER], nextCursor: null });
      return refuse && call.method !== 'GET' ? tooOld() : undefined;
    },
    { settings, api: { mySignIn } },
  );

const card = async (view: View, name: string): Promise<Scope> =>
  within(await view.findByRole('region', { name }));

const changes = (view: View): readonly AdministrationCall[] =>
  view.calls.filter((call) => call.method !== 'GET');

const CARDS = [
  ['security', 'Sign in with GitHub', 'Replace credentials', 'Client secret'],
  ['security', 'Sign in with Google', 'Replace credentials', 'Client secret'],
  ['security', 'Single sign-on', 'Replace provider', 'Client secret'],
  ['email', 'E-mail', 'Replace mail server', 'Sender'],
] as const;

describe('a form of a way in or of the mail server', () => {
  test.each(CARDS)(
    '%s, %s: opened to an older sign-in it says so in place of the fields, and Cancel puts it away',
    async (section, name, replace, field) => {
      const view = await open(section, () => Promise.resolve(signIn(0)));
      const scope = await card(view, name);
      await person().click(scope.getByRole('button', { name: replace }));
      expect(await scope.findByText(TITLE)).toBeDefined();
      expect(scope.getByText(WAY_BACK)).toBeDefined();
      expect(scope.getByRole('button', { name: 'Sign in again' })).toBeDefined();
      expect(scope.queryByLabelText(field)).toBeNull();
      await expectNoAxeViolations(view.getByRole('main'));
      await person().click(scope.getByRole('button', { name: 'Cancel' }));
      expect(scope.queryByText(TITLE)).toBeNull();
      expect(scope.getByRole('button', { name: replace })).toBeDefined();
      view.unmount();
    },
  );

  test.each([
    ['a recent sign-in', (): Promise<MySignIn> => Promise.resolve(signIn(600))],
    ['a server that does not say', (): Promise<MySignIn> => Promise.resolve(signIn())],
    [
      'an answer that did not come',
      (): Promise<MySignIn> => Promise.reject(new ApiError(500, 'INTERNAL', 'x')),
    ],
  ])('%s: the form opens as it is', async (_name, mySignIn) => {
    const view = await open('email', mySignIn);
    const scope = await card(view, 'E-mail');
    await person().click(scope.getByRole('button', { name: 'Replace mail server' }));
    expect(await scope.findByLabelText('Sender')).toBeDefined();
    expect(scope.queryByText(TITLE)).toBeNull();
    view.unmount();
  });

  test('a card that stands open by itself waits for the answer, then says it, with nothing to cancel', async () => {
    let answer: (value: MySignIn) => void = () => undefined;
    const view = await open(
      'email',
      () =>
        new Promise<MySignIn>((resolve) => {
          answer = resolve;
        }),
      { settings: { ...ADMIN_SETTINGS, needsReentry: ['smtp'] } },
    );
    const scope = await card(view, 'E-mail');
    expect(scope.queryByLabelText('Sender')).toBeNull();
    expect(scope.queryByText(TITLE)).toBeNull();
    await act(async () => {
      answer(signIn(0));
      await Promise.resolve();
    });
    expect(await scope.findByText(TITLE)).toBeDefined();
    expect(scope.queryByRole('button', { name: 'Cancel' })).toBeNull();
    view.unmount();
  });

  test('refused at the saving it keeps what was typed, says it is cleared by signing in, and offers that and not another try', async () => {
    const view = await open('security', () => Promise.resolve(signIn(600)), { refuse: true });
    const scope = await card(view, 'Sign in with GitHub');
    await person().click(scope.getByRole('button', { name: 'Replace credentials' }));
    await person().type(await scope.findByLabelText('Client secret'), 'typed-by-hand');
    await person().click(scope.getByRole('button', { name: 'Try the connection and save' }));
    const said = within(await scope.findByRole('alert'));
    expect(said.getByText(REFUSED)).toBeDefined();
    expect(said.getByText(/^What you typed stays here until you leave this page/)).toBeDefined();
    expect(said.getByText(WAY_BACK)).toBeDefined();
    expect(said.getByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(scope.getByLabelText('Client secret')).toHaveProperty('value', 'typed-by-hand');
    expect(scope.getByRole('button', { name: 'Try the connection and save' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(changes(view)).toHaveLength(1);
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('Sign in again ends this session and goes to the sign-in screen', async () => {
    let signedOut = false;
    const view = await renderAdministration('email', undefined, {
      settings: CONNECTED,
      api: {
        mySignIn: () => Promise.resolve(signIn(0)),
        me: () =>
          signedOut
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.'))
            : Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
        signOut: () => {
          signedOut = true;
          return Promise.resolve();
        },
      },
    });
    const scope = await card(view, 'E-mail');
    await person().click(scope.getByRole('button', { name: 'Replace mail server' }));
    await person().click(await scope.findByRole('button', { name: 'Sign in again' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(signedOut).toBe(true);
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    view.unmount();
  });
});

describe('the question before a way in is disconnected', () => {
  const ask = async (view: View): Promise<Scope> => {
    const scope = await card(view, 'E-mail');
    await person().click(scope.getByRole('button', { name: 'Disconnect' }));
    return within(await view.findByRole('dialog'));
  };

  test('an older sign-in is offered the sign-in and not the button', async () => {
    const view = await open('email', () => Promise.resolve(signIn(0)));
    const dialog = await ask(view);
    expect(await dialog.findByText(TITLE)).toBeDefined();
    expect(dialog.getByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    view.unmount();
  });

  test('refused after it was confirmed, it says nothing was changed and offers the sign-in once', async () => {
    const view = await open('email', () => Promise.resolve(signIn(600)), { refuse: true });
    const dialog = await ask(view);
    await person().click(dialog.getByRole('button', { name: 'Disconnect' }));
    expect(await dialog.findByText(REFUSED)).toBeDefined();
    expect(dialog.queryByText(/^What you typed/)).toBeNull();
    expect(dialog.getAllByRole('button', { name: 'Sign in again' })).toHaveLength(1);
    expect(dialog.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    view.unmount();
  });
});

describe('letting passwords sign in where they did not', () => {
  const PASSWORDS_OFF: ServerSettingsAnswer = {
    ...CONNECTED,
    settings: { ...CONNECTED.settings, passwordSignIn: false },
  };
  const on = (scope: Scope): HTMLElement => scope.getByRole('radio', { name: /^On/ });

  test('chosen from an older sign-in it says so, sends nothing, and Cancel puts it away', async () => {
    const view = await open('security', () => Promise.resolve(signIn(0)), {
      settings: PASSWORDS_OFF,
    });
    const scope = await card(view, 'How people sign in');
    expect(scope.queryByText(TITLE)).toBeNull();
    await person().click(on(scope));
    expect(await scope.findByText(TITLE)).toBeDefined();
    expect(scope.getByText(WAY_BACK)).toBeDefined();
    expect(scope.getByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(scope.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    expect(changes(view)).toHaveLength(0);
    await expectNoAxeViolations(view.getByRole('main'));
    await person().click(scope.getByRole('button', { name: 'Cancel' }));
    expect(scope.queryByText(TITLE)).toBeNull();
    expect(on(scope)).toHaveProperty('checked', false);
    view.unmount();
  });

  test('refused by the server it says nothing was changed, and offers the sign-in', async () => {
    const view = await open('security', () => Promise.resolve(signIn(600)), {
      settings: PASSWORDS_OFF,
      refuse: true,
    });
    const scope = await card(view, 'How people sign in');
    await person().click(on(scope));
    await person().click(scope.getByRole('button', { name: 'Save' }));
    expect(await scope.findByText(REFUSED)).toBeDefined();
    expect(scope.getAllByRole('button', { name: 'Sign in again' })).toHaveLength(1);
    expect(scope.getByText('Not saved yet.')).toBeDefined();
    view.unmount();
  });

  test.each([
    ['turning them off', CONNECTED, /^Off/, { passwordSignIn: false }],
    ['requiring two-step verification', PASSWORDS_OFF, /^Required/, { requireTwoFactor: true }],
  ])('%s is sent whatever the sign-in', async (_name, settings, choice, sent) => {
    const view = await open('security', () => Promise.resolve(signIn(0)), { settings });
    const scope = await card(view, 'How people sign in');
    await person().click(scope.getByRole('radio', { name: choice }));
    await person().click(scope.getByRole('button', { name: 'Save' }));
    expect(changes(view).map((call) => call.body)).toEqual([sent]);
    expect(scope.queryByText(TITLE)).toBeNull();
    view.unmount();
  });
});

describe('the question before an account is changed', () => {
  const ask = async (view: View, action: string): Promise<Scope> => {
    await person().click(await view.findByRole('button', { name: action }));
    return within(await view.findByRole('dialog'));
  };

  test.each(['Grant administrator access', 'Turn off two-step verification'])(
    '%s asks an older sign-in to sign in again',
    async (action) => {
      const view = await open('users', () => Promise.resolve(signIn(0)));
      const dialog = await ask(view, action);
      expect(dialog.getByText(TITLE)).toBeDefined();
      expect(dialog.getByRole('button', { name: 'Sign in again' })).toBeDefined();
      expect(dialog.queryByRole('button', { name: action })).toBeNull();
      expect(changes(view)).toHaveLength(0);
      view.unmount();
    },
  );

  test.each(['Sign out everywhere', 'Suspend'])(
    '%s takes access away and is offered whatever the sign-in',
    async (action) => {
      const view = await open('users', () => Promise.resolve(signIn(0)));
      const dialog = await ask(view, action);
      expect(dialog.queryByText(TITLE)).toBeNull();
      expect(dialog.getByRole('button', { name: action })).toBeDefined();
      view.unmount();
    },
  );

  test('refused after it was confirmed, the question stays and offers the sign-in', async () => {
    const view = await open('users', () => Promise.resolve(signIn(600)), { refuse: true });
    const dialog = await ask(view, 'Grant administrator access');
    await person().click(dialog.getByRole('button', { name: 'Grant administrator access' }));
    expect(await dialog.findByText(REFUSED)).toBeDefined();
    expect(dialog.getByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Grant administrator access' })).toBeNull();
    view.unmount();
  });
});
