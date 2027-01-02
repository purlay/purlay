import { sql, type MessageReminders, type RawBuilder, type Selectable } from '@purlay/db';
import type { ChatDb, ChatTx } from '../schema';
import { requireMessageById } from '../channels/guard';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import {
  inboxPublications,
  publication,
  publishAfterCommit,
  publishRemindersUpdated,
  type EventBus,
} from '../../../platform/events';
import type { Logger } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { enqueuePush } from '../../../modules/push/notices';
import type { PushSender } from '../../../modules/push/sender';
import {
  sourceEndedByTimeAlone,
  withinDeferredSource,
  type WorkspaceAccessLifetime,
} from '../../../platform/tenancy';
import {
  inWorkspaceThat,
  liftedAfter,
  openSince,
  openWorkspace,
  retainableWorkspace,
} from '../../../platform/workspace-standing';
import { throughGate } from '../../../modules/auth/person-locks';

type Reminder = Selectable<MessageReminders>;

/** How many due reminders a pass lists at a time: each listing passes over all that wait in a suspended workspace. */
const DUE_BATCH = 100;

const REMINDER_WORKSPACE = sql.ref('message_reminders.workspace_id');

/** An ended guest's, in the week after a lift: the owner may still extend, and nothing of theirs goes meanwhile (D-569). */
const notOfAnEndedGuestStillKept = (now: Date): RawBuilder<boolean> => sql<boolean>`(
  ${inWorkspaceThat(REMINDER_WORKSPACE, retainableWorkspace(now, 'workspaces'))}
  or not exists (
    select 1 from workspace_members
    where workspace_members.workspace_id = message_reminders.workspace_id
      and workspace_members.user_id = message_reminders.user_id
      and workspace_members.access_kind = 'guest'
      and workspace_members.guest_expires_at <= statement_timestamp()
  )
)`;

/**
 * One that fell due under a suspension and whose session is no longer there to say how it ended: it is not told, and not
 * deleted either. Its person still has it in their list, and setting it again binds the session they are in.
 */
const notLeftUntold = (): RawBuilder<boolean> => sql<boolean>`(
  message_reminders.source_session_id is null
  or exists (
    select 1 from sessions
    where sessions.id = message_reminders.source_session_id and sessions.revoked_at is null
  )
  or not ${inWorkspaceThat(
    REMINDER_WORKSPACE,
    liftedAfter(sql.ref('message_reminders.remind_at'), 'workspaces'),
  )}
)`;

/** The next that are due and are this pass's to tell. */
const nextDue = async (
  database: ChatDb,
  now: Date,
  skipped: readonly string[],
): Promise<readonly Reminder[]> =>
  await database
    .selectFrom('message_reminders')
    .selectAll()
    .where('remind_at', '<=', now)
    // One of a suspended workspace waits: told then, it would be deleted with nobody to read it (D-569).
    .where(inWorkspaceThat(REMINDER_WORKSPACE, openWorkspace('workspaces')))
    .where(notOfAnEndedGuestStillKept(now))
    .where(notLeftUntold())
    .where(sql<boolean>`id <> all(${skipped}::uuid[])`)
    .orderBy('remind_at')
    .orderBy('id')
    .limit(DUE_BATCH)
    .execute();

/**
 * The reminder as it was listed, taken for telling: behind its workspace's gate, and the workspace asked again after, since a
 * suspension may have come meanwhile (D-569).
 */
const claimReminder = async (
  transaction: ChatTx,
  now: Date,
  listed: Reminder,
): Promise<(Reminder & { readonly missed: boolean }) | undefined> => {
  const row = await throughGate(
    transaction,
    listed.workspace_id,
    async (gate) =>
      await transaction
        .selectFrom('message_reminders')
        .selectAll()
        .where('id', '=', listed.id)
        .where('remind_at', '=', listed.remind_at)
        .where(
          'source_session_id',
          listed.source_session_id === null ? 'is' : '=',
          listed.source_session_id,
        )
        .where(notOfAnEndedGuestStillKept(now))
        .where(gate)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst(),
  );
  if (row === undefined) return undefined;
  const standing = await openSince(transaction, row.workspace_id, row.remind_at);
  return standing === undefined ? undefined : { ...row, missed: standing.missed };
};

interface Telling {
  readonly transaction: ChatTx;
  readonly clock: Clock;
  readonly push: PushSender | undefined;
}

/** Whether its person can still open the message, as the request now bound to them would. */
const canOpen = async (transaction: ChatTx, row: Reminder): Promise<boolean> => {
  try {
    await requireMessageById(transaction, row.user_id, row.message_id);
    return true;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return false;
  }
};

