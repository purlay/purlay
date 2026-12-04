/**
 * A project's saved views through HTTP (D-377, plan G1.V): `projects/:projectId/views` and what hangs off it. Who may ask is
 * settled by the core's read of the membership, outside the module's share, as every route of projects does; a write then
 * passes the one rule of `../write-rule.ts` (D-371) before its body is read: a guest, and an archived project, are refused
 * whatever the body says.
 *
 * The list is read in parallel with the project's snapshot, never inside it, so a failure here leaves the standard views
 * working; it carries an `ETag` of its own content as the snapshot does, `private, no-cache`, so a read on focus is answered
 * `304` while nothing the caller would be sent changed.
 */
import { createHash } from 'node:crypto';
import {
  CreateSavedViewRequest,
  DuplicateSavedViewRequest,
  PutViewDefaultRequest,
  ReorderSavedViewsRequest,
  UpdateSavedViewRequest,
  type ProjectViews,
  type SavedView,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn, snapshotOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireWriter } from '../item-row';
import { requireProjectInUse } from '../write-rule';
import { etagOf, holdsValidator } from '../snapshot';
import {
  createSavedView,
  deleteSavedView,
  duplicateSavedView,
  projectViews,
  putViewDefault,
  reorderSavedViews,
  shareSavedView,
  unshareSavedView,
  updateSavedView,
  type MadeView,
} from '../saved-views';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** What the list answers: the views, or nothing (`304`) while the reader's copy is the one. */
export type ViewsAnswer =
  | { readonly status: 200; readonly etag: string; readonly body: ProjectViews }
  | { readonly status: 304; readonly etag: string };

export const VIEWS_CACHE_CONTROL = 'private, no-cache';

/** The validator of an answer: a hash of exactly what the caller is sent, their personal views and their default with it. */
const validatorOf = (views: ProjectViews): string =>
  createHash('sha256').update(JSON.stringify(views)).digest('hex').slice(0, 32);

/** `GET …/projects/:projectId/views` — the shared views, the caller's own, and the defaults; read in an archived project too. */
export const getProjectViews = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
): Promise<ViewsAnswer> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const views = await snapshotOn(database)(
    async (transaction) => await projectViews(transaction, context, projectId),
  );
  const validator = validatorOf(views);
  const etag = etagOf(validator);
  return holdsValidator(request.headers.get('if-none-match'), validator)
    ? { status: 304, etag }
    : { status: 200, etag, body: views };
};

/**
 * A write of the project's views: a live session, a writer (no guest), a project in use (not archived), then the write, all in
 * one transaction. The body is read against its contract only after the refusals that do not depend on it.
 */
const writeViews = async <Answer>(
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireProjectInUse(transaction, context, projectId);
    return await write(transaction, context);
  });
};

/** `POST …/views` — `201` with the view made, `200` with the one the same id made before. */
export const postSavedView = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<MadeView> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(CreateSavedViewRequest, body, IN_CHARACTERS);
    return await createSavedView(transaction, dependencies.clock, context, projectId, input);
  });

/** `PATCH …/views/:viewId` — the view as it is now. */
export const patchSavedView = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  viewId: string,
  body: unknown,
): Promise<SavedView> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(UpdateSavedViewRequest, body, IN_CHARACTERS);
    return await updateSavedView(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      viewId,
      input,
    );
  });

/** `POST …/views/:viewId/duplicate` — `201` with the caller's personal copy, `200` with the one the same id made before. */
export const postSavedViewCopy = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  viewId: string,
  body: unknown,
): Promise<MadeView> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(DuplicateSavedViewRequest, body, IN_CHARACTERS);
    return await duplicateSavedView(
      transaction,
      dependencies.clock,
      context,
      projectId,
      viewId,
      input,
    );
  });

/** `PUT …/views/:viewId/shared` shares a personal view; `DELETE` makes a shared one personal. The caller's views as they now stand. */
export const putSavedViewShared = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  viewId: string,
  shared: boolean,
): Promise<ProjectViews> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) =>
    shared
      ? await shareSavedView(transaction, dependencies.clock, context, projectId, viewId)
      : await unshareSavedView(
          transaction,
          dependencies.clock,
          context,
          dependencies.permissions,
          projectId,
          viewId,
        ),
  );

/** `DELETE …/views/:viewId` — `204`. */
export const removeSavedView = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  viewId: string,
): Promise<void> => {
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    await deleteSavedView(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      viewId,
    );
  });
};

/** `PUT …/views/order` — one part in its new order; the caller's views as they now stand. */
export const putSavedViewOrder = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectViews> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(ReorderSavedViewsRequest, body);
    return await reorderSavedViews(
      transaction,
      context,
      dependencies.permissions,
      projectId,
      input,
    );
  });

/** `PUT …/views/default` — the caller's default or the project's; the caller's views as they now stand. */
export const putProjectViewDefault = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectViews> =>
  await writeViews(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(PutViewDefaultRequest, body);
    return await putViewDefault(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      input,
    );
  });
