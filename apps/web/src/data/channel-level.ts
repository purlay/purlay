/**
 * A person's choice of notification level, sent from any screen that offers one (D-107). Painted at once, and kept
 * painted over a read of the channel list that set out before the server had it.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { Channel, NotificationLevel } from '@purlay/types';
import type { Api } from './api';
import { channelLevelChanged } from './cache';
import { keys } from './keys';
import { sidebarLedger } from './sidebar-writes';

interface Level {
  readonly level: NotificationLevel;
  /** Null for good (D-329). */
  readonly until: string | null;
}

const ledger = sidebarLedger<Level>();

/** Rejects when the server refuses, with the level it had already back. */
export const sendChannelLevel = async (
  client: QueryClient,
  api: Pick<Api, 'setNotificationLevel'>,
  channel: Channel,
  level: NotificationLevel,
  until?: string,
): Promise<void> => {
  const had = channel.notificationLevel;
  if (had === null) return;
  const list = { queryKey: keys.channels(channel.workspaceId) };
  // A read already out would land its old answer on top of the choice.
  void client.cancelQueries(list);
  const chosen: Level = { level, until: until ?? null };
  const key = `level:${channel.id}`;
  await ledger.send({
    client,
    key,
    queueKey: key,
    read: () => ({ level: had, until: channel.notificationLevelUntil ?? null }),
    paint: (value) => {
      channelLevelChanged(client, channel.id, value.level, value.until);
    },
    apply: () => chosen,
    write: async () => {
      await api.setNotificationLevel(channel.id, level, until);
    },
    accepted: () => chosen,
    // Reads again, dropping one that set out while the choice was on its way.
    refresh: () => {
      void client.invalidateQueries(list);
    },
  });
};
