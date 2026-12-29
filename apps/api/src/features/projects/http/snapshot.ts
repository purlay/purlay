/**
 * A project's snapshot through HTTP (D-366, design §6.20): `GET /api/workspaces/:workspaceId/projects/:projectId/items`. One read
 * of the database at one moment, so the validator and the items describe the same rows; `private, no-cache`, so the browser
 * keeps the answer and asks with its `ETag` before using it, and a shared cache keeps nothing.
 */
import type { ProjectFields, ProjectSnapshot } from '@purlay/types';
import { Elysia, type AnyElysia } from 'elysia';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import type { ProjectsDb } from '../schema';
import { etagOf, holdsValidator, projectDefinitions, projectSnapshot } from '../snapshot';

/** What the route answers: the snapshot, or nothing (`304`) while the reader's copy is the one. */
type SnapshotAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectSnapshot }
  | { readonly status: 304; readonly etag: string };

const SNAPSHOT_CACHE_CONTROL = 'private, no-cache';

const getProjectSnapshot = async (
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

/** `GET …/projects/:projectId/fields` — the snapshot's fields alone, behind the snapshot's own gate. */
const getProjectFields = async (
  { auth, database }: ModuleRouteDependencies<ProjectsDb>,
  request: Request,
  workspaceId: string,
  projectId: string,
): Promise<ProjectFields> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  // One statement reads all of it, so it needs no transaction to be of one moment.
  return await projectDefinitions(database, context, projectId);
};

export const snapshotRoutes = (dependencies: ModuleRouteDependencies<ProjectsDb>): AnyElysia =>
  new Elysia()
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/items',
      async ({ request, params, set }) => {
        const answer = await getProjectSnapshot(
          dependencies,
          request,
          params.workspaceId,
          params.projectId,
        );
        set.headers.etag = answer.etag;
        set.headers['cache-control'] = SNAPSHOT_CACHE_CONTROL;
        set.status = answer.status;
        return answer.status === 304 ? null : answer.body;
      },
    )
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/fields',
      async ({ request, params }) =>
        await getProjectFields(dependencies, request, params.workspaceId, params.projectId),
    );
