/**
 * Every route a link with a token opens: the token has left the address before the page's own code is asked for, and the
 * page is given what the address held. Each page's own code is stood in for by one that says when it was asked for; what
 * the real pages do with a link is their own tests'.
 */
import { afterEach, expect, mock, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { renderApp } from '../testing/render';
import type { ArrivedLink } from '../features/sign-in/link-door';
import { Outlet } from './outlet';

installDom();

const TOKEN = 'e'.repeat(64);
let askedAt: string[] = [];

const standIn = async (module: string, screen: string): Promise<void> => {
  await mock.module(module, () => {
    askedAt.push(window.location.href);
    return {
      [screen]: ({ link }: { readonly link: ArrivedLink }): React.JSX.Element => (
        <p>{`opened with ${link.search}${link.hash}`}</p>
      ),
    };
  });
};

afterEach(() => {
  askedAt = [];
  window.history.replaceState(null, '', '/');
});

test.each([
  ['/sign-in/email', '../features/sign-in/email-sign-in-screen', 'EmailSignInScreen'],
  ['/sign-in/reset', '../features/sign-in/password-reset-screen', 'PasswordResetScreen'],
  ['/sign-in/password', '../features/sign-in/password-link-screen', 'PasswordLinkScreen'],
  ['/sign-in/first-password', '../features/sign-in/first-password-screen', 'FirstPasswordScreen'],
  ['/sign-in/address', '../features/sign-in/new-address-screen', 'NewAddressScreen'],
  ['/setup/verify', '../features/setup/screens-chunk', 'VerifyScreen'],
  ['/mail/stop', '../features/missed-mail/stop-screen', 'MailStopScreen'],
])('%s', async (path, module, screen) => {
  await standIn(module, screen);
  window.history.replaceState(null, '', `${path}?from=letter#${TOKEN}`);
  const view = await renderApp(<Outlet />, { path });
  expect(await view.findByText(`opened with ?from=letter#${TOKEN}`)).toBeDefined();
  expect(askedAt).toEqual([new URL(path, window.location.href).href]);
});
