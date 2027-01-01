/**
 * The browser library of passkeys is asked for at the press that opens the dialog (#2517, D-566), ahead of the prompt it will
 * open: a browser wants that prompt close behind a press. A file of its own, since the library is read once.
 */
import { describe, expect, mock, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { Outlet } from '../../../app/outlet';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { aPasskeyDevice } from '../../../testing/passkey-device';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';

installDom();

let reads = 0;
await mock.module('@simplewebauthn/browser', () => {
  reads += 1;
  return {};
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

describe('the library of passkeys', () => {
  test('is not read with the page, and is read as the dialog opens', async () => {
    const device = aPasskeyDevice();
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/settings/account',
      api: aSignedInApi({
        mySignIn: () =>
          Promise.resolve({
            email: 'ada@example.test',
            emailLinks: false,
            hasPassword: false,
            github: null,
            oidc: false,
            google: false,
            twoFactor: false,
            twoFactorRequired: false,
            passkeys: [],
            canAddPasskey: true,
          }),
      }),
    });
    await settle();
    const card = within(await view.findByRole('region', { name: 'How you sign in' }));
    expect(reads).toBe(0);
    await person().click(card.getByRole('button', { name: 'Add a passkey…' }));
    await settle();
    expect(reads).toBe(1);
    view.unmount();
    device.remove();
  });
});
