/**
 * *Passkeys* on *How you sign in* (#2517, D-566), through the real frame at the page's address: every state of the row, adding
 * one from the proof to its name, asking the device again, naming and removing one, and where the focus goes at each step.
 * The device is a stand-in behind the real browser library (`testing/passkey-device.ts`).
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type {
  AuthMethods,
  MySignIn,
  Passkey,
  PasskeyAdditionRequest,
  PasskeyCreationOptions,
  PasskeyOptionsRequest,
  PasskeyRemovalRequest,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { aPasskeyDevice, type PasskeyDevice } from '../../../testing/passkey-device';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

type Scope = BoundFunctions<typeof queries>;
type View = Awaited<ReturnType<typeof renderApp>>;

const NOW = new Date('2026-12-31T10:00:00.000Z');
const PASSWORD = 'analytical engine 1843';
const ADD = 'Add a passkey…';

const OPTIONS: PasskeyCreationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rp: { id: 'localhost', name: 'Purlay' },
  user: { id: 'dXNlcg', name: 'ada@example.test', displayName: 'Ada' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  timeout: 5 * 60 * 1000,
};

/** A key that has signed nobody in, and was not named. */
const SECURITY_KEY: Passkey = {
  id: '0199a000-0000-7000-8000-0000000000a2',
  name: null,
  createdAt: '2026-12-09T08:00:00.000Z',
  usable: true,
  removable: true,
};

const key = (overrides: Partial<Passkey> = {}): Passkey => ({
  id: '0199a000-0000-7000-8000-0000000000a1',
  name: 'My laptop',
  createdAt: '2026-12-02T08:00:00.000Z',
  lastSignInAt: '2026-12-31T08:00:00.000Z',
  usable: true,
  removable: true,
  ...overrides,
});

const methods = (passkey: boolean): Promise<AuthMethods> =>
  Promise.resolve({
    email: false,
    github: false,
    google: false,
    oidc: null,
    signUp: 'invite-only',
    password: true,
    passkey,
  });

const signIn = (overrides: Partial<MySignIn> = {}): MySignIn => ({
  email: 'ada@example.test',
  emailLinks: false,
  hasPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: true,
  twoFactorRequired: false,
  passkeys: [],
  canAddPasskey: true,
  ...overrides,
});

let device: PasskeyDevice;

beforeEach(() => {
  setSystemTime(NOW);
  device = aPasskeyDevice();
});

