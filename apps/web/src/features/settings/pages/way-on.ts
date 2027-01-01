/**
 * What a person may do about an account with one way in (`UX.md` §11, D-566): the sentence that follows the one saying so, and
 * whether adding a passkey is what would open a second.
 */
import type { MySignIn } from '@purlay/types';
import { supportsPasskeys } from '../../../data/webauthn';
import { maySetPassword } from './password-row';

/** Whether this page can make a key for this account: the server takes one and the browser makes them. */
const offersPasskey = (signIn: MySignIn): boolean =>
  signIn.canAddPasskey === true && supportsPasskeys();

const ADD = {
  provider: {
    alone: 'settings.account.onlyWayInAddPasskey',
    orPassword: 'settings.account.onlyWayInAddPasskeyOrPassword',
  },
  key: {
    alone: 'settings.account.onlyWayInAddAnother',
    orPassword: 'settings.account.onlyWayInAddAnotherOrPassword',
  },
} as const;

export type WayOn =
  'settings.account.onlyWayInSetPassword' | (typeof ADD)[keyof typeof ADD]['alone' | 'orPassword'];

/** Nothing where there is no way on: no key can be added and no password set. */
export const wayOn = (signIn: MySignIn, only: keyof typeof ADD): WayOn | undefined => {
  const password = maySetPassword(signIn);
  if (offersPasskey(signIn)) return ADD[only][password ? 'orPassword' : 'alone'];
  return password ? 'settings.account.onlyWayInSetPassword' : undefined;
};

/** Whether something is the only way in and a passkey would be another. */
export const passkeyIsTheWayOn = (signIn: MySignIn): boolean =>
  offersPasskey(signIn) &&
  ((signIn.passkeys ?? []).some(({ removable }) => !removable) ||
    // Single sign-on's is the administrator's to change, and such an account takes no passkeys.
    (signIn.linked ?? []).some(({ provider, removable }) => provider !== 'oidc' && !removable));