/** Takes the reminder off, and puts its notice in the inbox where the message is theirs to see. Says whether it did. */
const consume = async (
  { transaction: tx, clock, push }: Telling,
  row: Reminder,
  openable: boolean,
): Promise<boolean> => {
  await tx.deleteFrom('message_reminders').where('id', '=', row.id).execute();
  if (!openable) return false;
  const hidden = await tx
    .selectFrom('hidden_messages')
    .select('user_id')
    .where('user_id', '=', row.user_id)
    .where('message_id', '=', row.message_id)
    .executeTakeFirst();
  if (hidden !== undefined) return false;
  const member = await tx
    .selectFrom('workspace_members')
    .select('deep_work_until')
    .where('user_id', '=', row.user_id)
    .where('workspace_id', '=', row.workspace_id)
    .executeTakeFirst();
  // A newly armed reminder gets a new inbox id, including after an earlier one was read.
  await tx
    .deleteFrom('notifications')
    .where('user_id', '=', row.user_id)
    .where('message_id', '=', row.message_id)
    .where('type', '=', 'reminder')
    .execute();
  const createdAt = clock.now();
  const notice = await tx
    .insertInto('notifications')
    .values({
      user_id: row.user_id,
      workspace_id: row.workspace_id,
      channel_id: row.channel_id,
      message_id: row.message_id,
      type: 'reminder',
      created_at: createdAt,
      suppressed_by_deep_work:
        member?.deep_work_until != null && member.deep_work_until > clock.now(),
    })
    .returning(['id', 'suppressed_by_deep_work'])
    .executeTakeFirstOrThrow();
  if (!notice.suppressed_by_deep_work)
    await (push?.capture ?? enqueuePush)(tx, createdAt, [
      {
        source: 'message',
        sourceId: notice.id,
        recordId: row.message_id,
        workspaceId: row.workspace_id,
        userId: row.user_id,
        module: 'chat',
        kind: 'reminder',
        createdAt,
      },
    ]);
  return true;
};

interface Settled {
  readonly row: Reminder;
  readonly visible: boolean;
}

/** One listed reminder in its transaction: told, cancelled, or left where it is (`skipped`). */
const settle = async (
  telling: Telling,
  sessionLifetime: (() => WorkspaceAccessLifetime) | undefined,
  candidate: Reminder,
): Promise<Settled | { readonly skipped: string }> => {
  const { transaction, clock } = telling;
  const skipped = { skipped: candidate.id };
  const dependencies = {
    database: transaction,
    clock,
    ...(sessionLifetime === undefined ? {} : { sessionLifetime }),
  };
  const source = { userId: candidate.user_id, sessionId: candidate.source_session_id };
  try {
    return await withinDeferredSource(dependencies, source, async () => {
      const row = await claimReminder(transaction, clock.now(), candidate);
      if (row === undefined) return skipped;
      return { row, visible: await consume(telling, row, await canOpen(transaction, row)) };
    });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    const row = await claimReminder(transaction, clock.now(), candidate);
    if (row === undefined) return skipped;
    // A session that ran out while nobody could be told is no reason to lose it (D-569).
    if (row.missed && error.body.code === 'UNAUTHENTICATED') {
      if (!(await sourceEndedByTimeAlone(transaction, source))) return skipped;
      return await withinDeferredSource(
        dependencies,
        { userId: candidate.user_id, sessionId: null },
        async () => {
          // Without a session a governed workspace shows nothing: what cannot be seen so is kept, not cancelled.
          if (!(await canOpen(transaction, row))) return skipped;
          return { row, visible: await consume(telling, row, true) };
        },
      );
    }
    await transaction.deleteFrom('message_reminders').where('id', '=', row.id).execute();
    return { row, visible: false };
  }
};

/**
 * A reminder is personal attention to an existing message, not a second unread message. One pass delivers all that is due, each in a
 * transaction of its own, until none is left or the pass is to end: many people choose the same minute, nine in the morning.
 */
export const deliverReminders = async ({
  database,
  clock,
  bus,
  log,
  push,
  sessionLifetime,
  stopping = (): boolean => false,
}: {
  readonly database: ChatDb;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
  readonly push?: PushSender;
  readonly sessionLifetime?: () => WorkspaceAccessLifetime;
  /** Whether to begin no further one (`WorkerContext`). */
  readonly stopping?: () => boolean;
}): Promise<number> => {
  let delivered = 0;
  const skipped = new Set<string>();
  let listed: Reminder[] = [];
  while (!stopping()) {
    if (listed.length === 0) listed = [...(await nextDue(database, clock.now(), [...skipped]))];
    const candidate = listed.shift();
    if (candidate === undefined) break;
    const result = await atomicallyOn(database)(
      async (transaction) => await settle({ transaction, clock, push }, sessionLifetime, candidate),
    );
    if ('skipped' in result) {
      skipped.add(result.skipped);
      continue;
    }
    const { row, visible } = result;
    await publishAfterCommit(log, [
      [
        publication('REMINDERS_UPDATED', async () => {
          await publishRemindersUpdated(bus, clock, row.user_id, row.workspace_id);
        }),
      ],
      visible ? inboxPublications(bus, clock, row.workspace_id, [row.user_id]) : [],
    ]);
    if (visible) {
      delivered += 1;
      push?.told(row.message_id, [row.user_id]);
    }
  }
  return delivered;
};
