/**
 * Links between items through HTTP (plan G2, design §6.12, §6.20): `work-items/:itemId/links` (an item's Dependencies, a link
 * made from it) and `work-item-links/:linkId` (a link removed). Who may ask is settled by the core's read of the membership,
 * outside the module's share, as the items' routes do; a write then passes the one rule of `../write-rule.ts` (D-371) for both
 * of its items before its body is read: a guest, and an item of an archived project at either end, are refused whatever the
 * body says. Only then is a removal weighed against who may take away a link that holds open work back (`../links.ts`, D-378).
 */
import { CreateWorkItemLinkRequest, type WorkItemLink, type WorkItemLinks } from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { validated } from '../../../ingress/http/validate';
import { requireWriter } from '../item-row';
import { createLink, deleteLink, linkEnds, linksOfItemRead } from '../links';
import type { ProjectsDb } from '../schema';
import { idIn, requireItemInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

export const getWorkItemLinks = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItemLinks> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await linksOfItemRead(transaction, context, itemId),
  );
};

export const postWorkItemLink = async (
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<WorkItemLink> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireItemInUse(transaction, context, itemId);
    const other = idIn(body, 'otherId');
    if (other !== null) await requireItemInUse(transaction, context, other);
    const input = validated(CreateWorkItemLinkRequest, body);
    return await createLink(transaction, clock, context, itemId, input);
  });
};

export const removeWorkItemLink = async (
  { auth, database, clock, permissions }: Dependencies,
  request: Request,
  workspaceId: string,
  linkId: string,
): Promise<void> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    const link = await linkEnds(transaction, context, linkId);
    if (link !== undefined) {
      await requireItemInUse(transaction, context, link.source_id);
      await requireItemInUse(transaction, context, link.target_id);
    }
    await deleteLink(transaction, clock, context, permissions, linkId);
  });
};
