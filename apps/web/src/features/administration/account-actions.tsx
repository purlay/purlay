/**
 * What an administrator may do to one account, as the buttons of its row (`users.tsx`): the state's own decision
 * (approve, deny) first. A grant the account cannot take yet is disabled, and the reason is said under the buttons and
 * tied to the button — a pointer that never hovers, a finger, never sees a tip — on a line of its own, so it does not
 * sit between two buttons as if it were one.
 */
import { useId } from 'react';
import type { ServerUser } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';

export type AccountAction =
  'grant' | 'revoke' | 'endSessions' | 'twoFactorOff' | 'suspend' | 'approve' | 'deny';

/** Why an account cannot be made an administrator yet, or null when it can. */
const grantBlocked = (
  user: ServerUser,
):
  | 'admin.grant.blocked.suspended'
  | 'admin.grant.blocked.unverified'
  | 'admin.grant.blocked.unapproved'
  | null =>
  user.suspendedAt !== null
    ? 'admin.grant.blocked.suspended'
    : !user.emailVerified
      ? 'admin.grant.blocked.unverified'
      : user.admissionState !== 'approved'
        ? 'admin.grant.blocked.unapproved'
        : null;

export const AccountActions = ({
  user,
  busy,
  self,
  onDetails,
  onAsk,
  onRestore,
  onPasswordLink,
}: {
  readonly user: ServerUser;
  readonly busy: boolean;
  readonly self: boolean;
  readonly onDetails: () => void;
  readonly onAsk: (action: AccountAction) => void;
  readonly onRestore: () => void;
  readonly onPasswordLink: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const blocked = grantBlocked(user);
  const reasonId = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {user.admissionState !== 'approved' && (
          <Button
            disabled={busy}
            onClick={() => {
              onAsk('approve');
            }}
          >
            {t('admin.approve')}
          </Button>
        )}
        <Button disabled={busy} onClick={onDetails}>
          {t('admin.details')}
        </Button>
        {/* Not for an administrator, nor an account that cannot sign in: the server makes none for them (D-503). */}
        {user.admissionState === 'approved' && !user.isServerAdmin && user.suspendedAt === null && (
          <Button disabled={busy} onClick={onPasswordLink}>
            {t('admin.passwordLink')}
          </Button>
        )}
        {user.isServerAdmin ? (
          <Button
            disabled={busy}
            onClick={() => {
              onAsk('revoke');
            }}
          >
            {t('admin.revoke')}
          </Button>
        ) : (
          <Button
            disabled={busy || blocked !== null}
            onClick={() => {
              onAsk('grant');
            }}
            {...(blocked === null ? {} : { 'aria-describedby': reasonId })}
          >
            {t('admin.grant')}
          </Button>
        )}
        <Button
          disabled={busy}
          onClick={() => {
            onAsk('endSessions');
          }}
        >
          {t('admin.endSessions')}
        </Button>
        {/* Not one's own: that asks for one's password and a code, on Sessions & account. */}
        {user.twoFactor && !self && (
          <Button
            disabled={busy}
            onClick={() => {
              onAsk('twoFactorOff');
            }}
          >
            {t('admin.twoFactorOff')}
          </Button>
        )}
        {user.admissionState === 'approved' &&
          !user.isServerAdmin &&
          !self &&
          (user.suspendedAt === null ? (
            <Button
              variant="dangerQuiet"
              disabled={busy}
              onClick={() => {
                onAsk('suspend');
              }}
            >
              {t('settings.server.accounts.suspend')}
            </Button>
          ) : (
            <Button disabled={busy} onClick={onRestore}>
              {t('settings.server.accounts.lift')}
            </Button>
          ))}
        {user.admissionState === 'pending' && (
          <Button
            variant="dangerQuiet"
            disabled={busy}
            onClick={() => {
              onAsk('deny');
            }}
          >
            {t('admin.deny')}
          </Button>
        )}
      </div>
      {blocked !== null && !user.isServerAdmin && (
        <p id={reasonId} className="text-caption text-ink-muted">
          {t(blocked)}
        </p>
      )}
    </div>
  );
};
