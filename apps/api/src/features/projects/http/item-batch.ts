/**
 * `POST …/work-items/batch` (D-535): a member's alone, charged by how many items it makes; then one transaction, run again when the
 * siblings' order had no room; then the people given an item are told, once each.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { CreateWorkItemsRequest, writeCostOfItems, type CreatedWorkItems } from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import { makeWorkItems, type MadeBatch } from '../item-batch';
import type { ProjectsDb } from '../schema';
import { withRoomToPlace } from './handlers';
import { requireMember } from './members-only';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

const GUEST_REFUSAL = 'A guest sees projects and changes nothing in them.';

const postItems = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  body: unknown,
): Promise<MadeBatch> => {
  const { userId, sessionId, context } = await requireMember(
    dependencies,
    request,
    workspaceId,
    GUEST_REFUSAL,
  );
  const { database, clock, inbox, permissions, chargeWrite } = dependencies;
  const input = validated(CreateWorkItemsRequest, body, IN_CHARACTERS);
  await chargeWrite(userId, writeCostOfItems(input.items.length));
  const batch = await withRoomToPlace(
    database,
    context,
    async () =>
      await atomicallyIn(
        database,
        clock,
        sessionId,
        context,
        async (transaction) =>
          await makeWorkItems(transaction, clock, context, permissions, input, inbox),
      ),
  );
  await inbox.announce(batch.told);
  return batch;
};

export const itemBatchRoutes = (dependencies: Dependencies): AnyElysia =>
  new Elysia().post(
    '/api/workspaces/:workspaceId/work-items/batch',
    async ({ request, params, body, set }): Promise<CreatedWorkItems> => {
      const { items, made } = await postItems(dependencies, request, params.workspaceId, body);
      set.status = made ? 201 : 200;
      return { items: [...items] };
    },
  );
