/**
 * Signing in with a passkey from the sign-in card (#2517, D-566), against the fake API and a stand-in for the browser's prompt
 * (`testing/passkey-device.ts`): when the button is there, what is sent, where a success goes, and what is said of each way it
 * does not finish.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { AuthMethods, PasskeySignInRequest } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { Announcer } from '../../ui/announcer';
import { endMoment } from '../../ui/moment';
import type { Api } from '../../data/api';
import { browserNativePorts, keepNativeHandoff } from '../native/pending';
import { browserReturnStorage, keepReturnPlace } from '../shell/return-place';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { anApi } from '../../testing/fake-api';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { holdingAnimations } from '../../testing/moments';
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
  path = '/sign-in',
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
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    { path, api, locale },
  );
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

/** What the announcer has been given to say, in one of its two voices. */
const heard = (view: Visited['view'], voice: 'polite' | 'assertive'): string =>
  [...view.container.querySelectorAll(`[aria-live="${voice}"]`)]
    .map((region) => region.textContent)
    .join('');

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
    const line = button.nextElementSibling?.querySelector('p');
    expect(line?.className).not.toMatch(/danger|warning/);
    expect(sent).toEqual([]);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expectFocusOn(button);
    await press(view);
    expect(saidOf(button)).toBe('');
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
      'That passkey did not sign you in. Try again, or sign in another way.',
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

  test('with no connection nothing is asked, and the card’s one sentence has the focus, as for a password', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit();
    const online = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    const connection = async (on: boolean): Promise<void> => {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: on });
      await act(async () => {
        window.dispatchEvent(new Event(on ? 'online' : 'offline'));
        await Promise.resolve();
      });
    };
    try {
      await connection(false);
      await press(view);
      const line = view.getByText('You are offline. You can sign in once you are connected.');
      expectFocusOn(line);
      expect(view.queryByText(/could not be reached/)).toBeNull();
      expect(asked).toEqual([]);
      await connection(true);
      expect(saidOf(view.getByRole('button', { name: NAME }))).toBe('');
    } finally {
      await connection(true);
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

describe('what is said, and from where the card leaves', () => {
  test('a closed prompt is spoken politely and a refusal at once, and the line keeps no room', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({
      signInWithPasskey: () => Promise.reject(new LibraryFailure(401, 'PASSKEY_REFUSED')),
    });
    const button = view.getByRole('button', { name: NAME });
    // Nothing said yet: the ways in stand close under one another.
    expect(button.nextElementSibling?.className).not.toMatch(/min-h|mb-/);
    await press(view);
    await refuse('NotAllowedError');
    expect(heard(view, 'polite')).toContain('No passkey was used.');
    expect(heard(view, 'assertive')).toBe('');
    expect(button.nextElementSibling?.className).not.toMatch(/min-h/);
    await press(view);
    await answer();
    expect(heard(view, 'assertive')).toContain('That passkey did not sign you in.');
  });

  test('what is under the line glides with it: GitHub’s column, as one', async () => {
    device = aPasskeyDevice();
    const { view } = await visit();
    const under = view.getByRole('link', { name: 'Continue with GitHub' }).closest('[data-glides]');
    expect(under).not.toBeNull();
    expect(under?.contains(view.getByRole('button', { name: NAME }))).toBe(false);
    expect(under?.textContent).toContain('Purlay asks GitHub');
  });

  test('the card leaves by the passkey’s own button', async () => {
    device = aPasskeyDevice();
    const animations = holdingAnimations();
    try {
      const { view } = await visit();
      const button = view.getByRole('button', { name: NAME });
      await press(view);
      await answer();
      expect(button.style.opacity).toBe('0');
    } finally {
      endMoment();
      animations.stop();
    }
  });

  test('a card that is left says nothing afterwards', async () => {
    device = aPasskeyDevice();
    const { view } = await visit({}, { ...METHODS, passwordReset: true });
    await press(view);
    await person().click(view.getByRole('link', { name: 'Forgot your password?' }));
    await settle();
    expect(view.queryByRole('button', { name: NAME })).toBeNull();
    expect(heard(view, 'polite')).not.toContain('No passkey was used.');
  });
});

