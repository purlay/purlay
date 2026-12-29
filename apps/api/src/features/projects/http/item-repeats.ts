/**
 * A project's items that repeat through HTTP (D-521): `projects/:projectId/item-repeats`. Members read them and no guest does; an
 * archived project's are read and not changed (`members-only.ts`). Who of the members changes one is `../item-repeat-changes.ts`',
 * under the project's row.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { CreateItemRepeatRequest, UpdateItemRepeatRequest } from '@purlay/types';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import { createItemRepeat, deleteItemRepeat, updateItemRepeat } from '../item-repeat-changes';
import { itemRepeat, itemRepeats } from '../item-repeats';
import type { ProjectsDb } from '../schema';
import { readAsMember, writeAsMember } from './members-only';

const GUEST_REFUSAL = 'A guest makes no items, so sets none to repeat.';

export const itemRepeatRoutes = (dependencies: ModuleRouteDependencies<ProjectsDb>): AnyElysia => {
  const { clock, permissions } = dependencies;
  return new Elysia()
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/item-repeats',
      async ({ request, params: { workspaceId, projectId } }) =>
        await readAsMember(
          dependencies,
          request,
          workspaceId,
          GUEST_REFUSAL,
          async (transaction, context) => await itemRepeats(transaction, context, projectId),
        ),
    )
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/item-repeats/:repeatId',
      async ({ request, params: { workspaceId, projectId, repeatId } }) =>
        await readAsMember(
          dependencies,
          request,
          workspaceId,
          GUEST_REFUSAL,
          async (transaction, context) =>
            await itemRepeat(transaction, context, projectId, repeatId),
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/item-repeats',
      async ({ request, params: { workspaceId, projectId }, body, set }) => {
        const { repeat, made } = await writeAsMember(
          dependencies,
          request,
          workspaceId,
          GUEST_REFUSAL,
          projectId,
          async (transaction, context) => {
            const input = validated(CreateItemRepeatRequest, body);
            return await createItemRepeat(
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
        return repeat;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/item-repeats/:repeatId',
      async ({ request, params: { workspaceId, projectId, repeatId }, body }) =>
        await writeAsMember(
          dependencies,
          request,
          workspaceId,
          GUEST_REFUSAL,
          projectId,
          async (transaction, context) => {
            const input = validated(UpdateItemRepeatRequest, body, IN_CHARACTERS);
            return await updateItemRepeat(
              transaction,
              clock,
              context,
              permissions,
              projectId,
              repeatId,
              input,
            );
          },
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/item-repeats/:repeatId',
      async ({ request, params: { workspaceId, projectId, repeatId }, set }) => {
        await writeAsMember(
          dependencies,
          request,
          workspaceId,
          GUEST_REFUSAL,
          projectId,
          async (transaction, context) => {
            await deleteItemRepeat(transaction, clock, context, permissions, projectId, repeatId);
          },
        );
        set.status = 204;
        return null;
      },
    );
};
