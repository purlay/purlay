/**
 * General (D-124, D-146), an owner's or an admin's: the workspace's name, its address, its time zone
 * (D-375), the words it does not allow (D-480), its archived channels (D-232), the way to another workspace, and — an owner's alone —
 * deleting it (D-242).
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { useModules, useSession } from '../../session/session';
import { CreateWorkspace } from '../../shell/create-workspace';
import { useWorkspace } from '../../shell/workspace';
import { SettingsCard, SettingsPage, SettingsRow } from '../page';
import { ArchivedChannelsCard } from './archived-channels';
import { DeleteWorkspaceCard } from './delete-workspace';
import { ForbiddenWordsCard } from './forbidden-words-card';
import { TimeZoneCard } from './time-zone-card';
import { UrgentMessagesCard } from './urgent-messages-card';
import { WorkspaceNameCard } from './workspace-name-card';

export const GeneralPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace, role, urgentMessagesEnabled } = useWorkspace();
  const { mayCreateWorkspace, memberships } = useSession();
  // The membership's own copy: an older server says nothing of the zone, and the card is not offered.
  const timeZone = memberships.find((each) => each.workspace.id === workspace.id)?.timeZone;
  const modules = useModules();
  const [creating, setCreating] = useState(false);

  // Delegation opens only the server-filtered archived inventory; workspace administration stays native.
  if (role !== 'owner' && role !== 'admin')
    return (
      <SettingsPage
        title={t('settings.archived.title')}
        description={t('settings.archived.description')}
      >
        <ArchivedChannelsCard />
      </SettingsPage>
    );

  return (
    <SettingsPage
      title={t('settings.general.title')}
      description={t('settings.general.description')}
    >
      <WorkspaceNameCard key={workspace.id} workspace={workspace} />
      {timeZone !== undefined && (
        <TimeZoneCard key={workspace.id} workspaceId={workspace.id} timeZone={timeZone} />
      )}
      {modules.includes('chat') && (
        <>
          {urgentMessagesEnabled !== undefined && (
            <UrgentMessagesCard
              key={workspace.id}
              workspaceId={workspace.id}
              enabled={urgentMessagesEnabled}
            />
          )}
          <ForbiddenWordsCard key={workspace.id} workspaceId={workspace.id} />
          <ArchivedChannelsCard />
        </>
      )}
      {/* Offered only to whom the server lets make one (D-155): never a form that would be refused. */}
      {mayCreateWorkspace && (
        <SettingsCard title={t('settings.general.another')}>
          <SettingsRow
            label={t('workspace.create.title')}
            description={t(
              modules.includes('chat')
                ? 'settings.general.anotherHint'
                : 'settings.general.anotherHint.noChat',
            )}
          >
            <Button
              glyph="add"
              onClick={() => {
                setCreating(true);
              }}
            >
              {t('workspace.create.entry')}
            </Button>
          </SettingsRow>
        </SettingsCard>
      )}
      {/* An owner's alone (D-242): an admin manages the workspace, and does not end it. */}
      {role === 'owner' && <DeleteWorkspaceCard />}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title={t('workspace.create.title')}
        description={t('workspace.create.body')}
        closeLabel={t('common.close')}
      >
        <CreateWorkspace
          framed={false}
          onCreated={() => {
            setCreating(false);
          }}
          onCancel={() => {
            setCreating(false);
          }}
        />
      </Dialog>
    </SettingsPage>
  );
};
