/**
 * The page of the letter to a new address (D-565), against the fake API: which address it names and to whom, that only its
 * button spends the link, and each way the link does not serve.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const TOKEN = 'e'.repeat(64);
const NEW = 'nursen.karaagaclioglu@gokceyazilim.example';
const OLD = 'nursen@cinaratolyesi.example';

const CHANGE = { email: NEW, currentEmail: OLD, signsIn: true };

type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  api: Partial<Api> = {},
  { hash = `#${TOKEN}`, locale = 'en' }: { hash?: string; locale?: 'en' | 'tr' } = {},
): Promise<View> => {
  window.history.replaceState(null, '', `/sign-in/address${hash}`);
  const view = await renderApp(<Outlet />, {
    path: '/sign-in/address',
    locale,
    api: aSignedInApi({
      previewEmailChange: () => Promise.resolve(CHANGE),
      ...api,
    }),
  });
  await settle();
  return view;
};

const press = async (view: View, name: string): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const sessionNeeded = (): Promise<never> =>
  Promise.reject(new ApiError(403, 'EMAIL_CHANGE_SESSION_NEEDED', 'no'));

const notFound = (): Promise<never> =>
  Promise.reject(new ApiError(404, 'EMAIL_CHANGE_NOT_FOUND', 'no'));

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('the letter to a new address', () => {
  test('names both addresses to their own person, and the button alone changes it', async () => {
    const spent: string[] = [];
    const view = await open({
      confirmEmailChange: (token) => {
        spent.push(token);
        return Promise.resolve();
      },
    });
    await view.findByRole('heading', { level: 1, name: 'Is this your new address?' });
    expect(view.getByText(NEW)).toBeDefined();
    expect(view.container.textContent).toContain(`${OLD} no longer works`);
    expect(window.location.hash).toBe('');
    expect(view.container.innerHTML).not.toContain(TOKEN);
    expect(spent).toEqual([]);
    await expectNoAxeViolations(view.container);

    await press(view, 'Change my address');
    await view.findByRole('heading', { level: 1, name: 'Your address was changed' });
    expect(spent).toEqual([TOKEN]);
    expect(view.getByText(NEW)).toBeDefined();
    expectFocusOn(view.getByRole('button', { name: 'Back to Purlay' }));
    await expectNoAxeViolations(view.container);
    await press(view, 'Back to Purlay');
    expect(view.world.history.stack.some((path) => path.startsWith('/sign-in/address'))).toBe(
      false,
    );
    view.unmount();
  });

  test('an account nobody signs in to by its address is told what the address is for', async () => {
    const view = await open({
      previewEmailChange: () => Promise.resolve({ ...CHANGE, signsIn: false }),
      confirmEmailChange: () => Promise.resolve(),
    });
    await view.findByRole('heading', { level: 1, name: 'Is this your new address?' });
    expect(view.container.textContent).toContain(
      `security emails about your account go to this address in place of ${OLD}. You sign in as you do now`,
    );
    expect(view.container.textContent).not.toContain('with this address');
    await press(view, 'Change my address');
    await view.findByRole('heading', { level: 1, name: 'Your address was changed' });
    expect(view.container.textContent).toContain('you sign in as before');
    expect(view.container.textContent).not.toContain('with this address');
    view.unmount();
  });

  test('somebody else signed in: to sign in first, with no account and no address named', async () => {
    const view = await open({ previewEmailChange: sessionNeeded });
    await view.findByRole('heading', { level: 1, name: 'Sign in first' });
    expect(view.container.textContent).toContain('It has not been used.');
    expect(view.container.textContent).not.toContain('@');
    expect(view.queryByRole('button', { name: 'Change my address' })).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Back to Purlay' }));
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('nobody signed in: the same, and the button leads to the sign-in page', async () => {
    const view = await open({
      previewEmailChange: sessionNeeded,
      me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    });
    await view.findByRole('heading', { level: 1, name: 'Sign in first' });
    await press(view, 'Go to sign in');
    expect(view.world.history.stack.at(-1)).toStartWith('/sign-in');
    expect(view.world.history.stack.at(-1)).not.toContain('/address');
    view.unmount();
  });

  test('signed out while the page was open: the press changes nothing and says to sign in', async () => {
    const view = await open({ confirmEmailChange: sessionNeeded });
    await press(view, 'Change my address');
    await view.findByRole('heading', { level: 1, name: 'Sign in first' });
    view.unmount();
  });

  test('a link that opens nothing says so and leads to the account', async () => {
    const view = await open({ previewEmailChange: notFound });
    await view.findByRole('heading', { level: 1, name: 'This link is no longer valid' });
    expect(view.queryByRole('button', { name: 'Change my address' })).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Go to the account page' }));
    await expectNoAxeViolations(view.container);
    await press(view, 'Go to the account page');
    await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
    view.unmount();
  });

  test('a link that ended while the page was open', async () => {
    const view = await open({ confirmEmailChange: notFound });
    await press(view, 'Change my address');
    await view.findByRole('heading', { level: 1, name: 'This link is no longer valid' });
    view.unmount();
  });

  test.each(['', '#abc', `#${'E'.repeat(64)}`])(
    'a link copied in part asks the server for nothing: %p',
    async (hash) => {
      const view = await open(
        { previewEmailChange: () => Promise.reject(new Error('asked')) },
        { hash },
      );
      await view.findByRole('heading', { level: 1, name: 'This link is incomplete' });
      expect(view.getByRole('button', { name: 'Go to the account page' })).toBeDefined();
      view.unmount();
    },
  );

  test('could not be read: Retry reads it, and the heading takes the focus', async () => {
    let asked = 0;
    const view = await open({
      previewEmailChange: () => {
        asked += 1;
        return asked === 1
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(CHANGE);
      },
    });
    await press(view, 'Retry');
    expectFocusOn(
      await view.findByRole('heading', { level: 1, name: 'Is this your new address?' }),
    );
    view.unmount();
  });

  test('not changed for now: said over the button, which may be pressed again', async () => {
    let tried = 0;
    const view = await open({
      confirmEmailChange: () => {
        tried += 1;
        return tried === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'no'))
          : Promise.resolve();
      },
    });
    await press(view, 'Change my address');
    expect(view.getByRole('alert').textContent).toStartWith('Your address was not changed.');
    await press(view, 'Change my address');
    await view.findByRole('heading', { level: 1, name: 'Your address was changed' });
    view.unmount();
  });

  test('in Turkish, as the pictures have it', async () => {
    const view = await open({}, { locale: 'tr' });
    await view.findByRole('heading', { level: 1, name: 'Yeni adresiniz bu mu?' });
    expect(view.container.textContent).toContain(
      `Onaylayınca Purlay’e bu adresle girersiniz. ${OLD} artık işe yaramaz ve diğer oturumlarınız kapanır.`,
    );
    await expectNoAxeViolations(view.container);
    view.unmount();
  });
});
