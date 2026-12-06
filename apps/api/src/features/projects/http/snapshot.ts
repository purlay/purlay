/**
 * A project's snapshot through HTTP (D-366, design §6.20): `GET /api/workspaces/:workspaceId/projects/:projectId/items`. One read
 * of the database at one moment, so the validator and the items describe the same rows; `private, no-cache`, so the browser
 * keeps the answer and asks with its `ETag` before using it, and a shared cache keeps nothing.
 */
import type { ProjectSnapshot } from '@purlay/types';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator, projectSnapshot } from '../snapshot';

/** What the route answers: the snapshot, or nothing (`304`) while the reader's copy is the one. */
export type SnapshotAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectSnapshot }
  | { readonly status: 304; readonly etag: string };

export const SNAPSHOT_CACHE_CONTROL = 'private, no-cache';

export const getProjectSnapshot = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
): Promise<SnapshotAnswer> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const ifNoneMatch = request.headers.get('if-none-match');
  const read = await snapshotOn(database)(
    async (transaction) =>
      await projectSnapshot(transaction, context, projectId, (validator) =>
        holdsValidator(ifNoneMatch, validator),
      ),
  );
  const etag = etagOf(read.validator);
  return read.unchanged ? { status: 304, etag } : { status: 200, etag, body: read.snapshot };
};
