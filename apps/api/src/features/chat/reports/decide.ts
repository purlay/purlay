/**
 * Deciding on a report (D-479): dismissing it, or saying what was done about it. Removing the message is done here, under the
 * report's own authority, since whoever runs the workspace may not read the conversation it was in. Removing a member and
 * suspending an account are what they always were, by whoever may do them, and are only recorded once they are true.
 */
import type { ContentReport, ReportOutcome } from '@purlay/types';
import { recordAudit } from '../../../modules/audit/audit';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { refusesTheWorkspace } from '../../../platform/workspace-standing';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { removeReportedMessage, type Removed } from '../messages/delete';
import type { ChatTx } from '../schema';
import { readReport, reportNotFound, runsTheWorkspace, type ReportScope } from './reports';

export interface Decided {
  readonly report: ContentReport;
  /** The message removed by this decision, for the room to be told; null where none was. */
  readonly removed: Removed | null;
}

/** A report as deciding on it needs it. */
interface ReportRow {
  readonly workspace_id: string;
  readonly reported_user_id: string;
  readonly message_id: string | null;
  readonly closed_at: Date | string | null;
  readonly closed_by: string | null;
  readonly outcome: string | null;
}

const COLUMNS = [
  'workspace_id',
  'reported_user_id',
  'message_id',
  'closed_at',
  'closed_by',
  'outcome',
] as const;

/**
 * The scope the caller decides in: the server's for its administrator, else the workspace's for somebody who runs it. Anybody
 * else, the one who reported among them, has no such report.
 */
const scopeOf = async (
  transaction: ChatTx,
  userId: string,
  serverAdmin: boolean,
  workspaceId: string,
): Promise<ReportScope> => {
  if (serverAdmin) return { kind: 'server', userId };
  try {
    const { role } = await requireWorkspaceMembership(transaction, userId, workspaceId);
    if (runsTheWorkspace(role)) return { kind: 'workspace', userId, workspaceId };
  } catch (error) {
    if (!refusesTheWorkspace(error)) throw error;
  }
  throw reportNotFound();
};

/** Refuses an outcome that is not so: a member still there, an account not suspended, a report of no message. */
const requireDone = async (
  transaction: ChatTx,
  row: ReportRow,
  outcome: ReportOutcome,
): Promise<void> => {
  const notDone = (message: string): AppError =>
    new AppError({ code: 'REPORT_ACTION_NOT_DONE', message });
  if (outcome === 'member_removed') {
    const member = await transaction
      .selectFrom('workspace_members')
      .select('user_id')
      .where('workspace_id', '=', row.workspace_id)
      .where('user_id', '=', row.reported_user_id)
      .executeTakeFirst();
    if (member !== undefined) throw notDone('They are still in the workspace.');
  }
  if (outcome === 'account_suspended') {
    const suspended = await transaction
      .selectFrom('users')
      .select('id')
      .where('id', '=', row.reported_user_id)
      .where('suspended_at', 'is not', null)
      .executeTakeFirst();
    if (suspended === undefined) throw notDone('Their account is not suspended.');
  }
};

/**
 * Decides, once: the same decision again by the same person is the same answer, and any other after it is refused. The message
 * is removed before the report's row is locked, in the order an erasure of the person's words takes them; a decision that
 * loses the race throws, and the removal goes back with it.
 */
export const decideReport = async (
  transaction: ChatTx,
  clock: Clock,
  caller: { readonly userId: string; readonly serverAdmin: boolean },
  reportId: string,
  outcome: ReportOutcome,
): Promise<Decided> => {
  const { userId, serverAdmin } = caller;
  const seen = await transaction
    .selectFrom('content_reports')
    .select(COLUMNS)
    .where('id', '=', reportId)
    .executeTakeFirst();
  if (seen === undefined) throw reportNotFound();
  // Before the report's row, which an erasure of whoever reported takes after the workspace (`person-locks.ts`).
  await holdWorkspace(transaction, seen.workspace_id);
  const scope = await scopeOf(transaction, userId, serverAdmin, seen.workspace_id);
  // As its list has it: one about the caller is not there, nor a deleted workspace's.
  await readReport(transaction, clock, scope, reportId);

  let removed: Removed | null = null;
  if (outcome === 'message_deleted' && seen.closed_at === null) {
    const place =
      seen.message_id === null
        ? undefined
        : await transaction
            .selectFrom('messages')
            .select('channel_id')
            .where('id', '=', seen.message_id)
            .executeTakeFirst();
    if (seen.message_id === null || place === undefined) {
      throw new AppError({
        code: 'REPORT_ACTION_NOT_DONE',
        message: 'This report is about no message.',
      });
    }
    removed = await removeReportedMessage(
      transaction,
      clock,
      userId,
      { workspaceId: seen.workspace_id, channelId: place.channel_id },
      seen.message_id,
    );
  }

  const row = await transaction
    .selectFrom('content_reports')
    .select(COLUMNS)
    .where('id', '=', reportId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw reportNotFound();
  if (row.closed_at !== null) {
    if (row.outcome !== outcome || row.closed_by !== userId) {
      throw new AppError({ code: 'REPORT_DECIDED', message: 'Somebody already decided on this.' });
    }
    return { report: await readReport(transaction, clock, scope, reportId), removed: null };
  }
  await requireDone(transaction, row, outcome);
  await transaction
    .updateTable('content_reports')
    .set({ closed_at: clock.now(), closed_by: userId, outcome })
    .where('id', '=', reportId)
    .execute();
  // Who decided what about whom, never the words nor who reported (D-26). The person it is about is not shown the row.
  await recordAudit(transaction, clock, {
    workspaceId: row.workspace_id,
    actorUserId: userId,
    action: 'report.resolved',
    targetType: 'report',
    targetId: reportId,
    metadata: { outcome, reportedUserId: row.reported_user_id },
  });
  return { report: await readReport(transaction, clock, scope, reportId), removed };
};
