/**
 * Two-step verification on Sessions & account (D-236), through the real frame at the page's address: drawn only
 * for an account with a password; turned on by the password, then a code from the app, after which the backup
 * codes are shown once and copied; turned off and new backup codes by the password and a code (D-504); each
 * refusal said where it belongs; and the accessibility audit at every step.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { MySignIn, TwoFactorEnrolment } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { LibraryFailure } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

type Scope = BoundFunctions<typeof queries>;
type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const ENROLMENT: TwoFactorEnrolment = {
  totpURI:
    'otpauth://totp/Purlay%20(purlay.test):admin%40example.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Purlay+(purlay.test)&digits=6&period=30',
  backupCodes: Array.from({ length: 10 }, (_, n) => `code${String(n)}-abcde`),
};

const EITHER_CODE = 'Code from the app, or a backup code';
const PLAIN_HINT = 'Each code works once, when you do not have your phone.';
const LOW_HINT =
  'When they run out, you cannot sign in with your password without your phone. Make new codes; the old ones stop working then.';

const signIn = (overrides: Partial<MySignIn> = {}): MySignIn => ({
  email: 'admin@example.test',
  emailLinks: true,
  hasPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
  ...overrides,
});

const open = async (api: Partial<Api>, locale: 'en' | 'tr' = 'en'): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    { path: '/w/acme/settings/account', api: aSignedInApi(api), locale },
  );
  await settle();
  await view.findByRole('heading', {
    level: 1,
    name: locale === 'en' ? 'Sessions & account' : 'Oturumlar ve hesap',
  });
  return view;
};

const card = (view: View): Scope =>
  within(view.getByRole('region', { name: 'Two-step verification' }));

const press = async (scope: Scope, name: string): Promise<void> => {
  await person().click(scope.getByRole('button', { name }));
  await settle();
};

const typeInto = async (scope: Scope, label: string, words: string): Promise<void> => {
  await person().type(scope.getByLabelText(label), words);
};

describe('two-step verification', () => {
  test('is drawn only for an account with a password, says what it guards, and is off', async () => {
    const without = await open({ mySignIn: () => Promise.resolve(signIn({ hasPassword: false })) });
    expect(without.queryByRole('region', { name: 'Two-step verification' })).toBeNull();
    without.unmount();

    const view = await open({ mySignIn: () => Promise.resolve(signIn()) });
    const here = card(view);
    expect(here.getByText('Off')).toBeDefined();
    expect(
      here.getByText(
        'Signing in with a passkey asks for no code: your device checks that it is you. Signing in with GitHub, Google or single sign-on asks for a code only once, to link it to your account. After that it relies on that provider’s own security.',
      ),
    ).toBeDefined();
    expect(here.getByRole('button', { name: 'Turn on…' })).toBeDefined();
    expect(here.queryByRole('button', { name: 'Turn off…' })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  test('opening the step does not turn the pressed button into the one that sends it', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn()) });
    const here = card(view);
    const pressed = here.getByRole('button', { name: 'Turn on…' });
    await press(here, 'Turn on…');
    // A browser reads a button's type after the press: the same element, now a submit, would send the empty form.
    expect(here.getByRole('button', { name: 'Continue' })).not.toBe(pressed);
    expect(pressed.isConnected).toBe(false);
  });

  test('turning it on: the password, the key three ways, a right code, then the backup codes once, copied', async () => {
    let enabled = false;
    let reads = 0;
    const passwords: string[] = [];
    const codes: string[] = [];
    const view = await open({
      mySignIn: () => {
        reads += 1;
        return Promise.resolve(signIn({ twoFactor: enabled }));
      },
      startTwoFactor: (password) => {
        passwords.push(password);
        return password === 'the right one 123'
          ? Promise.resolve(ENROLMENT)
          : Promise.reject(new LibraryFailure(400, 'INVALID_PASSWORD'));
      },
      confirmTwoFactor: (code) => {
        codes.push(code);
        if (code !== '123456') return Promise.reject(new LibraryFailure(401, 'INVALID_CODE'));
        enabled = true;
        return Promise.resolve();
      },
    });
    const here = card(view);
    await press(here, 'Turn on…');
    expect(here.getByText('Confirm it is you with your password.')).toBeDefined();
    await expectNoAxeViolations(view.container);

    await typeInto(here, 'Your password', 'not it');
    await press(here, 'Continue');
    expect(here.getByText('That is not your password.')).toBeDefined();
    expect(here.getByLabelText('Your password').getAttribute('aria-invalid')).toBe('true');

    await person().clear(here.getByLabelText('Your password'));
    await typeInto(here, 'Your password', 'the right one 123');
    await press(here, 'Continue');
    expect(passwords).toEqual(['not it', 'the right one 123']);
    const qr = here.getByRole('img', { name: 'QR code for your authenticator app' });
    expect(qr.querySelector('path')?.getAttribute('d')).toMatch(/^M/);
    expect(here.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeDefined();
    expect(
      here
        .getByRole('link', { name: 'Open in an authenticator app on this device' })
        .getAttribute('href'),
    ).toBe(ENROLMENT.totpURI);
    await expectNoAxeViolations(view.container);

    await typeInto(here, 'Code from the app', '000000');
    await press(here, 'Turn on');
    expect(here.getByText('That code is not right. Check the app and try again.')).toBeDefined();
    await person().clear(here.getByLabelText('Code from the app'));
    await typeInto(here, 'Code from the app', '123 456');
    await press(here, 'Turn on');
    expect(codes).toEqual(['000000', '123456']);

    const shown = within(here.getByRole('region', { name: 'Backup codes' }));
    expect(shown.getByRole('status').textContent).toBe('Two-step verification is on.');
    expect(shown.getAllByRole('listitem').map((item) => item.textContent)).toEqual(
      ENROLMENT.backupCodes,
    );
    await expectNoAxeViolations(view.container);
    const user = person();
    await user.click(here.getByRole('button', { name: 'Copy codes' }));
    await settle();
    expect(await navigator.clipboard.readText()).toBe(ENROLMENT.backupCodes.join('\n'));
    expect(view.getByText('Copied')).toBeDefined();

    await press(here, 'Done');
    expect(here.queryByRole('region', { name: 'Backup codes' })).toBeNull();
    expect(here.getByText('On')).toBeDefined();
    expect(here.getByRole('status').textContent).toBe('Two-step verification is on.');
    expect(reads).toBeGreaterThan(1);
  });

  test('when on: turning it off takes the password and a code, and says so', async () => {
    let enabled = true;
    const sent: { password: string; code: string }[] = [];
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: enabled })),
      stopTwoFactor: (proof) => {
        sent.push(proof);
        enabled = false;
        return Promise.resolve();
      },
    });
    const here = card(view);
    expect(here.getByText('On')).toBeDefined();
    await press(here, 'Turn off…');
    expect(
      here.getByText(
        'Confirm with your password and a code. After this, signing in no longer asks for a code.',
      ),
    ).toBeDefined();
    await expectNoAxeViolations(view.container);
    await typeInto(here, 'Your password', 'the right one 123');
    await typeInto(here, EITHER_CODE, ' 123 456 ');
    await press(here, 'Continue');
    expect(sent).toEqual([{ password: 'the right one 123', code: '123456' }]);
    expect(here.getByRole('status').textContent).toBe('Two-step verification is off.');
    expect(here.getByText('Off')).toBeDefined();
    await expectNoAxeViolations(view.container);
  });

  test('no code sent asks for one on its field, without asking the server; turning it on asks for none', async () => {
    const sent: string[] = [];
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true })),
      stopTwoFactor: ({ code }) => {
        sent.push(code);
        return Promise.reject(new LibraryFailure(400, 'INVALID_CODE'));
      },
    });
    const here = card(view);
    await press(here, 'Turn off…');
    await typeInto(here, 'Your password', 'the right one 123');
    await typeInto(here, EITHER_CODE, '  ');
    await press(here, 'Continue');
    expect(here.getByText('Enter the code.')).toBeDefined();
    expect(sent).toEqual([]);

    // Wrong and used already are one answer of the server's: the sentence names both, and what to do.
    await typeInto(here, EITHER_CODE, 'abcde-fghij');
    await press(here, 'Continue');
    expect(sent).toEqual(['abcde-fghij']);
    expect(
      here.getByText(
        'That code is not right, or it was used already. Wait for the app’s next code, or use another backup code.',
      ),
    ).toBeDefined();
    expect(here.getByLabelText(EITHER_CODE).getAttribute('aria-invalid')).toBe('true');
    expect(here.getByLabelText('Your password').hasAttribute('aria-invalid')).toBe(false);
    await expectNoAxeViolations(view.container);
    view.unmount();

    const off = await open({ mySignIn: () => Promise.resolve(signIn()) });
    await press(card(off), 'Turn on…');
    expect(card(off).queryByLabelText(EITHER_CODE)).toBeNull();
  });

  test('required by the server (D-239) and still off: it says to turn it on, never that it stays on', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: false, twoFactorRequired: true })),
    });
    const here = card(view);
    expect(here.getByText('Off')).toBeDefined();
    expect(
      here.getByText('This server requires it of an account with a password. Turn it on.'),
    ).toBeDefined();
    expect(here.queryByText(/stays on/)).toBeNull();
  });

  test('required by the server (D-239): on, it is not offered to be turned off, and says why', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true, twoFactorRequired: true })),
    });
    const here = card(view);
    expect(here.getByText('On')).toBeDefined();
    expect(
      here.getByText('This server requires it of an account with a password, so it stays on.'),
    ).toBeDefined();
    expect(here.queryByRole('button', { name: 'Turn off…' })).toBeNull();
    expect(here.getByRole('button', { name: 'New backup codes…' })).toBeDefined();
    await expectNoAxeViolations(view.container);
  });

  test('when on: new backup codes take the password and a code, and are shown once without calling it newly on', async () => {
    const sent: { password: string; code: string }[] = [];
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true })),
      newBackupCodes: (proof) => {
        sent.push(proof);
        return Promise.resolve({ backupCodes: ['fresh-00001', 'fresh-00002'] });
      },
    });
    const here = card(view);
    await press(here, 'New backup codes…');
    expect(
      here.getByText('Confirm with your password and a code. Your old backup codes stop working.'),
    ).toBeDefined();
    await typeInto(here, 'Your password', 'the right one 123');
    await typeInto(here, EITHER_CODE, 'abcde-fghij');
    await press(here, 'Continue');
    expect(sent).toEqual([{ password: 'the right one 123', code: 'abcde-fghij' }]);
    const shown = within(here.getByRole('region', { name: 'Backup codes' }));
    expect(shown.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'fresh-00001',
      'fresh-00002',
    ]);
    expect(shown.queryByRole('status')).toBeNull();
    await press(here, 'Done');
    expect(here.queryByRole('status')).toBeNull();
    expect(here.getByText('On')).toBeDefined();
  });

  test.each([
    [10, '10 codes left', PLAIN_HINT],
    [4, '4 codes left', PLAIN_HINT],
    [3, '3 codes left', LOW_HINT],
    [1, '1 code left', LOW_HINT],
    [
      0,
      '0 codes left',
      'No backup code is left: without your phone you cannot sign in with your password. Make new codes.',
    ],
  ])('%i backup codes left: the number, and what to do about it', async (left, said, hint) => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true, backupCodesLeft: left })),
    });
    const here = card(view);
    const warned = left <= 3;
    expect(here.getByText(said).className).toContain(
      warned ? 'text-warning-text' : 'text-ink-muted',
    );
    const words = here.getByText(hint);
    // Not by colour alone: a warning has its mark, and the calm line has none.
    expect(words.parentElement?.querySelector('p svg, span > svg') != null).toBe(warned);
    const renew = here.getByRole('button', { name: 'New backup codes…' });
    expect(renew.className.includes('bg-primary')).toBe(warned);
    await expectNoAxeViolations(view.container);
  });

  test.each([{ backupCodesLeft: null }, {}])(
    'with no number told (%o), none is said and new codes are still offered',
    async (answer) => {
      const view = await open({
        mySignIn: () => Promise.resolve(signIn({ twoFactor: true, ...answer })),
      });
      const here = card(view);
      expect(here.queryByText(/left$/)).toBeNull();
      expect(here.getByText(PLAIN_HINT)).toBeDefined();
      expect(here.getByRole('button', { name: 'New backup codes…' })).toBeDefined();
    },
  );

  test('new codes put the number back, read again from the server', async () => {
    let left = 2;
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true, backupCodesLeft: left })),
      newBackupCodes: () => {
        left = 10;
        return Promise.resolve({ backupCodes: ['fresh-00001'] });
      },
    });
    const here = card(view);
    expect(here.getByText('2 codes left')).toBeDefined();
    await press(here, 'New backup codes…');
    await typeInto(here, 'Your password', 'the right one 123');
    await typeInto(here, EITHER_CODE, 'abcde-fghij');
    await press(here, 'Continue');
    await press(here, 'Done');
    expect(here.getByText('10 codes left')).toBeDefined();
  });

  test('without a password the number is said, and nothing this account cannot do is suggested', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve(signIn({ hasPassword: false, twoFactor: true, backupCodesLeft: 1 })),
    });
    const here = card(view);
    expect(here.getByText('1 code left')).toBeDefined();
    expect(here.getByText(PLAIN_HINT)).toBeDefined();
    expect(here.queryByRole('button')).toBeNull();
    expect(here.queryByText(/new codes/i)).toBeNull();
  });

  test('the number is said in Turkish', async () => {
    const view = await open(
      { mySignIn: () => Promise.resolve(signIn({ twoFactor: true, backupCodesLeft: 2 })) },
      'tr',
    );
    expect(view.getByText('2 kod kaldı')).toBeDefined();
  });

  test('a clipboard that refuses is said, and the codes stay on the page', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ twoFactor: true })),
      newBackupCodes: () => Promise.resolve({ backupCodes: ['fresh-00001'] }),
    });
    const here = card(view);
    await press(here, 'New backup codes…');
    await typeInto(here, 'Your password', 'the right one 123');
    await typeInto(here, EITHER_CODE, '123456');
    await press(here, 'Continue');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('refused')) },
    });
    // Not through user-event, which puts a clipboard of its own on the page as it clicks.
    fireEvent.click(here.getByRole('button', { name: 'Copy codes' }));
    await settle();
    expect(view.getByText('Couldn’t copy. Select the text and copy it yourself.')).toBeDefined();
    expect(here.getByText('fresh-00001')).toBeDefined();
  });

  test.each([
    [
      new LibraryFailure(429, 'RATE_LIMITED', null, 600),
      'Too many attempts. Try again in 10 minutes.',
    ],
    [
      new LibraryFailure(429, 'RATE_LIMITED', 'many-signing-in', 15),
      'Many people are signing in right now. Try again in 15 seconds.',
    ],
    [new LibraryFailure(429, 'MALFORMED'), 'Too many attempts. Try again in 1 minute.'],
    [
      new LibraryFailure(0, 'NETWORK'),
      'Purlay could not be reached. Check your connection and try again.',
    ],
    [
      new LibraryFailure(400, 'TOTP_ALREADY_ENABLED'),
      'That did not finish. Try again in a moment.',
    ],
    [new Error('anything'), 'That did not finish. Try again in a moment.'],
  ])('%s is said in one sentence; Cancel goes back', async (failure, words) => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn()),
      startTwoFactor: () => Promise.reject(failure),
    });
    const here = card(view);
    await press(here, 'Turn on…');
    await typeInto(here, 'Your password', 'the right one 123');
    await press(here, 'Continue');
    expect(here.getByRole('alert').textContent).toBe(words);
    await press(here, 'Cancel');
    expect(here.queryByLabelText('Your password')).toBeNull();
    expect(here.getByRole('button', { name: 'Turn on…' })).toBeDefined();
  });

  test('says it in Turkish', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn()) }, 'tr');
    const here = within(view.getByRole('region', { name: 'İki adımlı doğrulama' }));
    expect(here.getByText('Kapalı')).toBeDefined();
    await press(here, 'Aç…');
    expect(here.getByText('Siz olduğunuzu parolanızla doğrulayın.')).toBeDefined();
    expect(here.getByLabelText('Parolanız')).toBeDefined();
  });
});
