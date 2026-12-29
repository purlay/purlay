/**
 * A project's item templates through HTTP (D-516): `projects/:projectId/item-templates` and what hangs off it. Who may ask is
 * settled by the core's read of the membership, outside the module's share, as every route of projects does. A guest sees none:
 * a guest makes no items. A write then passes the one rule of `../write-rule.ts` (D-371) before its body is read; whether the
 * caller steers the project is `../item-templates.ts`', under the project's row. An archived project's are read and not changed.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  CreateItemTemplateRequest,
  ReorderItemTemplatesRequest,
  UpdateItemTemplateRequest,
  UseItemTemplateRequest,
  writeCostOfItems,
} from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import {
  requireFullMembership,
  requireWorkspaceMembership,
  type WorkspaceContext,
} from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import {
  createItemTemplate,
  deleteItemTemplate,
  itemTemplate,
  itemTemplates,
  reorderItemTemplates,
  updateItemTemplate,
} from '../item-templates';
import { makeFromItemTemplate, type UsedTemplate } from '../item-template-use';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireProjectInUse } from '../write-rule';
import { withRoomToPlace } from './handlers';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

const GUEST_REFUSAL = 'A guest makes no items, so has no templates to make them from.';

/** The caller: a live session of a full member of the workspace. */
const requireMember = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<{
  readonly userId: string;
  readonly sessionId: string;
  readonly context: WorkspaceContext;
}> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireFullMembership(context, GUEST_REFUSAL);
  return { userId, sessionId, context };
};

/** A read of the templates, in one snapshot of the database: a template and the project it is fitted to are of one moment. */
const readTemplates = async <Answer>(
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  read: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { context } = await requireMember(dependencies, request, workspaceId);
  return await snapshotOn(dependencies.database)(
    async (transaction) => await read(transaction, context),
  );
};

/** A write of the templates: a member, a project in use, then the write, all in one transaction through the workspace's gate. */
const writeTemplates = async <Answer>(
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  projectId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { sessionId, context } = await requireMember(dependencies, request, workspaceId);
  const { database, clock } = dependencies;
  return await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
    await requireProjectInUse(transaction, context, projectId);
    return await write(transaction, context);
  });
};

/**
 * Items made from a template: charged by how many it makes, read before the write as a list reads them, then one transaction, run
 * again when the siblings' order had no room; then the people given an item are told.
 */
const useTemplate = async (
  dependencies: Dependencies,
  request: Request,
  {
    workspaceId,
    projectId,
    templateId,
  }: { readonly workspaceId: string; readonly projectId: string; readonly templateId: string },
  body: unknown,
): Promise<UsedTemplate> => {
  const { userId, sessionId, context } = await requireMember(dependencies, request, workspaceId);
  const { database, clock, inbox, permissions, chargeWrite } = dependencies;
  const choices = validated(UseItemTemplateRequest, body, IN_CHARACTERS);
  const { templates } = await snapshotOn(database)(
    async (transaction) => await itemTemplates(transaction, context, projectId),
  );
  const under = templates.find(({ id }) => id === templateId)?.itemsUnder ?? 0;
  await chargeWrite(userId, writeCostOfItems(under + 1));
  const used = await withRoomToPlace(
    database,
    context,
    async () =>
      await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
        await requireProjectInUse(transaction, context, projectId);
        return await makeFromItemTemplate(
          transaction,
          clock,
          context,
          permissions,
          projectId,
          templateId,
          choices,
          inbox,
        );
      }),
  );
  await inbox.announce(used.told);
  return used;
};

export const itemTemplateRoutes = (dependencies: Dependencies): AnyElysia => {
  const { clock, permissions } = dependencies;
  return new Elysia()
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates',
      async ({ request, params: { workspaceId, projectId } }) =>
        await readTemplates(
          dependencies,
          request,
          workspaceId,
          async (transaction, context) => await itemTemplates(transaction, context, projectId),
        ),
    )
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates/:templateId',
      async ({ request, params: { workspaceId, projectId, templateId } }) =>
        await readTemplates(
          dependencies,
          request,
          workspaceId,
          async (transaction, context) =>
            await itemTemplate(transaction, context, projectId, templateId),
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates',
      async ({ request, params: { workspaceId, projectId }, body, set }) => {
        const { template, made } = await writeTemplates(
          dependencies,
          request,
          workspaceId,
          projectId,
          async (transaction, context) => {
            const input = validated(CreateItemTemplateRequest, body, IN_CHARACTERS);
            return await createItemTemplate(
              transaction,
              clock,
              context,
              permissions,
              projectId,
              input,
            );
          },
        );
        set.status = made ? 201 : 200;
        return template;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates/:templateId/items',
      async ({ request, params, body, set }) => {
        const { answer, made } = await useTemplate(dependencies, request, params, body);
        set.status = made ? 201 : 200;
        return answer;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates/order',
      async ({ request, params: { workspaceId, projectId }, body }) =>
        await writeTemplates(
          dependencies,
          request,
          workspaceId,
          projectId,
          async (transaction, context) => {
            const input = validated(ReorderItemTemplatesRequest, body);
            return await reorderItemTemplates(transaction, context, permissions, projectId, input);
          },
        ),
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates/:templateId',
      async ({ request, params: { workspaceId, projectId, templateId }, body }) =>
        await writeTemplates(
          dependencies,
          request,
          workspaceId,
          projectId,
          async (transaction, context) => {
            const input = validated(UpdateItemTemplateRequest, body, IN_CHARACTERS);
            return await updateItemTemplate(
              transaction,
              clock,
              context,
              permissions,
              projectId,
              templateId,
              input,
            );
          },
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/item-templates/:templateId',
      async ({ request, params: { workspaceId, projectId, templateId }, set }) => {
        await writeTemplates(
          dependencies,
          request,
          workspaceId,
          projectId,
          async (transaction, context) => {
            await deleteItemTemplate(
              transaction,
              clock,
              context,
              permissions,
              projectId,
              templateId,
            );
          },
        );
        set.status = 204;
        return null;
      },
    );
};
