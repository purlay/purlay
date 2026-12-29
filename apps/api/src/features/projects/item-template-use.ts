/**
 * Items made from a template (D-516): the item itself and what is under it, as the project stands now, in one make
 * (`make-items.ts`), so all of them or none.
 *
 * - **Who.** Any member, by the rules of a make: one that holds others is its project's lead's to make. A guest makes nothing and
 *   an archived project takes nothing (the routes', and the make's again under the project's row).
 * - **What it makes** is the template's, the person's choices in its place for the item itself (`item-template-make.ts`).
 * - **A day** is counted from today in the workspace's zone, as it was when the template was made of an item.
 * - **Once.** The item is made under the id the client gave it, so a request sent again finds what it made: by the trail, which says
 *   of every item a use made which template and which use it was. Any other item under that id is another's, its maker's own too.
 * - **Locks** (`lock-order.ts`): the workspace's row; what the template needs held (`fittedUnderLocks`); then the make, which asks for
 *   the same again.
 */
import {
  isMessageIdShape,
  type MadeFromItemTemplate,
  type UseItemTemplateRequest,
  type WorkItem,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { personMaking } from './item-maker';
import { ITEM_COLUMNS, invalid, toWorkItem } from './item-row';
import { workspaceDay } from './item-template-ground';
import { fittedUnderLocks, itemsOfDefinition } from './item-template-make';
import { madeByUse, trailOfUse } from './item-trail';
import { storedTemplate } from './item-templates';
import { liveItems } from './live-items';
import { lockWorkspace } from './lock-order';
import { createWorkItems } from './make-items';
import type { ProjectsTx } from './schema';

/** What a use answers: the items, whether this request made them (`201`) or found them made (`200`), and the notices to announce. */
export interface UsedTemplate {
  readonly answer: MadeFromItemTemplate;
  readonly made: boolean;
  readonly told: readonly WrittenNotice[];
}

/**
 * What the same request made before, its answer lost, as it is now: a parent before what it holds, each level in the project's order,
 * and only what is still in this project. `null` for none. An id that is any other item's is `null` as well, one its own maker made
 * by hand or by another template too: the make meets it on its key and refuses it there, at one place and in one order whatever
 * holds it, so the answer never says whether that is here, in the trash or in another workspace.
 */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  templateId: string,
  id: string,
): Promise<WorkItem[] | null> => {
  const first = await transaction
    .selectFrom(liveItems())
    .select(['id', 'created_at'])
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (first === undefined) return null;
  const ids = await madeByUse(transaction, context, templateId, first);
  if (ids.length === 0) return null;
  const rows = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', 'in', ids)
    .where('project_id', '=', projectId)
    .orderBy('depth')
    .orderBy('number')
    .execute();
  return rows.map(toWorkItem);
};

export const makeFromItemTemplate = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  templateId: string,
  { id, ...choices }: UseItemTemplateRequest,
  inbox: NotificationSink,
): Promise<UsedTemplate> => {
  // Lists of items are read in the order of their ids.
  if (!isMessageIdShape(id)) throw invalid('id', 'Give the item a UUIDv7 as its id.');
  if (choices.bodyFormat !== undefined && choices.body === undefined)
    throw invalid('bodyFormat', 'Give the body this format is for.');
  // What was gone of it was said when it was read, and by the answer that was lost.
  const found = async (): Promise<UsedTemplate | null> => {
    const items = await madeBefore(transaction, context, projectId, templateId, id);
    return items === null ? null : { answer: { items, left: [] }, made: false, told: [] };
  };
  // Whatever became of the template since, and before anything is held: a repeat keeps nobody's make waiting.
  const before = await found();
  if (before !== null) return before;
  // As every make takes it: of one request sent twice at once the second waits here, and finds what the first made.
  await lockWorkspace(transaction, context);
  const meanwhile = await found();
  if (meanwhile !== null) return meanwhile;
  const stored = await storedTemplate(transaction, projectId, templateId);
  const maker = personMaking(context, permissions, inbox);
  const fitted = await fittedUnderLocks(transaction, maker, projectId, stored, choices);
  const now = clock.now();
  const day = await workspaceDay(transaction, context, now);
  const { items, told } = await createWorkItems(
    transaction,
    clock,
    maker,
    itemsOfDefinition(fitted, { id, choices, day, now, trail: trailOfUse(templateId, id) }),
  );
  return { answer: { items: [...items], left: [...fitted.left] }, made: true, told };
};
