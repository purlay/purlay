/**
 * Who hears which of several people whose presence changed (D-136). One rule, for any number of them: a member of a
 * workspace hears everybody in it; a restricted guest hears whoever is in a conversation both can read.
 *
 * **Read once per workspace, never per pair.** Hundreds of people arrive together after a restart, and a row for each
 * listener and each of them would be the square of the people. A workspace's members are read once, and the lists are
 * put together here; where a listener hears one workspace whole, the list is that workspace's own, shared by all of them.
 */
import { sql } from '@purlay/db';
import type { ChatDb } from '../schema';
import { channelAudienceQuery } from '../channels/guard';
import { openWorkspace } from '../../../platform/workspace-standing';

interface Member {
  readonly workspace_id: string;
  readonly user_id: string;
  readonly access_kind: string;
}

/** A person who can read a conversation that has a guest in it, and is a guest or one of those who changed. */
interface Reader {
  readonly channel_id: string;
  readonly user_id: string;
  readonly access_kind: string;
}

/** Listener to the people among the changed they may hear. The listener's own id can be in the list. */
export type PresenceAudiences = ReadonlyMap<string, readonly string[]>;

const membersAround = async (
  executor: ChatDb,
  changed: readonly string[],
): Promise<readonly Member[]> =>
  await executor
    .selectFrom('workspace_members')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .select([
      'workspace_members.workspace_id',
      'workspace_members.user_id',
      'workspace_members.access_kind',
    ])
    .where(openWorkspace('workspaces'))
    .where('workspace_members.workspace_id', 'in', (eb) =>
      eb
        .selectFrom('workspace_members as theirs')
        .select('theirs.workspace_id')
        .where('theirs.user_id', 'in', changed),
    )
    .execute();

const guestConversations = async (
  executor: ChatDb,
  workspaceIds: readonly string[],
  changed: readonly string[],
): Promise<readonly Reader[]> =>
  await executor
    .selectFrom('channel_members as speaker')
    .innerJoin('channels as shared_channel', 'shared_channel.id', 'speaker.channel_id')
    .innerJoin('workspace_members as standing', (join) =>
      join
        .onRef('standing.workspace_id', '=', 'shared_channel.workspace_id')
        .onRef('standing.user_id', '=', 'speaker.user_id'),
    )
    .select(['speaker.channel_id', 'speaker.user_id', 'standing.access_kind'])
    .where('shared_channel.workspace_id', 'in', workspaceIds)
    .where((eb) =>
      eb.or([eb('standing.access_kind', '=', 'guest'), eb('speaker.user_id', 'in', changed)]),
    )
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('channel_members as guest_seat')
          .innerJoin('workspace_members as guest', 'guest.user_id', 'guest_seat.user_id')
          .select('guest_seat.channel_id')
          .whereRef('guest_seat.channel_id', '=', 'shared_channel.id')
          .whereRef('guest.workspace_id', '=', 'shared_channel.workspace_id')
          .where('guest.access_kind', '=', 'guest'),
      ),
    )
    .where((eb) =>
      eb.exists(
        channelAudienceQuery(executor, sql.ref<string>('shared_channel.id')).where(
          'users.id',
          '=',
          sql.ref<string>('speaker.user_id'),
        ),
      ),
    )
    .execute();

const grouped = <Row>(rows: readonly Row[], key: (row: Row) => string): Map<string, Row[]> => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group === undefined) groups.set(key(row), [row]);
    else group.push(row);
  }
  return groups;
};

/** Each guest to the changed people they share a readable conversation with. */
const heardByGuests = (
  readers: readonly Reader[],
  changed: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> => {
  const heard = new Map<string, Set<string>>();
  for (const room of grouped(readers, (reader) => reader.channel_id).values()) {
    const speakers = room.filter((reader) => changed.has(reader.user_id));
    for (const guest of room.filter((reader) => reader.access_kind === 'guest')) {
      const theirs = heard.get(guest.user_id) ?? new Set<string>();
      for (const speaker of speakers) theirs.add(speaker.user_id);
      heard.set(guest.user_id, theirs);
    }
  }
  return new Map([...heard].map(([guest, speakers]) => [guest, [...speakers]]));
};

export const presenceAudiences = async (
  executor: ChatDb,
  changedIds: readonly string[],
): Promise<PresenceAudiences> => {
  const members = await membersAround(executor, changedIds);
  const changed = new Set(changedIds);
  const guestWorkspaces = [
    ...new Set(members.filter((m) => m.access_kind === 'guest').map((m) => m.workspace_id)),
  ];
  const guests =
    guestWorkspaces.length === 0
      ? new Map<string, readonly string[]>()
      : heardByGuests(await guestConversations(executor, guestWorkspaces, changedIds), changed);
  const lists = new Map<string, Set<readonly string[]>>();
  const hears = (listener: string, list: readonly string[]): void => {
    if (list.length === 0) return;
    const theirs = lists.get(listener);
    if (theirs === undefined) lists.set(listener, new Set([list]));
    else theirs.add(list);
  };
  for (const workspace of grouped(members, (member) => member.workspace_id).values()) {
    const whole = workspace.filter((m) => changed.has(m.user_id)).map((m) => m.user_id);
    for (const member of workspace) {
      if (member.access_kind === 'member') hears(member.user_id, whole);
    }
  }
  // A guest's conversations are each in one workspace, so what they hear by them is one list over all of them.
  for (const [guest, speakers] of guests) hears(guest, speakers);
  return new Map(
    [...lists].map(([listener, theirs]) => {
      const [first, ...rest] = theirs;
      if (first !== undefined && rest.length === 0) return [listener, first];
      return [listener, [...new Set([...theirs].flat())]];
    }),
  );
};
