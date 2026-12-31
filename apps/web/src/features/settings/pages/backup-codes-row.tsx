/**
 * The backup codes of a second step that is on (#2533): how many are left, never the codes, and at three or fewer the
 * suggestion to make new ones. Where new ones cannot be made here (no password, D-504), the number is said and nothing
 * is suggested.
 */
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { SettingsRow } from '../page';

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
    <SettingsRow
      label={t('settings.account.twoFactor.codesTitle')}
      {...(count === undefined
        ? {}
        : {
            tag: (
              <span
                className={cn(
                  'inline-flex h-badge items-center rounded-pill px-2 text-caption font-medium',
                  low ? 'bg-warning-subtle text-warning-text' : 'bg-surface-200 text-ink-muted',
                )}
              >
                {t('settings.account.twoFactor.codesLeft', { count })}
              </span>
            ),
          })}
      description={
        warned ? (
          <span className="flex items-start gap-2 text-warning-text">
            <span className="mt-0-5 inline-flex shrink-0">
              <Icon name="warning" size="sm" />
            </span>
            {t(
              count === 0
                ? 'settings.account.twoFactor.codesNone'
                : 'settings.account.twoFactor.codesLow',
            )}
          </span>
        ) : (
          t('settings.account.twoFactor.codesPlain')
        )
      }
    >
      {onRenew !== undefined && (
        <Button {...(warned ? { variant: 'primary' as const } : {})} onClick={onRenew}>
          {t('settings.account.twoFactor.newCodes')}
        </Button>
      )}
    </SettingsRow>
  );
};
