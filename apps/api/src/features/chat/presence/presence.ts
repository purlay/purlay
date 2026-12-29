/**
 * Who is told of a person's presence, and what a workspace's presence is (#480, D-136).
 *
 * **Told to the people who share a workspace with them**, each on their own `user:` topic, as a
 * workspace change is (D-124), the changes of a short window together in one frame: membership is read as they are told, so somebody who shares no
 * workspace — or was removed a moment ago — hears nothing. What they hear is that the person has
 * Purlay open, never which workspace: a socket is no workspace's (D-136 §1). **And to the person
 * themselves**, on their own topic: it is their own state, so nothing new is told to anybody, and
 * every page of theirs draws their own avatar from what the server says of them — away by choice
 * from another device, or idle, which only the server knows (D-257).
 * Restricted guests hear only current colleagues in their explicitly shared conversations; snapshots
 * use the same directory boundary, including when expiry cleanup has not run.
 *
 * **A workspace's presence** is its members online now, for a member of it; anybody else is told the
 * workspace does not exist, as for every workspace route (D-34).
 *
 * **Away is idleness or the person's choice** (D-257): the node says whether they are idle, and their own
 * `users.away_chosen` is read here as the change is told, and as the snapshot is read, so the first change
 * heard after an arrival is already away for somebody who chose it — nobody sees active-then-away. Offline
 * wins: an offline change is never away, and nobody offline is in a snapshot.
 */
import type { ChatDb } from '../schema';
import { sql } from '@purlay/db';
import { PRESENCE_CHANGES_MAX, type PresenceChange, type PresenceSnapshot } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import {
  publication,
  PUBLISH_CHUNK,
  type Publish,
  publishAfterCommit,
  userTopic,
  type EventBus,
} from '../../../platform/events';
import type { Logger } from '../../../platform/logging';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { chatGuestChannels } from '../channels/guest-grants';
import { presenceAudiences } from './audiences';

/** What a workspace's presence is read from: this node's record (`realtime/online.ts`). */
export interface OnlineReader {
  readonly onlineAmong: (userIds: readonly string[]) => Promise<readonly PresenceChange[]>;
  readonly version: () => number | Promise<number>;
}

/** Which of these people chose to appear away; nobody for an account erased meanwhile. */
const awayChosen = async (
  executor: ChatDb,
  userIds: readonly string[],
): Promise<ReadonlySet<string>> => {
  if (userIds.length === 0) return new Set();
  const rows = await executor
    .selectFrom('users')
    .select('id')
    .where('id', 'in', userIds)
    .where('away_chosen', '=', true)
    .execute();
  return new Set(rows.map((row) => row.id));
};

const inFrames = <Item>(items: readonly Item[]): readonly Item[][] =>
  Array.from({ length: Math.ceil(items.length / PRESENCE_CHANGES_MAX) }, (_, at) =>
    items.slice(at * PRESENCE_CHANGES_MAX, (at + 1) * PRESENCE_CHANGES_MAX),
  );

export const announcePresence = async (
  {
    database,
    bus,
    clock,
    log,
  }: {
    readonly database: ChatDb;
    readonly bus: EventBus;
    readonly clock: Clock;
    readonly log: Logger;
  },
  changes: readonly PresenceChange[],
): Promise<void> => {
  const audiences = await presenceAudiences(
    database,
    changes.map((change) => change.userId),
  );
  const chose = await awayChosen(
    database,
    changes.filter((change) => change.online).map((change) => change.userId),
  );
  const states = new Map(
    changes.map((change): [string, PresenceChange] => [
      change.userId,
      { ...change, away: change.online && (change.away || chose.has(change.userId)) },
    ]),
  );
  const statesOf = (userIds: readonly string[]): PresenceChange[] =>
    userIds.flatMap((userId) => states.get(userId) ?? []);
  // Where many listeners hear the same list, its states are put together once.
  const whole = new Map<readonly string[], readonly PresenceChange[]>();
  const heardBy = (listenerId: string): readonly PresenceChange[] => {
    const heard = audiences.get(listenerId) ?? [];
    const own = states.get(listenerId);
    if (own === undefined) {
      const told = whole.get(heard) ?? statesOf(heard);
      whole.set(heard, told);
      return told;
    }
    // The person's own state, on their own topic: every page of theirs draws their own avatar from it, and while
    // they are online hears whether the away is their choice, so every device's menu knows it (D-257).
    return [
      ...statesOf(heard.filter((userId) => userId !== listenerId)),
      own.online ? { ...own, chosen: chose.has(listenerId) } : own,
    ];
  };
  const ts = clock.now().getTime();
  const listeners = [...new Set([...audiences.keys(), ...states.keys()])];
  const framesFor = (listenerId: string): Publish[] =>
    inFrames(heardBy(listenerId)).map((told) =>
      publication('PRESENCE', () =>
        bus.publish(userTopic(listenerId), { event: 'PRESENCE', data: { changes: told }, ts }),
      ),
    );
  // A few listeners at a time, with a turn of the event loop between: in a large workspace the lists are the square
  // of its people, and put together in one go they hold everything else the node does.
  for (let at = 0; at < listeners.length; at += PUBLISH_CHUNK) {
    if (at > 0) await nextTurn();
    await publishAfterCommit(log, [listeners.slice(at, at + PUBLISH_CHUNK).flatMap(framesFor)]);
  }
};

const nextTurn = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
};

/** `GET /api/workspaces/:workspaceId/presence` — for a member, the context says so already. */
export const workspacePresence = async (
  executor: ChatDb,
  context: WorkspaceContext,
  online: OnlineReader,
): Promise<PresenceSnapshot> => {
  const members = await executor
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', context.workspaceId)
    .$if(context.guest !== undefined, (query) =>
      query.where(
        chatGuestChannels.people(executor, context, sql.ref<string>('workspace_members.user_id')),
      ),
    )
    .execute();
  // The version first: anybody who goes online after it is heard by a frame at a later one.
  const version = await online.version();
  const here = await online.onlineAmong(members.map((member) => member.user_id));
  // The choices last (D-257). A choice stored before this read is seen here; one stored after it is
  // told again at a version newer than any read above, which wins. Read before the record, a choice
  // stored between the reads would pair the old choice with the retelling's version — and a client
  // keeps the first it hears at a version, so the snapshot could stick until the next change.
  const chose = new Set(
    here.length === 0
      ? []
      : (
          await executor
            .selectFrom('users')
            .select('id')
            .where(
              'id',
              'in',
              here.map((change) => change.userId),
            )
            .where('away_chosen', '=', true)
            .execute()
        ).map((user) => user.id),
  );
  return {
    online: here.map((change) => ({ ...change, away: change.away || chose.has(change.userId) })),
    version,
  };
};
