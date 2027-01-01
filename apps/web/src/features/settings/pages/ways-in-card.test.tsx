/**
 * *How you sign in* (D-507, D-562), through the real frame at the page's address: every way in with what is known of it and
 * nothing in the place of what is not; the outside accounts of it, since when each is
 * linked and what the person may do about it, and removing one — the proof it asks for, each refusal said where it
 * belongs, what is forgotten, and where the focus goes when the row and its button are gone.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { MySignIn, RemoveIdentityRequest } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { anApi } from '../../../testing/fake-api';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

type Scope = BoundFunctions<typeof queries>;
type View = Awaited<ReturnType<typeof renderApp>>;

const PASSWORD = 'analytical engine 1843';
const YOUR_PASSWORD = 'Your password';
const EITHER_CODE = 'Code from the app, or a backup code';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** An account GitHub and Google both sign in to, either of which may go. */
const signIn = (overrides: Partial<MySignIn> = {}): MySignIn => ({
  email: 'ada@example.test',
  emailLinks: true,
  hasPassword: false,
  github: { login: 'ada-gh' },
  oidc: false,
  google: true,
  twoFactor: false,
  twoFactorRequired: false,
  linked: [
    {
      provider: 'google',
      linkedAt: '2026-11-18T08:00:00.000Z',
      removable: true,
      leavesOnlyEmailLink: false,
    },
    {
      provider: 'github',
      linkedAt: '2026-10-03T08:00:00.000Z',
      removable: true,
      leavesOnlyEmailLink: false,
    },
  ],
  ...overrides,
});

const WITHOUT_GITHUB: Partial<MySignIn> = {
  github: null,
  linked: [
    {
      provider: 'google',
      linkedAt: '2026-11-18T08:00:00.000Z',
      removable: true,
      leavesOnlyEmailLink: true,
    },
  ],
};

const WITHOUT_GOOGLE: Partial<MySignIn> = {
  google: false,
  linked: [
    {
      provider: 'github',
      linkedAt: '2026-10-03T08:00:00.000Z',
      removable: true,
      leavesOnlyEmailLink: true,
    },
  ],
};

const refused = (
  code: ConstructorParameters<typeof ApiError>[1],
  status: number,
  fields: Record<string, string> = {},
  retryAfter: number | null = null,
): ApiError =>
  new ApiError(status, code, 'no', fields, undefined, [], null, null, null, retryAfter);

const open = async (api: Partial<Api>, locale: 'en' | 'tr' = 'en'): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    { path: '/w/acme/settings/account', api: aSignedInApi(api), locale },
  );
  await settle();
  await view.findByRole('heading', {
    level: 1,
    name: locale === 'en' ? 'Sessions & account' : 'Oturumlar ve hesap',
  });
  return view;
};

const card = (view: View, name = 'How you sign in'): Scope =>
  within(view.getByRole('region', { name }));

const press = async (scope: Scope, name: string): Promise<void> => {
  await person().click(scope.getByRole('button', { name }));
  await settle();
};

const field = (scope: Scope, name: string): HTMLInputElement =>
  scope.getByLabelText<HTMLInputElement>(name);

const type = async (scope: Scope, name: string, text: string): Promise<void> => {
  await person().type(field(scope, name), text);
};

/** The card open with the question about GitHub asked, and what was sent and answered since. */
const asking = async (
  account: MySignIn,
  answer: (request: RemoveIdentityRequest) => Promise<void>,
  more: Partial<Api> = {},
): Promise<{
  readonly view: View;
  readonly dialog: () => Scope;
  readonly sent: RemoveIdentityRequest[];
  readonly reads: () => number;
}> => {
  const sent: RemoveIdentityRequest[] = [];
  let reads = 0;
  let removed = false;
  const view = await open({
    mySignIn: () => {
      reads += 1;
      return Promise.resolve(removed ? { ...account, ...WITHOUT_GITHUB } : account);
    },
    removeMyIdentity: async (request) => {
      sent.push(request);
      await answer(request);
      removed = true;
    },
    ...more,
  });
  await press(card(view), 'Remove GitHub…');
  return {
    view,
    dialog: () => within(view.getByRole('dialog', { name: 'Remove GitHub?' })),
    sent,
    reads: () => reads,
  };
};

