/**
 * Signing in with a passkey from the sign-in card (#2517, D-566), against the fake API and a stand-in for the browser's prompt
 * (`testing/passkey-device.ts`): when the button is there, what is sent, where a success goes, and what is said of each way it
 * does not finish.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { AuthMethods, PasskeySignInRequest } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { browserNativePorts, keepNativeHandoff } from '../native/pending';
import { browserReturnStorage, keepReturnPlace } from '../shell/return-place';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { anApi } from '../../testing/fake-api';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { aPasskeyDevice, type PasskeyDevice } from '../../testing/passkey-device';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const METHODS: AuthMethods = {
  github: true,
  email: false,
  oidc: null,
  google: false,
  signUp: 'invite-only',
  password: true,
  passkey: true,
};

let device: PasskeyDevice | undefined;

afterEach(() => {
  device?.remove();
  device = undefined;
});

interface Visited {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  /** Every challenge asked for, and every answer sent. */
  readonly asked: number[];
  readonly sent: PasskeySignInRequest[];
}

const visit = async (
  overrides: Partial<Api> = {},
  methods: AuthMethods = METHODS,
  locale: 'en' | 'tr' = 'en',
): Promise<Visited> => {
  let signedIn = false;
  const asked: number[] = [];
  const sent: PasskeySignInRequest[] = [];
  const api = aSignedInApi({
    me: () =>
      signedIn
        ? Promise.resolve(aSession())
        : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    // A case's own `me` or `authMethods` stands over these.
    authMethods: () => Promise.resolve(methods),
    ...overrides,
    askPasskeySignIn: async () => {
      asked.push(asked.length + 1);
      await overrides.askPasskeySignIn?.();
      return {
        challenge: Buffer.from(`challenge-${String(asked.length)}`).toString('base64url'),
        rpId: 'localhost',
        userVerification: 'required',
      };
    },
    signInWithPasskey: async (answer) => {
      sent.push(answer);
      await overrides.signInWithPasskey?.(answer);
      signedIn = true;
    },
  });
  const view = await renderApp(<Outlet />, { path: '/sign-in', api, locale });
  await settle();
  return { view, asked, sent };
};

const NAME = 'Sign in with a passkey';

const press = async (view: Visited['view'], name = NAME): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const answer = async (): Promise<void> => {
  await act(async () => {
    device?.prompt().answer();
    await Promise.resolve();
  });
  await settle();
};

const refuse = async (name: string): Promise<void> => {
  await act(async () => {
    device?.prompt().refuse(name);
    await Promise.resolve();
  });
  await settle();
};

/** What the button is read with: the sentence under it. */
const saidOf = (button: HTMLElement): string =>
  (button.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join('');

describe('whether the sign-in card offers a passkey', () => {
  test('below single sign-on and above GitHub and Google, read with the other ways in', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({}, { ...METHODS, oidc: { name: 'Acme' }, google: true });
    const button = view.getByRole('button', { name: NAME });
    const names = [...(button.closest('.sign-in-ways')?.querySelectorAll('a, button') ?? [])].map(
      (each) => each.textContent,
    );
    expect(names).toEqual([
      'Continue with Acme',
      NAME,
      'Continue with GitHub',
      'Continue with Google',
    ]);
    await expectNoAxeViolations(view.container);
  });

  test('where it is the only other way, the rule that parts it from the password is drawn', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({}, { ...METHODS, github: false, email: true });
    expect(view.getByRole('button', { name: NAME })).toBeDefined();
    expect(view.getByText('or')).toBeDefined();
  });

  test('a server no one has set up says so all the same: nobody there has a passkey yet', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({}, { ...METHODS, github: false });
    expect(view.getByRole('heading', { name: 'This server is not set up yet' })).toBeDefined();
  });

  test.each<[string, AuthMethods]>([
    ['the server says no', { ...METHODS, passkey: false }],
    [
      'the server is older than passkeys',
      { github: true, email: false, oidc: null, google: false, signUp: 'open', password: true },
    ],
  ])('nothing where %s', async (_which, methods) => {
    device = aPasskeyDevice();
    const { view } = await visit({}, methods);
    expect(view.getByRole('link', { name: 'Continue with GitHub' })).toBeDefined();
    expect(view.queryByRole('button', { name: NAME })).toBeNull();
  });

  test('nothing in a browser without passkeys', async () => {
    const { view } = await visit();
    expect(view.getByRole('link', { name: 'Continue with GitHub' })).toBeDefined();
    expect(view.queryByRole('button', { name: NAME })).toBeNull();
  });

  test('nothing where the server could not be asked', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({
      authMethods: anApi({
        authMethods: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')),
      }).authMethods,
    });
    expect(view.queryByRole('button', { name: NAME })).toBeNull();
  });

  test('in Turkish', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({}, METHODS, 'tr');
    expect(view.getByRole('button', { name: 'Geçiş anahtarıyla oturum aç' })).toBeDefined();
  });
});

