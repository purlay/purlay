/**
 * The recorded week through HTTP (dashboard v1.7 §1.2, D-375): `GET /api/workspaces/:workspaceId/project-events?today=&zone=`,
 * a page of the week's lines newest first (`before`, `limit`). `private, no-cache` with a validator of what the week is made of
 * (`weekVersion`), made from the same read as the answer, so while nothing it draws changed the answer is `304`.
 */
import { ProjectEventsQuery, type ProjectEventPage } from '@purlay/types';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { weekOf, weekPage, weekVersion } from '../event-log';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator } from '../snapshot';
import { parseToday } from '../today';
import { parseZone } from './dashboard';

export type EventsAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectEventPage }
  | { readonly status: 304; readonly etag: string };

export const getProjectEvents = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<EventsAnswer> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(
    ProjectEventsQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  const today = parseToday(query.today, clock.now());
  const zone = parseZone(query.zone);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const held = request.headers.get('if-none-match');
  return await snapshotOn(database)(async (transaction): Promise<EventsAnswer> => {
    const week = await weekOf(transaction, context, today, zone);
    const validator = weekVersion(week, today, zone);
    const etag = etagOf(validator);
    if (query.before === undefined && holdsValidator(held, validator)) return { status: 304, etag };
    return { status: 200, etag, body: weekPage(week, query) };
  });
};
