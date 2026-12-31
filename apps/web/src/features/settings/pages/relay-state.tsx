/**
 * The mail card's rows for the relay that is kept: whether there is one, whether its letters are failing to leave
 * (#3045) — since when, why and what to do — and who they are sent as.
 */
import type { ServerMailFailing, ServerSettingsAnswer } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { reasonWords } from '../../setup/errors';
import { Note } from '../../setup/parts';
import { SettingsRow } from '../page';
import { Inset } from '../server-parts';

export const RelayState = ({
  smtp,
  failing,
}: {
  readonly smtp: ServerSettingsAnswer['settings']['smtp'];
  readonly failing: ServerMailFailing | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const words = failing === null ? null : reasonWords(failing.reason, undefined);
  return (
    <>
      <SettingsRow label={t('settings.server.status')}>
        {smtp === null ? (
          <span className="text-label font-normal text-ink-muted">
            {t('settings.server.notConnected')}
          </span>
        ) : (
          <span className="flex flex-col items-end gap-1 max-narrow:items-start">
            {failing === null ? (
              <span className="text-label text-ink">{t('settings.server.connected')}</span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-pill bg-warning-subtle px-2 text-label text-warning-text">
                <Icon name="warning" size="sm" />
                {t('admin.mail.failing')}
              </span>
            )}
            <span className="font-mono text-caption text-ink-muted">
              {t('settings.server.email.relay', { host: smtp.address.host })}
            </span>
          </span>
        )}
      </SettingsRow>
      {smtp !== null && failing !== null && words !== null && (
        <Inset>
          <Note tone="warn">
            {t('admin.mail.firstFailed', { when: format.absolute(failing.since) })}{' '}
            {t('admin.mail.noneSince')} {t(words.what)} {words.fix.slice(0, 1).map((key) => t(key))}{' '}
            {t('admin.mail.repair')}
          </Note>
        </Inset>
      )}
      {smtp !== null && (
        <SettingsRow label={t('settings.server.email.sender')}>
          <span className="text-label font-normal text-ink">{smtp.from}</span>
        </SettingsRow>
      )}
    </>
  );
};
