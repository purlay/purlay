/**
 * Signing in with a password (R30), against the fake API: what is sent, where a success goes, and the
 * one sentence for each way it can fail — a wrong address and a wrong password are the same words, a
 * wait is told in minutes, and a server that did not answer is not blamed on the person.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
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

const visit = async (
  overrides: Partial<Api>,
  locale: 'en' | 'tr' = 'en',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  let signedIn = false;
  const api = aSignedInApi({
    me: () =>
      signedIn
        ? Promise.resolve(aSession())
        : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    authMethods: () =>
      Promise.resolve({
        github: false,
        email: false,
        oidc: null,
        google: false,
        signUp: 'invite-only',
        password: true,
      }),
    ...overrides,
    ...(overrides.signInWithPassword === undefined
      ? {}
      : {
          signInWithPassword: async (input: {
            email: string;
            password: string;
          }): Promise<'signed-in' | 'second-step'> => {
            const outcome = (await overrides.signInWithPassword?.(input)) ?? 'signed-in';
            signedIn = outcome === 'signed-in';
            return outcome;
          },
        }),
    ...(overrides.verifySignInCode === undefined
      ? {}
      : {
          verifySignInCode: async (input: {
            code: string;
            kind: 'app' | 'backup';
          }): Promise<void> => {
            await overrides.verifySignInCode?.(input);
            signedIn = true;
          },
        }),
  });
  const view = await renderApp(<Outlet />, { path: '/sign-in', api, locale });
  await settle();
  return view;
};

const submit = async (
  view: Awaited<ReturnType<typeof renderApp>>,
  words: { email: string; password: string },
): Promise<void> => {
  const user = person();
  await user.type(view.getByRole('textbox', { name: 'Email address' }), words.email);
  await user.type(view.getByLabelText('Password'), words.password);
  await user.click(view.getByRole('button', { name: 'Sign in' }));
  await settle();
};

/** What the card answered: the sentence the field is read with, since no alert says it a second time. */
/** The answer a field is read with: the last of what describes it, after any hint. */
const answerAt = (field: HTMLElement): string => {
  const last = (field.getAttribute('aria-describedby') ?? '').split(' ').at(-1) ?? '';
  return document.getElementById(last)?.textContent ?? '';
};

describe('the password form on the sign-in card', () => {
  test('sends the address trimmed and the password as typed, then the person is let in', async () => {
    const sent: { email: string; password: string }[] = [];
    const view = await visit({
      signInWithPassword: async (input) => {
        sent.push(input);
        return await Promise.resolve('signed-in' as const);
      },
    });
    await expectNoAxeViolations(view.container);
    await submit(view, { email: ' admin@example.test ', password: ' pass word 123 ' });
    expect(sent).toEqual([{ email: 'admin@example.test', password: ' pass word 123 ' }]);
    // The session is there: the screen asks who it is and sends the person on.
    expect(view.world.history.stack.at(-1)).not.toBe('/sign-in');
  });

  test.each([
    [new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD'), 'Wrong email or password.'],
    // A shape the library would not read says no more than a wrong password does.
    [new LibraryFailure(400, 'INVALID_EMAIL'), 'Wrong email or password.'],
    [
      new LibraryFailure(429, 'RATE_LIMITED', null, 600),
      'Too many attempts. Try again in 10 minutes.',
    ],
    [
      new LibraryFailure(429, 'RATE_LIMITED', null, 61),
      'Too many attempts. Try again in 2 minutes.',
    ],
    [
      new LibraryFailure(429, 'RATE_LIMITED', null, 5),
      'Too many attempts. Try again in 5 seconds.',
    ],
    // Nobody's wrong password: more people at once than the server weighs (D-551).
    [
      new LibraryFailure(429, 'RATE_LIMITED', 'many-signing-in', 15),
      'Many people are signing in right now. Try again in 15 seconds.',
    ],
    [new LibraryFailure(429, 'RATE_LIMITED'), 'Too many attempts. Try again in 1 minute.'],
    [
      new LibraryFailure(500, 'INTERNAL_SERVER_ERROR'),
      'Signing in did not finish. Try again in a moment.',
    ],
    [new LibraryFailure(503, 'MALFORMED'), 'Signing in did not finish. Try again in a moment.'],
    [
      new LibraryFailure(0, 'NETWORK'),
      'Purlay could not be reached. Check your connection and try again.',
    ],
  ])('%s is said in one sentence and the form stays', async (failure, words) => {
    const view = await visit({ signInWithPassword: () => Promise.reject(failure) });
    await submit(view, { email: 'ada@example.test', password: 'whatever-it-is' });
    const field = view.getByLabelText('Password');
    expect(answerAt(field)).toBe(words);
    // Only a wrong pair marks the field: a wait or a server that did not answer is not about what was typed.
    expect(field.getAttribute('aria-invalid')).toBe(words.startsWith('Wrong') ? 'true' : null);
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test('an address nobody has and a wrong password read exactly alike', async () => {
    const said: string[] = [];
    for (const address of ['nobody@example.test', 'admin@example.test']) {
      const view = await visit({
        signInWithPassword: () =>
          Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
      });
      await submit(view, { email: address, password: 'not-the-password' });
      // The whole form, not only the sentence: nothing on it may tell the two apart.
      said.push(
        view
          .getByRole('form', { name: 'Sign in with a password' })
          .outerHTML.replace(/(id|for|aria-describedby)="[^"]*"/g, ''),
      );
      view.unmount();
    }
    expect(said[0]).toBe(said[1]);
  });

  test('says the same in Turkish', async () => {
    const view = await visit(
      {
        signInWithPassword: () =>
          Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
      },
      'tr',
    );
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'E-posta adresi' }), 'ada@example.test');
    await user.type(view.getByLabelText('Parola'), 'yanlis-parola');
    await user.click(view.getByRole('button', { name: 'Oturum aç' }));
    await settle();
    expect(answerAt(view.getByLabelText('Parola'))).toBe('E-posta ya da parola yanlış.');
  });
});

