/**
 * The address on *How you sign in* (D-562): which it is, what comes to it, and the way to another (D-565). A change that
 * waits for its link stands in the row in a box of its own, with the two things that can be done about it; until the link is
 * opened the row goes on saying the address that is true.
 *
 * Whether the address may change is the server's answer (`canChangeEmail`), and a server that does not say offers nothing.
 */
import type { MySignIn, PendingEmailChange } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { Button } from '../../../ui/button';
import { useToast } from '../../../ui/toast';
import { useSignInAgain } from '../../shell/sign-out';
import { AccountPill, AccountRow } from './account-row';
import { ChangeEmailDialog } from './change-email-dialog';

/** What the address does for this account, by what else signs in to it. */
const emailHint = (signIn: MySignIn): PlainKey => {
  if (signIn.oidc) return 'settings.account.emailOidc';
  if (signIn.emailLinks) return 'settings.account.emailLinks';
  // GitHub or Google signs in, by its own identity: the address is for letters, and need not be the one it has there.
  return signIn.github !== null || signIn.google
    ? 'settings.account.emailLetters'
    : 'settings.account.emailUnavailable';
};

interface WaitingChangeProps {
  readonly change: PendingEmailChange;
  /** The button that asks for another link, which takes the focus once the dialog is gone. */
  readonly again: React.Ref<HTMLButtonElement>;
  readonly onAgain: () => void;
  /** Given up, and the row is read again. */
  readonly onGivenUp: () => void;
}

const WaitingChange = ({
  change,
  again,
  onAgain,
  onGivenUp,
}: WaitingChangeProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const [busy, setBusy] = useState(false);

  const giveUp = async (): Promise<void> => {
    setBusy(true);
    try {
      await api.giveUpEmailChange();
    } catch (caught) {
      show({ message: `${t('settings.account.changeEmail.notGivenUp')} ${describe(caught)}` });
      setBusy(false);
      return;
    }
    onGivenUp();
    await client.invalidateQueries({ queryKey: keys.mySignIn });
    show({ message: t('settings.account.changeEmail.givenUp') });
    setBusy(false);
  };

  return (
    <div
      role="group"
      aria-label={t('settings.account.changeEmail.waitingName')}
      className="mt-3 flex flex-col gap-2 rounded-md border-hairline border-border-subtle bg-surface-050 p-4"
    >
      <span className="flex flex-wrap items-center gap-2 text-label text-ink">
        <span className="min-w-0 wrap-anywhere">{change.email}</span>
        <AccountPill>{t('settings.account.changeEmail.waiting')}</AccountPill>
      </span>
      <span className="text-pretty text-label font-normal text-ink-muted">
        {t('settings.account.changeEmail.waitingBody')}
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <Button ref={again} disabled={busy} onClick={onAgain}>
          {t('settings.account.changeEmail.again')}
        </Button>
        <Button variant="ghost" busy={busy} onClick={() => void giveUp()}>
          {t('settings.account.changeEmail.giveUp')}
        </Button>
      </span>
    </div>
  );
};

export const EmailRow = ({
  signIn,
  listFocus,
}: {
  readonly signIn: MySignIn;
  /** The list the row stands in, which takes the focus where the row has no button left. */
  readonly listFocus: () => HTMLElement | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const signInAgain = useSignInAgain();
  // Whichever button opens the dialog now: the row's own, or the one of the change that waits.
  const entry = useRef<HTMLButtonElement>(null);
  const acted = useRef(false);
  const [asking, setAsking] = useState(false);
  const { email, emailLastSignInAt, emailChange: change, canChangeEmail } = signIn;
  const waits = change !== undefined;
  const last =
    emailLastSignInAt === undefined
      ? ''
      : ` ${t('settings.account.lastByLink', { date: format.date(emailLastSignInAt) })}`;
  const focusTarget = (): HTMLElement | null => entry.current ?? listFocus();

  // The row's own button and the box's take each other's place, and the one that had the focus is gone with it. A focus that is
  // somewhere, in the dialog still open or where the person went meanwhile, is left there.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    if (document.activeElement === document.body) (entry.current ?? listFocus())?.focus();
  }, [waits, listFocus]);

  const onActed = (): void => {
    acted.current = true;
  };
  const ask = (): void => {
    acted.current = false;
    setAsking(true);
  };
  return (
    <AccountRow
      glyph="mention"
      title={t('settings.account.email')}
      value={email}
      small={`${t(emailHint(signIn))}${last}`}
      note={
        <>
          {change !== undefined && (
            <WaitingChange change={change} again={entry} onAgain={ask} onGivenUp={onActed} />
          )}
          <ChangeEmailDialog
            signIn={signIn}
            open={asking}
            onOpenChange={setAsking}
            onSent={onActed}
            onSignOut={() => {
              signInAgain('email');
            }}
            returnFocus={focusTarget}
          />
        </>
      }
    >
      {canChangeEmail === true && change === undefined ? (
        <Button ref={entry} aria-label={t('settings.account.changeEmail.entryName')} onClick={ask}>
          {t('settings.account.changeEmail.entry')}
        </Button>
      ) : undefined}
    </AccountRow>
  );
};
