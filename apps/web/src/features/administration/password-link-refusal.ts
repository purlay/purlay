/** Why the server made no link to choose a password, in the console's words (D-503). */
import type { PasswordLinkRefusedDetails } from '@purlay/types';
import type { PlainKey } from '../../i18n/types';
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

const isRefusal = (reason: string | null): reason is keyof typeof REFUSALS =>
  reason !== null && Object.hasOwn(REFUSALS, reason);

/** What is wrong with the address, said beside it: it is somebody's already, or not one this server lets in. */
export const addressRefusal = (failure: unknown): PlainKey | null => {
  if (!isSetupFailure(failure)) return null;
  if (failure.code === 'EMAIL_TAKEN') return 'admin.addPerson.taken';
  if (failure.code === 'VALIDATION_FAILED' && failure.fields['email'] !== undefined)
    return 'admin.addPerson.notAnAddress';
  return failure.reason === 'domain-not-allowed' ? REFUSALS['domain-not-allowed'] : null;
};

/** What the server said of the person or of itself; null for what every change here may meet (`ChangeFailure`). */
export const linkRefusal = (failure: unknown): PlainKey | null => {
  if (!isSetupFailure(failure)) return null;
  if (failure.code === 'USER_NOT_FOUND') return 'admin.passwordLink.refused.gone';
  return failure.code === 'PASSWORD_LINK_REFUSED' && isRefusal(failure.reason)
    ? REFUSALS[failure.reason]
    : null;
};
