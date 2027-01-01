/** Said above the page a person was brought back to (D-546): that nothing was done yet, and where to do it. */
import {
  EMAIL_CHANGE_SIGN_IN_MINUTES,
  ERASURE_SIGN_IN_MINUTES,
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  IDENTITY_REMOVAL_SIGN_IN_MINUTES,
  PASSKEY_ADD_SIGN_IN_MINUTES,
  PASSKEY_REMOVAL_SIGN_IN_MINUTES,
  SERVER_CHANGE_SIGN_IN_MINUTES,
} from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Note } from '../setup/parts';
import { useArrival } from './arrival';
import type { ReturnAct } from './return-place';

/** How long the new sign-in serves each act: the server's own rule for it. */
const MINUTES: Readonly<Record<ReturnAct, number>> = {
  grant: SERVER_CHANGE_SIGN_IN_MINUTES,
  twoFactorOff: SERVER_CHANGE_SIGN_IN_MINUTES,
  passwordLink: SERVER_CHANGE_SIGN_IN_MINUTES,
  change: SERVER_CHANGE_SIGN_IN_MINUTES,
  password: FIRST_PASSWORD_SIGN_IN_MINUTES,
  erase: ERASURE_SIGN_IN_MINUTES,
  identity: IDENTITY_REMOVAL_SIGN_IN_MINUTES,
  email: EMAIL_CHANGE_SIGN_IN_MINUTES,
  // The one row does both: the shorter of the two windows is the one that holds for whichever was meant.
  passkey: Math.min(PASSKEY_ADD_SIGN_IN_MINUTES, PASSKEY_REMOVAL_SIGN_IN_MINUTES),
};

export const ReturnedNotice = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const act = useArrival();
  if (act === null) return null;
  return <Note tone="good">{t(`returned.${act}`, { count: MINUTES[act] })}</Note>;
};
