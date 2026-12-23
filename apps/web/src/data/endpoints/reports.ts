// Reporting a message or a person, and the lists of whoever decides on the reports (D-479).
import {
  ContentReport,
  ReportPage,
  ReportReceipt,
  type ReportOutcome,
  type ReportRequest,
  type ReportsQuery,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ReportsApi {
  readonly reportMessage: (messageId: string, input: ReportRequest) => Promise<ReportReceipt>;
  readonly reportMember: (
    workspaceId: string,
    userId: string,
    input: ReportRequest,
  ) => Promise<ReportReceipt>;
  readonly workspaceReports: (
    workspaceId: string,
    query: ReportsQuery,
    signal?: AbortSignal,
  ) => Promise<ReportPage>;
  /** Every workspace's, for the server's administrator. */
  readonly serverReports: (query: ReportsQuery, signal?: AbortSignal) => Promise<ReportPage>;
  readonly decideReport: (reportId: string, outcome: ReportOutcome) => Promise<ContentReport>;
}

export const createReportsApi = (http: Http): ReportsApi => ({
  reportMessage: (messageId, body) =>
    http.request('POST', `/api/messages/${at(messageId)}/report`, ReportReceipt, options({ body })),
  reportMember: (workspaceId, userId, body) =>
    http.request(
      'POST',
      `/api/workspaces/${at(workspaceId)}/members/${at(userId)}/report`,
      ReportReceipt,
      options({ body }),
    ),
  workspaceReports: (workspaceId, query, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/reports`,
      ReportPage,
      options({ query }, signal),
    ),
  serverReports: (query, signal) =>
    http.request('GET', '/api/server/reports', ReportPage, options({ query }, signal)),
  decideReport: (reportId, outcome) =>
    http.request(
      'PUT',
      `/api/reports/${at(reportId)}/decision`,
      ContentReport,
      options({ body: { outcome } }),
    ),
});
