/**
 * The page an administrator's link opens (D-503), against the fake API: a new person's card and an account's, what is sent
 * and when, each refusal in its own words, the link that ended, and somebody else signed in on the same browser. The rules
 * of the form itself are `password-reset.test.tsx`'s, whose form it is.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { AuthMethods, PasswordLinkConsume, PasswordLinkPreview } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';

installDom();

const TOKEN = 'c'.repeat(64);
const GOOD = 'a long pass phrase 7';
const NEW: PasswordLinkPreview = {
  email: 'ayse@example.test',
  name: 'Ayşe Çınar',
  account: 'new',
};
const KNOWN: PasswordLinkPreview = { email: 'ada@example.test', name: 'Ada', account: 'existing' };
const METHODS: AuthMethods = {
  github: true,
  email: true,
  oidc: null,
  google: false,
  signUp: 'invite-only',
  password: true,
  passwordReset: true,
};

type View = Awaited<ReturnType<typeof renderApp>>;

const fail = (code: ApiError['code'], status: number, retryAfter: number | null = null): ApiError =>
  new ApiError(status, code, 'no', {}, undefined, [], null, null, null, retryAfter);
const ended = (): Promise<never> => Promise.reject(fail('PASSWORD_LINK_NOT_FOUND', 404));

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  link: PasswordLinkPreview,
  overrides: Partial<Api> = {},
  {
    hash = `#${TOKEN}`,
    locale = 'en',
    waiting = false,
  }: { hash?: string; locale?: 'en' | 'tr'; waiting?: boolean } = {},
): Promise<View> => {
  window.history.replaceState(null, '', `/sign-in/password${hash}`);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Dismiss" />
    </>,
    {
      path: '/sign-in/password',
      locale,
      api: aSignedInApi({
        me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
        authMethods: () => Promise.resolve(METHODS),
        previewPasswordLink: () => Promise.resolve(link),
        ...overrides,
      }),
    },
  );
  if (!waiting) await view.findAllByRole('heading', { level: 1 });
  await settle();
  return view;
};

const press = async (view: View, name: string): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const fill = async (view: View, label: string, password = GOOD): Promise<void> => {
  await person().type(view.getByLabelText(label), password);
  await person().type(view.getByLabelText('Type it again'), password);
};

const title = (view: View): string | null => view.getByRole('heading', { level: 1 }).textContent;

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('a new person', () => {
  test('sees for which address and server, spends nothing until the button, and is made with the name they say', async () => {
    const spent: PasswordLinkConsume[] = [];
    const view = await open(NEW, {
      consumePasswordLink: (input) => {
        spent.push(input);
        return Promise.resolve();
      },
    });
    expect(window.location.hash).toBe('');
    expect(title(view)).toBe('Create your account');
    expect(view.getByText(/will use ayse@example\.test/)).toBeDefined();
    await expectNoAxeViolations(view.container);

    const name = view.getByLabelText('Your name') as HTMLInputElement;
    expect(name.value).toBe('Ayşe Çınar');
    await person().clear(name);
    await person().type(name, ' Ayşe Ç. ');
    await fill(view, 'Password');
    expect(spent).toEqual([]);
    await press(view, 'Create account');
    expect(spent).toEqual([{ token: TOKEN, password: GOOD, name: 'Ayşe Ç.' }]);

    expect(title(view)).toBe('Your account is ready');
    expectFocusOn(view.getByRole('button', { name: 'Sign in' }));
    await press(view, 'Sign in');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    expect((view.getByLabelText('Email address') as HTMLInputElement).value).toBe(NEW.email);
  });

  test('says a name first, and a password without it, before the link is touched', async () => {
    const view = await open({ ...NEW, name: null });
    await fill(view, 'Password');
    await press(view, 'Create account');
    const name = view.getByLabelText('Your name');
    expect(view.getByText('Enter your name.')).toBeDefined();
    expectFocusOn(name);

    await person().type(name, 'Pass Phrase');
    expect(view.queryByText('Enter your name.')).toBeNull();
    await person().clear(view.getByLabelText('Password'));
    await person().type(view.getByLabelText('Password'), 'pass phrase of mine');
    await press(view, 'Create account');
    expect(view.getByText('That password contains your name.')).toBeDefined();
    expectFocusOn(view.getByLabelText('Password'));
  });

  test.each([
    [fail('VALIDATION_FAILED', 400), 'This name cannot be used.'],
    [fail('RATE_LIMITED', 429, 600), 'Try again in 10 minutes.'],
    [new ApiError(0, 'NETWORK', 'offline'), 'Purlay could not be reached.'],
    [fail('INTERNAL', 500), 'Your account was not created.'],
  ])('%s is said, and what was typed stays', async (failure, words) => {
    const view = await open(NEW, { consumePasswordLink: () => Promise.reject(failure) });
    await fill(view, 'Password');
    await press(view, 'Create account');
    expect(view.getByRole('alert').textContent).toContain(words);
    expect((view.getByLabelText('Password') as HTMLInputElement).value).toBe(GOOD);
  });

  test('reads it in Turkish', async () => {
    const view = await open(NEW, {}, { locale: 'tr' });
    expect(title(view)).toBe('Hesabınızı oluşturun');
    expect(view.getByRole('button', { name: 'Hesabı oluştur' })).toBeDefined();
  });
});

describe('the form', () => {
  test('files the password under the address, and asks a password manager for a new one', async () => {
    const view = await open(NEW);
    const username = view.container.querySelector<HTMLInputElement>('input[name="username"]');
    expect(username?.autocomplete).toBe('username');
    expect(username?.value).toBe(NEW.email);
    for (const label of ['Password', 'Type it again'])
      expect(view.getByLabelText(label).getAttribute('autocomplete')).toBe('new-password');
  });

  test('two passwords that differ put the focus on the second', async () => {
    const view = await open(NEW);
    await person().type(view.getByLabelText('Password'), GOOD);
    await person().type(view.getByLabelText('Type it again'), `${GOOD}!`);
    await press(view, 'Create account');
    expectFocusOn(view.getByLabelText('Type it again'));
  });
});

describe('the server', () => {
  const named = (displayName: string): Partial<Api> => ({
    instanceInfo: () =>
      Promise.resolve({
        displayName,
        supportUrl: null,
        allowedEmailDomains: [],
        requireAccountApproval: false,
        privacyUrl: null,
        termsUrl: null,
      }),
  });
  test('is said by the name its administrator gave it, and by its host where nobody did', async () => {
    const given = await open(NEW, named('Kaya Mimarlık'));
    expect(given.getByText(/account on Kaya Mimarlık will use/)).toBeDefined();
    given.unmount();
    const unnamed = await open(NEW, named('Purlay'));
    expect(
      unnamed.getByText(new RegExp(`account on ${window.location.host} will use`)),
    ).toBeDefined();
  });
});

describe('the holder of an account', () => {
  test('chooses a password without a name, is told what it ends, and goes on to sign in', async () => {
    const spent: PasswordLinkConsume[] = [];
    const view = await open(KNOWN, {
      consumePasswordLink: (input) => {
        spent.push(input);
        return Promise.resolve();
      },
    });
    expect(title(view)).toBe('Choose a password');
    expect(view.queryByLabelText('Your name')).toBeNull();
    expect(view.getByText('Saving it signs this account out on every device.')).toBeDefined();
    await fill(view, 'New password');
    await press(view, 'Save password');
    expect(spent).toEqual([{ token: TOKEN, password: GOOD }]);
    expect(title(view)).toBe('Password saved');
  });

  test('who is signed in as that account here is told that this page signs out too, and is read again once it did', async () => {
    const session = aSession();
    let reads = 0;
    const view = await open(
      { ...KNOWN, email: session.user.email },
      {
        me: () => {
          reads += 1;
          return reads === 1
            ? Promise.resolve(session)
            : Promise.reject(fail('UNAUTHENTICATED', 401));
        },
        consumePasswordLink: () => Promise.resolve(),
      },
    );
    expect(view.getByRole('note').textContent).toContain('signs you out');
    expect(view.queryByRole('button', { name: 'Sign out of that account' })).toBeNull();
    await fill(view, 'New password');
    expect(reads).toBe(1);
    await press(view, 'Save password');
    expect(reads).toBe(2);
    expect(view.queryByRole('note')).toBeNull();
  });
});

describe('somebody else signed in on this browser', () => {
  test('is said, and signed out from the page, which keeps its link and what was typed', async () => {
    let signedIn = true;
    let reads = 0;
    const session = aSession();
    const view = await open(NEW, {
      me: () =>
        signedIn ? Promise.resolve(session) : Promise.reject(fail('UNAUTHENTICATED', 401)),
      signOut: () => {
        signedIn = false;
        return Promise.resolve();
      },
      previewPasswordLink: () => {
        reads += 1;
        return reads === 1 ? Promise.resolve(NEW) : new Promise(() => undefined);
      },
    });
    expect(view.getByRole('note').textContent).toContain(session.user.email);
    await fill(view, 'Password');
    await press(view, 'Sign out of that account');
    const said = view.getByText(`You are signed out of ${session.user.email} on this browser.`);
    expectFocusOn(said);
    expect(view.queryByRole('note')).toBeNull();
    expect(title(view)).toBe('Create your account');
    expect((view.getByLabelText('Password') as HTMLInputElement).value).toBe(GOOD);
  });

  const signedInAs = (email: string): ReturnType<Api['me']> => {
    const session = aSession();
    return Promise.resolve({ ...session, user: { ...session.user, email } });
  };
  interface Browser {
    /** Who is signed in now: another tab may change it. */
    who: string | null;
    /** Whom the page signed out. */
    readonly ended: (string | null)[];
    readonly api: Partial<Api>;
  }
  const aBrowser = (first: string | null): Browser => {
    const browser: Browser = {
      who: first,
      ended: [],
      api: {
        me: () =>
          browser.who === null
            ? Promise.reject(fail('UNAUTHENTICATED', 401))
            : signedInAs(browser.who),
        signOut: () => {
          browser.ended.push(browser.who);
          browser.who = null;
          return Promise.resolve();
        },
        consumePasswordLink: () => Promise.resolve(),
      },
    };
    return browser;
  };
  const make = async (view: View): Promise<void> => {
    await fill(view, 'Password');
    await press(view, 'Create account');
    expect(title(view)).toBe('Your account is ready');
  };

  test('the last card says so, and its button ends that session before the sign-in page opens for the new person', async () => {
    const browser = aBrowser('first@example.test');
    const view = await open(NEW, browser.api);
    await make(view);
    expect(view.getByRole('note').textContent).toContain('first@example.test');
    await press(view, 'Sign in');
    expect(browser.ended).toEqual(['first@example.test']);
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    expect((view.getByLabelText('Email address') as HTMLInputElement).value).toBe(NEW.email);
  });

  test('the last card stays, and says so, when that session could not be ended', async () => {
    const browser = aBrowser('first@example.test');
    const view = await open(NEW, {
      ...browser.api,
      signOut: () => Promise.reject(fail('INTERNAL', 500)),
    });
    await make(view);
    await press(view, 'Sign in');
    expect(view.getByText(/Couldn’t sign you out/)).toBeDefined();
    expect(title(view)).toBe('Your account is ready');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in/password');
  });

  test('the last card names whoever another tab signed in meanwhile, and ends nothing it did not name', async () => {
    const browser = aBrowser(null);
    const view = await open(NEW, browser.api);
    await make(view);
    expect(view.queryByRole('note')).toBeNull();
    browser.who = 'second@example.test';
    await press(view, 'Sign in');
    expect(browser.ended).toEqual([]);
    expect(title(view)).toBe('Your account is ready');
    expect(view.getByRole('note').textContent).toContain('second@example.test');
    await press(view, 'Sign in');
    expect(browser.ended).toEqual(['second@example.test']);
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('above the form, another person than the one named is named and asked about anew, also after one was signed out', async () => {
    const browser = aBrowser('first@example.test');
    const view = await open(NEW, browser.api);
    await fill(view, 'Password');
    browser.who = 'second@example.test';
    await press(view, 'Sign out of that account');
    expect(browser.ended).toEqual([]);
    expect(view.getByRole('note').textContent).toContain('second@example.test');
    await press(view, 'Sign out of that account');
    expect(browser.ended).toEqual(['second@example.test']);
    expect(view.getByText(/You are signed out of second@example\.test/)).toBeDefined();
    expect((view.getByLabelText('Password') as HTMLInputElement).value).toBe(GOOD);

    // A third signs in elsewhere; what the page reads after the password is chosen says so.
    browser.who = 'third@example.test';
    await press(view, 'Create account');
    expect(title(view)).toBe('Your account is ready');
    expect(view.getByRole('note').textContent).toContain('third@example.test');
  });

  test('one who signed out elsewhere is not signed out again', async () => {
    const browser = aBrowser('first@example.test');
    const view = await open(NEW, browser.api);
    browser.who = null;
    await press(view, 'Sign out of that account');
    expect(browser.ended).toEqual([]);
    expect(view.getByText(/You are signed out of first@example\.test/)).toBeDefined();
  });

  test('a sign-out that fails says so and offers it again', async () => {
    const view = await open(NEW, {
      me: () => Promise.resolve(aSession()),
      signOut: () => Promise.reject(fail('INTERNAL', 500)),
    });
    await press(view, 'Sign out of that account');
    expect(view.getByText(/Couldn’t sign you out/)).toBeDefined();
    expect(view.getByRole('button', { name: 'Sign out of that account' })).toBeDefined();
  });
});

