/** Reporting a message or a person, and deciding on the reports, through HTTP (D-479). */
import { Value } from '@sinclair/typebox/value';
import { Elysia, type AnyElysia } from 'elysia';
import {
  DecideReportRequest,
  ReportRequest,
  ReportsQuery,
  Uuid,
  type ContentReport,
  type ReportPage,
  type ReportReceipt,
} from '@purlay/types';
import { queryOf, validated } from '../../../ingress/http/validate';
import { requireSession } from '../../../ingress/http/session';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { AppError } from '../../../platform/errors';
import { isServerAdmin, requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { publishRemoved } from '../messages/delete';
import { decideReport } from '../reports/decide';
import {
  reportMember,
  reportMessage,
  reportNotFound,
  reportPage,
  runsTheWorkspace,
  type Reported,
  type ReportWrite,
} from '../reports/reports';
import type { ChatRouteDependencies } from './dependencies';

type ReportDependencies = Pick<
  ChatRouteDependencies,
  'auth' | 'database' | 'clock' | 'bus' | 'log' | 'inbox'
>;

const file = async (
  { auth, database, clock, inbox }: ReportDependencies,
  request: Request,
  write: (into: ReportWrite, userId: string) => Promise<Reported>,
): Promise<ReportReceipt> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const reported = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await write({ transaction, clock, inbox }, userId);
  });
  await inbox.announce(reported.told);
  return reported.receipt;
};

/** `POST /api/messages/:messageId/report` */
const postMessageReport = async (
  dependencies: ReportDependencies,
  request: Request,
  messageId: string,
  body: unknown,
): Promise<ReportReceipt> =>
  await file(
    dependencies,
    request,
    async (write, userId) =>
      await reportMessage(write, userId, messageId, validated(ReportRequest, body)),
  );

/** `POST /api/workspaces/:workspaceId/members/:userId/report` */
const postMemberReport = async (
  dependencies: ReportDependencies,
  request: Request,
  workspaceId: string,
  reportedId: string,
  body: unknown,
): Promise<ReportReceipt> =>
  await file(dependencies, request, async (write, userId) => {
    const context = await requireWorkspaceMembership(write.transaction, userId, workspaceId);
    const input = validated(ReportRequest, body);
    if (!Value.Check(Uuid, reportedId)) {
      throw new AppError({
        code: 'USER_NOT_FOUND',
        message: 'No such person in this workspace.',
      });
    }
    return await reportMember(write, context, reportedId.toLowerCase(), input);
  });

/** `GET /api/workspaces/:workspaceId/reports` — for whoever runs the workspace. */
const workspaceReports = async (
  { auth, database, clock }: ReportDependencies,
  request: Request,
  workspaceId: string,
): Promise<ReportPage> => {
  const { userId } = await requireSession(auth, request);
  const { role } = await requireWorkspaceMembership(database, userId, workspaceId);
  if (!runsTheWorkspace(role)) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only an owner or an admin can read the reports.',
    });
  }
  const query = validated(ReportsQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  return await reportPage(database, clock, { kind: 'workspace', userId, workspaceId }, query);
};

/** `GET /api/server/reports` — for the server's administrator; to anybody else there is no such route. */
const serverReports = async (
  { auth, database, clock }: ReportDependencies,
  request: Request,
): Promise<ReportPage> => {
  const owner = await requireSession(auth, request);
  if (!(await isServerAdmin(database, owner))) {
    throw new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });
  }
  const query = validated(ReportsQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  return await reportPage(database, clock, { kind: 'server', userId: owner.userId }, query);
};

/** `PUT /api/reports/:reportId/decision` */
const putDecision = async (
  dependencies: ReportDependencies,
  request: Request,
  reportId: string,
  body: unknown,
): Promise<ContentReport> => {
  const { auth, database, clock } = dependencies;
  const owner = await requireSession(auth, request);
  if (!Value.Check(Uuid, reportId)) throw reportNotFound();
  const { outcome } = validated(DecideReportRequest, body);
  const decided = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, owner.sessionId);
    const serverAdmin = await isServerAdmin(transaction, owner);
    return await decideReport(
      transaction,
      clock,
      { userId: owner.userId, serverAdmin },
      reportId,
      outcome,
    );
  });
  if (decided.removed !== null) await publishRemoved(dependencies, decided.removed);
  return decided.report;
};

/** The routes of this file, as the plugin chat's slot supplies (D-280). */
export const reportRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia()
    .post(
      '/api/messages/:messageId/report',
      async ({ request, params, body }) =>
        await postMessageReport(context, request, params.messageId, body),
    )
    .post(
      '/api/workspaces/:workspaceId/members/:userId/report',
      async ({ request, params, body }) =>
        await postMemberReport(context, request, params.workspaceId, params.userId, body),
    )
    .get(
      '/api/workspaces/:workspaceId/reports',
      async ({ request, params }) => await workspaceReports(context, request, params.workspaceId),
    )
    .get('/api/server/reports', async ({ request }) => await serverReports(context, request))
    .put(
      '/api/reports/:reportId/decision',
      async ({ request, params, body }) =>
        await putDecision(context, request, params.reportId, body),
    );