const done = (): Promise<void> => Promise.resolve();

describe('the outside accounts on the card (D-507)', () => {
  test('each says since when it is linked and has its own Remove, described by its row', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn()) });
    const rows = card(view);
    expect(rows.getByText('Linked on Oct 3, 2026.')).toBeDefined();
    const google = rows.getByRole('button', { name: 'Remove Google…' });
    const described = document.getElementById(google.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('GoogleLinked on Nov 18, 2026.');
    expect(rows.getAllByRole('button')).toHaveLength(2);
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('in Turkish too', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn()) }, 'tr');
    const rows = card(view, 'Nasıl oturum açıyorsunuz');
    expect(rows.getByText('3 Eki 2026 tarihinde bağlandı.')).toBeDefined();
    await press(rows, 'GitHub bağlantısını kaldır…');
    const dialog = within(view.getByRole('dialog', { name: 'GitHub kaldırılsın mı?' }));
    expect(dialog.getByRole('button', { name: 'GitHub bağlantısını kaldır' })).toBeDefined();
    view.unmount();
  });

  test('the only way in says so and has no button; single sign-on says whom to ask', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve(
          signIn({
            emailLinks: false,
            google: false,
            linked: [
              {
                provider: 'github',
                linkedAt: '2026-10-03T08:00:00.000Z',
                removable: false,
                leavesOnlyEmailLink: false,
              },
            ],
          }),
        ),
    });
    expect(
      card(view).getByText('This is the only way into your account, so it cannot be removed.'),
    ).toBeDefined();
    expect(card(view).queryByRole('button')).toBeNull();
    view.unmount();

    const company = await open({
      mySignIn: () =>
        Promise.resolve(
          signIn({
            emailLinks: false,
            github: null,
            google: false,
            oidc: true,
            linked: [
              {
                provider: 'oidc',
                linkedAt: '2026-10-03T08:00:00.000Z',
                removable: false,
                leavesOnlyEmailLink: false,
              },
            ],
          }),
        ),
    });
    expect(
      card(company).getByText(/Only an administrator of this server can change that\.$/),
    ).toBeDefined();
    expect(card(company).queryByRole('button')).toBeNull();
    company.unmount();
  });

  test('a server that does not say what is linked gets the rows with nothing said of them', async () => {
    const older = signIn();
    delete older.linked;
    const view = await open({ mySignIn: () => Promise.resolve(older) });
    expect(card(view).getByText('ada-gh')).toBeDefined();
    expect(card(view).getByText('Google')).toBeDefined();
    expect(card(view).queryByText(/Linked|Last sign-in|only way/)).toBeNull();
    expect(card(view).queryByRole('button')).toBeNull();
    view.unmount();
  });
});

