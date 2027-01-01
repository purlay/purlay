/**
 * The address on *How you sign in* and the way to another (D-565), through the real frame at the page's address: where the
 * button is and where it is not, what the dialog asks and sends, each refusal said where it belongs, the change that waits
 * with its two buttons, and where the focus goes when the button that was pressed is gone.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { EmailChangeRequest, MySignIn } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

type Scope = BoundFunctions<typeof queries>;
type View = Awaited<ReturnType<typeof renderApp>>;

const NEW = 'ada.lovelace@new.example';
const PASSWORD = 'analytical engine 1843';
const ENTRY = 'Change the email address…';
const TITLE = 'Change your email address';
const WAITING = { email: NEW, expiresAt: '2030-01-01T10:00:00.000Z' };

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const signIn = (overrides: Partial<MySignIn> = {}): MySignIn => ({
  email: 'ada@example.test',
  canChangeEmail: true,
  emailLinks: true,
  hasPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
  linked: [],
  ...overrides,
});

interface Asked {
  readonly view: View;
  readonly card: Scope;
  readonly dialog: () => Scope;
  readonly sent: EmailChangeRequest[];
  readonly reads: () => number;
}

/** The page over a server that keeps the change it was asked for, unless the test answers otherwise. */
const open = async (
  account = signIn(),
  api: Partial<Api> = {},
  locale: 'en' | 'tr' = 'en',
): Promise<Asked> => {
  let now = account;
  let reads = 0;
  const sent: EmailChangeRequest[] = [];
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: '/w/acme/settings/account',
      locale,
      api: aSignedInApi({
        mySignIn: () => {
          reads += 1;
          return Promise.resolve(now);
        },
        giveUpEmailChange: () => {
          now = { ...account };
          Reflect.deleteProperty(now, 'emailChange');
          return Promise.resolve();
        },
        ...api,
        askEmailChange: async (input) => {
          sent.push(input);
          await api.askEmailChange?.(input);
          now = { ...account, emailChange: { ...WAITING, email: input.email } };
        },
      }),
    },
  );
  await settle();
  const region = await view.findByRole('region', {
    name: locale === 'en' ? 'How you sign in' : 'Nasıl oturum açıyorsunuz',
  });
  return {
    view,
    card: within(region),
    dialog: () =>
      within(
        view.getByRole('dialog', {
          name: locale === 'en' ? TITLE : 'E-posta adresinizi değiştirin',
        }),
      ),
    sent,
    reads: () => reads,
  };
};

const press = async (scope: Scope, name: string): Promise<void> => {
  await person().click(scope.getByRole('button', { name }));
  await settle();
};

const fill = async (scope: Scope, label: string, text: string): Promise<void> => {
  const input = scope.getByLabelText(label);
  await person().clear(input);
  await person().type(input, text);
};

const refused = (
  code: ConstructorParameters<typeof ApiError>[1],
  status: number,
  {
    fields = {},
    reason = null,
    retryAfter = null,
  }: { fields?: Record<string, string>; reason?: string | null; retryAfter?: number | null } = {},
): ApiError =>
  new ApiError(status, code, 'no', fields, undefined, [], null, null, reason, retryAfter);