describe('a link that does not open', () => {
  const expectEnded = (view: View): void => {
    expect(title(view)).toBe('This link no longer works');
    expect(view.getByText(/ask the person who gave you the link/)).toBeDefined();
    expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Go to sign in' }));
  };

  test('says that it ended and whom to ask, with nothing to try again', async () => {
    const view = await open(NEW, { previewPasswordLink: ended });
    expectEnded(view);
    await expectNoAxeViolations(view.container);
    await press(view, 'Go to sign in');
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('one that ended while the page was open is the same card, and the form is gone', async () => {
    const view = await open(NEW, { consumePasswordLink: ended });
    await fill(view, 'Password');
    await press(view, 'Create account');
    expectEnded(view);
  });

  test('a server that takes no passwords says it of itself', async () => {
    const view = await open(NEW, {
      previewPasswordLink: ended,
      authMethods: () => Promise.resolve({ ...METHODS, password: false, passwordReset: false }),
    });
    expect(title(view)).toBe('Passwords are off on this server');
  });

  test.each(['', '#nonsense'])(
    'an address that carries no whole token (%p) is incomplete',
    async (hash) => {
      const view = await open(NEW, {}, { hash });
      expect(title(view)).toBe('This link is incomplete');
      expect(window.location.hash).toBe('');
      await press(view, 'Go to sign in');
      expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    },
  );

  test('waits to know whether the server takes passwords before it says which of the two it is', async () => {
    let answer: (methods: AuthMethods) => void = () => undefined;
    const view = await open(
      NEW,
      {
        previewPasswordLink: ended,
        authMethods: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
      { waiting: true },
    );
    expect(view.queryByRole('heading', { level: 1 })).toBeNull();
    await act(async () => {
      answer({ ...METHODS, password: false, passwordReset: false });
      await Promise.resolve();
    });
    await settle();
    expect(title(view)).toBe('Passwords are off on this server');
  });

  test('one that could not be read is read again by hand, and the focus goes to the heading it brought', async () => {
    let reads = 0;
    const view = await open(NEW, {
      previewPasswordLink: () => {
        reads += 1;
        return reads === 1 ? Promise.reject(fail('INTERNAL', 500)) : Promise.resolve(NEW);
      },
    });
    expect(title(view)).toBe('The link could not be read.');
    await press(view, 'Retry');
    expect(title(view)).toBe('Create your account');
    expectFocusOn(view.getByRole('heading', { level: 1 }));
  });
});
