import type { ChatDb, ChatTx } from '../schema';
import { sql } from '@purlay/db';
import { Value } from '@sinclair/typebox/value';
import { messageId, Uuid, type Message } from '@purlay/types';
import { requireChannelById, type ChannelContext } from '../channels/guard';
import { DAY_MS, type Clock } from '../../../platform/clock';
import { AppError, isAway } from '../../../platform/errors';
import { inboxPublications, publishAfterCommit, type EventBus } from '../../../platform/events';
import type { Logger } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { publishArrival, sendMessage, type Sent } from '../messages/messages';
import {
  alreadySent,
  releaseReservations,
  scheduledNotFound,
  type ScheduledRow,
} from './scheduled';
import type { PushSender } from '../../../modules/push/sender';
import type { ModulePorts } from '../../../platform/ports/module-ports';
import type { PushCapture } from '../../../modules/push/notices';
import { throughGate } from '../../../modules/auth/person-locks';
import { atomicallyAs } from '../../../modules/auth/sessions';
import { withinDeferredSource, type WorkspaceAccessLifetime } from '../../../platform/tenancy';
import {
  inWorkspaceThat,
  openSince,
  openWorkspace,
  retainableWorkspace,
} from '../../../platform/workspace-standing';

interface Dependencies {
  readonly database: ChatDb;
  readonly clock: Clock;
  readonly bus: EventBus;
  readonly log: Logger;
  readonly push?: PushSender | undefined;
  readonly sessionLifetime?: () => WorkspaceAccessLifetime;
  /** The ports chat `uses`: a scheduled message's references are asked at delivery, as its author may see then (D-391). */
  readonly ports?: ModulePorts;
  /** Whether to begin no further one (`WorkerContext`). */
  readonly stopping?: () => boolean;
  /** Aborted when the pass is cut off: what fails then is no fault of the message's. */
  readonly signal?: AbortSignal | undefined;
  /** Counts one that failed in a pass that went on. */
  readonly countFailure?: () => void;
}

/** Rolls the send back before recording a domain refusal in a new transaction. */
class RefusedDelivery extends Error {
  readonly id: string;
  readonly revision: number;
  readonly refusal: AppError;
  constructor(id: string, revision: number, refusal: AppError) {
    super(refusal.body.code);
    this.id = id;
    this.revision = revision;
    this.refusal = refusal;
  }
}

interface Delivered {
  readonly context: ChannelContext;
  readonly sent: Sent;
}

/**
 * Sends one locked row as its author and marks it sent, in the caller's transaction. The scheduler and *Send now*
 * deliver by this one path, so both recheck the channel, the membership and the reply target the same way, and both
 * mint the message's UUIDv7 at the moment of delivery. A refusal comes out as a `RefusedDelivery`.
 */
const deliverRow = async (
  transaction: ChatTx,
  clock: Clock,
  row: ScheduledRow,
  capture?: PushCapture,
  ports?: ModulePorts,
): Promise<Delivered> => {
  try {
    const context = await requireChannelById(transaction, row.user_id, row.channel_id);
    // Let go and sent in one transaction: the send claims each file again as it links it.
    const files = await releaseReservations(transaction, row.id);
    const sent = await sendMessage(
      transaction,
      clock,
      context,
      {
        id: messageId(clock.now()),
        content: row.content,
        ...(row.parent_id === null ? {} : { parentId: row.parent_id }),
        ...(files.length === 0 ? {} : { attachmentIds: [...files] }),
      },
      undefined,
      capture,
      ports,
    );
    await transaction
      .updateTable('scheduled_messages')
      // A failed row sent now forgets why it failed: the table holds a reason on failed rows alone.
      .set({
        state: 'sent',
        sent_message_id: sent.message.id,
        failure_code: null,
        updated_at: clock.now(),
      })
      .where('id', '=', row.id)
      .execute();
    return { context, sent };
  } catch (error) {
    if (error instanceof AppError) throw new RefusedDelivery(row.id, row.revision, error);
    throw error;
  }
};

/** Tells the room, each person told and their devices, once the delivery has committed (D-35). */
const announce = async (
  dependencies: Dependencies,
  { context, sent }: Delivered,
): Promise<void> => {
  const { bus, clock, log, push } = dependencies;
  await publishArrival(dependencies, context.channelId, sent.message, sent.thread, sent.recipients);
  await publishAfterCommit(log, [inboxPublications(bus, clock, context.workspaceId, sent.told)]);
  push?.told(sent.message.id, sent.told);
};

/**
 * Records why a row could not be sent, in a new transaction. The person may have edited or cancelled after the failed
 * one released its lock, so only the revision that was tried is marked, and never a row that went meanwhile. Nothing is written
 * on one in a suspended workspace: it waits as it is (D-569).
 */
const markFailed = async (dependencies: Dependencies, refused: RefusedDelivery): Promise<void> => {
  await dependencies.database
    .updateTable('scheduled_messages')
    .set({
      state: 'failed',
      failure_code: refused.refusal.body.code,
      updated_at: dependencies.clock.now(),
    })
    .where('id', '=', refused.id)
    .where('revision', '=', refused.revision)
    .where('state', '<>', 'sent')
    .where(inWorkspaceThat(sql.ref('scheduled_messages.workspace_id'), openWorkspace('workspaces')))
    .execute();
};

