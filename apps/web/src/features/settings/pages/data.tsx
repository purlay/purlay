/**
 * Data & retention (D-146): an owner's page for what the workspace keeps and what can leave it — how
 * much room its files take (D-173), how long history is kept (D-139 §4) and exports (D-140), each in a
 * card of its own.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { useRuns } from '../../session/session';
import { SettingsPage } from '../page';
import { ExportCard } from './export';
import { RetentionCard } from './retention';
import { StorageCard } from './storage';

export const DataPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRuns('chat');
  return (
    <SettingsPage title={t('settings.data.title')} description={t('settings.data.description')}>
      <StorageCard />
      {/* The nightly sweep deletes messages and files, chat's alone: where chat is not run it would delete nothing. */}
      {chat && <RetentionCard />}
      <ExportCard />
    </SettingsPage>
  );
};