describe('what is known of each way in (D-562)', () => {
  const words = (view: View): (string | null)[] =>
    card(view)
      .getAllByRole('listitem')
      .map((row) => row.textContent);

  const EVERY_WAY: Partial<MySignIn> = {
    hasPassword: true,
    passwordSignIn: true,
    passwordChosenAt: '2026-11-12T08:00:00.000Z',
    passwordLastSignInAt: '2026-12-19T18:04:00.000Z',
    emailLastSignInAt: '2026-10-14T08:00:00.000Z',
    linked: [
      {
        provider: 'google',
        linkedAt: '2026-11-18T08:00:00.000Z',
        removable: true,
        leavesOnlyEmailLink: false,
      },
      {
        provider: 'github',
        linkedAt: '2026-06-18T08:00:00.000Z',
        lastSignInAt: '2026-12-08T08:00:00.000Z',
        removable: true,
        leavesOnlyEmailLink: false,
      },
    ],
  };

  test('the days each way last signed in are said on its own row, and a day not known leaves no trace', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn(EVERY_WAY)) });
    expect(words(view)).toEqual([
      'Email addressada@example.testSign-in links and security emails go to this address. Last sign-in with a link: Oct 14, 2026',
      'PasswordChosen on Nov 12, 2026. Last sign-in: Dec 19, 2026Change…',
      'GoogleLinked on Nov 18, 2026.Remove…',
      'GitHubada-ghLinked on Jun 18, 2026. Last sign-in: Dec 8, 2026Remove…',
    ]);
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('in Turkish, the days and the words of the picture', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn(EVERY_WAY)) }, 'tr');
    const rows = card(view, 'Nasıl oturum açıyorsunuz');
    expect(
      rows.getByText('12 Kas 2026 tarihinde belirlendi. Son giriş: 19 Ara 2026'),
    ).toBeDefined();
    expect(
      rows.getByText(
        'Oturum açma bağlantıları ve güvenlik e-postaları buraya gelir. Bağlantıyla son giriş: 14 Eki 2026',
      ),
    ).toBeDefined();
    expect(rows.getByRole('button', { name: 'Parolayı değiştir…' })).toBeDefined();
    view.unmount();
  });

  test('an account from before the days were kept says none, and makes none up', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ hasPassword: true, passwordSignIn: true })),
    });
    expect(words(view)[1]).toBe('PasswordChange…');
    expect(card(view).queryByText(/Last sign-in|Invalid|1970/)).toBeNull();
    view.unmount();
  });

  test('a password the server does not take now is said, and can still be changed', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ hasPassword: true, passwordSignIn: false })),
    });
    expect(
      card(view).getByText('This server does not take passwords at the moment.'),
    ).toBeDefined();
    expect(card(view).getByRole('button', { name: 'Change password…' })).toBeDefined();
    view.unmount();
  });

  test('the only way in points to the password where one may be set, and a long name is shown whole', async () => {
    const login = 'sukru-can-gokceoglu-yildirimoglu-istanbul-tasarim';
    const view = await open({
      mySignIn: () =>
        Promise.resolve(
          signIn({
            email: 'sukru.can.gokceoglu.yildirimoglu@tasarim-atolyesi.example.test',
            emailLinks: false,
            passwordAfterLetter: true,
            google: false,
            github: { login },
            linked: [
              {
                provider: 'github',
                linkedAt: '2026-10-03T08:00:00.000Z',
                removable: false,
                leavesOnlyEmailLink: false,
              },
            ],
          }),
        ),
    });
    expect(
      card(view).getByText(
        'This is the only way into your account, so it cannot be removed. Set a password first.',
      ),
    ).toBeDefined();
    expect(card(view).getByText(login).className).toContain('wrap-anywhere');
    expect(card(view).getByRole('button', { name: 'Set password…' })).toBeDefined();
    expect(card(view).getAllByRole('button')).toHaveLength(1);
    view.unmount();
  });
});