/** How many due messages a pass reads at a time: what falls due meanwhile waits for these at most, and few are read in vain. */
const DUE_BATCH = 100;

type DueMessage = Pick<
  ScheduledRow,
  'id' | 'workspace_id' | 'user_id' | 'revision' | 'source_session_id'
>;

/**
 * The next messages that are due, the workspaces taking turns: each one's first, then each one's second. By time alone a
 * workspace where thousands chose nine in the morning would keep every other one's waiting behind them. Without those the
 * pass has set aside, or a hundred of them would be all it ever reads. One in a suspended workspace is not read: it waits,
 * untouched, for the lift (D-569).
 */
const nextDue = async (
  database: ChatDb,
  clock: Clock,
  setAside: readonly string[],
): Promise<readonly DueMessage[]> =>
  await database
    .selectFrom((from) =>
      from
        .selectFrom('scheduled_messages')
        .select(['id', 'workspace_id', 'user_id', 'revision', 'source_session_id', 'send_at'])
        .select(
          sql<number>`row_number() over (partition by workspace_id order by send_at, id)`.as(
            'turn',
          ),
        )
        .where('state', '=', 'pending')
        .where('send_at', '<=', clock.now())
        .where(
          inWorkspaceThat(sql.ref('scheduled_messages.workspace_id'), openWorkspace('workspaces')),
        )
        .where(sql<boolean>`id <> all(${setAside}::uuid[])`)
        .as('due'),
    )
    .select(['id', 'workspace_id', 'user_id', 'revision', 'source_session_id'])
    .orderBy('turn')
    .orderBy('send_at')
    .orderBy('id')
    .limit(DUE_BATCH)
    .execute();

/**
 * Fails one whose time passed while its workspace was suspended, now that it is lifted: its words may be for a day long gone,
 * and what is sent cannot be taken back. Its author has *Send now* (D-569). No refusal is thrown: the reason and the time the
 * error carries are gone with the lift, and nothing of the send has to be rolled back.
 */
const failMissed = async (transaction: ChatTx, clock: Clock, id: string): Promise<'missed'> => {
  await transaction
    .updateTable('scheduled_messages')
    .set({ state: 'failed', failure_code: 'WORKSPACE_SUSPENDED', updated_at: clock.now() })
    .where('id', '=', id)
    .execute();
  return 'missed';
};

/**
 * The row as it was listed, taken behind its workspace's gate, and the workspace asked again after: a suspension may have come
 * since the listing (D-569).
 */
const claimDue = async (
  transaction: ChatTx,
  due: DueMessage,
): Promise<(ScheduledRow & { readonly missed: boolean }) | undefined> => {
  // Skipped, not waited for: a row another node, or its author's Send now, holds is theirs to send.
  const row = await throughGate(
    transaction,
    due.workspace_id,
    async (gate) =>
      await transaction
        .selectFrom('scheduled_messages')
        .selectAll()
        .where('id', '=', due.id)
        .where('revision', '=', due.revision)
        .where('state', '=', 'pending')
        .where(
          'source_session_id',
          due.source_session_id === null ? 'is' : '=',
          due.source_session_id,
        )
        .where(gate)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst(),
  );
  if (row === undefined) return undefined;
  const standing = await openSince(transaction, row.workspace_id, row.send_at);
  return standing === undefined ? undefined : { ...row, missed: standing.missed };
};