afterEach(() => {
  device.remove();
  setSystemTime();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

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

const card = (view: View, name = 'How you sign in'): Scope =>
  within(view.getByRole('region', { name }));

const press = async (scope: Scope, name: string): Promise<void> => {
  await person().click(scope.getByRole('button', { name }));
  await settle();
};

const choose = async (view: View, menu: string, item: string): Promise<void> => {
  await press(card(view), menu);
  await person().click(view.getByRole('menuitem', { name: item }));
  await settle();
};

const type = async (scope: Scope, name: string, text: string): Promise<void> => {
  await person().type(scope.getByLabelText(name), text);
};

const dialog = (view: View, name: string): Scope => within(view.getByRole('dialog', { name }));

const button = (scope: Scope, name: string): HTMLElement => scope.getByRole('button', { name });

/** The account page with the device's side of adding a key, and what the server was sent. */
const adding = async (
  account: MySignIn = signIn(),
  more: Partial<Api> = {},
): Promise<{
  readonly view: View;
  readonly asked: PasskeyOptionsRequest[];
  readonly added: PasskeyAdditionRequest[];
  readonly named: string[];
}> => {
  const asked: PasskeyOptionsRequest[] = [];
  const added: PasskeyAdditionRequest[] = [];
  const named: string[] = [];
  let keys = account.passkeys ?? [];
  const view = await open({
    mySignIn: () => Promise.resolve({ ...account, passkeys: keys }),
    askPasskeyOptions: (request) => {
      asked.push(request);
      return Promise.resolve(OPTIONS);
    },
    addPasskey: (answer) => {
      added.push(answer);
      const made = { ...SECURITY_KEY, id: key().id };
      keys = [...keys, made];
      return Promise.resolve(made);
    },
    renamePasskey: (id, name) => {
      named.push(name);
      keys = keys.map((each) => (each.id === id ? { ...each, name } : each));
      return Promise.resolve();
    },
    ...more,
  });
  return { view, asked, added, named };
};

const prove = async (view: View): Promise<void> => {
  await press(card(view), ADD);
  const proof = dialog(view, 'Add a passkey');
  await type(proof, 'Your password', PASSWORD);
  await type(proof, 'Code from the app, or a backup code', '482913');
  await press(proof, 'Continue');
};

const WAITING = 'Your device is waiting for you';
const NOT_ADDED = 'The passkey was not added';
const ADDED = 'Your passkey was added';

const answerDevice = async (): Promise<void> => {
  act(() => {
    device.prompt().answer();
  });
  await settle();
};

const refuseDevice = async (name: string): Promise<void> => {
  act(() => {
    device.prompt().refuse(name);
  });
  await settle();
};

describe('the passkey row (D-566)', () => {
  test('with no key it says what one is and offers to add one', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn()) });
    const rows = card(view);
    expect(rows.getByText('Passkeys')).toBeDefined();
    expect(
      rows.getByText(
        'Sign in without typing a password, with your fingerprint, your face or your device’s screen lock.',
      ),
    ).toBeDefined();
    expect(button(rows, ADD)).toBeDefined();
    expect(rows.queryByRole('list', { name: 'Your passkeys' })).toBeNull();
    await expectNoAxeViolations(view.getByRole('main'));
    view.unmount();
  });

  test('each key has its name, its days and its own menu', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ passkeys: [key(), SECURITY_KEY] })),
    });
    const keys = within(card(view).getByRole('list', { name: 'Your passkeys' }));
    const [first, second] = keys.getAllByRole('listitem');
    expect(first?.textContent).toBe('My laptopAdded on Dec 2, 2026. Last sign-in: Dec 31, 2026');
    expect(second?.textContent).toBe('PasskeyAdded on Dec 9, 2026. Not used yet');
    const menu = button(keys, 'Options for My laptop');
    const words = document.getElementById(menu.getAttribute('aria-describedby') ?? '');
    expect(words?.textContent).toStartWith('My laptop');
    await expectNoAxeViolations(view.getByRole('main'));
    await press(card(view), 'Options for My laptop');
    expect(view.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Rename…',
      'Remove…',
    ]);
    view.unmount();
  });

  test('a key of an old address says why it signs nobody in', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ passkeys: [key({ usable: false })] })),
    });
    expect(
      card(view).getByText(
        'It was made for another address of this server, so it no longer signs you in.',
      ),
    ).toBeDefined();
    view.unmount();
  });

  test('where no key can be added, an unused one says both reasons it may be', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve(signIn({ canAddPasskey: false, passkeys: [key({ usable: false })] })),
      authMethods: () => methods(true),
    });
    expect(
      card(view).getByText(
        'It does not sign you in here now: the server’s address changed, or your organisation signs you in.',
      ),
    ).toBeDefined();
    expect(card(view).queryByRole('button', { name: ADD })).toBeNull();
    view.unmount();
  });

  test('a server that takes passkeys no more offers removing and not naming', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve(signIn({ canAddPasskey: false, passkeys: [key({ usable: false })] })),
      authMethods: () => methods(false),
    });
    await press(card(view), 'Options for My laptop');
    expect(view.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Remove…']);
    view.unmount();
  });

  test('the only way in says so and cannot be removed', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve(signIn({ hasPassword: false, passkeys: [key({ removable: false })] })),
    });
    expect(
      card(view).getByText(/^This is the only way into your account, so it cannot be removed\./),
    ).toBeDefined();
    await press(card(view), 'Options for My laptop');
    expect(view.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Rename…']);
    view.unmount();
  });

  test('a browser without passkeys lists the keys and says so in place of the button', async () => {
    device.remove();
    const view = await open({ mySignIn: () => Promise.resolve(signIn({ passkeys: [key()] })) });
    const rows = card(view);
    expect(rows.getByText('This browser cannot create passkeys.')).toBeDefined();
    expect(rows.queryByRole('button', { name: ADD })).toBeNull();
    expect(button(rows, 'Options for My laptop')).toBeDefined();
    view.unmount();
  });

  test('at the most an account holds, it says what to do and offers no more', async () => {
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ canAddPasskey: false, passkeys: [key()] })),
      authMethods: () => methods(true),
    });
    expect(card(view).getByText('To add another passkey, remove one first.')).toBeDefined();
    expect(card(view).queryByRole('button', { name: ADD })).toBeNull();
    view.unmount();
  });

  test('nothing is drawn where no key can be had and none is held, nor for an older server', async () => {
    const none = await open({
      mySignIn: () => Promise.resolve(signIn({ canAddPasskey: false })),
    });
    expect(card(none).queryByText('Passkeys')).toBeNull();
    none.unmount();

    const said = signIn();
    delete said.passkeys;
    delete said.canAddPasskey;
    const older = await open({ mySignIn: () => Promise.resolve(said) });
    expect(card(older).queryByText('Passkeys')).toBeNull();
    older.unmount();
  });
});

