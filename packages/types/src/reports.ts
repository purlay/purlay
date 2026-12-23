/** Reporting a message or a person to those who run the workspace and the server (D-479). */
import { Type, type Static } from '@sinclair/typebox';
import { PAGE_LIMIT } from './api';
import { Attachment, ChannelType, FromClient, Timestamp, User, Uuid } from './models';

/** The reasons a report is made for, in the order a client offers them. */
export const ReportReason = Type.Union([
  Type.Literal('spam'),
  Type.Literal('harassment'),
  Type.Literal('hate'),
  Type.Literal('violence'),
  Type.Literal('sexual'),
  Type.Literal('illegal'),
  Type.Literal('other'),
]);
export type ReportReason = Static<typeof ReportReason>;
export const REPORT_REASONS: readonly ReportReason[] = ReportReason.anyOf.map((one) => one.const);

/** How long a reporter's note may be. */
export const REPORT_NOTE_MAX = 1_000;
/** How many reports one person may have open in one workspace. */
export const REPORTS_OPEN_MAX = 50;
/** A report nobody decided on for this long is overdue. */
export const REPORT_OVERDUE_HOURS = 24;
/** How long a decided report is kept, and how long one nobody decided on. */
export const REPORT_CLOSED_DAYS = 30;
export const REPORT_OPEN_DAYS = 90;

/** `POST /api/messages/:messageId/report` and `POST /api/workspaces/:workspaceId/members/:userId/report`. */
export const ReportRequest = FromClient({
  reason: ReportReason,
  note: Type.Optional(Type.String({ maxLength: REPORT_NOTE_MAX })),
});
export type ReportRequest = Static<typeof ReportRequest>;

/** What the person who reported is answered; the same again while it is open. What was decided is not told to them. */
export const ReportReceipt = Type.Object({ id: Uuid, createdAt: Timestamp });
export type ReportReceipt = Static<typeof ReportReceipt>;

/** What was decided. All but `dismissed` say what was done. */
export const ReportOutcome = Type.Union([
  Type.Literal('dismissed'),
  Type.Literal('message_deleted'),
  Type.Literal('member_removed'),
  Type.Literal('account_suspended'),
]);
export type ReportOutcome = Static<typeof ReportOutcome>;

/**
 * The reported message and nothing around it. `content` is as it stood when it was reported, kept past a deletion, and null
 * once it was erased. `attachments` are its files while it stands, each readable at `/api/attachments/:id` by whoever may
 * decide on the report while it is open. A `channelName` is only a public channel's.
 */
export const ReportedMessage = Type.Object({
  id: Uuid,
  content: Type.Union([Type.String(), Type.Null()]),
  createdAt: Timestamp,
  deleted: Type.Boolean(),
  place: ChannelType,
  channelName: Type.Union([Type.String(), Type.Null()]),
  attachments: Type.Array(Attachment),
});
export type ReportedMessage = Static<typeof ReportedMessage>;

/** A report, for somebody who may decide on it. Never for the person it is about. */
export const ContentReport = Type.Object({
  id: Uuid,
  workspace: Type.Object({ id: Uuid, name: Type.String() }),
  reason: ReportReason,
  note: Type.String(),
  createdAt: Timestamp,
  /** Open, and older than `REPORT_OVERDUE_HOURS`. */
  overdue: Type.Boolean(),
  /** Null once their account is erased. */
  reporter: Type.Union([User, Type.Null()]),
  reported: User,
  /** Whether the reported person is in the workspace now, and whether their account is suspended. */
  reportedIsMember: Type.Boolean(),
  reportedIsSuspended: Type.Boolean(),
  /** Null for a report of the person themselves. */
  message: Type.Union([ReportedMessage, Type.Null()]),
  /** Null while it is open. */
  decision: Type.Union([
    Type.Object({
      outcome: ReportOutcome,
      by: Type.Union([User, Type.Null()]),
      at: Timestamp,
    }),
    Type.Null(),
  ]),
});
export type ContentReport = Static<typeof ContentReport>;

export const ReportsQuery = FromClient({
  /** `open` when not said. */
  status: Type.Optional(Type.Union([Type.Literal('open'), Type.Literal('closed')])),
  before: Type.Optional(Uuid),
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: PAGE_LIMIT.max, default: PAGE_LIMIT.default }),
  ),
});
export type ReportsQuery = Static<typeof ReportsQuery>;

/**
 * `GET /api/workspaces/:workspaceId/reports` and `GET /api/server/reports`: newest first, keyset on `id`. The counts are the
 * whole list's, not the page's, and like the list say nothing of a report about the caller.
 */
export const ReportPage = Type.Object({
  data: Type.Array(ContentReport),
  nextCursor: Type.Union([Uuid, Type.Null()]),
  openCount: Type.Integer({ minimum: 0 }),
  overdueCount: Type.Integer({ minimum: 0 }),
});
export type ReportPage = Static<typeof ReportPage>;

/** `PUT /api/reports/:reportId/decision`. */
export const DecideReportRequest = FromClient({ outcome: ReportOutcome });
export type DecideReportRequest = Static<typeof DecideReportRequest>;

/** What telling a person that a report waits for them does (D-286): in the core's inbox, and on their devices. */
export const REPORT_NOTIFICATION_KINDS = [
  { type: 'content_reported', needsYou: true, pushed: true, mailed: false },
] as const;