describe('removing one (D-507)', () => {
  test('says what goes and what stays; without a password there is nothing to fill in; the focus ends on the rows', async () => {
    const { view, dialog, sent } = await asking(signIn(), done);
    expect(
      dialog().getByText(
        /^GitHub will no longer sign you in, and your other devices are signed out\./,
      ),
    ).toBeDefined();
    expect(dialog().getByText('Signing in with GitHub again links it again.')).toBeDefined();
    expect(dialog().queryByRole('textbox')).toBeNull();
    await expectNoAxeViolations(view.getByRole('dialog'));

    await press(dialog(), 'Remove GitHub');
    expect(sent).toEqual([{ provider: 'github' }]);
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText('GitHub was removed. Your other devices were signed out.')).toBeDefined();
    expect(card(view).queryByText('ada-gh')).toBeNull();
    expectFocusOn(card(view).getByRole('list', { name: 'How you sign in' }));
    view.unmount();
  });

  test('the devices are read again, since the others are signed out', async () => {
    let reads = 0;
    const { view, dialog } = await asking(signIn(), done, {
      mySessions: async () => {
        reads += 1;
        return await anApi().mySessions();
      },
    });
    const before = reads;
    await press(dialog(), 'Remove GitHub');
    expect([before, reads]).toEqual([1, 2]);
    view.unmount();
  });

  test('says that creating issues as the person goes on, to whoever allowed it, and only about GitHub', async () => {
    const said = /Purlay may still create issues as you/;
    const { view, dialog } = await asking(signIn(), done, {
      githubApp: () =>
        Promise.resolve({
          available: true,
          installation: null,
          authorization: { login: 'ada-gh' },
        }),
    });
    expect(dialog().getByText(said)).toBeDefined();
    await press(dialog(), 'Cancel');
    await press(card(view), 'Remove Google…');
    expect(within(view.getByRole('dialog')).queryByText(said)).toBeNull();
    view.unmount();

    const without = await asking(signIn(), done);
    expect(without.dialog().queryByText(said)).toBeNull();
    without.view.unmount();
  });

  test('asks for the password, and offers the second step where it is off', async () => {
    const { view, dialog, sent } = await asking(signIn({ hasPassword: true }), done);
    expect(dialog().getByText(/Turn on two-step verification below/)).toBeDefined();
    expect(dialog().queryByLabelText(EITHER_CODE)).toBeNull();
    await type(dialog(), YOUR_PASSWORD, PASSWORD);
    // The form's own button, though it stands in the footer: Enter in the field presses it.
    const submit = dialog().getByRole<HTMLButtonElement>('button', { name: 'Remove GitHub' });
    expect(submit.type).toBe('submit');
    expect(submit.form === field(dialog(), YOUR_PASSWORD).form).toBe(true);
    await press(dialog(), 'Remove GitHub');
    expect(sent).toEqual([{ provider: 'github', password: PASSWORD }]);
    view.unmount();
  });

  test('with the step on it asks for both: nothing is sent unfilled, and a code’s spaces are not part of it', async () => {
    const account = signIn({ hasPassword: true, twoFactor: true });
    const { view, dialog, sent } = await asking(account, done);
    expect(dialog().queryByText(/Turn on two-step verification/)).toBeNull();
    await press(dialog(), 'Remove GitHub');
    expect(dialog().getByText('Enter your password.')).toBeDefined();
    expect(dialog().getByText('Enter the code.')).toBeDefined();
    expect(sent).toEqual([]);
    await expectNoAxeViolations(view.getByRole('dialog'));

    await type(dialog(), YOUR_PASSWORD, PASSWORD);
    await type(dialog(), EITHER_CODE, '123 456');
    await press(dialog(), 'Remove GitHub');
    expect(sent).toEqual([{ provider: 'github', password: PASSWORD, code: '123456' }]);
    view.unmount();
  });

  test('a wrong password and a wrong code are each said under their field, and what was typed stays', async () => {
    const account = signIn({ hasPassword: true, twoFactor: true });
    const { view, dialog } = await asking(account, () =>
      Promise.reject(refused('VALIDATION_FAILED', 400, { password: 'no', code: 'no' })),
    );
    await type(dialog(), YOUR_PASSWORD, 'not this one');
    await type(dialog(), EITHER_CODE, '000000');
    await press(dialog(), 'Remove GitHub');
    for (const [name, words] of [
      [YOUR_PASSWORD, 'That is not your password.'],
      [EITHER_CODE, 'That code is not right, or it was used already.'],
    ] as const) {
      const input = field(dialog(), name);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const said = (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      expect(said).toContain(words);
    }
    expect(field(dialog(), YOUR_PASSWORD).value).toBe('not this one');
    expect(field(dialog(), EITHER_CODE).value).toBe('000000');
    view.unmount();
  });

  test('what was typed is forgotten once it is used: the next question starts empty', async () => {
    const account = signIn({ hasPassword: true, twoFactor: true });
    const { view, dialog } = await asking(account, done);
    await type(dialog(), YOUR_PASSWORD, PASSWORD);
    await type(dialog(), EITHER_CODE, '123456');
    await press(dialog(), 'Remove GitHub');
    await press(card(view), 'Remove Google…');
    const next = within(view.getByRole('dialog', { name: 'Remove Google?' }));
    expect(field(next, YOUR_PASSWORD).value).toBe('');
    expect(field(next, EITHER_CODE).value).toBe('');
    view.unmount();
  });

  test('Cancel sends nothing and forgets what was typed', async () => {
    const { view, dialog, sent } = await asking(signIn({ hasPassword: true }), done);
    await type(dialog(), YOUR_PASSWORD, PASSWORD);
    await press(dialog(), 'Cancel');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
    await press(card(view), 'Remove GitHub…');
    expect(field(dialog(), YOUR_PASSWORD).value).toBe('');
    view.unmount();
  });

  test('a session too old is told to sign in again, with the way to it', async () => {
    let signedOut = false;
    const { view, dialog } = await asking(
      signIn(),
      () => Promise.reject(refused('REAUTHENTICATION_REQUIRED', 403)),
      {
        me: () =>
          signedOut
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
            : Promise.resolve(aSession()),
        signOut: () => {
          signedOut = true;
          return Promise.resolve();
        },
      },
    );
    await press(dialog(), 'Remove GitHub');
    expect(dialog().getByRole('alert').textContent).toContain('sign in again first');
    await press(dialog(), 'Sign out to sign in again');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    view.unmount();
  });

  test.each([
    {
      name: 'nothing else signs in any more',
      failure: refused('LAST_WAY_IN', 409),
      words: 'Nothing else signs in to your account any more, so GitHub was not removed.',
      readAgain: true,
    },
    {
      name: 'too many tries',
      failure: refused('RATE_LIMITED', 429, {}, 180),
      words: 'Too many attempts. Try again in 3 minutes.',
      readAgain: true,
    },
    {
      name: 'many people signing in at once',
      failure: new ApiError(
        429,
        'RATE_LIMITED',
        'no',
        {},
        undefined,
        [],
        null,
        null,
        'many-signing-in',
        15,
      ),
      words: 'Many people are signing in right now. Try again in 15 seconds.',
      readAgain: true,
    },
    {
      name: 'the server failed',
      failure: refused('INTERNAL', 500),
      words: 'GitHub was not removed.',
      readAgain: false,
    },
    {
      name: 'the network failed',
      failure: new TypeError('Failed to fetch'),
      words: 'GitHub was not removed.',
      readAgain: false,
    },
  ])(
    '$name: said over the buttons, and the question stays',
    async ({ failure, words, readAgain }) => {
      const { view, dialog, reads } = await asking(signIn(), () => Promise.reject(failure));
      const before = reads();
      await press(dialog(), 'Remove GitHub');
      expect(dialog().getByRole('alert').textContent).toStartWith(words);
      expect(reads() > before).toBe(readAgain);
      await press(dialog(), 'Cancel');
      expect(card(view).getByText('ada-gh')).toBeDefined();
      view.unmount();
    },
  );

  test('one that is gone already is what was asked for', async () => {
    const account = signIn();
    let gone = false;
    const { view, dialog } = await asking(
      account,
      () => {
        gone = true;
        return Promise.reject(refused('IDENTITY_NOT_LINKED', 404));
      },
      { mySignIn: () => Promise.resolve(gone ? { ...account, ...WITHOUT_GITHUB } : account) },
    );
    await press(dialog(), 'Remove GitHub');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(card(view).queryByText('ada-gh')).toBeNull();
    // Nothing was done now, so no device is said to be signed out.
    expect(view.getByText('GitHub is no longer linked to your account.')).toBeDefined();
    expect(view.queryByText(/were signed out/)).toBeNull();
    view.unmount();
  });

  test('says which address the link goes to where nothing else will sign in, and only there', async () => {
    const words = /After that, you sign in only with a link sent to ada@example\.test\./;
    const alone = await asking(signIn(WITHOUT_GOOGLE), done);
    expect(alone.dialog().getByText(words)).toBeDefined();
    alone.view.unmount();
    const beside = await asking(signIn(), done);
    expect(beside.dialog().queryByText(words)).toBeNull();
    beside.view.unmount();
  });

  test('while it is under way the question cannot be closed, or sent twice', async () => {
    const answer = Promise.withResolvers<undefined>();
    const { view, dialog, sent } = await asking(signIn(), async () => {
      await answer.promise;
    });
    await press(dialog(), 'Remove GitHub');
    const submit = dialog().getByRole('button', { name: /Remove GitHub/ });
    expect(submit.getAttribute('aria-busy')).toBe('true');
    expect(dialog().getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    await person().keyboard('{Escape}');
    await person().click(submit);
    await settle();
    expect(view.queryByRole('dialog')).not.toBeNull();
    expect(sent).toHaveLength(1);
    answer.resolve(undefined);
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
});
