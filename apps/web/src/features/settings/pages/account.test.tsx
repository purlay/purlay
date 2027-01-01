/**
 * Sessions & account (D-11, D-139 §5, D-146), through the real frame at the page's address: signing
 * out here, signing out everywhere — which asks first — and erasing the account, which asks for the
 * username.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { MySignIn, PasswordByLink } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError, LibraryFailure } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { anApi } from '../../../testing/fake-api';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();
// A page kept to come back to after signing in again (D-546) lives in the tab, which the tests here share.
afterEach(() => {
  window.sessionStorage.clear();
});

/** What `within` answers: the queries, bound to one part of the page. */
type Scope = BoundFunctions<typeof queries>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

type View = Awaited<ReturnType<typeof renderApp>>;

/** The Sessions & account page, loaded: its chunk is lazy, so the heading is waited for. */
const open = async (api: Partial<Api> = {}): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: '/w/acme/settings/account',
      // The page's export card (D-241): nothing exported, unless a test says.
      api: aSignedInApi({ myExports: () => Promise.resolve([]), ...api }),
    },
  );
  await settle();
  await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
  return view;
};

const main = (view: View): Scope => within(view.getByRole('main'));

const here = (view: View): string => view.world.history.stack.at(-1) ?? '';

describe('the page', () => {
  test('is everyone’s: a member opens it too, and it passes the accessibility audit', async () => {
    const session = aSession();
    const view = await open({
      me: () =>
        Promise.resolve({
          ...session,
          memberships: session.memberships.map((m) => ({ ...m, role: 'member' as const })),
        }),
    });
    expect(
      view.getByRole('link', { name: 'Sessions & account' }).getAttribute('aria-current'),
    ).toBe('page');
    // On a phone each button of the danger zone begins where the words above it do: a filled one by its edge.
    for (const name of ['Leave workspace…', 'Delete my account…']) {
      expect(main(view).getByRole('button', { name }).className).not.toContain('-ml-');
    }
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('signs out here without asking, and goes to sign-in without a way Back', async () => {
    let signedOut = false;
    const view = await open({
      me: () =>
        signedOut
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve(aSession()),
      mySessions: () =>
        Promise.resolve({
          data: [
            {
              id: '0199a000-0000-7000-8000-000000000001',
              kind: 'browser',
              name: null,
              createdAt: '2026-09-09T08:00:00.000Z',
              lastUsedAt: '2026-09-12T10:00:00.000Z',
              expiresAt: '2026-10-09T08:00:00.000Z',
              current: true,
            },
          ],
        }),
      signOut: () => {
        signedOut = true;
        return Promise.resolve();
      },
    });
    await person().click(await main(view).findByRole('button', { name: 'Sign out' }));
    await settle();
    expect(signedOut).toBe(true);
    expect(view.world.history.stack).toEqual(['/sign-in']);
    view.unmount();
  });
});

describe('signing out everywhere', () => {
  const counted = (): { asked: string[]; api: Partial<Api> } => {
    const asked: string[] = [];
    return {
      asked,
      api: {
        // Signed out, the session is gone: the sign-in screen does not bounce back.
        me: () =>
          asked.length > 0
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
            : Promise.resolve(aSession()),
        signOut: (): Promise<void> => {
          asked.push('here');
          return Promise.resolve();
        },
        signOutEverywhere: (): Promise<void> => {
          asked.push('everywhere');
          return Promise.resolve();
        },
      },
    };
  };

  test('asks first, and Cancel signs nobody out', async () => {
    const { asked, api } = counted();
    const view = await open(api);
    await person().click(main(view).getByRole('button', { name: 'Sign out everywhere…' }));
    const dialog = view.getByRole('dialog', { name: 'Sign out everywhere?' });
    await expectNoAxeViolations(dialog);
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(asked).toEqual([]);
    expect(here(view)).not.toBe('/sign-in');
    view.unmount();
  });

  test('Cancel gives focus back to the button that opened it', async () => {
    const view = await open(counted().api);
    const trigger = main(view).getByRole('button', { name: 'Sign out everywhere…' });
    act(() => {
      trigger.focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    const dialog = view.getByRole('dialog', { name: 'Sign out everywhere?' });
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await settle();
    expectFocusOn(trigger);
    view.unmount();
  });

  test('confirmed, ends every session and goes to sign-in', async () => {
    const { asked, api } = counted();
    const view = await open(api);
    await person().click(main(view).getByRole('button', { name: 'Sign out everywhere…' }));
    const dialog = view.getByRole('dialog', { name: 'Sign out everywhere?' });
    await person().click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));
    await settle();
    expect(asked).toEqual(['everywhere']);
    expect(view.world.history.stack).toEqual(['/sign-in']);
    view.unmount();
  });

  test('refused, says so and stays', async () => {
    const view = await open({
      signOutEverywhere: () => Promise.reject(new ApiError(500, 'INTERNAL', 'x')),
    });
    await person().click(main(view).getByRole('button', { name: 'Sign out everywhere…' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Sign out everywhere' }),
    );
    expect(await view.findByText(/^Couldn’t sign you out\./)).toBeDefined();
    expect(here(view)).not.toBe('/sign-in');
    view.unmount();
  });
});

describe('erasing the account (D-139 §5)', () => {
  const erasing = async (api: Partial<Api>): Promise<{ view: View; dialog: HTMLElement }> => {
    const view = await open(api);
    await person().click(main(view).getByRole('button', { name: 'Delete my account…' }));
    return { view, dialog: view.getByRole('dialog', { name: 'Delete your account' }) };
  };
  const field = (dialog: HTMLElement): HTMLElement =>
    within(dialog).getByLabelText('Type your username, dogancan, to confirm');

  test('says what goes and what stays, and does nothing until the username is typed', async () => {
    const asked: string[] = [];
    const { view, dialog } = await erasing({
      // Signed out once erased, as the cookie the answer clears makes it.
      me: () =>
        asked.length > 0
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve(aSession()),
      eraseAccount: (confirm) => {
        asked.push(confirm);
        return Promise.resolve();
      },
    });
    expect(dialog.textContent).toContain('What you wrote stays for your team');
    expect(dialog.textContent).not.toContain('stop the deletion');
    const erase = within(dialog).getByRole('button', { name: 'Delete my account' });
    expect(erase).toHaveProperty('disabled', true);
    await person().type(field(dialog), 'dogancaN');
    expect(erase).toHaveProperty('disabled', true);
    await person().clear(field(dialog));
    await person().type(field(dialog), 'dogancan');
    await expectNoAxeViolations(dialog);
    await person().click(erase);
    await settle();
    expect(asked).toEqual(['dogancan']);
    expect(here(view)).toBe('/sign-in?reason=erased');
  });

  test('whose workspaces are being deleted is told that they can no longer stop it', async () => {
    const doomed = ['Research', 'Field notes'].map((name) => ({
      workspace: {
        id: crypto.randomUUID(),
        name,
        slug: name.toLowerCase().replace(' ', '-'),
        avatarUrl: null,
      },
      purgeAt: '2027-01-08T09:00:00.000Z',
    }));
    const { dialog } = await erasing({
      me: () => Promise.resolve({ ...aSession(), scheduledDeletions: doomed }),
    });
    const own = within(dialog).getByText(
      'Once your account is deleted, you can no longer stop the deletion of Research and Field notes. Only another owner, if there is one, still can.',
    );
    // A paragraph of its own, and read out with the dialog.
    const described = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
    expect(described?.contains(own)).toBe(true);
    expect(described?.querySelectorAll('p')).toHaveLength(2);
  });

  test('Enter with another name is told so under the field; Cancel closes and forgets what was typed', async () => {
    const { view, dialog } = await erasing({
      eraseAccount: () => {
        throw new Error('nothing should be erased');
      },
    });
    await person().type(field(dialog), 'somebody{Enter}');
    expect(field(dialog).getAttribute('aria-invalid')).toBe('true');
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    await person().click(main(view).getByRole('button', { name: 'Delete my account…' }));
    const again = view.getByRole('dialog', { name: 'Delete your account' });
    expect((field(again) as HTMLInputElement).value).toBe('');
  });

  test('a session too old is told to sign in again, with the way to it', async () => {
    const signedOut: string[] = [];
    const { view, dialog } = await erasing({
      eraseAccount: () => Promise.reject(new ApiError(403, 'REAUTHENTICATION_REQUIRED', 'old')),
      signOut: () => {
        signedOut.push('here');
        return Promise.resolve();
      },
      me: () =>
        signedOut.length > 0
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve(aSession()),
    });
    await person().type(field(dialog), 'dogancan');
    await person().click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    await settle();
    expect(within(dialog).getByRole('alert').textContent).toContain('sign in again first');
    await person().click(within(dialog).getByRole('button', { name: 'Sign out to sign in again' }));
    await settle();
    expect(signedOut).toEqual(['here']);
    expect(here(view)).toBe('/sign-in');
  });

  test('the last owner is told which workspaces to hand over, by name', async () => {
    const { dialog } = await erasing({
      eraseAccount: () =>
        Promise.reject(
          new ApiError(409, 'LAST_OWNER', 'hand over', {}, undefined, [
            aSession().memberships[0]?.workspace.id ?? '',
          ]),
        ),
    });
    await person().type(field(dialog), 'dogancan');
    await person().click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    await settle();
    const name = aSession().memberships[0]?.workspace.name ?? '';
    expect(within(dialog).getByRole('alert').textContent).toBe(
      `No other owner can sign in to: ${name}. For each, first make somebody else an owner, remove the other members, or delete the workspace.`,
    );
  });

  test('the server’s last administrator is told to hand that over first', async () => {
    const { dialog } = await erasing({
      eraseAccount: () =>
        Promise.reject(
          new ApiError(
            403,
            'FORBIDDEN',
            'hand over',
            {},
            undefined,
            [],
            null,
            null,
            'last-administrator',
          ),
        ),
    });
    await person().type(field(dialog), 'dogancan');
    await person().click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    await settle();
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'You are this server’s last active administrator. Make somebody else an administrator first.',
    );
  });

  test('a username the server does not take is said under the field; any other failure above it', async () => {
    const failures = [
      new ApiError(400, 'VALIDATION_FAILED', 'no', { confirm: 'is not' }),
      new ApiError(0, 'NETWORK', 'offline'),
    ];
    const { dialog } = await erasing({
      eraseAccount: () => Promise.reject(failures.shift() ?? new Error('no more')),
    });
    await person().type(field(dialog), 'dogancan');
    await person().click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    await settle();
    expect(field(dialog).getAttribute('aria-invalid')).toBe('true');
    await person().click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    await settle();
    expect(
      within(dialog)
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toContainEqual(expect.stringContaining('Your account was not deleted.') as unknown as string);
  });
});

describe('leaving the workspace (D-152)', () => {
  test('asks first, then leaves, reads the memberships again and goes to the front door', async () => {
    const left: string[] = [];
    let reads = 0;
    const session = aSession();
    const view = await open({
      me: () => {
        reads += 1;
        return Promise.resolve(session);
      },
      leaveWorkspace: (workspaceId) => {
        left.push(workspaceId);
        return Promise.resolve();
      },
    });
    const before = reads;
    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    const ask = view.getByRole('dialog');
    expect(left).toEqual([]);
    await person().click(within(ask).getByRole('button', { name: /^Leave / }));
    await settle();
    expect(left).toHaveLength(1);
    expect(reads).toBeGreaterThan(before);
    // Through the front door (with `replace`), which sends them on to what they are still in.
    expect(here(view)).not.toBe('/w/acme/settings/account');
    view.unmount();
  });

  test('the last owner is told to hand the workspace on, and stays', async () => {
    const view = await open({
      leaveWorkspace: () =>
        Promise.reject(new ApiError(409, 'LAST_OWNER', 'A workspace keeps at least one owner.')),
    });
    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    const ask = view.getByRole('dialog');
    await person().click(within(ask).getByRole('button', { name: /^Leave / }));
    await settle();
    expect(within(ask).getByRole('alert').textContent).toContain(
      'make somebody else an owner on Members first',
    );
    expect(here(view)).toBe('/w/acme/settings/account');
    view.unmount();
  });

  test('any other refusal says they did not leave, and why, and stays', async () => {
    const view = await open({
      leaveWorkspace: () => Promise.reject(new ApiError(500, 'INTERNAL', 'x')),
    });
    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    const ask = view.getByRole('dialog');
    await person().click(within(ask).getByRole('button', { name: /^Leave / }));
    await settle();
    expect(within(ask).getByRole('alert').textContent).toMatch(/^You did not leave\. \S/);
    expect(here(view)).toBe('/w/acme/settings/account');
    view.unmount();
  });

  test('Cancel and Esc each close the question, and nobody leaves', async () => {
    const left: string[] = [];
    const view = await open({
      leaveWorkspace: (workspaceId) => {
        left.push(workspaceId);
        return Promise.resolve();
      },
    });
    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();

    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    expect(view.getByRole('dialog')).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(left).toEqual([]);
    expect(here(view)).toBe('/w/acme/settings/account');
    view.unmount();
  });

  test('while leaving, the question cannot be closed or cancelled', async () => {
    let finish: (() => void) | undefined;
    const view = await open({
      leaveWorkspace: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    await person().click(main(view).getByRole('button', { name: 'Leave workspace…' }));
    const ask = view.getByRole('dialog');
    await person().click(within(ask).getByRole('button', { name: /^Leave / }));
    await settle();
    expect(within(ask).getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
    await person().keyboard('{Escape}');
    await settle();
    expect(view.getByRole('dialog')).toBe(ask);
    await act(async () => {
      finish?.();
      await Promise.resolve();
    });
    await settle();
    expect(here(view)).not.toBe('/w/acme/settings/account');
    view.unmount();
  });
});

describe('how you sign in (D-176, D-179 §5)', () => {
  const opened = async (
    api: Partial<Api>,
    path = '/w/acme/settings/account',
  ): Promise<{ view: View; card: Scope }> => {
    const view = await renderApp(<Outlet />, { path, api: aSignedInApi(api) });
    await settle();
    await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
    const card = within(view.getByRole('region', { name: 'How you sign in' }));
    return { view, card };
  };

  const emailAccount: Partial<Api> = {
    mySignIn: () =>
      Promise.resolve({
        email: 'ada@example.test',
        emailLinks: true,
        hasPassword: false,
        github: null,
        oidc: false,
        google: false,
        twoFactor: false,
        twoFactorRequired: false,
      }),
  };

  test('an account made by email shows its address, and nothing about GitHub it has none of', async () => {
    const { view, card } = await opened(emailAccount);
    expect(card.getByText('ada@example.test')).toBeDefined();
    expect(card.getByText('Sign-in links and security emails go to this address.')).toBeDefined();
    // Nothing to press: GitHub is linked by signing in with it, never from here.
    expect(card.queryByRole('button')).toBeNull();
    expect(card.queryByText('GitHub')).toBeNull();
    expect(view.queryByText(/Connect GitHub/)).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test.each([
    {
      locale: 'en',
      emailLinks: true,
      email: 'Sign-in links and security emails go to this address.',
      change: 'Change password…',
    },
    {
      locale: 'en',
      emailLinks: false,
      email: 'Email links do not sign in to this account.',
      change: 'Change password…',
    },
    {
      locale: 'tr',
      emailLinks: true,
      email: 'Oturum açma bağlantıları ve güvenlik e-postaları buraya gelir.',
      change: 'Parolayı değiştir…',
    },
    {
      locale: 'tr',
      emailLinks: false,
      email: 'Bu hesaba e-posta bağlantısıyla oturum açılamıyor.',
      change: 'Parolayı değiştir…',
    },
  ] as const)(
    'an account with a password has a line that says so ($locale, a link: $emailLinks)',
    async ({ locale, emailLinks, email, change }) => {
      const view = await renderApp(<Outlet />, {
        path: '/w/acme/settings/account',
        locale,
        api: aSignedInApi({
          mySignIn: () =>
            Promise.resolve({
              email: 'ada@example.test',
              emailLinks,
              hasPassword: true,
              passwordSignIn: true,
              github: null,
              oidc: false,
              google: false,
              twoFactor: false,
              twoFactorRequired: false,
            }),
        }),
      });
      await settle();
      const card = within(
        view.getByRole('region', {
          name: locale === 'en' ? 'How you sign in' : 'Nasıl oturum açıyorsunuz',
        }),
      );
      expect(card.getByText(email)).toBeDefined();
      expect(card.getByRole('button', { name: change })).toBeDefined();
      await expectNoAxeViolations(view.getByRole('main'));
      view.unmount();
    },
  );

  test('the email description does not promise email sign-in for an account linked to single sign-on', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: true,
          hasPassword: false,
          github: null,
          oidc: true,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(card.queryByText('Sign-in links and security emails go to this address.')).toBeNull();
    expect(card.getByText('Your organisation’s sign-in is linked to this address.')).toBeDefined();
    view.unmount();
  });

  test('an account single sign-on is linked to says so, and that a link sent to its address no longer signs in', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: true,
          hasPassword: false,
          github: null,
          oidc: true,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(card.getByText('Single sign-on')).toBeDefined();
    expect(
      card.getByText(
        'Your organisation’s sign-in is linked to this account, and an emailed link no longer signs in to it.',
      ),
    ).toBeDefined();
    expect(card.queryByRole('button')).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('an account linked to Google says so, with no button, and its address is Google’s', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: false,
          hasPassword: false,
          github: null,
          oidc: false,
          google: true,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(card.getByText('Google')).toBeDefined();
    expect(
      card.getByText(
        'Security emails go to this address. Email links do not sign in to this account.',
      ),
    ).toBeDefined();
    expect(card.queryByRole('button')).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('without Google linked, nothing says Google', async () => {
    const { view, card } = await opened(emailAccount);
    expect(card.queryByText('Google')).toBeNull();
    view.unmount();
  });

  test('a linked account shows the login, read only', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: true,
          hasPassword: false,
          github: { login: 'ada-gh' },
          oidc: false,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(card.getByText('GitHub')).toBeDefined();
    expect(card.getByText('ada-gh')).toBeDefined();
    expect(card.queryByRole('button')).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('a GitHub account whose login is not known yet still has its row', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: true,
          hasPassword: false,
          github: { login: null },
          oidc: false,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(card.getByText('GitHub')).toBeDefined();
    view.unmount();
  });

  test('the address of an account GitHub made is said to be GitHub’s, and no link is promised', async () => {
    const { view, card } = await opened({
      mySignIn: () =>
        Promise.resolve({
          email: 'ada@example.test',
          emailLinks: false,
          hasPassword: false,
          github: { login: 'ada' },
          oidc: false,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(
      card.getByText(
        'Security emails go to this address. Email links do not sign in to this account.',
      ),
    ).toBeDefined();
    view.unmount();
  });

  test('an address a connect once sent the browser back with says nothing now', async () => {
    const { view, card } = await opened(emailAccount, '/w/acme/settings/account?github=connected');
    expect(card.queryByRole('status')).toBeNull();
    expect(card.queryByRole('alert')).toBeNull();
    view.unmount();
  });

  test('loading, then a failure to read it, with Retry', async () => {
    let fail = true;
    const { view, card } = await opened({
      mySignIn: () =>
        fail
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'x'))
          : Promise.resolve({
              email: 'ada@example.test',
              emailLinks: true,
              hasPassword: false,
              github: null,
              oidc: false,
              google: false,
              twoFactor: false,
              twoFactorRequired: false,
            }),
    });
    expect(await card.findByRole('button', { name: 'Retry' })).toBeDefined();
    fail = false;
    await person().click(card.getByRole('button', { name: 'Retry' }));
    expect(await card.findByText('ada@example.test')).toBeDefined();
    view.unmount();
  });

  test('while it is read, the card says so', async () => {
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/settings/account',
      api: aSignedInApi({ mySignIn: () => new Promise(() => undefined) }),
    });
    await settle();
    await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
    const card = within(view.getByRole('region', { name: 'How you sign in' }));
    expect(card.getByRole('status')).toBeDefined();
    view.unmount();
  });
});

describe('change password', () => {
  const withPassword: Partial<Api> = {
    mySignIn: () =>
      Promise.resolve({
        email: 'admin@example.test',
        emailLinks: true,
        hasPassword: true,
        github: null,
        oidc: false,
        google: false,
        twoFactor: false,
        twoFactorRequired: false,
      }),
  };

  const openChange = async (view: View): Promise<void> => {
    await person().click(await view.findByRole('button', { name: 'Change password…' }));
  };

  const fill = async (view: View, current: string, next: string): Promise<void> => {
    await openChange(view);
    const user = person();
    await user.type(view.getByLabelText('Current password'), current);
    await user.type(view.getByLabelText('New password'), next);
  };

  test('is offered only to an account that has a password, and passes the audit open', async () => {
    const without = await open({
      mySignIn: () =>
        Promise.resolve({
          email: 'a@example.test',
          emailLinks: true,
          hasPassword: false,
          github: null,
          oidc: false,
          google: false,
          twoFactor: false,
          twoFactorRequired: false,
        }),
    });
    expect(without.queryByRole('button', { name: 'Change password…' })).toBeNull();
    expect(without.queryByRole('region', { name: 'Two-step verification' })).toBeNull();
    without.unmount();
    const view = await open(withPassword);
    await openChange(view);
    await expectNoAxeViolations(view.getByRole('dialog', { name: 'Change password' }));
  });

  test('an account single sign-on took the password of is told that its second step is on, and whom to ask', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve({
          email: 'a@example.test',
          emailLinks: true,
          hasPassword: false,
          canSetPassword: false,
          github: null,
          oidc: true,
          google: false,
          twoFactor: true,
          twoFactorRequired: false,
        }),
    });
    const card = within(view.getByRole('region', { name: 'Two-step verification' }));
    expect(card.getByText('On')).toBeDefined();
    expect(card.getByText(en['settings.account.twoFactor.noPassword'])).toBeDefined();
    // Its provider signs it in, and asks for no code of ours.
    expect(card.getByText(en['settings.account.twoFactor.otherWays'])).toBeDefined();
    expect(en['settings.account.twoFactor.otherWays']).toStartWith(
      'Signing in with a passkey asks for no code:',
    );
    // Nothing here that the server would refuse.
    expect(card.queryAllByRole('button')).toHaveLength(0);
    expect(view.queryByRole('button', { name: 'Set password…' })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  describe('one an administrator’s link chose (D-503)', () => {
    const chosen = async (byLink?: PasswordByLink): Promise<MySignIn> => ({
      ...(await (withPassword.mySignIn?.() ?? Promise.reject(new Error('no ways in')))),
      ...(byLink === undefined ? {} : { passwordByLink: byLink }),
    });
    const BY_LINK: PasswordByLink = {
      usedAt: '2026-12-28T11:02:00.000Z',
      madeBy: 'Ayşe Yılmaz',
      resetByMail: true,
    };

    test('is said on its row, with the way to a reset for their own address', async () => {
      const view = await open({
        mySignIn: async () => await chosen(BY_LINK),
        authMethods: async () => ({ ...(await anApi().authMethods()), passwordReset: true }),
      });
      const card = view.getByRole('region', { name: 'How you sign in' });
      expect(card.textContent).toMatch(
        /Your password was chosen on Dec 28, 2026.* through a link from Ayşe Yılmaz\. Not you\? Reset it by email\./,
      );
      await expectNoAxeViolations(view.container);
      await person().click(within(card).getByRole('link', { name: 'Reset password' }));
      const address = await view.findByRole('textbox', { name: 'Email address' });
      expect(address.getAttribute('value')).toBe('dogancan@example.test');
    });

    test('names nobody who is gone, and where no reset would be mailed sends them to who runs the server', async () => {
      const view = await open({
        mySignIn: async () => await chosen({ ...BY_LINK, madeBy: null, resetByMail: false }),
      });
      const card = view.getByRole('region', { name: 'How you sign in' });
      expect(card.textContent).toContain('through a link from a server administrator.');
      expect(card.textContent).toContain('Not you? Tell the people who run this server.');
      expect(within(card).queryByRole('link')).toBeNull();
    });

    test('is said no more once they have changed it', async () => {
      let own = false;
      const view = await open({
        mySignIn: async () => await chosen(own ? undefined : BY_LINK),
        changePassword: () => {
          own = true;
          return Promise.resolve();
        },
      });
      expect(view.getByText(/through a link from Ayşe Yılmaz/)).toBeDefined();
      await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
      await person().click(view.getByRole('button', { name: 'Change password' }));
      await settle();
      expect(view.queryByText(/through a link from/)).toBeNull();
    });

    test('is not said of one they chose themselves, nor by an older server', async () => {
      const view = await open({ mySignIn: async () => await chosen() });
      expect(view.queryByText(/through a link from/)).toBeNull();
    });
  });

  test('reads the policy as the password is typed, from the shared function', async () => {
    const view = await open(withPassword);
    await openChange(view);
    const user = person();
    const rules = within(view.getByRole('dialog', { name: 'Change password' }));
    await user.type(rules.getByLabelText('New password'), 'short');
    expect(
      rules.getByText('10 to 128 characters, no control characters').parentElement?.className,
    ).toContain('text-danger-text');
    await user.clear(rules.getByLabelText('New password'));
    await user.type(rules.getByLabelText('New password'), 'a-fine-long-passphrase-7');
    expect(
      rules.getByText('10 to 128 characters, no control characters').parentElement?.className,
    ).toContain('text-success-text');
  });

  test('a password the policy refuses is said by rule and nothing is sent', async () => {
    let sent = 0;
    const view = await open({
      ...withPassword,
      changePassword: () => {
        sent += 1;
        return Promise.resolve();
      },
    });
    await fill(view, 'the-old-one-1', 'password123');
    await person().click(view.getByRole('button', { name: 'Change password' }));
    await settle();
    expect(view.getByText('That password is one of the commonest.')).toBeDefined();
    expect(sent).toBe(0);
  });

  test('sends both passwords, says so and closes; opened again it is empty', async () => {
    const sent: { currentPassword: string; newPassword: string }[] = [];
    const view = await open({
      ...withPassword,
      changePassword: async (input) => {
        sent.push(input);
        await Promise.resolve();
      },
    });
    await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
    await person().click(view.getByRole('button', { name: 'Change password' }));
    await settle();
    expect(sent).toEqual([
      { currentPassword: 'the-old-one-1', newPassword: 'a-fine-long-passphrase-7' },
    ]);
    expect(
      view.getByText('Your password was changed. Your other sessions were signed out.'),
    ).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Change password…' }));
    await openChange(view);
    expect((view.getByLabelText('Current password') as HTMLInputElement).value).toBe('');
    expect((view.getByLabelText('New password') as HTMLInputElement).value).toBe('');
  });

  test('Cancel and Esc send nothing and forget what was typed; while it is being sent neither closes it', async () => {
    let sent = 0;
    const view = await open({
      ...withPassword,
      changePassword: () => {
        sent += 1;
        return new Promise(() => undefined);
      },
    });
    const dialog = (): Scope => within(view.getByRole('dialog', { name: 'Change password' }));
    await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
    await person().click(dialog().getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    await openChange(view);
    expect((view.getByLabelText('Current password') as HTMLInputElement).value).toBe('');
    await person().keyboard('{Escape}');
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(sent).toBe(0);

    await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
    await person().click(dialog().getByRole('button', { name: 'Change password' }));
    await person().keyboard('{Escape}');
    await settle();
    expect(sent).toBe(1);
    expect(dialog().getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
  });

  test('is sent when the form itself is submitted, without a page load', async () => {
    const sent: { currentPassword: string; newPassword: string }[] = [];
    const view = await open({
      ...withPassword,
      changePassword: (input) => {
        sent.push(input);
        return Promise.resolve();
      },
    });
    await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
    const form = view.getByRole('form', { name: 'Change password' });
    expect(fireEvent.submit(form)).toBe(false);
    await settle();
    expect(sent).toEqual([
      { currentPassword: 'the-old-one-1', newPassword: 'a-fine-long-passphrase-7' },
    ]);
    expect(
      view.getByText('Your password was changed. Your other sessions were signed out.'),
    ).toBeDefined();
  });

  test("the button is the form's own submit button, so the Enter key in a field presses it", async () => {
    // A form with several fields and no submit button of its own is not submitted by Enter. The button
    // sits in the dialog's footer, outside the form, so the `form` attribute is what joins them.
    const sent: { currentPassword: string; newPassword: string }[] = [];
    const view = await open({
      ...withPassword,
      changePassword: (input) => {
        sent.push(input);
        return Promise.resolve();
      },
    });
    await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
    const button = view.getByRole('button', { name: 'Change password' }) as HTMLButtonElement;
    expect(button.type).toBe('submit');
    expect(button.form === view.getByRole('form', { name: 'Change password' })).toBe(true);
    await person().click(button);
    await settle();
    expect(sent).toHaveLength(1);
  });

  test.each([
    [new LibraryFailure(400, 'INVALID_PASSWORD'), 'That is not your current password.'],
    [
      new LibraryFailure(400, 'PASSWORD_TOO_WEAK', 'contains-name'),
      'That password contains your name.',
    ],
    [new LibraryFailure(400, 'PASSWORD_TOO_SHORT'), 'That password is too short.'],
    [new LibraryFailure(400, 'PASSWORD_TOO_LONG'), 'That password is too long.'],
    [new LibraryFailure(0, 'NETWORK'), en['settings.account.password.unreachable']],
    [
      new LibraryFailure(429, 'RATE_LIMITED', null, 900),
      'Too many attempts. Try again in 15 minutes.',
    ],
    [
      new LibraryFailure(429, 'RATE_LIMITED', 'many-signing-in', 15),
      'Many people are signing in right now. Try again in 15 seconds.',
    ],
    [
      new LibraryFailure(500, 'INTERNAL_SERVER_ERROR'),
      'The password was not changed. Try again in a moment.',
    ],
  ])(
    '%s is said in one sentence, without the sessions being called signed out',
    async (failure, words) => {
      const view = await open({ ...withPassword, changePassword: () => Promise.reject(failure) });
      await fill(view, 'the-old-one-1', 'a-fine-long-passphrase-7');
      await person().click(view.getByRole('button', { name: 'Change password' }));
      await settle();
      expect(view.getByText(words)).toBeDefined();
      expect(
        view.queryByText('Your password was changed. Your other sessions were signed out.'),
      ).toBeNull();
    },
  );
});
