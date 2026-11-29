/**
 * The overview through HTTP (D-364, design §6.4, §6.5): the one source of a project's health, which the sidebar and a
 * project's header read too. It takes the viewer's today; nothing else carries health.
 */
import { OverviewQuery, type ProjectOverview } from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { overviewOf } from '../overview';
import type { ProjectsDb } from '../schema';
import { parseToday } from '../today';

/** `GET /api/workspaces/:workspaceId/project-overview?today=` — every project in use, in the overview's order. */
export const getProjectOverview = async (
  { auth, database, clock }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
): Promise<ProjectOverview> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(OverviewQuery, queryOf(new URL(request.url)));
  const today = parseToday(query.today, clock.now());
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  // One transaction, so the projects and the items they are read with are one moment's.
  return await atomicallyOn(database)(
    async (transaction) => await overviewOf(transaction, context, today),
  );
};
