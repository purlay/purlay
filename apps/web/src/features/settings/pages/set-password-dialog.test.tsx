/**
 * Setting a first password on Sessions & account (D-481), through the real frame: who is offered it, what is sent, what each
 * refusal says and where, and the row once the account has one.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { MySignIn } from '@purlay/types';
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

const WITHOUT: MySignIn = {
  email: 'ada@example.test',
  emailLinks: true,
  hasPassword: false,
  canSetPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
};
const WITH: MySignIn = { ...WITHOUT, hasPassword: true, canSetPassword: false };
const GOOD = 'analytical engine 1843';

type View = Awaited<ReturnType<typeof renderApp>>;
const open = async (api: Partial<Api>): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: '/w/acme/settings/account',
      api: aSignedInApi({ myExports: () => Promise.resolve([]), ...api }),
    },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
  return view;
};

const type = async (view: View, password: string): Promise<void> => {
  await person().click(await view.findByRole('button', { name: 'Set password…' }));
  const form = within(await view.findByRole('form', { name: 'Set a password' }));
  await person().type(form.getByLabelText('New password'), password);
  await person().click(view.getByRole('button', { name: 'Set password' }));
};

describe('setting a first password', () => {
  test('says what it does, sends it, and the row of an account with one takes its place', async () => {
    const sent: string[] = [];
    const view = await open({
      mySignIn: () => Promise.resolve(sent.length === 0 ? WITHOUT : WITH),
      setFirstPassword: (password) => {
        sent.push(password);
        return Promise.resolve();
      },
    });
    expect(await view.findByText('Not set.')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Set password…' }));
    const card = view.getByRole('dialog', { name: 'Set a password' });
    expect(card.textContent).toContain(
      'Your other sessions are signed out, and an email tells you.',
    );
    expect(card.textContent).toContain('two-step verification');
    expect(view.queryByRole('region', { name: 'Two-step verification' })).toBeNull();
    await expectNoAxeViolations(card);
    await person().click(within(card).getByRole('button', { name: 'Cancel' }));
    await type(view, GOOD);
    await view.findByText('Your password is set. Your other sessions were signed out.');
    expect(sent).toEqual([GOOD]);
    await view.findByRole('button', { name: 'Change password…' });
    expect(view.queryByRole('dialog')).toBeNull();
    // The button that opened it is the same one, by its new name.
    expectFocusOn(view.getByRole('button', { name: 'Change password…' }));
    expect(view.getByRole('region', { name: 'Two-step verification' })).toBeDefined();
    view.unmount();
  });

  test('is not there where the server does not offer it, nor on a server older than it', async () => {
    const older: MySignIn = { ...WITHOUT };
    delete older.canSetPassword;
    for (const answer of [older, { ...WITHOUT, canSetPassword: false }, WITH]) {
      const view = await open({ mySignIn: () => Promise.resolve(answer) });
      await view.findByText('ada@example.test');
      expect(view.queryByRole('button', { name: 'Set password…' })).toBeNull();
      expect(view.queryByText('Not set.')).toBeNull();
      view.unmount();
    }
  });

  test('Esc closes it and forgets what was typed; not while it is being sent', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(WITHOUT),
      setFirstPassword: () => new Promise(() => undefined),
    });
    await type(view, 'short');
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    await type(view, GOOD);
    await person().keyboard('{Escape}');
    expect(view.getByRole('dialog', { name: 'Set a password' })).toBeDefined();
    view.unmount();
  });

  test('a password the policy refuses is said by the field, before anything is sent', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(WITHOUT) });
    await type(view, 'short');
    expect(view.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
    view.unmount();
  });

  test('what only the server knows of it is said by the field too', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(WITHOUT),
      setFirstPassword: () =>
        Promise.reject(
          new ApiError(400, 'PASSWORD_REJECTED', 'no', {}, undefined, [], null, null, 'common'),
        ),
    });
    await type(view, GOOD);
    expect(view.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
    view.unmount();
  });

  test('a sign-in too old, or older than a removal, says what to do, and the way to a fresh one signs out here', async () => {
    let signedOut = false;
    const view = await open({
      me: () =>
        signedOut
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve(aSession()),
      mySignIn: () => Promise.resolve(WITHOUT),
      setFirstPassword: () =>
        Promise.reject(new ApiError(403, 'REAUTHENTICATION_REQUIRED', 'too old')),
      signOut: () => {
        signedOut = true;
        return Promise.resolve();
      },
    });
    await type(view, GOOD);
    await view.findByText('To set a password, sign in again first. You come back to this page.');
    await person().click(view.getByRole('button', { name: 'Sign out to sign in again' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(signedOut).toBe(true);
    view.unmount();
  });

  test('set from another device a moment ago: the page reads again and shows the change instead', async () => {
    let asked = false;
    const view = await open({
      mySignIn: () => Promise.resolve(asked ? WITH : WITHOUT),
      setFirstPassword: () => {
        asked = true;
        return Promise.reject(new ApiError(409, 'PASSWORD_NOT_OFFERED', 'has one'));
      },
    });
    await type(view, GOOD);
    await view.findByRole('button', { name: 'Change password…' });
    expect(view.getByText(/^The password was not set\. /)).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('while the rest is read again, the password just set is not asked for anew', async () => {
    let set = false;
    const view = await open({
      me: () => (set ? new Promise(() => undefined) : Promise.resolve(aSession())),
      mySignIn: () => Promise.resolve(set ? WITH : WITHOUT),
      setFirstPassword: () => {
        set = true;
        return Promise.resolve();
      },
    });
    await type(view, GOOD);
    await view.findByText('Your password is set. Your other sessions were signed out.');
    await view.findByText('Change…');
    expect(view.queryByRole('dialog', { name: 'Change password' })).toBeNull();
    view.unmount();
  });

  test('too many tries say how long; anything else says it was not set, and why', async () => {
    for (const [failure, sentence] of [
      [
        new ApiError(429, 'RATE_LIMITED', 'wait', {}, undefined, [], null, null, null, 120),
        /Too many .* 2 minutes/,
      ],
      [
        new ApiError(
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
        /^Many people are signing in right now\. Try again in 15 seconds\.$/,
      ],
      [new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'), /^The password was not set\. /],
    ] as const) {
      const view = await open({
        mySignIn: () => Promise.resolve(WITHOUT),
        setFirstPassword: () => Promise.reject(failure),
      });
      await type(view, GOOD);
      expect((await view.findByText(sentence)).getAttribute('role')).toBe('alert');
      view.unmount();
    }
  });
});
