/** Settings → Reports (D-479): what members of this workspace reported, for its owners and admins to decide on. */
import { useI18n } from '../../../i18n/i18n-provider';
import { SettingsPage } from '../../settings/page';
import { useWorkspace } from '../../shell/workspace';
import { ReportsList } from '../reports/reports-list';

export const ReportsPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <SettingsPage
      title={t('settings.reports.title')}
      description={t('settings.reports.description')}
    >
      <ReportsList scope={{ kind: 'workspace', workspaceId: workspace.id }} />
    </SettingsPage>
  );
};
