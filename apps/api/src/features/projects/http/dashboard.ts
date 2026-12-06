/**
 * The dashboard through HTTP (G0b, design v1.5): `GET /api/workspaces/:workspaceId/project-dashboard?today=&zone=` and its drill
 * lists, `GET …/project-dashboard/items`. Both read one snapshot of the database. The dashboard is `private, no-cache` with a
 * validator of what it is made of (`dashboardVersion`), read before the answer, so the browser keeps the answer and asks with its
 * `ETag` before using it; while nothing it counts changed the answer is `304`, no body is sent and the answer is not made again.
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
import { dashboardOf, dashboardVersion } from '../dashboard';
import { dashboardItemsOf } from '../dashboard-items';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator } from '../snapshot';
import { parseToday } from '../today';

/** What the route answers: the dashboard, or nothing (`304`) while the reader's copy is the one. */
export type DashboardAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectDashboard }
  | { readonly status: 304; readonly etag: string };

export const DASHBOARD_CACHE_CONTROL = 'private, no-cache';

export const parseZone = (raw: string): string => {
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
  const held = request.headers.get('if-none-match');
  // The validator first, and the answer only for a reader whose copy is not it: both in one snapshot of the database.
  return await snapshotOn(database)(async (transaction): Promise<DashboardAnswer> => {
    const validator = await dashboardVersion(transaction, context, today, zone);
    const etag = etagOf(validator);
    if (holdsValidator(held, validator)) return { status: 304, etag };
    return { status: 200, etag, body: await dashboardOf(transaction, context, today, zone) };
  });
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
