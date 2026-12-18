/**
 * A project's labels through HTTP (D-439): `projects/:projectId/labels` and what hangs off it. Who may ask is settled by the core's
 * read of the membership, outside the module's share, as every route of projects does; a write then passes the one rule of
 * `../write-rule.ts` (D-371) before its body is read: a guest, and an archived project, are refused whatever the body says. The
 * labels are read with the project's snapshot (`snapshot.ts`), which a guest reads too; there is no list of their own.
 */
import {
  CreateProjectLabelRequest,
  ReorderProjectLabelsRequest,
  UpdateProjectLabelRequest,
  type ProjectLabel,
  type ProjectLabels,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireWriter } from '../item-row';
import { requireProjectInUse } from '../write-rule';
import { createLabel, deleteLabel, reorderLabels, updateLabel, type MadeLabel } from '../labels';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/**
 * A write of the project's labels: a live session, a writer (no guest), a project in use (not archived), then the write, all in
 * one transaction. The body is read against its contract only after the refusals that do not depend on it.
 */
const writeLabels = async <Answer>(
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

/** `POST …/labels` — `201` with the label made, `200` with the one the same id made before. */
export const postLabel = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<MadeLabel> =>
  await writeLabels(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(CreateProjectLabelRequest, body, IN_CHARACTERS);
    return await createLabel(transaction, dependencies.clock, context, projectId, input);
  });

/** `PATCH …/labels/:labelId` — the label as it is now. */
export const patchLabel = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  labelId: string,
  body: unknown,
): Promise<ProjectLabel> =>
  await writeLabels(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(UpdateProjectLabelRequest, body, IN_CHARACTERS);
    return await updateLabel(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      labelId,
      input,
    );
  });

/** `DELETE …/labels/:labelId` — `204`. */
export const removeLabel = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  labelId: string,
): Promise<void> => {
  await writeLabels(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    await deleteLabel(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      labelId,
    );
  });
};

/** `PUT …/labels/order` — every label in its new order; the labels as they now stand. */
export const putLabelOrder = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectLabels> =>
  await writeLabels(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(ReorderProjectLabelsRequest, body);
    return await reorderLabels(transaction, context, dependencies.permissions, projectId, input);
  });