describe('adding a passkey', () => {
  test('goes from the proof to the prompt to its name, and the focus goes with each step', async () => {
    const { view, asked, added, named } = await adding();
    await press(card(view), ADD);
    expectFocusOn(dialog(view, 'Add a passkey').getByLabelText('Your password'));
    await expectNoAxeViolations(view.getByRole('dialog'));
    await person().keyboard(PASSWORD);
    await type(dialog(view, 'Add a passkey'), 'Code from the app, or a backup code', '482913');
    await press(dialog(view, 'Add a passkey'), 'Continue');
    expect(asked).toEqual([{ password: PASSWORD, code: '482913' }]);

    const waiting = dialog(view, WAITING);
    expect(waiting.getByRole('status').textContent).toBe('Waiting for you');
    expectFocusOn(button(waiting, 'Cancel'));
    await expectNoAxeViolations(view.getByRole('dialog'));
    expect(added).toEqual([]);

    await answerDevice();
    const naming = dialog(view, ADDED);
    expectFocusOn(naming.getByLabelText('Passkey name'));
    expect(added.map((each) => each.id)).toEqual(['Y3JlZC0x']);
    await expectNoAxeViolations(view.getByRole('dialog'));

    await person().keyboard('Work laptop');
    await press(naming, 'Save name');
    expect(named).toEqual(['Work laptop']);
    expect(view.queryByRole('dialog')).toBeNull();
    expect(card(view).getByText('Work laptop')).toBeDefined();
    expectFocusOn(button(card(view), ADD));
    view.unmount();
  });

  test('closed at the name, the key stays and is called a passkey', async () => {
    const { view, named } = await adding();
    await prove(view);
    await answerDevice();
    await press(dialog(view, ADDED), 'Close');
    expect(named).toEqual([]);
    expect(
      within(card(view).getByRole('list', { name: 'Your passkeys' })).getByText('Passkey'),
    ).toBeDefined();
    view.unmount();
  });

  test('an empty name is asked for, and a name the server refuses is said under the field', async () => {
    const { view } = await adding(signIn(), {
      renamePasskey: () =>
        Promise.reject(new ApiError(400, 'VALIDATION_FAILED', 'no', { name: 'is not a name' })),
    });
    await prove(view);
    await answerDevice();
    const naming = dialog(view, ADDED);
    await press(naming, 'Save name');
    expect(naming.getByText('Enter a name.')).toBeDefined();
    await type(naming, 'Passkey name', 'x');
    await press(naming, 'Save name');
    expect(naming.getByText('This name cannot be used.')).toBeDefined();
    view.unmount();
  });

  test('an account without a password is asked for nothing but the press', async () => {
    const { view, asked } = await adding(signIn({ hasPassword: false, twoFactor: false }));
    await press(card(view), ADD);
    const first = dialog(view, 'Add a passkey');
    expect(first.queryByLabelText('Your password')).toBeNull();
    await press(first, 'Continue');
    expect(asked).toEqual([{}]);
    expect(dialog(view, WAITING)).toBeDefined();
    view.unmount();
  });

  test('a wrong password is said under its field and the device is not asked', async () => {
    const { view } = await adding(signIn(), {
      askPasskeyOptions: () =>
        Promise.reject(
          new ApiError(400, 'VALIDATION_FAILED', 'no', { password: 'is not your password' }),
        ),
    });
    await prove(view);
    const proof = dialog(view, 'Add a passkey');
    expect(proof.getByRole('alert').textContent).toBe('That is not your password.');
    expect(device.asked).toEqual([]);
    view.unmount();
  });

  test('a prompt that was closed is tried again with the same options and no second proof', async () => {
    const { view, asked, added } = await adding();
    await prove(view);
    await refuseDevice('NotAllowedError');
    const failed = dialog(view, NOT_ADDED);
    expect(
      failed.getByText(
        'The browser’s window was closed or ran out of time. Nothing changed; you can try again.',
      ),
    ).toBeDefined();
    expectFocusOn(button(failed, 'Cancel'));
    await expectNoAxeViolations(view.getByRole('dialog'));

    await press(failed, 'Retry');
    expect(dialog(view, WAITING)).toBeDefined();
    expectFocusOn(button(dialog(view, WAITING), 'Cancel'));
    await answerDevice();
    expect(asked).toHaveLength(1);
    expect(device.asked).toEqual([OPTIONS.challenge, OPTIONS.challenge]);
    expect(added).toHaveLength(1);
    view.unmount();
  });

  test('once the options are past their time, trying again asks for the proof', async () => {
    const { view, asked } = await adding();
    await prove(view);
    await refuseDevice('NotAllowedError');
    setSystemTime(new Date(NOW.getTime() + 5 * 60 * 1000));
    await press(dialog(view, NOT_ADDED), 'Retry');
    const proof = dialog(view, 'Add a passkey');
    expect(proof.getByText('That took too long. Confirm that it is you again.')).toBeDefined();
    expectFocusOn(proof.getByLabelText('Your password'));
    // The code was used with the options that are gone; the password is still typed.
    expect(proof.getByLabelText<HTMLInputElement>('Your password').value).toBe(PASSWORD);
    expect(
      proof.getByLabelText<HTMLInputElement>('Code from the app, or a backup code').value,
    ).toBe('');
    expect(asked).toHaveLength(1);
    expect(device.asked).toHaveLength(1);
    view.unmount();
  });

  test('a device that holds a key already says so', async () => {
    const { view } = await adding();
    await prove(view);
    await refuseDevice('InvalidStateError');
    expect(
      dialog(view, NOT_ADDED).getByText('This device already has a passkey for your account.'),
    ).toBeDefined();
    view.unmount();
  });

  test('a device that cannot make one says so', async () => {
    const { view } = await adding();
    await prove(view);
    await refuseDevice('NotSupportedError');
    expect(
      dialog(view, NOT_ADDED).getByText(
        'This browser or device could not make a passkey. Nothing changed.',
      ),
    ).toBeDefined();
    view.unmount();
  });

  test('a server that does not take the answer says so, and trying again asks for the proof', async () => {
    const { view } = await adding(signIn(), {
      addPasskey: () => Promise.reject(new ApiError(400, 'PASSKEY_NOT_ADDED', 'no')),
    });
    await prove(view);
    await answerDevice();
    const failed = dialog(view, NOT_ADDED);
    expect(
      failed.getByText('The server did not accept the passkey. Nothing changed.'),
    ).toBeDefined();
    await press(failed, 'Retry');
    expect(dialog(view, 'Add a passkey')).toBeDefined();
    view.unmount();
  });

  test('a server failure is said, without a claim that nothing changed', async () => {
    const { view } = await adding(signIn(), {
      addPasskey: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')),
    });
    await prove(view);
    await answerDevice();
    const failed = dialog(view, NOT_ADDED);
    expect(failed.getByText(/^The passkey may not have been saved\./)).toBeDefined();
    view.unmount();
  });

  test('Cancel closes the prompt, sends nothing and gives the focus back', async () => {
    const { view, added } = await adding();
    await prove(view);
    await press(dialog(view, WAITING), 'Cancel');
    expect(device.prompt().aborted).toBe(true);
    expect(added).toEqual([]);
    expect(view.queryByRole('dialog')).toBeNull();
    expectFocusOn(button(card(view), ADD));
    view.unmount();
  });

  test('a page left while the prompt is open closes it', async () => {
    const { view } = await adding();
    await prove(view);
    view.unmount();
    expect(device.prompt().aborted).toBe(true);
  });

  test('a second press asks the server and the device once', async () => {
    const answers: ((options: PasskeyCreationOptions) => void)[] = [];
    const { view } = await adding(signIn(), {
      askPasskeyOptions: () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    });
    await prove(view);
    const proof = dialog(view, 'Add a passkey');
    await press(proof, 'Continue');
    expect(answers).toHaveLength(1);
    act(() => {
      answers[0]?.(OPTIONS);
    });
    await settle();
    await refuseDevice('NotAllowedError');
    const again = button(dialog(view, NOT_ADDED), 'Retry');
    act(() => {
      again.click();
      again.click();
    });
    await settle();
    expect(device.asked).toHaveLength(2);
    view.unmount();
  });
});

