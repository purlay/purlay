/**
 * The routes of the sign-in library that have Purlay's own limits: wrong passwords by address and network
 * (`password-attempts.ts`), wrong codes by the person (D-236), passkeys by network (`passkey-sign-in.ts`). The library's rule
 * for them, three requests in ten seconds from a network with successes counted, would hold up an office that signs in
 * together, so it is off for each.
 */
import { PASSKEY_OPTIONS_ROUTE, PASSKEY_SIGN_IN_ROUTE } from '@purlay/types';
import { BEGIN_SECOND_STEP } from './authentication-evidence-native';
import {
  CHANGE_PASSWORD,
  DISABLE_TWO_FACTOR,
  NEW_BACKUP_CODES,
  SIGN_IN_WITH_PASSWORD,
} from './password-weighing';
import { VERIFY_BACKUP_CODE, VERIFY_CODE } from './second-step';

export const LIMITED_BY_PURLAY: Readonly<Record<string, false>> = {
  [SIGN_IN_WITH_PASSWORD]: false,
  [CHANGE_PASSWORD]: false,
  [BEGIN_SECOND_STEP]: false,
  [DISABLE_TWO_FACTOR]: false,
  [NEW_BACKUP_CODES]: false,
  [VERIFY_CODE]: false,
  [VERIFY_BACKUP_CODE]: false,
  [PASSKEY_OPTIONS_ROUTE]: false,
  [PASSKEY_SIGN_IN_ROUTE]: false,
};
