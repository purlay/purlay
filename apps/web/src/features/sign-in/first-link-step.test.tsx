/**
 * The code before a provider is linked (D-506), against the fake API: the page says what the server says waits, sends that
 * provider with the code, and asks for no code where nothing waits, where something else does, or where it cannot be read.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { LinkedProvider, WaitingLink } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { expectFocusOn } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { person } from '../../testing/user';
import { renderApp } from '../../testing/render';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

type Sent = Parameters<Api['verifySignInCode']>[0];

const visit = async (
  provider: string,
  waitingLink: Api['waitingLink'],
  {
    verify = (): Promise<void> => Promise.resolve(),
    locale = 'en',
    oidcName = null,
  }: {
    readonly verify?: Api['verifySignInCode'];
    readonly locale?: 'en' | 'tr';
    readonly oidcName?: string | null;
  } = {},
): Promise<Awaited<ReturnType<typeof renderApp>> & { readonly sent: Sent[] }> => {
  let signedIn = false;
  const sent: Sent[] = [];
  const api = aSignedInApi({
    me: () =>
      signedIn
        ? Promise.resolve(aSession())
        : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    authMethods: () =>
      Promise.resolve({
        github: true,
        email: false,
        oidc: { name: oidcName },
        google: true,
        signUp: 'invite-only',
        password: true,
      }),
    waitingLink,
    verifySignInCode: async (input) => {
      sent.push(input);
      await verify(input);
      signedIn = true;
    },
  });
  const view = await renderApp(<Outlet />, { path: `/sign-in?link=${provider}`, api, locale });
  await settle();
  return { ...view, sent };
};

const waits = (provider: LinkedProvider, name: string) => async (): Promise<WaitingLink> =>
  await Promise.resolve({ provider, name });

describe('the code before a provider is linked', () => {
  test('says what is being linked, and the right code goes with that provider and lets the person in', async () => {
    const view = await visit('github', waits('github', 'ada'));
    expect(view.container.textContent).toContain(
      'This code links the GitHub account ada to your Purlay account. After that, GitHub signs you in without a code.',
    );
    expectFocusOn(view.getByLabelText('Code'));
    await expectNoAxeViolations(view.container);
    await person().type(view.getByLabelText('Code'), '123456');
    await settle();
    expect(view.sent).toEqual([{ code: '123456', kind: 'app', linking: 'github' }]);
    expect(view.world.history.stack.at(-1)).not.toContain('/sign-in');
  });

  test.each([
    ['en', 'google', null, 'This code links the Google account ada@example.test to your'],
    ['en', 'oidc', 'Acme ID', 'This code links the Acme ID account ada@example.test to your'],
    ['en', 'oidc', null, 'This code links the single sign-on account ada@example.test to your'],
    ['tr', 'github', null, 'Bu kod, ada adlı GitHub hesabını Purlay hesabınıza bağlar.'],
    ['tr', 'google', null, 'Bu kod, ada@example.test Google hesabını Purlay hesabınıza bağlar.'],
    [
      'tr',
      'oidc',
      'Acme ID',
      'Bu kod, ada@example.test Acme ID hesabını Purlay hesabınıza bağlar.',
    ],
    [
      'tr',
      'oidc',
      null,
      'Bu kod, ada@example.test tek oturum açma hesabını Purlay hesabınıza bağlar.',
    ],
  ] as const)(
    'names what is linked as its provider does (%s, %s, %s)',
    async (locale, provider, oidcName, words) => {
      const name = provider === 'github' ? 'ada' : 'ada@example.test';
      const view = await visit(provider, waits(provider, name), { oidcName, locale });
      expect(view.container.textContent).toContain(words);
    },
  );

  test.each([
    ['nothing waits', async (): Promise<null> => await Promise.resolve(null)],
    ['another provider waits', waits('google', 'ada@example.test')],
  ] as const)(
    'where %s there is no field for a code, and the way back is the first step',
    async (_what, waitingLink) => {
      const view = await visit('github', waitingLink);
      expect(view.queryByLabelText('Code')).toBeNull();
      expect(view.getByRole('alert').textContent).toBe(
        'Nothing was linked: that took too long, or too many codes were wrong. Start again with GitHub.',
      );
      await expectNoAxeViolations(view.container);
      await person().click(view.getByRole('button', { name: 'Start over' }));
      await settle();
      expect(view.getByLabelText('Password')).toBeDefined();
      expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    },
  );

  test.each([
    [new ApiError(500, 'INTERNAL', 'no'), /./],
    [new ApiError(429, 'RATE_LIMITED', 'no'), /going too fast|slow down|wait/i],
  ] as const)(
    'a read that failed (%#) says why, and Try again leads to the same waiting code',
    async (failure, words) => {
      let asked = 0;
      const view = await visit('github', async () => {
        asked += 1;
        if (asked === 1) throw failure;
        return await Promise.resolve({ provider: 'github', name: 'ada' });
      });
      expect(view.queryByLabelText('Code')).toBeNull();
      expect(view.getByRole('alert').textContent).toMatch(words);
      await person().click(view.getByRole('button', { name: 'Try again' }));
      await settle();
      expect(asked).toBe(2);
      expect(view.container.textContent).toContain('This code links the GitHub account ada to');
      expect(view.queryByLabelText('Password')).toBeNull();
      expect(view.world.history.stack.at(-1)).toBe('/sign-in?link=github');
      await person().type(view.getByLabelText('Code'), '123456');
      await settle();
      expect(view.sent).toEqual([{ code: '123456', kind: 'app', linking: 'github' }]);
    },
  );

  test('a code sent too soon keeps the waiting code and its sentence', async () => {
    const view = await visit('github', waits('github', 'ada'), {
      verify: () => Promise.reject(new LibraryFailure(429, 'RATE_LIMITED', null, 5)),
    });
    await person().type(view.getByLabelText('Code'), '123456');
    await settle();
    expect(view.getByLabelText('Code')).toBeDefined();
    expect(view.container.textContent).toContain('This code links the GitHub account ada to');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in?link=github');
  });

  test('a challenge that ended with the code goes back to the first step, which says nothing was linked', async () => {
    const view = await visit('github', waits('github', 'ada'), {
      verify: () => Promise.reject(new LibraryFailure(401, 'INVALID_TWO_FACTOR_COOKIE')),
    });
    await person().type(view.getByLabelText('Code'), '123456');
    await settle();
    expect(view.queryByLabelText('Code')).toBeNull();
    expect(view.container.textContent).toContain('Nothing was linked:');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('an address that names no provider is the ordinary sign-in, and asks the server for nothing', async () => {
    const view = await visit('gitlab', () => {
      throw new Error('not to be asked');
    });
    expect(view.getByLabelText('Password')).toBeDefined();
  });
});
