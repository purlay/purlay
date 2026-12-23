/** The client of reports (D-479): its paths, methods, bodies and query, and its answers through the schema check of `http.ts`. */
import { describe, expect, test } from 'bun:test';
import type { ContentReport, ReportPage } from '@purlay/types';
import { BOB, IDS, ME, WHEN } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createReportsApi } from './reports';

const receipt = { id: IDS.api, createdAt: WHEN };
const report: ContentReport = {
  id: IDS.api,
  workspace: { id: IDS.workspace, name: 'Acme' },
  reason: 'spam',
  note: '',
  createdAt: WHEN,
  overdue: false,
  reporter: ME,
  reported: BOB,
  reportedIsMember: true,
  reportedIsSuspended: false,
  message: null,
  decision: null,
};
const list: ReportPage = { data: [report], nextCursor: null, openCount: 1, overdueCount: 0 };

const harness = (
  answer: unknown,
): { api: ReturnType<typeof createReportsApi>; calls: unknown[] } => {
  const calls: unknown[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push([
      `${String(init.method)} ${url}`,
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    ]);
    return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  }) as unknown as typeof fetch;
  return { api: createReportsApi(createHttp(fetchFn)), calls };
};

describe('the endpoints of reports', () => {
  test('a message and a member are reported where they are, and the answer is a receipt', async () => {
    const { api, calls } = harness(receipt);
    const body = { reason: 'harassment' as const, note: 'third time today' };
    expect(await api.reportMessage(IDS.deploys, body)).toEqual(receipt);
    expect(await api.reportMember(IDS.workspace, BOB.id, body)).toEqual(receipt);
    expect(calls).toEqual([
      [`POST /api/messages/${IDS.deploys}/report`, body],
      [`POST /api/workspaces/${IDS.workspace}/members/${BOB.id}/report`, body],
    ]);
  });

  test('a list is read with its status and cursor in the query, a workspace’s and the server’s alike', async () => {
    const { api, calls } = harness(list);
    expect(await api.workspaceReports(IDS.workspace, { status: 'open' })).toEqual(list);
    expect(await api.serverReports({ status: 'closed', before: IDS.api })).toEqual(list);
    expect(calls).toEqual([
      [`GET /api/workspaces/${IDS.workspace}/reports?status=open`, undefined],
      [`GET /api/server/reports?status=closed&before=${IDS.api}`, undefined],
    ]);
  });

  test('a decision is put on the report, which comes back as it is now', async () => {
    const { api, calls } = harness(report);
    expect(await api.decideReport(IDS.api, 'dismissed')).toEqual(report);
    expect(calls).toEqual([[`PUT /api/reports/${IDS.api}/decision`, { outcome: 'dismissed' }]]);
  });
});
