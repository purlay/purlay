/**
 * `POST …/work-items/:itemId/duplicate` (D-526): a member's alone, charged by how many items it makes, read before the write; then
 * one transaction, run again when the siblings' order had no room; then the people given an item are told.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { DuplicateWorkItemRequest, writeCostOfItems } from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { validated } from '../../../ingress/http/validate';
import { snapshotOn } from '../../../platform/transactions';
import { copyWorkItem, itemsInBranch, type CopiedItem } from '../item-copy';
import type { ProjectsDb } from '../schema';
import { withRoomToPlace } from './handlers';
import { requireMember } from './members-only';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

const GUEST_REFUSAL = 'A guest makes no items, so copies none.';

const copyItem = async (
  dependencies: Dependencies,
  request: Request,
  { workspaceId, itemId }: { readonly workspaceId: string; readonly itemId: string },
  body: unknown,
): Promise<CopiedItem> => {
  const { userId, sessionId, context } = await requireMember(
    dependencies,
    request,
    workspaceId,
    GUEST_REFUSAL,
  );
  const { database, clock, inbox, permissions, chargeWrite } = dependencies;
  const input = validated(DuplicateWorkItemRequest, body);
  const count = input.subItems
    ? await snapshotOn(database)(
        async (transaction) => await itemsInBranch(transaction, context, itemId),
      )
    : 1;
  await chargeWrite(userId, writeCostOfItems(count));
  const copied = await withRoomToPlace(
    database,
    context,
    async () =>
      await atomicallyIn(
        database,
        clock,
        sessionId,
        context,
        async (transaction) =>
          await copyWorkItem(transaction, clock, context, permissions, itemId, input, inbox),
      ),
  );
  await inbox.announce(copied.told);
  return copied;
};

export const itemCopyRoutes = (dependencies: Dependencies): AnyElysia =>
  new Elysia().post(
    '/api/workspaces/:workspaceId/work-items/:itemId/duplicate',
    async ({ request, params, body, set }) => {
      const { answer, made } = await copyItem(dependencies, request, params, body);
      set.status = made ? 201 : 200;
      return answer;
    },
  );
