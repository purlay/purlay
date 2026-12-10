/**
 * Item references through HTTP (D-388): `work-item-references?ids=` (what a reader is told of the items a text refers to),
 * `work-item-reference-candidates?q=` (what a picker offers) and `work-items/:itemId/mentions` (the item's "Mentioned in" from
 * projects). Reads only: who may ask is the guard's, which turns away whoever may not open projects as a path nobody has.
 */
import {
  ItemMentionQuery,
  ReferenceCandidatesQuery,
  ReferencedItemsQuery,
  type ItemMentionPage,
  type ReferencedItems,
} from '@purlay/types';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { requireItemId } from '../item-row';
import { itemMentionsOf, referenceCandidates, referencedItems } from '../references';
import type { ProjectsDb } from '../schema';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

export const getReferencedItems = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<ReferencedItems> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const query = validated(ReferencedItemsQuery, queryOf(new URL(request.url)));
  return {
    data: [...(await referencedItems(database, context.workspaceId, query.ids.split(',')))],
  };
};

export const getReferenceCandidates = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
): Promise<ReferencedItems> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  const query = validated(ReferenceCandidatesQuery, queryOf(new URL(request.url)));
  return { data: [...(await referenceCandidates(database, context, query.q))] };
};

export const getItemMentions = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<ItemMentionPage> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireItemId(itemId);
  const query = validated(ItemMentionQuery, queryOf(new URL(request.url), { numbers: ['limit'] }));
  return await itemMentionsOf(database, context, itemId, query);
};