describe('the address and the way to another', () => {
  test.each([
    ['the server says it may not change', { canChangeEmail: false }],
    ['an older server does not say', undefined],
  ])('no button where %s', async (_when, says) => {
    const account = signIn(says);
    if (says === undefined) Reflect.deleteProperty(account, 'canChangeEmail');
    const { view, card } = await open(account);
    expect(card.getByText('ada@example.test')).toBeDefined();
    expect(card.queryByRole('button', { name: ENTRY })).toBeNull();
    view.unmount();
  });

  test('asks for the address and the password, sends both, and then shows what waits', async () => {
    const { view, card, dialog, sent } = await open();
    await press(card, ENTRY);
    expectFocusOn(dialog().getByLabelText('New address'));
    expect(dialog().getByText(/Nothing changes until you open it/)).toBeDefined();
    expect(dialog().queryByLabelText('Code from the app, or a backup code')).toBeNull();
    await expectNoAxeViolations(view.getByRole('dialog'));
    await fill(dialog(), 'New address', `  ${NEW} `);
    await fill(dialog(), 'Your password', PASSWORD);
    await press(dialog(), 'Send the link');

    expect(sent).toEqual([{ email: NEW, password: PASSWORD }]);
    expect(view.queryByRole('dialog')).toBeNull();
    const box = within(card.getByRole('group', { name: 'The change of address that waits' }));
    expect(box.getByText(NEW)).toBeDefined();
    expect(box.getByText('Waiting')).toBeDefined();
    // The address that is true stays, and the row's own button gave way to the box's.
    expect(card.getByText('ada@example.test')).toBeDefined();
    expect(card.queryByRole('button', { name: ENTRY })).toBeNull();
    expectFocusOn(box.getByRole('button', { name: 'Send a new link…' }));
    expect(view.getByText(`We sent a link to ${NEW}.`)).toBeDefined();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('with the second step on, asks for a code and sends it without its spaces', async () => {
    const { view, card, dialog, sent } = await open(signIn({ twoFactor: true }));
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await fill(dialog(), 'Your password', PASSWORD);
    await fill(dialog(), 'Code from the app, or a backup code', '123 456');
    await press(dialog(), 'Send the link');
    expect(sent).toEqual([{ email: NEW, password: PASSWORD, code: '123456' }]);
    view.unmount();
  });

  test('an account without a password is asked for none', async () => {
    const { view, card, dialog, sent } = await open(signIn({ hasPassword: false }));
    await press(card, ENTRY);
    expect(dialog().queryByLabelText('Your password')).toBeNull();
    await fill(dialog(), 'New address', NEW);
    await press(dialog(), 'Send the link');
    expect(sent).toEqual([{ email: NEW }]);
    view.unmount();
  });

  test('nothing is sent while something is missing, or the address is the account’s own', async () => {
    const { view, card, dialog, sent } = await open();
    await press(card, ENTRY);
    await press(dialog(), 'Send the link');
    expect(dialog().getByText('Enter the new address.')).toBeDefined();
    expect(dialog().getByText('Enter your password.')).toBeDefined();
    await fill(dialog(), 'New address', 'ADA@example.test');
    expect(dialog().queryByText('Enter the new address.')).toBeNull();
    await press(dialog(), 'Send the link');
    expect(dialog().getByText('This is your address already.')).toBeDefined();
    expect(sent).toEqual([]);
    view.unmount();
  });

  test.each([
    [
      'the address',
      refused('VALIDATION_FAILED', 400, { fields: { email: 'is not an email address' } }),
      'New address',
      'This is not an email address that can be used here.',
    ],
    [
      'its domain',
      refused('EMAIL_CHANGE_NOT_OFFERED', 409, { reason: 'domain-not-allowed' }),
      'New address',
      'This server does not take accounts with an address of that domain.',
    ],
    [
      'the password',
      refused('VALIDATION_FAILED', 400, { fields: { password: 'is not your password' } }),
      'Your password',
      'That is not your password.',
    ],
  ])('refused for %s: said under its field, and what was typed stays', async (...given) => {
    const [, failure, label, words] = given;
    const { view, card, dialog } = await open(signIn(), {
      askEmailChange: () => Promise.reject(failure),
    });
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await fill(dialog(), 'Your password', PASSWORD);
    await press(dialog(), 'Send the link');
    expect(dialog().getByText(words)).toBeDefined();
    expect(dialog().getByLabelText(label).getAttribute('aria-invalid')).toBe('true');
    expect(dialog().getByLabelText<HTMLInputElement>('New address').value).toBe(NEW);
    view.unmount();
  });

  test.each([
    [
      'an account taken over by an organisation',
      refused('EMAIL_CHANGE_NOT_OFFERED', 409, { reason: 'organisation' }),
      'The address of this account cannot be changed here any more.',
      true,
    ],
    [
      'too many requests',
      refused('RATE_LIMITED', 429, { retryAfter: 600 }),
      'Too many attempts. Try again in 10 minutes.',
      true,
    ],
    ['a server that failed', refused('INTERNAL', 500), 'The link was not sent.', false],
    ['no network', new TypeError('Failed to fetch'), 'The link was not sent.', false],
  ])('%s: said over the buttons', async (_what, failure, words, readAgain) => {
    const { view, card, dialog, reads } = await open(signIn(), {
      askEmailChange: () => Promise.reject(failure),
    });
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await fill(dialog(), 'Your password', PASSWORD);
    const before = reads();
    await press(dialog(), 'Send the link');
    expect(dialog().getByRole('alert').textContent).toStartWith(words);
    expect(reads() > before).toBe(readAgain);
    view.unmount();
  });

  test('a session too old is shown the way to a fresh one, and comes back to this page', async () => {
    let signedOut = false;
    const { view, card, dialog } = await open(signIn({ hasPassword: false }), {
      askEmailChange: () => Promise.reject(refused('REAUTHENTICATION_REQUIRED', 403)),
      me: () =>
        signedOut
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve(aSession()),
      signOut: () => {
        signedOut = true;
        return Promise.resolve();
      },
    });
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await press(dialog(), 'Send the link');
    await press(dialog(), 'Sign out to sign in again');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    expect(window.sessionStorage.getItem('purlay.return')).toContain('"email"');
    window.sessionStorage.clear();
    view.unmount();
  });

  test('Cancel sends nothing, forgets what was typed and gives the focus back', async () => {
    const { view, card, dialog, sent } = await open();
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await press(dialog(), 'Cancel');
    expectFocusOn(card.getByRole('button', { name: ENTRY }));
    await press(card, ENTRY);
    expect(dialog().getByLabelText<HTMLInputElement>('New address').value).toBe('');
    expect(sent).toEqual([]);
    view.unmount();
  });

  test('while it is under way the dialog cannot be closed, or sent twice', async () => {
    const answer = Promise.withResolvers<undefined>();
    const { view, card, dialog, sent } = await open(signIn({ hasPassword: false }), {
      askEmailChange: async () => {
        await answer.promise;
      },
    });
    await press(card, ENTRY);
    await fill(dialog(), 'New address', NEW);
    await press(dialog(), 'Send the link');
    await person().keyboard('{Escape}');
    await person().click(dialog().getByRole('button', { name: /Send the link/ }));
    await settle();
    expect(sent).toHaveLength(1);
    answer.resolve(undefined);
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
});

describe('the change that waits', () => {
  test('a new link is asked for with the address filled in and the proof asked anew', async () => {
    const { view, card, dialog, sent } = await open(signIn({ emailChange: WAITING }));
    await press(card, 'Send a new link…');
    expect(dialog().getByLabelText<HTMLInputElement>('New address').value).toBe(NEW);
    await fill(dialog(), 'Your password', PASSWORD);
    await press(dialog(), 'Send the link');
    expect(sent).toEqual([{ email: NEW, password: PASSWORD }]);
    expectFocusOn(card.getByRole('button', { name: 'Send a new link…' }));
    view.unmount();
  });

  test('given up: the box goes, it is said, and the row’s own button has the focus', async () => {
    const { view, card } = await open(signIn({ emailChange: WAITING }));
    await press(card, 'Give the change up');
    expect(card.queryByText(NEW)).toBeNull();
    expect(view.getByText('The change was given up. Your address stays as it was.')).toBeDefined();
    expectFocusOn(card.getByRole('button', { name: ENTRY }));
    view.unmount();
  });

  test('not given up: it is said why, and the box stays', async () => {
    const { view, card } = await open(signIn({ emailChange: WAITING }), {
      giveUpEmailChange: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    await press(card, 'Give the change up');
    expect(view.getByText(/^The change was not given up\./)).toBeDefined();
    expect(card.getByText(NEW)).toBeDefined();
    expect(
      card.getByRole<HTMLButtonElement>('button', { name: 'Give the change up' }).disabled,
    ).toBe(false);
    view.unmount();
  });

  test('in Turkish, with a long address, whole', async () => {
    const long = `${'karaağaçlıoğlu.'.repeat(3)}nurşen@${'gökçe-yazılım.'.repeat(4)}example`;
    const { view, card } = await open(
      signIn({ emailChange: { ...WAITING, email: long } }),
      {},
      'tr',
    );
    expect(card.getByText(long)).toBeDefined();
    expect(card.getByText('Onay bekliyor')).toBeDefined();
    expect(card.getByRole('button', { name: 'Değişiklikten vazgeç' })).toBeDefined();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });
});
