/**
 * The dashboard through HTTP (G0b, design v1.5): `GET /api/workspaces/:workspaceId/project-dashboard?today=&zone=` and its drill
 * lists, `GET …/project-dashboard/items`. Both read one snapshot of the database. The dashboard is `private, no-cache` with a
 * validator of its content, so the browser keeps the answer and asks with its `ETag` before using it; while nothing it counts
 * changed the answer is `304` and no body is sent.
 */
import {
  DashboardItemsQuery,
  DashboardQuery,
  isTimeZone,
  type DashboardItemPage,
  type ProjectDashboard,
} from '@purlay/types';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { dashboardOf, dashboardValidator } from '../dashboard';
import { dashboardItemsOf } from '../dashboard-items';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator } from '../snapshot';
import { parseToday } from '../today';

/** What the route answers: the dashboard, or nothing (`304`) while the reader's copy is the one. */
export type DashboardAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectDashboard }
  | { readonly status: 304; readonly etag: string };

export const DASHBOARD_CACHE_CONTROL = 'private, no-cache';

const parseZone = (raw: string): string => {
  if (isTimeZone(raw)) return raw;
  throw new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { zone: 'A time zone by its IANA name, such as Europe/Istanbul.' } },
  });
};

export const getProjectDashboard = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<DashboardAnswer> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(DashboardQuery, queryOf(new URL(request.url)));
  const today = parseToday(query.today, clock.now());
  const zone = parseZone(query.zone);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const body = await snapshotOn(database)(
    async (transaction) => await dashboardOf(transaction, context, today, zone),
  );
  const validator = dashboardValidator(body);
  const etag = etagOf(validator);
  return holdsValidator(request.headers.get('if-none-match'), validator)
    ? { status: 304, etag }
    : { status: 200, etag, body };
};

export const getProjectDashboardItems = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<DashboardItemPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(
    DashboardItemsQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  const today = parseToday(query.today, clock.now());
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await snapshotOn(database)(
    async (transaction) => await dashboardItemsOf(transaction, context, today, query),
  );
};