describe('signing in with a passkey', () => {
  test('asks for a challenge, then the device, sends what the server declares and goes on', async () => {
    device = aPasskeyDevice();
    const { view, asked, sent } = await visit();
    await press(view);
    expect(device.asked).toEqual([Buffer.from('challenge-1').toString('base64url')]);
    await answer();
    expect(asked).toEqual([1]);
    expect(
      sent.map((each) => [Object.keys(each).sort(), Object.keys(each.response).sort()]),
    ).toEqual([
      [
        ['id', 'rawId', 'response', 'type'],
        ['authenticatorData', 'clientDataJSON', 'signature'],
      ],
    ]);
    expect(view.world.history.stack.at(-1)).not.toBe('/sign-in');
  });

  test('the way back to the page that was asked for is a password’s (D-546)', async () => {
    device = aPasskeyDevice();
    const { view } = await visit();
    keepReturnPlace(browserReturnStorage(), {
      path: '/w/acme/settings/account',
      userId: aSession().user.id,
      act: 'change',
    });
    await press(view);
    await answer();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/settings/account');
  });

  test('the application that asked to sign in gets its consent, as after a password', async () => {
    device = aPasskeyDevice();
    keepNativeHandoff({ challenge: 'a'.repeat(43), state: 'b'.repeat(43) }, browserNativePorts());
    const { view } = await visit();
    await press(view);
    await answer();
    expect(view.world.history.stack.at(-1)).toStartWith('/sign-in/native');
    window.sessionStorage.clear();
  });

  test('a prompt that was closed is no error: a quiet line, nothing sent, and another challenge at the next press', async () => {
    device = aPasskeyDevice();
    const { view, asked, sent } = await visit();
    await press(view);
    await refuse('NotAllowedError');
    const button = view.getByRole('button', { name: NAME });
    expect(saidOf(button)).toBe('No passkey was used.');
    expect(view.getByText('No passkey was used.').className).not.toMatch(/danger|warning/);
    expect(sent).toEqual([]);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expectFocusOn(button);
    await press(view);
    expect(view.queryByText('No passkey was used.')).toBeNull();
    expect(asked).toEqual([1, 2]);
    expect(device.asked[1]).toBe(Buffer.from('challenge-2').toString('base64url'));
  });

  test('pressed twice, it asks once, and says that it is working', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit();
    await press(view);
    await press(view);
    expect(asked).toEqual([1]);
    expect(view.getByRole('button', { name: NAME }).getAttribute('aria-busy')).toBe('true');
  });

  test.each<[string, LibraryFailure, string]>([
    [
      'a passkey the server does not take says to sign in another way',
      new LibraryFailure(401, 'PASSKEY_REFUSED'),
      'That passkey did not sign you in. Sign in another way.',
    ],
    [
      'a server that did not answer is not blamed on the person',
      new LibraryFailure(0, 'NETWORK'),
      'Purlay could not be reached. Check your connection and try again.',
    ],
    [
      'anything else says to try again',
      new LibraryFailure(500, 'MALFORMED'),
      'Signing in did not finish. Try again in a moment.',
    ],
  ])('%s', async (_which, failure, words) => {
    device = aPasskeyDevice();
    const { view } = await visit({
      signInWithPasskey: () => Promise.reject(failure),
    });
    await press(view);
    await answer();
    const button = view.getByRole('button', { name: NAME });
    expect(saidOf(button)).toBe(words);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('with no connection nothing is asked, and the card says so', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit();
    const online = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    try {
      await press(view);
      expect(saidOf(view.getByRole('button', { name: NAME }))).toBe(
        'Purlay could not be reached. Check your connection and try again.',
      );
      expect(asked).toEqual([]);
    } finally {
      if (online === undefined) Reflect.deleteProperty(window.navigator, 'onLine');
      else Object.defineProperty(window.navigator, 'onLine', online);
    }
  });

  test('a challenge that could not be read says to try again, and the device is not asked', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({
      askPasskeySignIn: () => Promise.reject(new ApiError(200, 'MALFORMED', 'odd')),
    });
    await press(view);
    expect(saidOf(view.getByRole('button', { name: NAME }))).toBe(
      'Signing in did not finish. Try again in a moment.',
    );
    expect(device.asked).toEqual([]);
  });

  test('a sign-in whose person cannot be read says to try again, and stays on the card', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({
      me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    });
    await press(view);
    await answer();
    const button = view.getByRole('button', { name: NAME });
    expect(saidOf(button)).toBe('Signing in did not finish. Try again in a moment.');
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('past the limit the wait is told, and the device is not asked until it is over', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit({
      askPasskeySignIn: () => Promise.reject(new LibraryFailure(429, 'RATE_LIMITED', null, 600)),
    });
    await press(view);
    const button = view.getByRole('button', { name: NAME });
    expect(saidOf(button)).toBe('Too many attempts. Try again in 10 minutes.');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await press(view);
    expect(asked).toEqual([1]);
    expect(device.asked).toEqual([]);
  });

  test('a server that takes no passkeys any more is asked again how to sign in', async () => {
    device = aPasskeyDevice();
    let reads = 0;
    const { view } = await visit({
      authMethods: () => {
        reads += 1;
        return Promise.resolve({ ...METHODS, passkey: reads === 1 });
      },
      askPasskeySignIn: () => Promise.reject(new LibraryFailure(404, 'ROUTE_NOT_FOUND')),
    });
    await press(view);
    expect(view.queryByRole('button', { name: NAME })).toBeNull();
  });

  test('a card that is left closes the device’s prompt', async () => {
    device = aPasskeyDevice();
    const { view, sent } = await visit();
    await press(view);
    view.unmount();
    await settle();
    expect(device.prompt().aborted).toBe(true);
    expect(sent).toEqual([]);
  });
});