/** Sends one due message in a transaction of its own, or answers `undefined` for one that is no longer this pass's to send. */
const deliverDue = async (
  dependencies: Dependencies,
  due: DueMessage,
): Promise<Delivered | 'missed' | undefined> =>
  await atomicallyOn(dependencies.database)(async (transaction) => {
    try {
      return await withinDeferredSource(
        { ...dependencies, database: transaction },
        { userId: due.user_id, sessionId: due.source_session_id },
        async () => {
          const row = await claimDue(transaction, due);
          if (row === undefined) return undefined;
          if (row.missed) return await failMissed(transaction, dependencies.clock, row.id);
          return await deliverRow(
            transaction,
            dependencies.clock,
            row,
            dependencies.push?.capture,
            dependencies.ports,
          );
        },
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      // The author's original session that ended is refused here. A time that passed under a suspension comes first: that
      // session has often run out by the lift, and the reason on the row is the suspension's (D-569).
      if (error.body.code === 'UNAUTHENTICATED') {
        const row = await claimDue(transaction, due);
        if (row?.missed === true) return await failMissed(transaction, dependencies.clock, row.id);
      }
      throw new RefusedDelivery(due.id, due.revision, error);
    }
  });

/** The messages of a pass that failed for no reason of theirs we know, and the first one's error. */
interface SetAside {
  readonly ids: string[];
  first?: unknown;
}

/**
 * What became of one due message: sent and told, refused with the reason on its row, left to whoever holds it, or set aside for
 * this pass where it failed unexpectedly, so that it holds up none behind it. A database that is lost ends the pass instead.
 */
const settleDue = async (
  dependencies: Dependencies,
  due: DueMessage,
  setAside: SetAside,
): Promise<'sent' | 'refused' | 'left' | 'set aside'> => {
  try {
    const delivered = await deliverDue(dependencies, due);
    if (delivered === undefined) return 'left';
    if (delivered === 'missed') return 'refused';
    await announce(dependencies, delivered);
    return 'sent';
  } catch (error) {
    if (error instanceof RefusedDelivery) {
      await markFailed(dependencies, error);
      return 'refused';
    }
    dependencies.signal?.throwIfAborted();
    if (isAway(error)) throw error;
    dependencies.countFailure?.();
    if (setAside.ids.length === 0) setAside.first = error;
    setAside.ids.push(due.id);
    return 'set aside';
  }
};

/** How many of those set aside a log line names: enough to look at, and no page of ids where everything fails. */
const NAMED_IN_LOG = 10;

/** Sends what is due, a batch after another, until nothing is left but what others hold or the pass is to end. */
const sendAllDue = async (dependencies: Dependencies, setAside: SetAside): Promise<number> => {
  const { database, clock, stopping = (): boolean => false } = dependencies;
  let delivered = 0;
  let left: ReadonlySet<string> = new Set();
  while (!stopping()) {
    const batch = await nextDue(database, clock, setAside.ids);
    if (batch.every(({ id }) => left.has(id))) break;
    const leftNow = new Set<string>();
    for (const due of batch) {
      if (stopping()) break;
      const outcome = await settleDue(dependencies, due, setAside);
      if (outcome === 'sent') delivered += 1;
      if (outcome === 'left') leftNow.add(due.id);
    }
    left = leftNow;
  }
  return delivered;
};

/**
 * One pass sends all that is due, until nothing is left but what others hold or the pass is to end: many people choose the
 * same minute, nine in the morning. Each claimed row and its actual message commit together, across all API processes. One that
 * fails unexpectedly is tried again by the next pass, and said here once, however many they are and however the pass ends.
 */
export const deliverScheduled = async (dependencies: Dependencies): Promise<number> => {
  const { database, clock, log } = dependencies;
  const setAside: SetAside = { ids: [] };
  let delivered: number;
  try {
    delivered = await sendAllDue(dependencies, setAside);
  } finally {
    if (setAside.ids.length > 0)
      log.error('scheduled messages could not be sent; they are tried again', {
        messages: setAside.ids.length,
        scheduledIds: setAside.ids.slice(0, NAMED_IN_LOG),
        err: setAside.first,
      });
  }
  await database
    .deleteFrom('scheduled_messages')
    .where('state', '<>', 'pending')
    .where('updated_at', '<', new Date(clock.now().getTime() - 30 * DAY_MS))
    // Kept while its workspace is suspended, and for a week after: nobody could have sent it (D-569).
    .where(
      inWorkspaceThat(
        sql.ref('scheduled_messages.workspace_id'),
        retainableWorkspace(clock.now(), 'workspaces'),
      ),
    )
    .execute();
  return delivered;
};

/**
 * *Send now*: the caller's own pending or failed scheduled message, delivered at once by the scheduler's path and
 * marked sent in the same transaction (D-324). The row is locked and waited for, never skipped: a scheduler that holds
 * it commits first and this answers `SCHEDULED_MESSAGE_SENT`, and one that comes second skips it, so a race and a
 * double press each make one message. A refusal at delivery is written on the row as the scheduler writes it, and is
 * the answer.
 */
export const sendScheduledNow = async (
  dependencies: Dependencies,
  caller: { readonly userId: string; readonly sessionId: string },
  channelId: string,
  scheduledId: string,
): Promise<Message> => {
  const { database, clock } = dependencies;
  const { userId, sessionId } = caller;
  let delivered: Delivered;
  try {
    delivered = await atomicallyAs(database, clock, sessionId, async (transaction) => {
      // The channel first: one the caller cannot see is not found whatever the draft's id (D-21).
      const { workspaceId } = await requireChannelById(transaction, userId, channelId);
      if (!Value.Check(Uuid, scheduledId)) throw scheduledNotFound();
      const row = await throughGate(
        transaction,
        workspaceId,
        async (gate) =>
          await transaction
            .selectFrom('scheduled_messages')
            .selectAll()
            .where('id', '=', scheduledId)
            .where(gate)
            .forUpdate()
            .executeTakeFirst(),
      );
      if (row?.user_id !== userId || row.channel_id !== channelId) throw scheduledNotFound();
      if (row.state === 'sent') throw alreadySent();
      return await deliverRow(
        transaction,
        clock,
        row,
        dependencies.push?.capture,
        dependencies.ports,
      );
    });
  } catch (error) {
    if (!(error instanceof RefusedDelivery)) throw error;
    await markFailed(dependencies, error);
    throw error.refusal;
  }
  await announce(dependencies, delivered);
  return delivered.sent.message;
};
