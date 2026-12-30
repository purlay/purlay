/**
 * What an administrator may do to one account, at the foot of its row (`users.tsx`): what is used most as buttons (the
 * account's details; approval and, while it is asked, denial, which are one decision), the rest in one menu named for the
 * person. A grant the account cannot take yet is off, and says why under its words — a finger never sees a tip.
 * The menu's button is never disabled: it is where focus comes back to while the change it asked for is still being made.
 */
import type { ServerUser } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { IconButton } from '../../ui/icon-button';
import { Menu, MenuItem } from '../../ui/menu';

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
  const waits = user.admissionState !== 'approved';
  const ask = (action: AccountAction) => (): void => {
    onAsk(action);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={waits ? ask('approve') : onDetails}>
        {t(waits ? 'admin.approve' : 'admin.details')}
      </Button>
      {user.admissionState === 'pending' && (
        <Button variant="dangerQuiet" disabled={busy} onClick={ask('deny')}>
          {t('admin.deny')}
        </Button>
      )}
      <Menu
        trigger={<IconButton glyph="more" label={t('admin.more', { name: user.displayName })} />}
      >
        {waits && (
          <MenuItem disabled={busy} onSelect={onDetails}>
            {t('admin.details')}
          </MenuItem>
        )}
        {/* Not for an administrator, nor an account that cannot sign in: the server makes none for them (D-503). */}
        {!waits && !user.isServerAdmin && user.suspendedAt === null && (
          <MenuItem disabled={busy} onSelect={onPasswordLink}>
            {t('admin.passwordLink')}
          </MenuItem>
        )}
        {user.isServerAdmin ? (
          <MenuItem disabled={busy} onSelect={ask('revoke')}>
            {t('admin.revoke')}
          </MenuItem>
        ) : (
          <MenuItem
            disabled={busy || blocked !== null}
            reason={blocked === null ? undefined : t(blocked)}
            onSelect={ask('grant')}
          >
            {t('admin.grant')}
          </MenuItem>
        )}
        <MenuItem disabled={busy} onSelect={ask('endSessions')}>
          {t('admin.endSessions')}
        </MenuItem>
        {/* Not one's own: that asks for one's password and a code, on Sessions & account. */}
        {user.twoFactor && !self && (
          <MenuItem disabled={busy} onSelect={ask('twoFactorOff')}>
            {t('admin.twoFactorOff')}
          </MenuItem>
        )}
        {!waits &&
          !user.isServerAdmin &&
          !self &&
          (user.suspendedAt === null ? (
            <MenuItem tone="danger" disabled={busy} onSelect={ask('suspend')}>
              {t('settings.server.accounts.suspend')}
            </MenuItem>
          ) : (
            <MenuItem disabled={busy} onSelect={onRestore}>
              {t('settings.server.accounts.lift')}
            </MenuItem>
          ))}
      </Menu>
    </div>
  );
};
