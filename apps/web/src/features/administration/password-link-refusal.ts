/** Why the server made no link to choose a password, in the console's words (D-503). */
import type { PasswordLinkLimitDetails, PasswordLinkRefusedDetails } from '@purlay/types';
import type { CountKey, PlainKey } from '../../i18n/types';
import { isSetupFailure } from '../setup/client';

const REFUSALS = {
  'passwords-off': 'admin.passwordLink.refused.passwordsOff',
  administrator: 'admin.passwordLink.refused.administrator',
  suspended: 'admin.passwordLink.refused.suspended',
  'not-approved': 'admin.passwordLink.refused.notApproved',
  'other-sign-in': 'admin.passwordLink.refused.otherSignIn',
  'needs-mail': 'admin.passwordLink.refused.needsMail',
  'domain-not-allowed': 'admin.passwordLink.refused.domain',
} as const satisfies Record<PasswordLinkRefusedDetails['reason'], PlainKey>;

const LIMITS = {
  'links-by-maker': 'admin.passwordLink.tooMany.byYou',
  'links-for-address': 'admin.passwordLink.tooMany.forAddress',
} as const satisfies Record<PasswordLinkLimitDetails['reason'], CountKey>;

const isIn = <K extends string>(
  words: Readonly<Record<K, unknown>>,
  reason: string | null,
): reason is K => reason !== null && Object.hasOwn(words, reason);

/** What is wrong with the address, said beside it: it is somebody's already, or not one this server lets in. */
export const addressRefusal = (failure: unknown): PlainKey | null => {
  if (!isSetupFailure(failure)) return null;
  if (failure.code === 'EMAIL_TAKEN') return 'admin.addPerson.taken';
  if (failure.code === 'VALIDATION_FAILED' && failure.fields['email'] !== undefined)
    return 'admin.addPerson.notAnAddress';
  return failure.reason === 'domain-not-allowed' ? REFUSALS['domain-not-allowed'] : null;
};

/** The hour's limit on links that was reached; null for any other, such as the console's own on requests. */
export const linkLimit = (failure: unknown): (typeof LIMITS)[keyof typeof LIMITS] | null =>
  isSetupFailure(failure) && failure.code === 'RATE_LIMITED' && isIn(LIMITS, failure.reason)
    ? LIMITS[failure.reason]
    : null;

/** What the server said of the person or of itself; null for what every change here may meet (`ChangeFailure`). */
export const linkRefusal = (failure: unknown): PlainKey | null => {
  if (!isSetupFailure(failure)) return null;
  if (failure.code === 'USER_NOT_FOUND') return 'admin.passwordLink.refused.gone';
  return failure.code === 'PASSWORD_LINK_REFUSED' && isIn(REFUSALS, failure.reason)
    ? REFUSALS[failure.reason]
    : null;
};
