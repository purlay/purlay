/**
 * The overview through HTTP (D-364, design §6.4, §6.5, §6.15): the one source of a project's health, which the sidebar and a
 * project's header read too. It takes the viewer's today and its depth (`detail=cause` adds each row's cause, which the Overview
 * screen reads); nothing else carries health. `private, no-cache` with a validator of what it is made of (`overviewVersion`), read
 * after the reader is let in and before the answer: while nothing it reads changed the answer is `304` and is not made again
 * (design §6.25's conditional read on focus).
 */
import { OverviewQuery, type ProjectOverview } from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { overviewOf, overviewVersion } from '../overview';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator } from '../snapshot';
import { parseToday } from '../today';

/** What the route answers: the overview, or nothing (`304`) while the reader's copy is the one. */
export type OverviewAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectOverview }
  | { readonly status: 304; readonly etag: string };

export const OVERVIEW_CACHE_CONTROL = 'private, no-cache';

/** `GET /api/workspaces/:workspaceId/project-overview?today=&detail=` — every project in use, in the overview's order. */
export const getProjectOverview = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<OverviewAnswer> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(OverviewQuery, queryOf(new URL(request.url)));
  const today = parseToday(query.today, clock.now());
  const depth = query.detail ?? 'health';
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const held = request.headers.get('if-none-match');
  // One snapshot, so the validator, the projects, their items and the counts are read as the database was at one moment,
  // whatever an item's write commits between the statements.
  return await snapshotOn(database)(async (transaction): Promise<OverviewAnswer> => {
    const validator = await overviewVersion(transaction, context, today, depth);
    const etag = etagOf(validator);
    if (holdsValidator(held, validator)) return { status: 304, etag };
    return { status: 200, etag, body: await overviewOf(transaction, context, today, depth) };
  });
};