describe('the second step, for an account with two-step verification on (D-236)', () => {
  const asked = async (
    verifySignInCode: (input: { code: string; kind: 'app' | 'backup' }) => Promise<void>,
    locale: 'en' | 'tr' = 'en',
  ): Promise<Awaited<ReturnType<typeof renderApp>>> => {
    const view = await visit(
      {
        signInWithPassword: () => Promise.resolve('second-step' as const),
        verifySignInCode,
      },
      locale,
    );
    if (locale === 'en') {
      await submit(view, { email: 'admin@example.test', password: 'the right one 123' });
    }
    return view;
  };

  const enter = async (
    view: Awaited<ReturnType<typeof renderApp>>,
    label: string,
    code: string,
    button?: string,
  ): Promise<void> => {
    const user = person();
    await user.type(view.getByLabelText(label), code);
    // The app's code is sent by its last digit; a backup code by its button.
    if (button !== undefined) await user.click(view.getByRole('button', { name: button }));
    await settle();
  };

  test('a right password asks for the app’s code, focused, with nothing signed in; the right code lets the person in', async () => {
    const sent: { code: string; kind: 'app' | 'backup' }[] = [];
    const view = await asked(async (input) => {
      sent.push(input);
      await Promise.resolve();
    });
    expect(view.getByRole('form', { name: 'Two-step verification' })).toBeDefined();
    expect(view.getByText('Enter the 6-digit code from your authenticator app.')).toBeDefined();
    const field = view.getByLabelText('Code');
    expectFocusOn(field);
    expect(field.getAttribute('autocomplete')).toBe('one-time-code');
    expect(field.getAttribute('inputmode')).toBe('numeric');
    expect(view.queryByLabelText('Password')).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    await expectNoAxeViolations(view.container);

    await enter(view, 'Code', ' 123 456 ');
    expect(sent).toEqual([{ code: '123456', kind: 'app' }]);
    expect(view.world.history.stack.at(-1)).not.toBe('/sign-in');
  });

  test('a backup code instead: said and sent as one, and back to the app’s code', async () => {
    const sent: { code: string; kind: 'app' | 'backup' }[] = [];
    const view = await asked(async (input) => {
      sent.push(input);
      await Promise.reject(new LibraryFailure(401, 'INVALID_BACKUP_CODE'));
    });
    await person().click(view.getByRole('button', { name: 'Use a backup code instead' }));
    await settle();
    expectFocusOn(view.getByLabelText('Backup code'));
    await enter(view, 'Backup code', 'abcde-12345', 'Verify');
    expect(sent).toEqual([{ code: 'abcde-12345', kind: 'backup' }]);
    expect(answerAt(view.getByLabelText('Backup code'))).toBe('That code is not right. Try again.');
    expect(view.getByLabelText('Backup code').getAttribute('aria-invalid')).toBe('true');
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Use the code from your app' }));
    await settle();
    expect(answerAt(view.getByLabelText('Code'))).toBe('');
  });

  test.each([
    [new LibraryFailure(401, 'INVALID_CODE'), 'That code is not right. Try again.'],
    [
      new LibraryFailure(429, 'ACCOUNT_TEMPORARILY_LOCKED'),
      'Too many wrong codes. Try again in 15 minutes.',
    ],
    [new LibraryFailure(429, 'MALFORMED'), 'Too many attempts. Try again in 1 minute.'],
    [
      new LibraryFailure(0, 'NETWORK'),
      'Purlay could not be reached. Check your connection and try again.',
    ],
    [
      new LibraryFailure(500, 'FAILED_TO_CREATE_SESSION'),
      'Signing in did not finish. Try again in a moment.',
    ],
    [new Error('anything else'), 'Signing in did not finish. Try again in a moment.'],
  ])('%s is said on the field, and nobody is let in', async (failure, words) => {
    const view = await asked(() => Promise.reject(failure));
    await enter(view, 'Code', '654321');
    expect(answerAt(view.getByLabelText('Code'))).toBe(words);
    // Only a wrong code is emptied for the next; any other is kept, to be sent again.
    expect((view.getByLabelText('Code') as HTMLInputElement).value).toBe(
      failure instanceof LibraryFailure && failure.code === 'INVALID_CODE' ? '' : '654321',
    );
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
  });

  test.each([
    'INVALID_TWO_FACTOR_COOKIE',
    'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
    'TOTP_NOT_ENABLED',
    'BACKUP_CODES_NOT_ENABLED',
  ])('a challenge that is over (%s) asks for the password again, and says why', async (code) => {
    const view = await asked(() => Promise.reject(new LibraryFailure(401, code)));
    await enter(view, 'Code', '654321');
    expect(answerAt(view.getByLabelText('Password'))).toBe(
      'Enter your password again: that took too long, or too many codes were wrong.',
    );
  });

  test('Start over goes back to the password, saying nothing', async () => {
    const view = await asked(() => Promise.resolve());
    await person().click(view.getByRole('button', { name: 'Start over' }));
    await settle();
    expect(answerAt(view.getByLabelText('Password'))).toBe('');
    // The address is still there: the password is what is asked again.
    expectFocusOn(view.getByLabelText('Password'));
  });

  test('says it in Turkish', async () => {
    const view = await asked(() => Promise.reject(new LibraryFailure(401, 'INVALID_CODE')), 'tr');
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'E-posta adresi' }), 'ada@example.test');
    await user.type(view.getByLabelText('Parola'), 'dogru-parola-123');
    await user.click(view.getByRole('button', { name: 'Oturum aç' }));
    await settle();
    expect(view.getByText('Doğrulama uygulamanızdaki 6 haneli kodu girin.')).toBeDefined();
    await enter(view, 'Kod', '123456');
    expect(answerAt(view.getByLabelText('Kod'))).toBe('Bu kod doğru değil. Yeniden deneyin.');
  });

  test('a server whose administrator turned passwords off draws no password form (D-239)', async () => {
    const view = await visit({
      authMethods: () =>
        Promise.resolve({
          github: true,
          email: false,
          oidc: null,
          google: false,
          signUp: 'invite-only',
          password: false,
        }),
    });
    expect(view.queryByRole('form', { name: 'Sign in with a password' })).toBeNull();
    expect(view.queryByLabelText('Password')).toBeNull();
    expect(view.getByRole('link', { name: 'Continue with GitHub' })).toBeDefined();
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('a password refused because passwords were turned off since the page asked says so', async () => {
    const view = await visit({
      signInWithPassword: () =>
        Promise.reject(new LibraryFailure(403, 'PASSWORD_SIGN_IN_DISABLED')),
    });
    await submit(view, { email: 'admin@example.test', password: 'a long and unusual phrase' });
    expect(
      view.getByText('This server no longer signs in with a password. Use one of the ways above.'),
    ).toBeDefined();
    view.unmount();
  });
});
