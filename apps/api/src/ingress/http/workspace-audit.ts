/** A workspace's audit trail as its routes answer it: read in pages, or taken as a file. */
import { AuditExportQuery, AuditQuery, type AuditPage } from '@purlay/types';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { auditTrail, type TrailAccess } from '../../modules/audit/audit';
import { exportTrail } from '../../modules/audit/audit-export';
import type { Logger } from '../../platform/logging';
import { requireSession } from './session';
import { queryOf, validated } from './validate';
import type { WorkspaceDependencies } from './workspaces';

/** What the trail's two routes need besides: who reads which audit actions, in a process that runs these modules. */
export interface AuditDependencies extends WorkspaceDependencies {
  readonly auditAccess: TrailAccess;
}

/** `GET /api/workspaces/:workspaceId/audit` — the trail, newest first, narrowed (D-26, #70, D-222). */
export const readAuditTrail = async (
  dependencies: AuditDependencies,
  request: Request,
  workspaceId: string,
): Promise<AuditPage> => {
  const { database } = dependencies;
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const query = validated(AuditQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  return await auditTrail(database, context, query, dependencies.auditAccess);
};

/**
 * `GET /api/workspaces/:workspaceId/audit/export` — the narrowed trail as a CSV or NDJSON file, streamed
 * (D-222). An attachment the browser saves, never a page it renders.
 */
export const exportAuditTrail = async (
  dependencies: AuditDependencies & { readonly log: Logger },
  request: Request,
  workspaceId: string,
): Promise<{
  readonly body: ReadableStream<Uint8Array>;
  readonly headers: Record<string, string>;
}> => {
  const { database, clock, log } = dependencies;
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const query = validated(AuditExportQuery, queryOf(new URL(request.url)));
  const download = await exportTrail(
    database,
    clock,
    log,
    context,
    query,
    dependencies.auditAccess,
  );
  return {
    body: download.body,
    headers: {
      'content-type': download.contentType,
      'content-disposition': `attachment; filename="${download.filename}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  };
};
