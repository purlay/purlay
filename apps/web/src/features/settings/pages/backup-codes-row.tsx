/**
 * The backup codes of a second step that is on (#2533): how many are left, never the codes, and at three or fewer the
 * suggestion to make new ones. Where new ones cannot be made here (no password, D-504), the number is said and nothing
 * is suggested.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { AccountNote, AccountPill, AccountRow } from './account-row';

/** From here down the person is warned, and new codes are the card's main act. */
const BACKUP_CODES_LOW = 3;

interface BackupCodesRowProps {
  /** `null` or absent where the server tells no number: none is drawn. */
  readonly left: number | null | undefined;
  /** Absent where this account cannot make new codes. */
  readonly onRenew?: () => void;
}

export const BackupCodesRow = ({ left, onRenew }: BackupCodesRowProps): React.JSX.Element => {
  const { t } = useI18n();
  const count = left ?? undefined;
  const low = count !== undefined && count <= BACKUP_CODES_LOW;
  const warned = low && onRenew !== undefined;
  return (
    <AccountRow
      glyph="numbered-list"
      title={t('settings.account.twoFactor.codesTitle')}
      pill={
        count !== undefined && (
          <AccountPill tone={low ? 'warning' : 'quiet'}>
            {t('settings.account.twoFactor.codesLeft', { count })}
          </AccountPill>
        )
      }
      small={warned ? undefined : t('settings.account.twoFactor.codesPlain')}
      note={
        warned && (
          <AccountNote tone="warning">
            {t(
              count === 0
                ? 'settings.account.twoFactor.codesNone'
                : 'settings.account.twoFactor.codesLow',
            )}
          </AccountNote>
        )
      }
    >
      {onRenew !== undefined && (
        <Button {...(warned ? { variant: 'primary' as const } : {})} onClick={onRenew}>
          {t('settings.account.twoFactor.newCodes')}
        </Button>
      )}
    </AccountRow>
  );
};