describe('one way of signing in at a time (#2517)', () => {
  const PASSWORD = 'analytical engine 1843';
  const typed = async (view: Visited['view']): Promise<void> => {
    await person().type(view.getByRole('textbox', { name: 'Email address' }), 'ada@example.test');
    await person().type(view.getByLabelText('Password'), PASSWORD);
  };
  const submit = (view: Visited['view']): Promise<void> => press(view, 'Sign in');
  const github = (view: Visited['view']): HTMLElement =>
    view.getByRole('link', { name: 'Continue with GitHub' });
  /** Whether a press on a link would be followed. */
  const followed = async (link: HTMLElement): Promise<boolean> => {
    let went = true;
    await act(async () => {
      went = fireEvent.click(link);
      await Promise.resolve();
    });
    return went;
  };

  test('while a password is on its way no passkey is asked for, and a refused password frees the card', async () => {
    device = aPasskeyDevice();
    let refuseIt: (() => void) | undefined;
    const { view, asked } = await visit({
      signInWithPassword: () =>
        new Promise((_resolve, reject) => {
          refuseIt = (): void => {
            reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD'));
          };
        }),
    });
    await typed(view);
    await submit(view);
    const button = view.getByRole('button', { name: NAME });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(github(view).getAttribute('aria-disabled')).toBe('true');
    await press(view);
    expect(asked).toEqual([]);
    expect(await followed(github(view))).toBe(false);
    await act(async () => {
      refuseIt?.();
      await Promise.resolve();
    });
    await settle();
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(github(view).getAttribute('aria-disabled')).toBeNull();
    await press(view);
    expect(asked).toEqual([1]);
  });

  test('while the device is asked no password and no link by email is sent, and a closed prompt frees the card', async () => {
    device = aPasskeyDevice();
    const passwords: string[] = [];
    const links: string[] = [];
    const { view } = await visit(
      {
        signInWithPassword: ({ email }) => {
          passwords.push(email);
          return Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD'));
        },
        requestEmailSignIn: ({ email }) => {
          links.push(email);
          return Promise.resolve();
        },
      },
      { ...METHODS, email: true },
    );
    await typed(view);
    await press(view);
    const submitting = view.getByRole('button', { name: 'Sign in' });
    const linking = view.getByRole('button', { name: 'Email me a sign-in link instead' });
    expect(submitting.getAttribute('aria-disabled')).toBe('true');
    expect(linking.getAttribute('aria-disabled')).toBe('true');
    // Drawn held, as the buttons are: a link that looked ready would be pressed for nothing.
    expect(linking.getAttribute('data-waiting')).toBe('');
    await submit(view);
    await press(view, 'Email me a sign-in link instead');
    expect([passwords, links]).toEqual([[], []]);
    await refuse('NotAllowedError');
    await submit(view);
    expect(passwords).toEqual(['ada@example.test']);
  });

  test('a link by email on its way holds the passkey until it is answered', async () => {
    device = aPasskeyDevice();
    let send: (() => void) | undefined;
    const { view, asked } = await visit(
      {
        requestEmailSignIn: () =>
          new Promise((_resolve, reject) => {
            send = (): void => {
              reject(new ApiError(429, 'RATE_LIMITED', 'wait'));
            };
          }),
      },
      { ...METHODS, email: true },
    );
    await typed(view);
    await press(view, 'Email me a sign-in link instead');
    await press(view);
    expect(asked).toEqual([]);
    await act(async () => {
      send?.();
      await Promise.resolve();
    });
    await settle();
    await press(view);
    expect(asked).toEqual([1]);
  });

  test('once GitHub’s page is on its way no passkey and no password is sent', async () => {
    device = aPasskeyDevice();
    let passwords = 0;
    const { view, asked } = await visit({
      signInWithPassword: () => {
        passwords += 1;
        return Promise.resolve('signed-in' as const);
      },
    });
    await typed(view);
    await followed(github(view));
    await press(view);
    await submit(view);
    expect([asked, passwords]).toEqual([[], 0]);
  });

  test('a company’s sign-in is held while the device is asked', async () => {
    device = aPasskeyDevice();
    const chosen: string[] = [];
    const { view } = await visit(
      {
        companySignInOptions: () =>
          Promise.resolve({ workspace: 'acme', connections: [{ id: 'c1', name: 'Acme SSO' }] }),
        signInWithCompany: ({ connectionId }) => {
          chosen.push(connectionId);
          return Promise.reject(new ApiError(500, 'INTERNAL', 'no'));
        },
      },
      { ...METHODS, company: { callbackUrl: 'https://purlay.example/auth/company/callback' } },
      'en',
      '/sign-in?workspace=acme',
    );
    await press(view, 'Find company sign-in');
    await press(view);
    await press(view, 'Continue with Acme SSO');
    expect(chosen).toEqual([]);
    await refuse('NotAllowedError');
    await press(view, 'Continue with Acme SSO');
    expect(chosen).toEqual(['c1']);
    // A start the server refused frees the card.
    expect(view.getByRole('button', { name: NAME }).getAttribute('aria-disabled')).toBeNull();
  });

  test('back from the second step the card is free', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit({
      signInWithPassword: () => Promise.resolve('second-step' as const),
    });
    await typed(view);
    await submit(view);
    await press(view, 'Start over');
    await press(view);
    expect(asked).toEqual([1]);
  });

  /** Both pressed in one turn, before anything is drawn again. */
  const together = async (first: HTMLElement, second: HTMLElement): Promise<void> => {
    await act(async () => {
      first.click();
      second.click();
      await Promise.resolve();
    });
    await settle();
  };

  test('a password pressed in the same turn as the passkey is not sent', async () => {
    device = aPasskeyDevice();
    let passwords = 0;
    const { view, asked } = await visit({
      signInWithPassword: () => {
        passwords += 1;
        return Promise.resolve('signed-in' as const);
      },
    });
    await typed(view);
    await together(
      view.getByRole('button', { name: NAME }),
      view.getByRole('button', { name: 'Sign in' }),
    );
    expect([asked, passwords]).toEqual([[1], 0]);
  });

  test('a company pressed in the same turn as the passkey is not asked for', async () => {
    device = aPasskeyDevice();
    const chosen: string[] = [];
    const { view } = await visit(
      {
        companySignInOptions: () =>
          Promise.resolve({ workspace: 'acme', connections: [{ id: 'c1', name: 'Acme SSO' }] }),
        signInWithCompany: ({ connectionId }) => {
          chosen.push(connectionId);
          return Promise.reject(new ApiError(500, 'INTERNAL', 'no'));
        },
      },
      { ...METHODS, company: { callbackUrl: 'https://purlay.example/auth/company/callback' } },
      'en',
      '/sign-in?workspace=acme',
    );
    await press(view, 'Find company sign-in');
    await together(
      view.getByRole('button', { name: NAME }),
      view.getByRole('button', { name: 'Continue with Acme SSO' }),
    );
    expect(chosen).toEqual([]);
  });

  test('two presses before the card is drawn again ask once', async () => {
    device = aPasskeyDevice();
    const { view, asked } = await visit();
    const button = view.getByRole('button', { name: NAME });
    await act(async () => {
      button.click();
      button.click();
      await Promise.resolve();
    });
    await settle();
    expect(asked).toEqual([1]);
  });
});
