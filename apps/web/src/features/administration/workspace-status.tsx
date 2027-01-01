/** What a workspace is now, as its row and its page say it (D-567). */
import type { ServerWorkspace } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { AccountPill } from '../settings/pages/account-row';

/** `active` is said on the page alone: a list where every row says it would say nothing. */
export const WorkspaceStatus = ({
  workspace,
  active = false,
}: {
  readonly workspace: ServerWorkspace;
  readonly active?: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (workspace.purgedAt !== null) return <AccountPill>{t('admin.workspace.erased')}</AccountPill>;
  if (workspace.deletedAt !== null)
    return <AccountPill tone="danger">{t('admin.workspace.deleting')}</AccountPill>;
  if (!workspace.hasUsableOwner)
    return <AccountPill tone="warning">{t('admin.workspace.ownerOut')}</AccountPill>;
  return active ? <AccountPill tone="success">{t('admin.active')}</AccountPill> : null;
};
