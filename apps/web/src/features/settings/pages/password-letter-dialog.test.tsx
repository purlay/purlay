/**
 * Asking for the letter before a first password on Sessions & account (D-540), through the real frame: who is offered it,
 * what each answer says, and that nothing else of the product speaks of it.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { MySignIn } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

const PLAIN: MySignIn = {
  email: 'ada@example.test',
  emailLinks: false,
  hasPassword: false,
  canSetPassword: false,
  github: { login: 'ada' },
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
};

const BY_GITHUB: MySignIn = { ...PLAIN, passwordAfterLetter: true };

type View = Awaited<ReturnType<typeof renderApp>>;
const open = async (api: Partial<Api>, path = '/w/acme/settings/account'): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path,
      api: aSignedInApi({
        myExports: () => Promise.resolve([]),
        mySignIn: () => Promise.resolve(BY_GITHUB),
        ...api,
      }),
    },
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return view;
};

describe('a password for an account GitHub or Google made', () => {
  test('is an option: the letter is asked for by the button, and the dialog says where it went', async () => {
    let asked = 0;
    const view = await open({
      askFirstPasswordLetter: () => {
        asked += 1;
        return Promise.resolve();
      },
    });
    expect(await view.findByText('Not set. A link is sent to your address first.')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Set password…' }));
    const card = view.getByRole('dialog', { name: 'Set a password' });
    expect(card.textContent).toContain('You can sign in with ada@example.test and a password too.');
    expect(view.queryByLabelText('New password')).toBeNull();
    expect(asked).toBe(0);
    await person().click(view.getByRole('button', { name: 'Email me a link' }));
    expect((await view.findByText(/A link is on its way to/)).textContent).toContain(
      'ada@example.test. Open it within 30 minutes',
    );
    expect(asked).toBe(1);
    expect(view.getByRole('button', { name: 'Send another link' })).toBeDefined();
    await expectNoAxeViolations(card);
    // Opened again it asks anew, and says nothing of the letter before.
    await person().click(view.getByText('Close', { selector: 'button' }));
    await person().click(view.getByRole('button', { name: 'Set password…' }));
    expect(view.getByRole('button', { name: 'Email me a link' })).toBeDefined();
    expect(view.queryByText(/on its way/)).toBeNull();
  });

  test('stays while the letter is asked for, so what became of it is said', async () => {
    let answer: () => void = () => undefined;
    const view = await open({
      askFirstPasswordLetter: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await person().click(await view.findByRole('button', { name: 'Set password…' }));
    await person().click(view.getByRole('button', { name: 'Email me a link' }));
    await person().keyboard('{Escape}');
    expect(view.getByRole('dialog', { name: 'Set a password' })).toBeDefined();
    expect(view.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
    answer();
    expect(await view.findByText(/A link is on its way to/)).toBeDefined();
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('chosen from another device a moment ago: the row says so, and the refusal is not lost with the dialog', async () => {
    let asked = false;
    const view = await open({
      mySignIn: () =>
        Promise.resolve(asked ? { ...PLAIN, hasPassword: true, passwordSignIn: true } : BY_GITHUB),
      askFirstPasswordLetter: () => {
        asked = true;
        return Promise.reject(new ApiError(409, 'PASSWORD_NOT_OFFERED', 'has one'));
      },
    });
    await person().click(await view.findByRole('button', { name: 'Set password…' }));
    await person().click(view.getByRole('button', { name: 'Email me a link' }));
    expect(await view.findByRole('button', { name: 'Change password…' })).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText(/^The link was not sent\. /)).toBeDefined();
  });

  test.each<Partial<MySignIn>>([{ passwordAfterLetter: false }, {}])(
    'is not drawn where it is not offered (%p)',
    async (offer) => {
      const view = await open({
        mySignIn: () => Promise.resolve({ ...PLAIN, ...offer }),
      });
      await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
      expect(view.queryByRole('button', { name: 'Set password…' })).toBeNull();
    },
  );

  test('a person who came by GitHub or Google meets no word of a password on the way in', async () => {
    const view = await open({}, '/w/acme');
    await view.findByRole('main');
    expect(document.body.textContent).not.toMatch(/password/i);
  });

  test.each([
    ['REAUTHENTICATION_REQUIRED', 403, null, 'sign in again first'],
    ['RATE_LIMITED', 429, 600, 'Try again in 10 minutes.'],
    ['NETWORK', 0, null, 'The link was not sent.'],
  ] as const)('%s is said in the dialog', async (code, status, wait, said) => {
    const view = await open({
      askFirstPasswordLetter: () =>
        Promise.reject(new ApiError(status, code, 'no', {}, undefined, [], null, null, null, wait)),
    });
    await person().click(await view.findByRole('button', { name: 'Set password…' }));
    await person().click(view.getByRole('button', { name: 'Email me a link' }));
    expect((await view.findByRole('alert')).textContent).toContain(said);
  });
});
