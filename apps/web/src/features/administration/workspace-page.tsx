/**
 * One workspace's page in the console (D-567): who has it, what it takes up and may use, and nothing of what is
 * inside. The quota and the modules are changed here.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ServerWorkspace } from '@purlay/types';
import { Icon } from '../../components/icon';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { useModuleName } from './module-name';
import { cn } from '../../ui/cn';
import { SettingsCard, SettingsRow, cardNoteClasses } from '../settings/page';
import { AccountRow } from '../settings/pages/account-row';
import { useAdministrationClient } from './context';
import { Facts, QueryState } from './parts';
import { ModulesForm, QuotaForm } from './workspace-forms';
import { WorkspaceStatus } from './workspace-status';

export const WorkspacePage = ({ id }: { readonly id: string }): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const query = useQuery({
    queryKey: keys.serverWorkspace(id),
    queryFn: async ({ signal }) => await client.workspace(id, signal),
    retry: false,
  });
  return (
    <div className="flex w-full flex-col gap-8 max-narrow:gap-6">
      <Link
        to="serverSection"
        params={{ section: 'workspaces' }}
        className="inline-flex min-h-control items-center gap-1 self-start rounded-md text-label text-ink-muted hover:text-ink max-narrow:min-h-touch"
      >
        <Icon name="back" size="sm" />
        {t('admin.workspaces')}
      </Link>
      <QueryState query={query}>{(workspace) => <Details workspace={workspace} />}</QueryState>
    </div>
  );
};

const Details = ({ workspace }: { readonly workspace: ServerWorkspace }): React.JSX.Element => {
  const { t, format } = useI18n();
  const moduleName = useModuleName();
  const [changing, setChanging] = useState<'quota' | 'modules' | null>(null);
  const close = (): void => {
    setChanging(null);
  };
  const live = workspace.deletedAt === null;
  const unnamed = workspace.ownerCount - workspace.owners.length;
  return (
    <>
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 text-page-title max-phone:text-page-title-narrow text-ink wrap-anywhere">
            {workspace.name}
          </h1>
          <WorkspaceStatus workspace={workspace} active />
        </div>
        <p className="text-body text-ink-muted wrap-anywhere">
          {t('admin.workspace.unseen', { slug: workspace.slug })}
        </p>
      </header>
      <div className="flex flex-col gap-6">
        <SettingsCard title={t('admin.workspace.general')}>
          <Facts
            items={[
              [t('admin.members'), workspace.memberCount],
              [t('admin.workspace.madeOn'), format.date(workspace.createdAt)],
              [
                t('admin.retention'),
                workspace.retentionDays === null
                  ? t('admin.forever')
                  : t('admin.days', { count: workspace.retentionDays }),
              ],
            ]}
          />
        </SettingsCard>
        <SettingsCard title={t('admin.ownerCount')}>
          {workspace.owners.length === 0 ? (
            <p className={cardNoteClasses}>{t('admin.none')}</p>
          ) : (
            <ul>
              {workspace.owners.map((owner) => (
                <AccountRow
                  key={owner.id}
                  glyph="person"
                  title={owner.displayName}
                  small={t(
                    owner.canSignIn
                      ? 'admin.workspace.signsIn'
                      : owner.suspended
                        ? 'admin.workspace.accountSuspended'
                        : 'admin.workspace.signsInNot',
                  )}
                />
              ))}
            </ul>
          )}
          {live && (
            <p className={cn(cardNoteClasses, 'border-t-hairline border-border-subtle')}>
              {unnamed > 0 && <>{t('admin.workspace.moreOwners', { count: unnamed })} </>}
              {t(workspace.hasUsableOwner ? 'admin.workspace.theirOwn' : 'admin.ownerless.body')}
            </p>
          )}
        </SettingsCard>
        <SettingsCard title={t('admin.workspace.storage')}>
          <SettingsRow
            label={t('admin.workspace.storageUsed')}
            description={t('admin.workspace.storageOf', {
              used: format.bytes(Number(workspace.usedBytes)),
              quota: format.bytes(Number(workspace.quotaBytes)),
            })}
          >
            {live && (
              <Button
                onClick={() => {
                  setChanging('quota');
                }}
              >
                {t('admin.workspace.quotaChange')}
              </Button>
            )}
          </SettingsRow>
          {workspace.modules.length > 0 && (
            <SettingsRow
              label={t('admin.modules')}
              description={workspace.modules
                .map((entry) =>
                  t(
                    entry.effective
                      ? entry.state === 'inherit'
                        ? 'admin.workspace.moduleOnByDefault'
                        : 'admin.workspace.moduleOn'
                      : entry.state === 'inherit'
                        ? 'admin.workspace.moduleOffByDefault'
                        : 'admin.workspace.moduleOff',
                    { module: moduleName(entry.module) },
                  ),
                )
                .join(', ')}
            >
              {live && (
                <Button
                  onClick={() => {
                    setChanging('modules');
                  }}
                >
                  {t('admin.workspace.modulesChange')}
                </Button>
              )}
            </SettingsRow>
          )}
        </SettingsCard>
      </div>
      {changing === 'quota' && <QuotaForm workspace={workspace} onClose={close} />}
      {changing === 'modules' && <ModulesForm workspace={workspace} onClose={close} />}
    </>
  );
};
