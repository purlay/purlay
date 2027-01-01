/**
 * The password among the ways in (D-562): since when it is the account's and when it last signed in, with the one thing the
 * person may do about it. An account that has one changes it (D-179 §4). One that has none may set its first where the server
 * says so (D-481), after a letter where GitHub or Google made the account (D-540); where neither is so, there is no row.
 */
import type { MySignIn } from '@purlay/types';
import { useState } from 'react';
import type { Formatters } from '../../../i18n/format';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { Button } from '../../../ui/button';
import { AccountRow } from './account-row';
import { ChangePasswordDialog } from './change-password-dialog';
import { PasswordByLinkNote } from './password-by-link';
import { PasswordLetterDialog } from './password-letter-dialog';
import { SetPasswordDialog } from './set-password-dialog';

/** What is asked of the person, by what their account may do. */
const DIALOGS = {
  change: ChangePasswordDialog,
  set: SetPasswordDialog,
  letter: PasswordLetterDialog,
} as const;

type PasswordAct = keyof typeof DIALOGS;

const actOf = ({
  hasPassword,
  canSetPassword,
  passwordAfterLetter,
}: MySignIn): PasswordAct | null => {
  if (hasPassword) return 'change';
  if (passwordAfterLetter === true) return 'letter';
  return canSetPassword === true ? 'set' : null;
};

/** Whether the account may set its first password, at once or after a letter. */
export const maySetPassword = (signIn: MySignIn): boolean => {
  const act = actOf(signIn);
  return act === 'set' || act === 'letter';
};

const knownOf = (signIn: MySignIn, t: Translate, format: Formatters): string => {
  const { passwordSignIn, passwordByLink, passwordChosenAt, passwordLastSignInAt } = signIn;
  return [
    passwordSignIn === false ? t('settings.account.password.off') : undefined,
    // The line about the link names the day itself.
    passwordChosenAt !== undefined && passwordByLink === undefined
      ? t('settings.account.password.chosenOn', { date: format.date(passwordChosenAt) })
      : undefined,
    passwordLastSignInAt !== undefined
      ? t('settings.account.lastSignIn', { date: format.date(passwordLastSignInAt) })
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(' ');
};

export const PasswordRow = ({
  signIn,
}: {
  readonly signIn: MySignIn;
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const act = actOf(signIn);
  // What was begun goes on through its own end: a first password set makes the row one that changes it, button and all.
  const [begun, setBegun] = useState<PasswordAct>(act ?? 'change');
  const [open, setOpen] = useState(false);
  const Asked = DIALOGS[begun];
  if (act === null) return null;
  const { email, passwordByLink } = signIn;
  const small = {
    change: knownOf(signIn, t, format),
    letter: t('settings.account.password.noneLetterFirst'),
    set: t('settings.account.password.none'),
  }[act];
  return (
    <>
      <AccountRow
        glyph="private-channel"
        title={t('settings.account.password.title')}
        small={small}
        note={
          act === 'change' &&
          passwordByLink !== undefined && <PasswordByLinkNote use={passwordByLink} />
        }
      >
        <Button
          {...(act === 'change' ? { 'aria-label': t('settings.account.password.entryName') } : {})}
          onClick={() => {
            setBegun(act);
            setOpen(true);
          }}
        >
          {t(
            act === 'change'
              ? 'settings.account.password.entry'
              : 'settings.account.firstPassword.entry',
          )}
        </Button>
      </AccountRow>
      <Asked email={email} open={open} onOpenChange={setOpen} />
    </>
  );
};
