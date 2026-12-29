/**
 * A project's own fields through HTTP (D-457): `projects/:projectId/fields` and what hangs off it, a field's options among it. Who
 * may ask is settled by the core's read of the membership, outside the module's share, as every route of projects does; a write
 * then passes the one rule of `../write-rule.ts` (D-371) before its body is read: a guest, and an archived project, are refused
 * whatever the body says. Whether the caller steers the project (its lead, an owner or an admin) is `../fields.ts`', under the
 * project's row. The fields are read with the project's snapshot (`snapshot.ts`), which a guest reads too; there is no list of
 * their own.
 */
import {
  CreateFieldOptionRequest,
  CreateProjectFieldRequest,
  ReorderFieldOptionsRequest,
  ReorderProjectFieldsRequest,
  UpdateFieldOptionRequest,
  UpdateProjectFieldRequest,
  type ProjectField,
  type ProjectFieldOption,
  type ProjectFields,
} from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import { projectChangedPublications, publishAfterCommit } from '../../../platform/events';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireWriter } from '../item-row';
import { projectAudience } from '../project-audience';
import { requireProjectInUse } from '../write-rule';
import {
  createField,
  createOption,
  deleteField,
  deleteOption,
  reorderFields,
  reorderOptions,
  updateField,
  updateOption,
  type Made,
} from '../fields';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/**
 * A write of the project's fields: a live session, a writer (no guest), a project in use (not archived), then the write, all in
 * one transaction. The body is read against its contract only after the refusals that do not depend on it. Once committed,
 * whoever sees the project is told it changed (D-514), unless `changed` says the answer is of an earlier write.
 */
const writeFields = async <Answer>(
  { auth, database, clock, bus, log }: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
  {
    changed = (): boolean => true,
    what = 'fields',
  }: {
    readonly changed?: (answer: Answer) => boolean;
    /** `values` for a write that changes items' values too: a delete takes them with it, by the database's keys. */
    readonly what?: 'fields' | 'values';
  } = {},
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { answer, told } = await atomicallyIn(
    database,
    clock,
    sessionId,
    context,
    async (transaction) => {
      await requireProjectInUse(transaction, context, projectId);
      const answer = await write(transaction, context);
      const told = changed(answer) ? await projectAudience(transaction, context.workspaceId) : [];
      return { answer, told };
    },
  );
  await publishAfterCommit(log, [
    projectChangedPublications(bus, clock, told, context.workspaceId, projectId, what),
  ]);
  return answer;
};

/** A make sent again answers what the first one made, and changes nothing. */
const madeNow = (answer: Made<unknown>): boolean => answer.made;

/** `POST …/fields` — `201` with the field made, `200` with the one the same id made before. */
export const postField = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<Made<ProjectField>> =>
  await writeFields(
    dependencies,
    request,
    workspaceId,
    projectId,
    async (transaction, context) => {
      const input = validated(CreateProjectFieldRequest, body, IN_CHARACTERS);
      return await createField(
        transaction,
        dependencies.clock,
        context,
        dependencies.permissions,
        projectId,
        input,
      );
    },
    { changed: madeNow },
  );

/** `PATCH …/fields/:fieldId` — the field as it is now. */
export const patchField = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
  body: unknown,
): Promise<ProjectField> =>
  await writeFields(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(UpdateProjectFieldRequest, body, IN_CHARACTERS);
    return await updateField(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      fieldId,
      input,
    );
  });

/** `DELETE …/fields/:fieldId` — `204`. */
export const removeField = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
): Promise<void> => {
  const write = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
    await deleteField(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      fieldId,
    );
  };
  await writeFields(dependencies, request, workspaceId, projectId, write, { what: 'values' });
};

/** `PUT …/fields/order` — every field in its new order; the fields as they now stand. */
export const putFieldOrder = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  body: unknown,
): Promise<ProjectFields> =>
  await writeFields(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(ReorderProjectFieldsRequest, body);
    return await reorderFields(transaction, context, dependencies.permissions, projectId, input);
  });

/** `POST …/fields/:fieldId/options` — `201` with the option made, `200` with the one the same id made before. */
export const postFieldOption = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
  body: unknown,
): Promise<Made<ProjectFieldOption>> =>
  await writeFields(
    dependencies,
    request,
    workspaceId,
    projectId,
    async (transaction, context) => {
      const input = validated(CreateFieldOptionRequest, body, IN_CHARACTERS);
      return await createOption(
        transaction,
        dependencies.clock,
        context,
        dependencies.permissions,
        projectId,
        fieldId,
        input,
      );
    },
    { changed: madeNow },
  );

/** `PATCH …/fields/:fieldId/options/:optionId` — the option as it is now. */
export const patchFieldOption = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
  optionId: string,
  body: unknown,
): Promise<ProjectFieldOption> =>
  await writeFields(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(UpdateFieldOptionRequest, body, IN_CHARACTERS);
    return await updateOption(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      fieldId,
      optionId,
      input,
    );
  });

/** `DELETE …/fields/:fieldId/options/:optionId` — `204`. */
export const removeFieldOption = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
  optionId: string,
): Promise<void> => {
  const write = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
    await deleteOption(
      transaction,
      dependencies.clock,
      context,
      dependencies.permissions,
      projectId,
      fieldId,
      optionId,
    );
  };
  await writeFields(dependencies, request, workspaceId, projectId, write, { what: 'values' });
};

/** `PUT …/fields/:fieldId/options/order` — every option in its new order; the field as it now stands. */
export const putFieldOptionOrder = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  fieldId: string,
  body: unknown,
): Promise<ProjectField> =>
  await writeFields(dependencies, request, workspaceId, projectId, async (transaction, context) => {
    const input = validated(ReorderFieldOptionsRequest, body);
    return await reorderOptions(
      transaction,
      context,
      dependencies.permissions,
      projectId,
      fieldId,
      input,
    );
  });
