/**
 * The sign-in card's own behaviour (`UX.md` §11): what each answer does to the fields, the focus, the button and the two live
 * regions; a wait that holds the step and clears itself; the password shown and hidden; Caps Lock; being offline; and a sign-in
 * whose identity could not be read. What is sent, and the words of each refusal, are `password-sign-in.test.tsx`'s.
 */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react';
import type { MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { useMe } from '../../data/queries';
import type { Api } from '../../data/api';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { expectFocusOn, tabOrder } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { holdingAnimations, lessMotion } from '../../testing/moments';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { person } from '../../testing/user';
import { renderApp } from '../../testing/render';
import { systemClock } from '../../system-clock';
import { Announcer } from '../../ui/announcer';
import { endMoment, momentPlaying } from '../../ui/moment';
import { browserInvitationPorts, forgetInvitation, keepInvitation } from '../invitations/pending';
import { browserNativePorts, forgetNativeHandoff, keepNativeHandoff } from '../native/pending';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 4));
    });
  }
};

const METHODS = {
  github: true,
  email: true,
  oidc: null,
  google: false,
  signUp: 'invite-only',
  password: true,
  passwordReset: true,
} as const;

const unauthenticated = (): ApiError => new ApiError(401, 'UNAUTHENTICATED', 'no');

/** The card over a server that answers as told; `me` is nobody until `identity` says otherwise. */
const visit = async (
  overrides: Partial<Api> = {},
  { path = '/sign-in', locale = 'en' }: { path?: string; locale?: 'en' | 'tr' } = {},
): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    {
      path,
      locale,
      api: aSignedInApi({
        me: () => Promise.reject(unauthenticated()),
        authMethods: () => Promise.resolve(METHODS),
        ...overrides,
      }),
    },
  );
  await settle();
  return view;
};

const email = (view: View): HTMLInputElement =>
  view.getByRole('textbox', { name: 'Email address' }) as HTMLInputElement;
const password = (view: View): HTMLInputElement =>
  view.getByLabelText('Password') as HTMLInputElement;
const code = (view: View): HTMLInputElement => view.getByLabelText('Code') as HTMLInputElement;
const signInButton = (view: View): HTMLElement => view.getByRole('button', { name: 'Sign in' });

const region = (view: View, tone: 'polite' | 'assertive'): string =>
  view.container.querySelector(`[aria-live="${tone}"][data-announcer]`)?.textContent ?? 'no region';

/** Longer than one animation frame. */
const FRAME_MS = 20;

/** What a screen reader reads with the field, after its name. */
const describedBy = (field: HTMLElement): string =>
  (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join('');

const type = async (
  view: View,
  address = 'ada@example.test',
  secret = 'a secret',
): Promise<void> => {
  const user = person();
  await user.clear(email(view));
  await user.type(email(view), address);
  await user.clear(password(view));
  if (secret !== '') await user.type(password(view), secret);
};

/** Signs in by the button, as a pointer does. */
const press = async (view: View): Promise<void> => {
  await person().click(signInButton(view));
  await settle();
};

const refusing =
  (failure: Error): Api['signInWithPassword'] =>
  () =>
    Promise.reject(failure);

const online = (value: boolean): void => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
};

afterEach(() => {
  online(true);
  // The view is gone by now, and with it the listener that would have told the query client.
  onlineManager.setOnline(true);
  window.sessionStorage.clear();
});

/** A key pressed with Caps Lock on or off; the test DOM's keyboard events carry no modifier state of their own. */
const key = (target: HTMLElement, kind: 'keydown' | 'keyup', capsLock: boolean): void => {
  const event = new KeyboardEvent(kind, { key: 'a', bubbles: true });
  Object.defineProperty(event, 'getModifierState', {
    value: (name: string) => name === 'CapsLock' && capsLock,
  });
  fireEvent(target, event);
};