describe('naming and removing a passkey', () => {
  test('a key is renamed from its menu, and the focus goes back to it', async () => {
    const { view, named } = await adding(signIn({ passkeys: [key()] }));
    await choose(view, 'Options for My laptop', 'Rename…');
    const naming = dialog(view, 'Rename the passkey');
    const name = naming.getByLabelText<HTMLInputElement>('Passkey name');
    expect(name.value).toBe('My laptop');
    expectFocusOn(name);
    await type(naming, 'Passkey name', ' at home');
    await press(naming, 'Save name');
    expect(named).toEqual(['My laptop at home']);
    expectFocusOn(button(card(view), 'Options for My laptop at home'));
    view.unmount();
  });

  /** The account page with one key of two, and what a removal sent. */
  const removing = async (
    answer: () => Promise<{ rpId: string; credentialId: string }> = () =>
      Promise.resolve({ rpId: 'localhost', credentialId: 'Y3JlZC0x' }),
  ): Promise<{ readonly view: View; readonly sent: [string, PasskeyRemovalRequest][] }> => {
    const sent: [string, PasskeyRemovalRequest][] = [];
    let keys = [key(), SECURITY_KEY];
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ passkeys: keys })),
      removePasskey: async (id, proof) => {
        sent.push([id, proof]);
        try {
          return await answer();
        } finally {
          keys = [SECURITY_KEY];
        }
      },
    });
    await choose(view, 'Options for My laptop', 'Remove…');
    return { view, sent };
  };

  const confirm = async (view: View): Promise<void> => {
    const question = dialog(view, 'Remove My laptop?');
    await type(question, 'Your password', PASSWORD);
    await type(question, 'Code from the app, or a backup code', '482 913');
    await press(question, 'Remove passkey');
  };

  test('asks with the proof, removes, tells the device and waits for nothing of it', async () => {
    const { view, sent } = await removing();
    const question = dialog(view, 'Remove My laptop?');
    expect(
      question.getByText(
        'You can no longer sign in with this passkey. Your other sessions end; you stay signed in on this device.',
      ),
    ).toBeDefined();
    expect(
      question.getByText(
        'It may still appear in your device’s password manager; delete it there too.',
      ),
    ).toBeDefined();
    await expectNoAxeViolations(view.getByRole('dialog'));
    await confirm(view);
    expect(sent).toEqual([[key().id, { password: PASSWORD, code: '482913' }]]);
    // The stand-in's signal never settles, as Safari's may not.
    expect(device.gone).toEqual([{ rpId: 'localhost', credentialId: 'Y3JlZC0x' }]);
    expect(view.queryByRole('dialog')).toBeNull();
    expect(card(view).queryByText('My laptop')).toBeNull();
    expect(
      view.getByText('The passkey was removed. Your other devices were signed out.'),
    ).toBeDefined();
    expectFocusOn(card(view).getByRole('list', { name: 'How you sign in' }));
    view.unmount();
  });

  test('cancelled, nothing is sent and the focus goes back to the key', async () => {
    const { view, sent } = await removing();
    await press(dialog(view, 'Remove My laptop?'), 'Cancel');
    expect(sent).toEqual([]);
    expectFocusOn(button(card(view), 'Options for My laptop'));
    view.unmount();
  });

  test('one removed a moment ago is what was asked for, and claims no device signed out', async () => {
    const { view } = await removing(() =>
      Promise.reject(new ApiError(404, 'PASSKEY_NOT_FOUND', 'no')),
    );
    await confirm(view);
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByText('That passkey was already removed.')).toBeDefined();
    expect(device.gone).toEqual([]);
    view.unmount();
  });

  test('a refusal stays in the dialog with what was typed', async () => {
    const { view } = await removing(() => Promise.reject(new ApiError(409, 'LAST_WAY_IN', 'no')));
    await confirm(view);
    const question = dialog(view, 'Remove My laptop?');
    expect(question.getByRole('alert').textContent).toBe(
      'This is the only way into your account, so it cannot be removed.',
    );
    expect(question.getByLabelText<HTMLInputElement>('Your password').value).toBe(PASSWORD);
    view.unmount();
  });

  test('a session too old is sent to sign in again, from adding and from removing', async () => {
    for (const from of ['add', 'remove'] as const) {
      let signedOut = false;
      const stale = (): Promise<never> =>
        Promise.reject(new ApiError(403, 'REAUTHENTICATION_REQUIRED', 'no'));
      const view = await open({
        mySignIn: () => Promise.resolve(signIn({ passkeys: [key()] })),
        askPasskeyOptions: stale,
        removePasskey: stale,
        me: () =>
          signedOut
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
            : Promise.resolve(aSession()),
        signOut: () => {
          signedOut = true;
          return Promise.resolve();
        },
      });
      if (from === 'add') await press(card(view), ADD);
      else await choose(view, 'Options for My laptop', 'Remove…');
      const asking = dialog(view, from === 'add' ? 'Add a passkey' : 'Remove My laptop?');
      await type(asking, 'Your password', PASSWORD);
      await type(asking, 'Code from the app, or a backup code', '482913');
      await press(asking, from === 'add' ? 'Continue' : 'Remove passkey');
      await press(asking, 'Sign out to sign in again');
      expect(signedOut).toBe(true);
      view.unmount();
    }
  });

  test('Escape and Cancel leave a rename or a removal with nothing sent', async () => {
    const view = await open({ mySignIn: () => Promise.resolve(signIn({ passkeys: [key()] })) });
    await choose(view, 'Options for My laptop', 'Rename…');
    await press(dialog(view, 'Rename the passkey'), 'Cancel');
    expect(view.queryByRole('dialog')).toBeNull();
    for (const item of ['Rename…', 'Remove…']) {
      await choose(view, 'Options for My laptop', item);
      await person().keyboard('{Escape}');
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
    }
    view.unmount();
  });

  test('a name the server did not save is said, and one for a key already gone closes', async () => {
    let answer = new ApiError(500, 'INTERNAL', 'no');
    const view = await open({
      mySignIn: () => Promise.resolve(signIn({ passkeys: [key()] })),
      renamePasskey: () => Promise.reject(answer),
    });
    await choose(view, 'Options for My laptop', 'Rename…');
    const naming = dialog(view, 'Rename the passkey');
    await press(naming, 'Save name');
    expect(naming.getByRole('alert').textContent).toStartWith('The name was not saved.');
    answer = new ApiError(404, 'PASSKEY_NOT_FOUND', 'no');
    await press(naming, 'Save name');
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test('in Turkish, the row, its keys and the question', async () => {
    const view = await open(
      {
        mySignIn: () => Promise.resolve(signIn({ passkeys: [key(), SECURITY_KEY] })),
      },
      'tr',
    );
    const rows = card(view, 'Nasıl oturum açıyorsunuz');
    expect(rows.getByText('Geçiş anahtarları')).toBeDefined();
    expect(rows.getByRole('button', { name: 'Geçiş anahtarı ekle…' })).toBeDefined();
    expect(rows.getByText('9 Ara 2026 tarihinde eklendi. Henüz kullanılmadı')).toBeDefined();
    await person().click(rows.getByRole('button', { name: 'My laptop için işlemler' }));
    await settle();
    await person().click(view.getByRole('menuitem', { name: 'Kaldır…' }));
    await settle();
    expect(
      within(view.getByRole('dialog', { name: 'My laptop kaldırılsın mı?' })).getByRole('button', {
        name: 'Geçiş anahtarını kaldır',
      }),
    ).toBeDefined();
    view.unmount();
  });
});
