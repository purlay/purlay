/**
 * Reports of a message or a person (D-479): made by a member, read by those who run the workspace and the server.
 *
 * - **Nobody handles or sees a report about themselves**: every read, count, notice, letter and decision leaves out those about
 *   its reader, so to the person it names a report is one that does not exist.
 * - **Only the reported message**, never what is around it: its words as they stood, its time, its files and what kind of
 *   place it is in. A private place has no name here, and a direct message no other person.
 */
import { sql, type SelectQueryBuilder } from '@purlay/db';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import {
  messageId as newId,
  PAGE_LIMIT,
  REPORT_OVERDUE_HOURS,
  REPORTS_OPEN_MAX,
  type ContentReport,
  type ReportPage,
  type ReportReceipt,
  type ReportRequest,
  type ReportsQuery,
  type User,
} from '@purlay/types';
import { HOUR_MS, isoInstant, type Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { NotificationSink, WrittenNotice } from '../../../platform/ports/notification-sink';
import {
  activeWorkspaceMembership,
  requireWorkspaceMembership,
  type WorkspaceContext,
} from '../../../platform/tenancy';
import { holdMessageById } from '../channels/guard';
import { attachmentSets } from '../messages/sets';
import type { ChatDb, ChatSchema, ChatTx } from '../schema';
import { existingWorkspace } from '../../../platform/workspace-standing';

/** Who runs a workspace, and so decides on its reports. */
const HANDLERS = ['owner', 'admin'] as const;
export const runsTheWorkspace = (role: string): boolean =>
  HANDLERS.some((handler) => handler === role);

export const reportNotFound = (): AppError =>
  new AppError({ code: 'REPORT_NOT_FOUND', message: 'No such report.' });

const refused = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

/** What was reported, as the row holds it. */
interface Subject {
  readonly workspaceId: string;
  readonly reportedId: string;
  readonly messageId: string | null;
  readonly content: string | null;
}

export interface Reported {
  readonly receipt: ReportReceipt;
  /** The notices written with a report made now; none for one that was open already. */
  readonly told: readonly WrittenNotice[];
}

/** The caller's open report of this very thing, if there is one. */
const openReport = async (
  transaction: ChatTx,
  userId: string,
  subject: Subject,
): Promise<ReportReceipt | undefined> => {
  const row = await transaction
    .selectFrom('content_reports')
    .select(['id', 'created_at'])
    .where('reporter_id', '=', userId)
    .where('closed_at', 'is', null)
    .where((eb) =>
      subject.messageId === null
        ? eb.and([
            eb('message_id', 'is', null),
            eb('workspace_id', '=', subject.workspaceId),
            eb('reported_user_id', '=', subject.reportedId),
          ])
        : eb('message_id', '=', subject.messageId),
    )
    .executeTakeFirst();
  return row === undefined ? undefined : { id: row.id, createdAt: isoInstant(row.created_at) };
};

/**
 * Writes the report and tells whoever runs the workspace, in the caller's transaction. Reporting the same thing again while
 * it is open is the same report, and tells nobody twice. The bound on open reports is a bound and not a lock: two at once may
 * leave one more than it.
 */
const fileReport = async (
  { transaction, clock, inbox }: ReportWrite,
  context: WorkspaceContext,
  subject: Subject,
  input: ReportRequest,
): Promise<Reported> => {
  const already = await openReport(transaction, context.userId, subject);
  if (already !== undefined) return { receipt: already, told: [] };
  const { open } = await transaction
    .selectFrom('content_reports')
    .select((eb) => eb.fn.countAll<string>().as('open'))
    .where('reporter_id', '=', context.userId)
    .where('workspace_id', '=', subject.workspaceId)
    .where('closed_at', 'is', null)
    .executeTakeFirstOrThrow();
  if (Number(open) >= REPORTS_OPEN_MAX) {
    throw new AppError({
      code: 'REPORTS_LIMIT',
      message: 'You have too many reports waiting here. Wait until some are decided on.',
    });
  }
  const now = clock.now();
  const id = newId(now);
  const written = await transaction
    .insertInto('content_reports')
    .values({
      id,
      workspace_id: subject.workspaceId,
      reporter_id: context.userId,
      reported_user_id: subject.reportedId,
      message_id: subject.messageId,
      message_content: subject.content,
      reason: input.reason,
      note: input.note?.trim() ?? '',
      created_at: now,
    })
    .onConflict((conflict) => conflict.doNothing())
    .returning('id')
    .executeTakeFirst();
  if (written === undefined) {
    // The same person's other request wrote it between the look and the insert.
    const first = await openReport(transaction, context.userId, subject);
    if (first === undefined) throw new Error('a report conflicted with one that is not there');
    return { receipt: first, told: [] };
  }
  const people = await transaction
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select('users.id')
    .where('workspace_members.workspace_id', '=', subject.workspaceId)
    .where('workspace_members.role', 'in', [...HANDLERS])
    .where('workspace_members.access_kind', '=', 'member')
    .where('users.deleted_at', 'is', null)
    .where('users.id', '<>', subject.reportedId)
    .execute();
  const told = await inbox.notifyMany(
    transaction,
    context,
    people.map((person) => ({
      kind: 'content_reported',
      recipientId: person.id,
      subject: { type: 'report', id },
      // What it is about and why, never who or what words: the list has them, and asks again who may read it.
      params: { about: subject.messageId === null ? 'person' : 'message', reason: input.reason },
    })),
  );
  return { receipt: { id, createdAt: isoInstant(now) }, told };
};

export interface ReportWrite {
  readonly transaction: ChatTx;
  readonly clock: Clock;
  readonly inbox: NotificationSink;
}

/**
 * Reports a message the caller can read. The message is locked against its deletion before its words are copied, so an
 * erasure of what its author wrote either finds the copy or finds the message still there for it to take first.
 */
export const reportMessage = async (
  write: ReportWrite,
  userId: string,
  messageId: string,
  input: ReportRequest,
): Promise<Reported> => {
  const { transaction } = write;
  const { context } = await holdMessageById(transaction, userId, messageId);
  const row = await transaction
    .selectFrom('messages')
    .select(['sender_id', 'content'])
    .where('id', '=', messageId)
    .where('deleted_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (row === undefined) {
    throw new AppError({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
  }
  if (row.sender_id === null) throw refused('messageId', 'was written by no person');
  if (row.sender_id === userId) throw refused('messageId', 'is your own');
  return await fileReport(
    write,
    await requireWorkspaceMembership(transaction, userId, context.workspaceId),
    {
      workspaceId: context.workspaceId,
      reportedId: row.sender_id,
      messageId,
      content: row.content,
    },
    input,
  );
};

/** Reports a person of the workspace; a guest, only somebody they share a channel with (D-300). */
export const reportMember = async (
  write: ReportWrite,
  context: WorkspaceContext,
  reportedId: string,
  input: ReportRequest,
): Promise<Reported> => {
  if (reportedId === context.userId) throw refused('userId', 'is yourself');
  // Whether both are in it is read below, once whoever ends a place there is done.
  await holdWorkspace(write.transaction, context.workspaceId);
  const person = await write.transaction
    .selectFrom('workspaces')
    .innerJoin('workspace_members', 'workspace_members.workspace_id', 'workspaces.id')
    .innerJoin(
      'workspace_members as theirs',
      'theirs.workspace_id',
      'workspace_members.workspace_id',
    )
    .innerJoin('users', 'users.id', 'theirs.user_id')
    .select('users.id')
    .where('workspace_members.workspace_id', '=', context.workspaceId)
    .where('workspace_members.user_id', '=', context.userId)
    .where(activeWorkspaceMembership())
    .where('theirs.user_id', '=', reportedId)
    .where('users.deleted_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb('workspace_members.access_kind', '=', 'member'),
        eb.exists(
          eb
            .selectFrom('channel_members as mine')
            .innerJoin('channel_members as peer', 'peer.channel_id', 'mine.channel_id')
            .innerJoin('channels', 'channels.id', 'mine.channel_id')
            .select('mine.channel_id')
            .where('channels.workspace_id', '=', context.workspaceId)
            .where('channels.deleted_at', 'is', null)
            .where('mine.user_id', '=', context.userId)
            .where('peer.user_id', '=', reportedId),
        ),
      ]),
    )
    .executeTakeFirst();
  if (person === undefined) {
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such person in this workspace.' });
  }
  return await fileReport(
    write,
    context,
    { workspaceId: context.workspaceId, reportedId, messageId: null, content: null },
    input,
  );
};

/** Whose list: a workspace's, for somebody who runs it, or the whole server's, for its administrator. */
export type ReportScope =
  | { readonly kind: 'workspace'; readonly userId: string; readonly workspaceId: string }
  | { readonly kind: 'server'; readonly userId: string };

type Reports = SelectQueryBuilder<ChatSchema, 'content_reports' | 'workspaces', object>;

/** The reports of a scope its reader may have: never one about them, and none of a workspace that was deleted. */
const reportsOf = (executor: ChatDb, scope: ReportScope): Reports => {
  const reports: Reports = executor
    .selectFrom('content_reports')
    .innerJoin('workspaces', 'workspaces.id', 'content_reports.workspace_id')
    .where(existingWorkspace('workspaces'))
    .where('content_reports.reported_user_id', '<>', scope.userId);
  return scope.kind === 'server'
    ? reports
    : reports.where('content_reports.workspace_id', '=', scope.workspaceId);
};

const personOf = (
  id: string | null,
  username: string | null,
  displayName: string | null,
  avatarUrl: string | null,
): User | null =>
  id === null || username === null || displayName === null
    ? null
    : { id, username, displayName, avatarUrl };

const overdueSince = (now: Date): Date => new Date(now.getTime() - REPORT_OVERDUE_HOURS * HOUR_MS);

/** The reports of this query, as the contract says them, newest first. */
const read = async (executor: ChatDb, now: Date, reports: Reports): Promise<ContentReport[]> => {
  const rows = await reports
    .innerJoin('users as reported', 'reported.id', 'content_reports.reported_user_id')
    .leftJoin('users as reporter', 'reporter.id', 'content_reports.reporter_id')
    .leftJoin('users as decider', 'decider.id', 'content_reports.closed_by')
    .leftJoin('messages', 'messages.id', 'content_reports.message_id')
    .leftJoin('channels', 'channels.id', 'messages.channel_id')
    .select([
      'content_reports.id',
      'content_reports.workspace_id',
      'workspaces.name as workspace_name',
      'content_reports.reason',
      'content_reports.note',
      'content_reports.created_at',
      'content_reports.closed_at',
      'content_reports.outcome',
      'content_reports.message_content',
      'reported.id as reported_id',
      'reported.username as reported_username',
      'reported.display_name as reported_name',
      'reported.avatar_url as reported_avatar',
      'reported.suspended_at as reported_suspended_at',
      'reporter.id as reporter_id',
      'reporter.username as reporter_username',
      'reporter.display_name as reporter_name',
      'reporter.avatar_url as reporter_avatar',
      'decider.id as decider_id',
      'decider.username as decider_username',
      'decider.display_name as decider_name',
      'decider.avatar_url as decider_avatar',
      'messages.id as message_id',
      'messages.created_at as message_created_at',
      'messages.deleted_at as message_deleted_at',
      'channels.type as channel_type',
      'channels.name as channel_name',
      sql<boolean>`exists (
        select 1 from workspace_members as standing
        where standing.workspace_id = content_reports.workspace_id
          and standing.user_id = content_reports.reported_user_id
      )`.as('reported_is_member'),
    ])
    .orderBy('content_reports.id', 'desc')
    .execute();
  const files = await attachmentSets(
    executor,
    rows.flatMap((row) =>
      row.message_id === null || row.message_deleted_at !== null || row.closed_at !== null
        ? []
        : [row.message_id],
    ),
  );
  const overdue = overdueSince(now);
  return rows.map((row): ContentReport => {
    const reported = personOf(
      row.reported_id,
      row.reported_username,
      row.reported_name,
      row.reported_avatar,
    );
    if (reported === null) throw new Error(`report ${row.id} is about nobody`);
    return {
      id: row.id,
      workspace: { id: row.workspace_id, name: row.workspace_name },
      reason: row.reason as ContentReport['reason'],
      note: row.note,
      createdAt: isoInstant(row.created_at),
      overdue: row.closed_at === null && new Date(row.created_at) < overdue,
      reporter: personOf(
        row.reporter_id,
        row.reporter_username,
        row.reporter_name,
        row.reporter_avatar,
      ),
      reported,
      reportedIsMember: row.reported_is_member,
      reportedIsSuspended: row.reported_suspended_at !== null,
      message:
        row.message_id === null || row.message_created_at === null || row.channel_type === null
          ? null
          : {
              id: row.message_id,
              content: row.message_content,
              createdAt: isoInstant(row.message_created_at),
              deleted: row.message_deleted_at !== null,
              place: row.channel_type,
              channelName: row.channel_type === 'public' ? row.channel_name : null,
              attachments: [...(files.get(row.message_id) ?? [])],
            },
      decision:
        row.closed_at === null || row.outcome === null
          ? null
          : {
              outcome: row.outcome as NonNullable<ContentReport['decision']>['outcome'],
              by: personOf(
                row.decider_id,
                row.decider_username,
                row.decider_name,
                row.decider_avatar,
              ),
              at: isoInstant(row.closed_at),
            },
    };
  });
};

/** A page of a scope's reports, open ones unless told otherwise, with how many wait and how many wait too long. */
export const reportPage = async (
  executor: ChatDb,
  clock: Clock,
  scope: ReportScope,
  query: ReportsQuery,
): Promise<ReportPage> => {
  const now = clock.now();
  const limit = query.limit ?? PAGE_LIMIT.default;
  const { before } = query;
  const open = query.status !== 'closed';
  const rows = await read(
    executor,
    now,
    reportsOf(executor, scope)
      .where('content_reports.closed_at', open ? 'is' : 'is not', null)
      .$if(before !== undefined, (page) => page.where('content_reports.id', '<', before ?? ''))
      .limit(limit + 1),
  );
  const counts = await reportsOf(executor, scope)
    .where('content_reports.closed_at', 'is', null)
    .select((eb) => [
      eb.fn.countAll<string>().as('open'),
      eb.fn
        .countAll<string>()
        .filterWhere('content_reports.created_at', '<', overdueSince(now))
        .as('overdue'),
    ])
    .executeTakeFirstOrThrow();
  const data = rows.slice(0, limit);
  return {
    data,
    nextCursor: rows.length > limit ? (data.at(-1)?.id ?? null) : null,
    openCount: Number(counts.open),
    overdueCount: Number(counts.overdue),
  };
};

/** One report of a scope, or the same nothing for one that is not there and one about the reader. */
export const readReport = async (
  executor: ChatDb,
  clock: Clock,
  scope: ReportScope,
  reportId: string,
): Promise<ContentReport> => {
  const [report] = await read(
    executor,
    clock.now(),
    reportsOf(executor, scope).where('content_reports.id', '=', reportId),
  );
  if (report === undefined) throw reportNotFound();
  return report;
};