describe('arriving', () => {
  test('Tab goes address, password, show, forgot, Sign in', async () => {
    const view = await visit();
    const names = tabOrder(view.container).map(
      (stop) =>
        stop.getAttribute('aria-label') ??
        (stop instanceof HTMLInputElement ? stop.name || 'input' : stop.textContent),
    );
    expect(names.slice(0, 5)).toEqual([
      'email',
      'password',
      'Show password',
      'Forgot your password?',
      // The button's faces share its cell; the one that shows is its name.
      signInButton(view).textContent,
    ]);
    expect(view.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await expectNoAxeViolations(view.container);
  });

  test('the address has the focus where there is a pointer, and nothing has where there is only touch', async () => {
    const real = window.matchMedia.bind(window);
    try {
      for (const fine of [true, false]) {
        window.matchMedia = (query): MediaQueryList => {
          const list = real(query);
          if (query === '(pointer: fine)') Object.defineProperty(list, 'matches', { value: fine });
          return list;
        };
        const view = await visit();
        // On touch a focused field would open a keyboard nobody asked for over the card.
        expectFocusOn(fine ? email(view) : document.body);
        view.unmount();
      }
    } finally {
      window.matchMedia = real;
    }
  });

  test('a manager is told which field is which, and its fill is sent though it fired no event', async () => {
    const sent: unknown[] = [];
    const view = await visit({
      signInWithPassword: async (input) => {
        sent.push(input);
        return await Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD'));
      },
    });
    expect(email(view).getAttribute('autocomplete')).toBe('username');
    expect(password(view).getAttribute('autocomplete')).toBe('current-password');
    expect([email(view).name, password(view).name]).toEqual(['email', 'password']);
    // Written into the page by a program, with no `input` event: what a manager did before the page was listening.
    email(view).value = 'filled@example.test';
    password(view).value = 'filled in';
    // Something else on the card is drawn again meanwhile, which must not empty them.
    online(false);
    online(true);
    expect(email(view).value).toBe('filled@example.test');
    await press(view);
    expect(sent).toEqual([{ email: 'filled@example.test', password: 'filled in' }]);
  });

  test('the note that says why they are here is read with the address', async () => {
    const view = await visit({}, { path: '/sign-in?reason=ended' });
    expect(describedBy(email(view))).toContain('Your session ended.');
  });

  test('the form does not wait for the server’s word on the other ways in', async () => {
    const view = await visit({ authMethods: () => new Promise(() => undefined) });
    expect(email(view)).toBeDefined();
    expect(password(view)).toBeDefined();
    expect(view.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    expect(view.getByRole('status').textContent).toContain('Loading');
  });
});

describe('the card arriving', () => {
  test('it rises at most once a visit: coming back to it is not arriving', async () => {
    const before = await visit();
    before.unmount();
    const again = await visit();
    expect(again.container.querySelector('.sign-in-card')?.classList).not.toContain(
      'sign-in-enter',
    );
  });

  test('a field the keyboard covers is brought into what is left of the window', async () => {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    try {
      const view = await visit();
      const brought: unknown[] = [];
      password(view).scrollIntoView = (options): void => {
        brought.push(options);
      };
      act(() => {
        password(view).focus();
      });
      viewport.dispatchEvent(new Event('resize'));
      expect(brought).toEqual([]);
      viewport.height = window.innerHeight / 2;
      viewport.dispatchEvent(new Event('resize'));
      expect(brought).toEqual([{ block: 'center' }]);
    } finally {
      Reflect.deleteProperty(window, 'visualViewport');
    }
  });
});

describe('which server it is', () => {
  const instance = (displayName: string): Partial<Api> => ({
    instanceInfo: () =>
      Promise.resolve({
        displayName,
        supportUrl: 'https://help.example.test/',
        allowedEmailDomains: ['example.test'],
        requireAccountApproval: true,
      }),
  });

  test('the host is said beside the name its administrator gave it, and what joining takes is kept', async () => {
    const view = await visit(instance('Acme Mühendislik'));
    const server = view.getAllByText(window.location.host)[0]?.closest('p');
    expect(server?.textContent).toBe(`Acme MühendislikServer: ${window.location.host}`);
    expect(view.getByText(/example\.test$/)).toBeDefined();
    expect(view.getByText('New accounts need administrator approval.')).toBeDefined();
    expect(view.getByRole('link', { name: 'Contact support' })).toBeDefined();
  });

  test('a server with no name of its own is its host alone', async () => {
    const view = await visit(instance('Purlay'));
    const server = view.getAllByText(window.location.host)[0]?.closest('p');
    expect(server?.textContent).toBe(`Server: ${window.location.host}`);
  });
});

describe('a refusal', () => {
  test('wrong: the password is marked, focused and selected, and read once, as its description', async () => {
    const view = await visit({
      signInWithPassword: refusing(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
    });
    await type(view);
    await press(view);
    expect(password(view).getAttribute('aria-invalid')).toBe('true');
    expect(email(view).hasAttribute('aria-invalid')).toBe(false);
    expectFocusOn(password(view));
    expect([password(view).selectionStart, password(view).selectionEnd]).toEqual([0, 8]);
    expect(describedBy(password(view))).toBe('Wrong email or password.');
    // Focus moved there, so the description is what is read: the region stays empty, or it would be read twice.
    expect(region(view, 'assertive')).toBe('');
    expect(view.queryByRole('alert')).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  test('wrong, after Enter in the field: focus is there already, so the region says it', async () => {
    const view = await visit({
      signInWithPassword: refusing(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
    });
    await type(view);
    await person().keyboard('{Enter}');
    await settle();
    expectFocusOn(password(view));
    expect(region(view, 'assertive')).toBe('Wrong email or password.');
  });

  test.each([
    ['', 'a secret', 'Enter your email address.', 'email'],
    ['not an address', 'a secret', 'That is not an email address.', 'email'],
    ['ada@example.test', '', 'Enter your password.', 'password'],
  ] as const)(
    '%p and %p are said on the field, and nothing is sent',
    async (address, secret, words, name) => {
      let asked = 0;
      const view = await visit({
        signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
          asked += 1;
          return Promise.resolve('signed-in' as const);
        },
      });
      if (address !== '') await person().type(email(view), address);
      if (secret !== '') await person().type(password(view), secret);
      await press(view);
      const field = name === 'email' ? email(view) : password(view);
      expect(asked).toBe(0);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(field)).toContain(words);
      expectFocusOn(field);
    },
  );

  test('Enter in the address with no password: on touch it is Next, to the password; with a pointer it is said', async () => {
    const real = window.matchMedia.bind(window);
    try {
      for (const fine of [false, true]) {
        window.matchMedia = (query): MediaQueryList => {
          const list = real(query);
          if (query === '(pointer: fine)') Object.defineProperty(list, 'matches', { value: fine });
          return list;
        };
        const sent: string[] = [];
        const view = await visit({
          signInWithPassword: (input): ReturnType<Api['signInWithPassword']> => {
            sent.push(input.password);
            return new Promise(() => undefined);
          },
        });
        await person().type(email(view), 'ada@example.test{Enter}');
        await settle();
        expectFocusOn(password(view));
        expect(sent).toEqual([]);
        expect(password(view).hasAttribute('aria-invalid')).toBe(fine);
        expect(describedBy(password(view))).toBe(fine ? 'Enter your password.' : '');
        // Both filled, Enter in the address signs in as it always did.
        await person().type(password(view), 'a secret');
        act(() => {
          email(view).focus();
        });
        await person().keyboard('{Enter}');
        await settle();
        expect(sent).toEqual(['a secret']);
        view.unmount();
      }
    } finally {
      window.matchMedia = real;
    }
  });

  test.each([
    [new LibraryFailure(0, 'NETWORK'), 'Purlay could not be reached.'],
    [new LibraryFailure(500, 'INTERNAL_SERVER_ERROR'), 'Signing in did not finish.'],
  ])('%s is nobody’s field: the region says it, the typing stays', async (failure, words) => {
    const view = await visit({ signInWithPassword: refusing(failure) });
    await type(view);
    await press(view);
    expect(region(view, 'assertive')).toContain(words);
    expect(password(view).hasAttribute('aria-invalid')).toBe(false);
    expect(password(view).value).toBe('a secret');
    expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('while the server is asked', () => {
  test('the button says so and keeps focus; a second press sends nothing', async () => {
    let asked = 0;
    const view = await visit({
      signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
        asked += 1;
        return new Promise(() => undefined);
      },
    });
    await type(view);
    await press(view);
    const button = view.getByRole('button', { name: 'Signing in' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expectFocusOn(button);
    expect(region(view, 'polite')).toBe('Signing in');
    await person().click(button);
    fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
    await settle();
    expect(asked).toBe(1);
  });

  test('a sign-in whose identity cannot be read says so and lets go of the button', async () => {
    for (const failure of [unauthenticated(), new ApiError(503, 'INTERNAL', 'down')]) {
      const view = await visit({
        me: () => Promise.reject(failure),
        signInWithPassword: () => Promise.resolve('signed-in' as const),
      });
      await type(view);
      await press(view);
      expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
      expect(region(view, 'assertive')).toContain('Signing in did not finish.');
      expect(view.world.history.stack.at(-1)).toBe('/sign-in');
      view.unmount();
    }
  });

  test('an identity that never comes is not waited for forever', async () => {
    let signedIn = false;
    const view = await visit({
      me: () =>
        signedIn ? new Promise<MeResponse>(() => undefined) : Promise.reject(unauthenticated()),
      signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
        signedIn = true;
        return Promise.resolve('signed-in' as const);
      },
    });
    await type(view);
    jest.useFakeTimers({ now: systemClock.now() });
    try {
      fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      expect(view.getByRole('button', { name: 'Signed in' })).toBeDefined();
      for (let second = 0; second < 16; second++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
          await Promise.resolve();
        });
      }
    } finally {
      jest.useRealTimers();
    }
    await settle();
    expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('too many attempts', () => {
  const tooMany = (): { readonly api: Partial<Api>; readonly asked: () => number } => {
    let asked = 0;
    return {
      api: {
        signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
          asked += 1;
          return Promise.reject(new LibraryFailure(429, 'RATE_LIMITED', null, 120));
        },
      },
      asked: () => asked,
    };
  };

  test('is a wait: said politely, the password not called wrong, and the step held', async () => {
    const server = tooMany();
    const view = await visit(server.api);
    await type(view);
    await press(view);
    expect(region(view, 'polite')).toBe('Too many attempts. Try again in 2 minutes.');
    expect(region(view, 'assertive')).toBe('');
    expect(password(view).hasAttribute('aria-invalid')).toBe(false);
    expect(view.container.textContent).not.toMatch(/locked/i);
    const button = signInButton(view);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    await press(view);
    act(() => {
      password(view).focus();
    });
    await person().keyboard('{Enter}');
    fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
    await settle();
    expect(server.asked()).toBe(1);
    await expectNoAxeViolations(view.container);
  });

  test('another address lets go of it', async () => {
    const server = tooMany();
    const view = await visit(server.api);
    await type(view);
    await press(view);
    await person().type(email(view), 'x');
    expect(view.queryByText(/Too many attempts/, { selector: 'p, p *' })).toBeNull();
    expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
    await press(view);
    expect(server.asked()).toBe(2);
  });

  test('an answer for one address does not hold another typed while it was asked', async () => {
    let answer: (failure: Error) => void = () => undefined;
    const view = await visit({
      signInWithPassword: () =>
        new Promise((_resolve, reject) => {
          answer = reject;
        }),
    });
    await type(view);
    await press(view);
    await person().clear(email(view));
    await person().type(email(view), 'grace@example.test');
    await act(async () => {
      answer(new LibraryFailure(429, 'RATE_LIMITED', null, 120));
      await Promise.resolve();
    });
    await settle();
    expect(view.queryByText(/Too many attempts/, { selector: 'p, p *' })).toBeNull();
    expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
  });

  test('counts its minutes down without saying them again, and clears itself', async () => {
    const view = await visit(tooMany().api);
    await type(view);
    jest.useFakeTimers({ now: systemClock.now() });
    const minutes = async (seconds: number): Promise<void> => {
      for (let second = 0; second < seconds; second++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
          await Promise.resolve();
        });
      }
    };
    try {
      fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      await minutes(1);
      const spoken = region(view, 'polite');
      expect(spoken).toBe('Too many attempts. Try again in 2 minutes.');
      await minutes(60);
      expect(describedBy(password(view))).toBe('Too many attempts. Try again in 59 seconds.');
      expect(region(view, 'polite')).toBe(spoken);
      await minutes(60);
      expect(describedBy(password(view))).toBe('');
      expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a full line is said as that, in seconds, counted down and over with them; also to one who typed another address meanwhile (#3078)', async () => {
    const full = Promise.withResolvers<never>();
    const view = await visit({ signInWithPassword: () => full.promise });
    await type(view);
    jest.useFakeTimers({ now: systemClock.now() });
    const seconds = async (count: number): Promise<void> => {
      for (let second = 0; second < count; second++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
          await Promise.resolve();
        });
      }
    };
    try {
      fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
      fireEvent.change(email(view), { target: { value: 'bob@example.test' } });
      full.reject(new LibraryFailure(429, 'RATE_LIMITED', 'many-signing-in', 15));
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      await seconds(1);
      const spoken = 'Many people are signing in right now. Try again in 15 seconds.';
      expect(region(view, 'polite')).toBe(spoken);
      expect(region(view, 'assertive')).toBe('');
      await seconds(4);
      expect(describedBy(password(view))).toBe(
        'Many people are signing in right now. Try again in 10 seconds.',
      );
      // Said once: the seconds are counted on the card, not aloud.
      expect(region(view, 'polite')).toBe(spoken);
      expect(signInButton(view).hasAttribute('aria-disabled')).toBe(true);
      await seconds(10);
      expect(describedBy(password(view))).toBe('');
      expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a refusal that names no wait holds for a minute', async () => {
    const view = await visit({
      signInWithPassword: refusing(new LibraryFailure(429, 'RATE_LIMITED', null, null)),
    });
    await type(view);
    jest.useFakeTimers({ now: systemClock.now() });
    try {
      fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      // The region is written on the next frame (ui/announcer), which a stopped clock has to be moved to.
      act(() => {
        jest.advanceTimersByTime(FRAME_MS);
      });
      expect(region(view, 'polite')).toBe('Too many attempts. Try again in 1 minute.');
      for (const [seconds, held] of [
        [58, true],
        [3, false],
      ] as const) {
        for (let second = 0; second < seconds; second++) {
          await act(async () => {
            jest.advanceTimersByTime(1000);
            await Promise.resolve();
          });
        }
        expect(signInButton(view).hasAttribute('aria-disabled')).toBe(held);
      }
    } finally {
      jest.useRealTimers();
    }
  });

  test('a tab whose timers slept is told the time that is left, not the ticks it missed', async () => {
    const view = await visit(tooMany().api);
    await type(view);
    const start = systemClock.now().getTime();
    jest.useFakeTimers({ now: start });
    try {
      fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      jest.setSystemTime(start + 121_000);
      await act(async () => {
        jest.advanceTimersByTime(1000);
        await Promise.resolve();
      });
      expect(signInButton(view).hasAttribute('aria-disabled')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('showing the password', () => {
  test('keeps focus and caret, and stays shown through a refusal the page makes itself', async () => {
    const view = await visit();
    await person().type(password(view), 'a secret');
    password(view).setSelectionRange(3, 3);
    const toggle = view.getByRole('button', { name: 'Show password' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await person().click(toggle);
    expect(password(view).type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expectFocusOn(password(view));
    expect(password(view).selectionStart).toBe(3);
    // No address: refused here, with nothing sent.
    await press(view);
    expect(password(view).type).toBe('text');
  });

  test('from the keyboard, focus stays on the toggle', async () => {
    const view = await visit();
    const toggle = view.getByRole('button', { name: 'Show password' });
    act(() => {
      toggle.focus();
    });
    await person().keyboard(' ');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expectFocusOn(toggle);
  });

  test('it is a password again before the request leaves', async () => {
    const types: string[] = [];
    let view: View | null = null;
    const api: Partial<Api> = {
      signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
        if (view !== null) types.push(password(view).type);
        return Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD'));
      },
    };
    view = await visit(api);
    await type(view);
    await person().click(view.getByRole('button', { name: 'Show password' }));
    await press(view);
    expect(types).toEqual(['password']);
    expect(view.getByRole('button', { name: 'Show password' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  test('Caps Lock is said with the field while it is on, and not once the field is left', async () => {
    const view = await visit();
    act(() => {
      password(view).focus();
    });
    key(password(view), 'keydown', true);
    expect(describedBy(password(view))).toBe('Caps Lock is on');
    key(password(view), 'keyup', false);
    expect(describedBy(password(view))).toBe('');
    key(password(view), 'keydown', true);
    act(() => {
      email(view).focus();
    });
    expect(view.queryByText('Caps Lock is on')).toBeNull();
  });
});

describe('offline', () => {
  test('is said before asking; a submit sends nothing and goes to the sentence', async () => {
    let asked = 0;
    const view = await visit({
      signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
        asked += 1;
        return Promise.resolve('signed-in' as const);
      },
    });
    expect(view.queryByText(/You are offline/)).toBeNull();
    online(false);
    const line = view.getByText(/You are offline/).closest('[tabindex="-1"]');
    await type(view);
    await press(view);
    expect(asked).toBe(0);
    expectFocusOn(line);
    await expectNoAxeViolations(view.container);
    online(true);
    expect(view.queryByText(/You are offline/)).toBeNull();
  });

  test('back online, focus goes from the sentence to the field the person was in', async () => {
    const view = await visit();
    online(false);
    await type(view);
    await person().keyboard('{Enter}');
    await settle();
    expectFocusOn(view.getByText(/You are offline/).closest('[tabindex="-1"]'));
    online(true);
    await settle();
    expectFocusOn(password(view));
  });

  test('back online after a press, focus goes to the step’s first field, never the page', async () => {
    const view = await visit();
    await type(view);
    online(false);
    await press(view);
    online(true);
    await settle();
    expectFocusOn(email(view));
  });
});

describe('the second step', () => {
  const asked = async (
    verifySignInCode: Api['verifySignInCode'],
    over: Partial<Api> = {},
  ): Promise<View> => {
    const view = await visit({
      signInWithPassword: () => Promise.resolve('second-step' as const),
      verifySignInCode,
      ...over,
    });
    await type(view);
    await press(view);
    return view;
  };

  test('is a step of its own: only the code, its own title, and whose sign-in it is', async () => {
    const view = await asked(() => Promise.resolve());
    expectFocusOn(code(view));
    // "Signing in" was the password's; the code's step does not start with it still said.
    expect(region(view, 'polite')).toBe('');
    expect(view.getAllByRole('heading', { level: 1 }).map((one) => one.textContent)).toEqual([
      'Two-step verification',
    ]);
    expect(view.getByText('ada@example.test')).toBeDefined();
    expect(view.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    expect(view.queryByText('Accounts are created by invitation.')).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  test('the sixth digit sends the code, spaces and all, once', async () => {
    const sent: string[] = [];
    const view = await asked((input) => {
      sent.push(input.code);
      return new Promise(() => undefined);
    });
    fireEvent.change(code(view), { target: { value: '123 45' } });
    await settle();
    expect(sent).toEqual([]);
    fireEvent.change(code(view), { target: { value: ' 123 456 ' } });
    fireEvent.change(code(view), { target: { value: '123456' } });
    await settle();
    await person().click(view.getByRole('button', { name: 'Verifying' }));
    await settle();
    expect(sent).toEqual(['123456']);
  });

  test('a backup code waits for its button', async () => {
    const sent: string[] = [];
    const view = await asked((input) => {
      sent.push(`${input.kind} ${input.code}`);
      return Promise.reject(new LibraryFailure(401, 'INVALID_BACKUP_CODE'));
    });
    await person().click(view.getByRole('button', { name: 'Use a backup code instead' }));
    fireEvent.change(view.getByLabelText('Backup code'), { target: { value: '123456' } });
    await settle();
    expect(sent).toEqual([]);
    await person().click(view.getByRole('button', { name: 'Verify' }));
    await settle();
    expect(sent).toEqual(['backup 123456']);
  });

  test('nothing entered is said on the field; a wrong one empties it and is read once', async () => {
    const view = await asked(() => Promise.reject(new LibraryFailure(401, 'INVALID_CODE')));
    await person().click(view.getByRole('button', { name: 'Verify' }));
    await settle();
    expect(describedBy(code(view))).toContain('Enter the code.');
    expectFocusOn(code(view));
    fireEvent.change(code(view), { target: { value: '111111' } });
    await settle();
    expect(code(view).value).toBe('');
    expect(code(view).getAttribute('aria-invalid')).toBe('true');
    expectFocusOn(code(view));
    // Focus never left, so the region is what says it.
    expect(region(view, 'assertive')).toBe('That code is not right. Try again.');
    // The same code again is asked again: it was entered again.
    fireEvent.change(code(view), { target: { value: '111111' } });
    await settle();
    expect(region(view, 'assertive')).toBe('That code is not right. Try again.');
  });

  test('too many wrong codes hold it: the field takes nothing, and focus goes to what still works', async () => {
    let sent = 0;
    const view = await asked(() => {
      sent += 1;
      return Promise.reject(new LibraryFailure(429, 'ACCOUNT_TEMPORARILY_LOCKED'));
    });
    fireEvent.change(code(view), { target: { value: '111111' } });
    await settle();
    expect(code(view).readOnly).toBe(true);
    expect(code(view).getAttribute('aria-disabled')).toBe('true');
    expect(view.getByRole('button', { name: 'Verify' }).getAttribute('aria-disabled')).toBe('true');
    expectFocusOn(view.getByRole('button', { name: 'Start over' }));
    expect(region(view, 'polite')).toBe('Too many wrong codes. Try again in 15 minutes.');
    fireEvent.submit(view.getByRole('form', { name: 'Two-step verification' }));
    await settle();
    expect(sent).toBe(1);
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Start over' }));
    await settle();
    expectFocusOn(password(view));
    expect(email(view).value).toBe('ada@example.test');
  });

  test('the password is not kept while the code is asked: Start over finds it empty, the address kept', async () => {
    const view = await asked(() => Promise.resolve());
    await person().click(view.getByRole('button', { name: 'Start over' }));
    await settle();
    expect(password(view).value).toBe('');
    expect(email(view).value).toBe('ada@example.test');
  });

  test('a wait the library names holds the step for that long, and no longer', async () => {
    const view = await asked(() =>
      Promise.reject(new LibraryFailure(429, 'RATE_LIMITED', null, 10)),
    );
    jest.useFakeTimers({ now: systemClock.now() });
    try {
      fireEvent.change(code(view), { target: { value: '111111' } });
      for (let turn = 0; turn < 20; turn++) await act(() => Promise.resolve());
      const verify = (): HTMLElement => view.getByRole('button', { name: 'Verify' });
      expect(verify().getAttribute('aria-disabled')).toBe('true');
      for (const [seconds, held] of [
        [8, true],
        [3, false],
      ] as const) {
        for (let second = 0; second < seconds; second++) {
          await act(async () => {
            jest.advanceTimersByTime(1000);
            await Promise.resolve();
          });
        }
        expect(verify().hasAttribute('aria-disabled')).toBe(held);
      }
    } finally {
      jest.useRealTimers();
    }
  });

  test('the field is read with what to enter and whose sign-in it is', async () => {
    const view = await asked(() => Promise.resolve());
    expect(describedBy(code(view))).toContain(
      'Enter the 6-digit code from your authenticator app.',
    );
    expect(describedBy(code(view))).toContain('You are signing in as ada@example.test.');
    await person().click(view.getByRole('button', { name: 'Use a backup code instead' }));
    const backup = view.getByLabelText('Backup code');
    expect(describedBy(backup)).toContain('Enter one of the backup codes you saved.');
    expect(describedBy(backup)).toContain('You are signing in as ada@example.test.');
  });

  test('while a code is checked, Start over and the other kind of code read unavailable and do nothing', async () => {
    const view = await asked(() => new Promise(() => undefined));
    fireEvent.change(code(view), { target: { value: '123456' } });
    await settle();
    const restart = view.getByRole('button', { name: 'Start over' });
    const other = view.getByRole('button', { name: 'Use a backup code instead' });
    expect(restart.getAttribute('aria-disabled')).toBe('true');
    expect(other.getAttribute('aria-disabled')).toBe('true');
    await person().click(restart);
    await person().click(other);
    await settle();
    expect(code(view).value).toBe('123456');
    expect(view.getByRole('heading', { level: 1, name: 'Two-step verification' })).toBeDefined();
  });

  test('a code the network did not carry is kept to send again; only a wrong one is emptied', async () => {
    const view = await asked(() => Promise.reject(new LibraryFailure(0, 'NETWORK')));
    await person().click(view.getByRole('button', { name: 'Use a backup code instead' }));
    const backup = view.getByLabelText('Backup code') as HTMLInputElement;
    fireEvent.change(backup, { target: { value: 'abcde-fghij' } });
    await person().click(view.getByRole('button', { name: 'Verify' }));
    await settle();
    expect(describedBy(backup)).toContain('could not be reached');
    expect(backup.value).toBe('abcde-fghij');
    expect(backup.hasAttribute('aria-invalid')).toBe(false);
  });

  test('a right code whose identity cannot be read says so and lets go of the button', async () => {
    const view = await asked(() => Promise.resolve());
    fireEvent.change(code(view), { target: { value: '123456' } });
    await settle();
    expect(view.getByRole('button', { name: 'Verify' }).hasAttribute('aria-disabled')).toBe(false);
    expect(region(view, 'assertive')).toContain('Signing in did not finish.');
  });

  test('back online, focus goes from the sentence to the code', async () => {
    const view = await asked(() => new Promise(() => undefined));
    online(false);
    fireEvent.change(code(view), { target: { value: '123456' } });
    await settle();
    online(true);
    await settle();
    expectFocusOn(code(view));
  });

  test('once a code is answered, “Verifying” is no longer in the polite region', async () => {
    const view = await asked(() => Promise.reject(new LibraryFailure(401, 'INVALID_CODE')));
    fireEvent.change(code(view), { target: { value: '111111' } });
    await settle();
    expect(region(view, 'assertive')).toBe('That code is not right. Try again.');
    expect(region(view, 'polite')).toBe('');
  });

  test('offline, the code is not sent and focus goes to the sentence', async () => {
    let sent = 0;
    const view = await asked(() => {
      sent += 1;
      return Promise.resolve();
    });
    online(false);
    fireEvent.change(code(view), { target: { value: '123456' } });
    await settle();
    expect(sent).toBe(0);
    expectFocusOn(view.getByText(/You are offline/).closest('[tabindex="-1"]'));
  });
});

describe('the link by email', () => {
  const RULE = /^New accounts here are only for addresses at /;

  test('where only some domains are admitted, an address of another is told so, whoever has it', async () => {
    const view = await visit({
      requestEmailSignIn: () => Promise.resolve(),
      instanceInfo: () =>
        Promise.resolve({
          displayName: 'Purlay',
          supportUrl: null,
          allowedEmailDomains: ['company.example', 'firma.example'],
          requireAccountApproval: false,
        }),
    });
    await type(view);
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    expect(view.getByText(RULE).textContent).toBe(
      'New accounts here are only for addresses at company.example, firma.example. If you have no account yet, no link will come to this one.',
    );
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Use another address' }));
    await settle();
    fireEvent.change(email(view), { target: { value: 'ada@Firma.example' } });
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    expect(view.getByText(/a link is on its way/)).toBeDefined();
    expect(view.queryByText(RULE)).toBeNull();
  });

  test('is a step with its own title; another address comes back to the field, as typed', async () => {
    const view = await visit({ requestEmailSignIn: () => Promise.resolve() });
    await type(view);
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    expect(view.getByRole('heading', { level: 1, name: 'Check your email' })).toBeDefined();
    expectFocusOn(view.getByText(/a link is on its way/));
    expect(view.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Use another address' }));
    await settle();
    expectFocusOn(email(view));
    expect(email(view).value).toBe('ada@example.test');
    // The password was not what was used: it is not kept while the link is on its way.
    expect(password(view).value).toBe('');
  });
});

describe('the link while it is asked for', () => {
  test('its button says so, once and politely; Sign in reads unavailable until the answer', async () => {
    let answer: () => void = () => undefined;
    let asked = 0;
    const view = await visit({
      requestEmailSignIn: () => {
        asked += 1;
        return new Promise<void>((resolve) => {
          answer = resolve;
        });
      },
    });
    await person().type(email(view), 'ada@example.test');
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    const link = view.getByRole('button', { name: 'Sending the link' });
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expectFocusOn(link);
    expect(region(view, 'polite')).toBe('Sending the link');
    expect(signInButton(view).getAttribute('aria-disabled')).toBe('true');
    await person().click(link);
    await settle();
    expect(asked).toBe(1);
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    await settle();
    expect(view.getByRole('heading', { level: 1, name: 'Check your email' })).toBeDefined();
  });

  test('a refusal during a wait is on the card beside the wait, which still holds Sign in', async () => {
    const view = await visit({
      signInWithPassword: refusing(new LibraryFailure(429, 'RATE_LIMITED', null, 120)),
      requestEmailSignIn: () => Promise.reject(new ApiError(0, 'NETWORK', 'down')),
    });
    await type(view);
    await press(view);
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    const line = view.getByText(/could not be reached/, { selector: 'p, p *' });
    expect(line.textContent).toContain('Too many attempts. Try again in 2 minutes.');
    expect(region(view, 'assertive')).toContain('could not be reached');
    expect(signInButton(view).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a server with passwords off', () => {
  const linkOnly = { ...METHODS, password: false } as const;

  test('asks the address for a link, as the card’s one submit', async () => {
    const sent: string[] = [];
    const view = await visit({
      authMethods: () => Promise.resolve(linkOnly),
      requestEmailSignIn: (input) => {
        sent.push(input.email);
        return Promise.resolve();
      },
    });
    expect(view.queryByLabelText('Password')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link' }));
    await settle();
    expect(describedBy(email(view))).toBe('Enter your email address.');
    await person().type(email(view), 'ada@example.test{Enter}');
    await settle();
    expect(sent).toEqual(['ada@example.test']);
    expect(view.getByRole('heading', { level: 1, name: 'Check your email' })).toBeDefined();
  });
});

describe('where a sign-in goes', () => {
  const signingIn = (who: MeResponse = aSession()): Partial<Api> => {
    let signedIn = false;
    return {
      me: () => (signedIn ? Promise.resolve(who) : Promise.reject(unauthenticated())),
      signInWithPassword: (): ReturnType<Api['signInWithPassword']> => {
        signedIn = true;
        return Promise.resolve('signed-in' as const);
      },
    };
  };

  test('to the workspace the address names', async () => {
    const view = await visit(signingIn(), { path: '/sign-in?independent=1&workspace=acme' });
    await type(view);
    await press(view);
    expect(view.world.history.stack.at(-1)).toContain('workspace=acme');
    expect(view.world.history.stack.at(-1)).not.toContain('/sign-in');
  });

  /** The browser's view transitions, counted: each runs its change at once and is over. */
  const countingTransitions = (): { readonly count: () => number; readonly stop: () => void } => {
    const viewing = document as unknown as { startViewTransition?: unknown };
    let count = 0;
    viewing.startViewTransition = (update: () => Promise<void>): unknown => {
      count++;
      const drawn = update();
      return {
        ready: drawn,
        finished: drawn,
        updateCallbackDone: drawn,
        skipTransition: (): void => undefined,
      };
    };
    return {
      count: () => count,
      stop: (): void => {
        delete viewing.startViewTransition;
      },
    };
  };

  test('into the first workspace, under the moment of signing in alone, and it is said', async () => {
    const transitions = countingTransitions();
    const animations = holdingAnimations();
    try {
      const view = await visit(signingIn());
      await type(view);
      await press(view);
      expect(view.world.history.stack.at(-1)).toStartWith('/w/acme');
      expect(view.world.history.stack).not.toContain('/');
      expect(momentPlaying()).toBe(true);
      // A view transition would hold the moment's frames until the workspace is drawn.
      expect(transitions.count()).toBe(0);
      expect(region(view, 'polite')).toBe('Signed in. Opening the workspace.');
    } finally {
      endMoment();
      animations.stop();
      transitions.stop();
    }
  });

  test('by a code, under the same moment, from the code’s own button', async () => {
    const animations = holdingAnimations();
    let signedIn = false;
    try {
      const view = await visit({
        me: () => (signedIn ? Promise.resolve(aSession()) : Promise.reject(unauthenticated())),
        signInWithPassword: () => Promise.resolve('second-step' as const),
        verifySignInCode: () => {
          signedIn = true;
          return Promise.resolve();
        },
      });
      await type(view);
      await press(view);
      expect(momentPlaying()).toBe(false);
      fireEvent.change(code(view), { target: { value: '123456' } });
      await settle();
      expect(view.world.history.stack.at(-1)).toStartWith('/w/acme');
      expect(momentPlaying()).toBe(true);
      expect(document.querySelector('.moment-layer')?.textContent).toContain(
        'Two-step verification',
      );
    } finally {
      endMoment();
      animations.stop();
    }
  });

  test('under reduced motion, as one movement with no moment', async () => {
    const transitions = countingTransitions();
    const motion = globalThis.matchMedia;
    globalThis.matchMedia = lessMotion;
    try {
      const view = await visit(signingIn());
      await type(view);
      await press(view);
      expect(view.world.history.stack.at(-1)).toStartWith('/w/acme');
      expect(momentPlaying()).toBe(false);
      expect(transitions.count()).toBe(1);
    } finally {
      globalThis.matchMedia = motion;
      transitions.stop();
    }
  });

  test.each([
    ['a person with no workspace', { memberships: [] }, '/'],
    ['a person who has to set up a second step first', { mustEnrolTwoFactor: true }, '/'],
    [
      'a session the company’s door opened for one workspace',
      { companyWorkspaceId: 'one' },
      '/w/acme',
    ],
  ])('%s goes to the front door plainly', async (_who, over, lands) => {
    const transitions = countingTransitions();
    try {
      const view = await visit(signingIn({ ...aSession(), ...over }));
      await type(view);
      await press(view);
      expect(view.world.history.stack.at(-1)).toStartWith(lands);
      expect(transitions.count()).toBe(0);
      expect(region(view, 'polite')).not.toBe('Signed in. Opening the workspace.');
    } finally {
      transitions.stop();
    }
  });

  test('a sign-in made here goes on once, and is not also sent on as somebody already signed in', async () => {
    // As a browser does, the change is made a moment after the transition is asked for, once the old page is taken.
    const viewing = document as unknown as { startViewTransition?: unknown };
    viewing.startViewTransition = (update: () => Promise<void>): unknown => {
      const drawn = new Promise<void>((resolve) => {
        setTimeout(() => {
          void update().then(resolve);
        }, 20);
      });
      return { ready: drawn, finished: drawn, skipTransition: (): void => undefined };
    };
    try {
      const view = await visit(signingIn());
      const replaced = jest.spyOn(view.world.history, 'replace');
      await type(view);
      await press(view);
      for (let turn = 0; turn < 4; turn++) await settle();
      const went = replaced.mock.calls.map(([url]) => url);
      // Straight to the workspace, which then opens its first conversation: never by the front door.
      expect(went[0]).toBe('/w/acme');
      expect(went).not.toContain('/');
    } finally {
      delete viewing.startViewTransition;
    }
  });

  test('a person who left the card while it was asked is not carried off by its answer', async () => {
    const transitions = countingTransitions();
    let answer: () => void = () => undefined;
    let signedIn = false;
    /** Something of the app that keeps reading who is signed in, as its frame does. */
    const Watching = (): null => {
      useMe();
      return null;
    };
    try {
      const view = await renderApp(
        <>
          <Outlet />
          <Announcer />
          <Watching />
        </>,
        {
          path: '/sign-in',
          api: aSignedInApi({
            authMethods: () => Promise.resolve(METHODS),
            me: () => (signedIn ? Promise.resolve(aSession()) : Promise.reject(unauthenticated())),
            signInWithPassword: () =>
              new Promise((resolve) => {
                answer = (): void => {
                  signedIn = true;
                  resolve('signed-in');
                };
              }),
          }),
        },
      );
      await settle();
      await type(view);
      await press(view);
      await person().click(view.getByRole('link', { name: 'Forgot your password?' }));
      await settle();
      await act(async () => {
        answer();
        await Promise.resolve();
      });
      for (let turn = 0; turn < 4; turn++) await settle();
      expect(view.world.history.stack.at(-1)).toBe('/sign-in/reset');
      expect(transitions.count()).toBe(0);
      expect(momentPlaying()).toBe(false);
    } finally {
      transitions.stop();
    }
  });

  test('what the card said goes with it: nothing of it is left for the next page', async () => {
    const view = await visit({
      signInWithPassword: refusing(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
    });
    await type(view);
    await person().keyboard('{Enter}');
    await settle();
    expect(region(view, 'assertive')).toBe('Wrong email or password.');
    await person().click(view.getByRole('link', { name: 'Forgot your password?' }));
    await settle();
    expect(region(view, 'assertive')).toBe('');
    expect(region(view, 'polite')).toBe('');
  });

  test('the hand-off’s sentence is withdrawn once it has been heard', async () => {
    const transitions = countingTransitions();
    try {
      const view = await visit(signingIn());
      await type(view);
      jest.useFakeTimers({ now: systemClock.now() });
      try {
        fireEvent.submit(view.getByRole('form', { name: 'Sign in with a password' }));
        for (let turn = 0; turn < 30; turn++) {
          await act(async () => {
            jest.advanceTimersByTime(16);
            await Promise.resolve();
          });
        }
        expect(view.world.history.stack.at(-1)).toStartWith('/w/acme');
        expect(region(view, 'polite')).toBe('Signed in. Opening the workspace.');
        await act(async () => {
          jest.advanceTimersByTime(10_000);
          await Promise.resolve();
        });
        expect(region(view, 'polite')).toBe('');
      } finally {
        jest.useRealTimers();
      }
    } finally {
      transitions.stop();
    }
  });

  test('an invitation in hand is where they go, not the workspace', async () => {
    const transitions = countingTransitions();
    keepInvitation('a'.repeat(64), browserInvitationPorts());
    try {
      const view = await visit(signingIn());
      await type(view);
      await press(view);
      expect(view.world.history.stack.at(-1)).not.toContain('/w/');
      expect(transitions.count()).toBe(0);
    } finally {
      forgetInvitation(browserInvitationPorts());
      transitions.stop();
    }
  });

  test('the native application that waits for its answer is where they go, not the workspace', async () => {
    const transitions = countingTransitions();
    keepNativeHandoff({ challenge: 'a'.repeat(43), state: 'b'.repeat(22) }, browserNativePorts());
    try {
      const view = await visit(signingIn());
      await type(view);
      await press(view);
      expect(view.world.history.stack).toContain('/sign-in/native');
      expect(view.world.history.stack.join(' ')).not.toContain('/w/');
      expect(transitions.count()).toBe(0);
    } finally {
      forgetNativeHandoff(browserNativePorts());
      transitions.stop();
    }
  });

  test('somebody already signed in is sent on without a word', async () => {
    const transitions = countingTransitions();
    try {
      const view = await visit({ me: () => Promise.resolve(aSession()) });
      expect(view.world.history.stack.at(-1)).toContain('/w/');
      expect(region(view, 'polite')).toBe('');
      expect(transitions.count()).toBe(0);
    } finally {
      transitions.stop();
    }
  });
});
