/**
 * `/w/:slug` — the workspace's front door (design §6.10): where the workspace has chat, the channel the person was last in
 * or the first they belong to, or an invitation to make one; else the first product door of the registry (Projects'
 * Overview), in place of the bare address; else the core's notice.
 */
import { useEffect, useMemo } from 'react';
import { useChannels } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href, spell } from '../../router/routes';
import type { RailEntry, RailPlaceEntry } from '../../modules/registry';
import { Link, useRoute } from '../../router/router-provider';
import { buttonStyle } from '../../ui/button';
import { running } from '../../modules/registry';
import { useModules, useRuns } from '../session/session';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { lastChannel } from '../../data/last-channel';
import { Notice } from '../../ui/notice';
import { ScreenBar } from './screen-bar';
import { useWorkspace } from './workspace';

const ChatWorkspaceHome = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const channels = useChannels(workspace.id);
  const { navigate } = useRoute();
  // Read once per workspace: the address this screen replaces is where the person is going now.
  const remembered = useMemo(() => lastChannel(workspace.id), [workspace.id]);
  const target = useMemo(() => {
    const joined = channels.data?.filter((c) => c.state !== null);
    // The one they were last in, while they still belong to it; else the first they belong to.
    return joined?.find((c) => c.id === remembered) ?? joined?.[0];
  }, [channels.data, remembered]);

  useEffect(() => {
    if (target !== undefined) {
      navigate(href('channel', { slug: workspace.slug, channelId: target.id }), { replace: true });
    }
  }, [target, workspace.slug, navigate]);

  if (target === undefined && channels.isSuccess) {
    return (
      <>
        <ScreenBar />
        <Notice
          as="h1"
          glyph="channel"
          title={t('state.workspace.empty.title')}
          body={t('state.workspace.empty.body')}
        />
      </>
    );
  }
  return (
    <>
      <ScreenBar />
      <LoadingStatus label={t('common.loading')} className="flex flex-col gap-3 p-4">
        <Skeleton className="w-sidebar" />
        <Skeleton />
      </LoadingStatus>
    </>
  );
};

/** Where the server runs no module with a front door of its own: the workspace's people and settings are what is here. */
const CoreWorkspaceHome = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <>
      <ScreenBar />
      <Notice
        as="h1"
        glyph="settings"
        title={t('state.workspace.core.title')}
        body={t('state.workspace.core.body')}
        action={
          <Link
            to="settingsHome"
            params={{ slug: workspace.slug }}
            className={buttonStyle('primary')}
          >
            {t('settings.label')}
          </Link>
        }
      />
    </>
  );
};

/** The first product door of the modules the workspace has, but one that opens this very address. */
const useFirstDoor = (): RailPlaceEntry | undefined =>
  running(useModules())
    .flatMap((module): readonly RailEntry[] => module.rail)
    .find((entry): entry is RailPlaceEntry => 'door' in entry && entry.route !== 'workspace');

/** Goes through the first product's door, replacing the bare address so Back does not return to it. */
const DoorWorkspaceHome = ({ door }: { readonly door: RailPlaceEntry }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  useEffect(() => {
    navigate(spell(door.route, { slug: workspace.slug }), { replace: true });
  }, [door.route, navigate, workspace.slug]);
  return (
    <>
      <ScreenBar of="page" />
      <LoadingStatus label={t('common.loading')} className="flex flex-col gap-3 p-4">
        <Skeleton />
      </LoadingStatus>
    </>
  );
};

export const WorkspaceHome = (): React.JSX.Element => {
  const chat = useRuns('chat');
  const door = useFirstDoor();
  if (chat) return <ChatWorkspaceHome />;
  return door === undefined ? <CoreWorkspaceHome /> : <DoorWorkspaceHome door={door} />;
};
