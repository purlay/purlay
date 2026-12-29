/**
 * Items made from a template (D-516): the item itself and what is under it, as the project stands now, in one make
 * (`make-items.ts`), so all of them or none.
 *
 * - **Who.** Any member, by the rules of a make: one that holds others is its project's lead's to make. A guest makes nothing and
 *   an archived project takes nothing (the routes', and the make's again under the project's row).
 * - **The person's choices win** over the template for the item itself, `null` for none, and are held to a make's rules: one that
 *   is not the project's is refused. What the template names that is gone is never refused but left out, and said (`left`).
 * - **A reference** in the template's words to an item deleted since stays in them, as after an edit of an item: it is drawn as its
 *   label, and nothing is written for it.
 * - **A day** is counted from today in the workspace's zone, as it was when the template was made of an item.
 * - **Once.** The item is made under the id the client gave it, so a request sent again finds what it made: by the trail, which says
 *   of every item a use made which template and which use it was. Any other item under that id is another's, its maker's own too.
 * - **Locks** (`lock-order.ts`): the workspace's row; everybody the template names, by id; the project's row for no key update,
 *   under which its types, statuses, labels and fields stay as they are read here; then the make, which asks for the same again.
 */
import {
  addDays,
  isMessageIdShape,
  messageIdAt,
  type FieldKind,
  type FieldValue,
  type ItemTemplateDefinition,
  type ItemTemplateLeft,
  type ItemTemplateNode,
  type MadeFromItemTemplate,
  type UseItemTemplateRequest,
  type WorkItem,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import { assignableAmong } from './assignable';
import { peopleNamedIn } from './item-fields';
import { ITEM_COLUMNS, invalid, toWorkItem } from './item-row';
import { fitTemplate, type TemplateGround } from './item-template-fit';
import { partsOf, workspaceDay } from './item-template-ground';
import { madeByUse, trailOfUse } from './item-trail';
import { storedTemplate } from './item-templates';
import { liveItems } from './live-items';
import { holdProjects, lockWorkspace } from './lock-order';
import { createWorkItems, type ItemToMake } from './make-items';
import { descriptionReferences } from './references';
import type { ProjectsTx } from './schema';

/** What the person chose for the item itself. */
type Choices = Omit<UseItemTemplateRequest, 'id'>;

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

/** The template without what the person chose in its place, so that what was gone of it is not said to be missed. */
const withoutChosen = (
  { items: [root, ...under], ...definition }: ItemTemplateDefinition,
  choices: Choices,
  types: TemplateGround['types'],
): ItemTemplateDefinition => {
  if (root === undefined) throw new Error('a template makes at least one item');
  const { statusId, assigneeId, ...rest } = root;
  const chosen = types.find((type) => type.id === choices.typeId);
  if (choices.typeId !== undefined && chosen === undefined)
    throw invalid('typeId', 'Choose a type of this project.');
  return {
    ...definition,
    contains: chosen?.contains ?? definition.contains,
    items: [
      {
        ...rest,
        typeId: chosen?.id ?? rest.typeId,
        ...(statusId === undefined || choices.statusId !== undefined ? {} : { statusId }),
        ...(assigneeId === undefined || choices.assigneeId !== undefined ? {} : { assigneeId }),
      },
      ...under,
    ],
  };
};

const daysFrom = (
  today: string,
  values: Readonly<Record<string, FieldValue>>,
  fields: ReadonlyMap<string, { readonly kind: FieldKind }>,
): Record<string, FieldValue> =>
  Object.fromEntries(
    Object.entries(values).map(([fieldId, value]) => [
      fieldId,
      fields.get(fieldId)?.kind === 'date' ? addDays(today, Number(value)) : value,
    ]),
  );

/** What the person gave for the item itself. A body without a format is plain, as a make's is. */
const choicesOf = ({ body, bodyFormat, ...given }: Choices): Partial<ItemToMake['input']> => ({
  ...given,
  ...(body === undefined ? {} : { body, bodyFormat: bodyFormat ?? 'plain' }),
});

/** The items to make: the template's, fitted to the project, the first under the id given and with the person's choices. */
const itemsOf = (
  projectId: string,
  templateId: string,
  nodes: readonly ItemTemplateNode[],
  id: string,
  choices: Choices,
  {
    now,
    today,
    fields,
  }: { readonly now: Date; readonly today: string } & Pick<TemplateGround, 'fields'>,
): readonly [ItemToMake, ...ItemToMake[]] => {
  const ids = new Map(nodes.map(({ key }, at) => [key, at === 0 ? id : messageIdAt(now, at)]));
  const [root, ...under] = nodes.map((node, at): ItemToMake => {
    const parentId = node.parentKey === undefined ? undefined : ids.get(node.parentKey);
    return {
      id: ids.get(node.key) ?? '',
      input: {
        projectId,
        title: node.title,
        typeId: node.typeId,
        ...(node.statusId === undefined ? {} : { statusId: node.statusId }),
        ...(parentId === undefined ? {} : { parentId }),
        priority: node.priority,
        ...(node.estimateMinutes === undefined ? {} : { estimateMinutes: node.estimateMinutes }),
        body: node.body,
        bodyFormat: node.bodyFormat,
        labelIds: node.labelIds,
        fieldValues: daysFrom(today, node.fieldValues, fields),
        ...(node.assigneeId === undefined ? {} : { assigneeId: node.assigneeId }),
        ...(node.startOffsetDays === undefined
          ? {}
          : { startsOn: addDays(today, node.startOffsetDays) }),
        ...(node.dueOffsetDays === undefined ? {} : { dueOn: addDays(today, node.dueOffsetDays) }),
        ...(at === 0 ? choicesOf(choices) : {}),
      },
      copied: new Set(descriptionReferences(node.body, node.bodyFormat)),
      trail: trailOfUse(templateId, id),
    };
  });
  if (root === undefined) throw new Error('a template makes at least one item');
  return [root, ...under];
};

/** The template as the project stands, held: what is made of it, and what of it is gone. */
const fittedUnderLocks = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  stored: ItemTemplateDefinition,
  choices: Choices,
): Promise<{
  readonly nodes: readonly ItemTemplateNode[];
  readonly left: readonly ItemTemplateLeft[];
  readonly fields: TemplateGround['fields'];
}> => {
  // Everybody it names, and whom the person chose, before the project (level 1): the make then asks for nobody new.
  const people = await assignableAmong(transaction, context.workspaceId, [
    ...new Set([
      ...[choices.assigneeId, ...stored.items.map(({ assigneeId }) => assigneeId)].filter(
        (id) => id !== undefined && id !== null,
      ),
      ...(await peopleNamedIn(
        transaction,
        context,
        ...stored.items.map(({ fieldValues }) => fieldValues),
      )),
    ]),
  ]);
  await holdProjects(transaction, context, [], projectId);
  const parts = await partsOf(transaction, projectId);
  const { definition, left, untyped } = fitTemplate(withoutChosen(stored, choices, parts.types), {
    ...parts,
    people,
  });
  if (untyped)
    throw invalid(
      'typeId',
      definition.contains
        ? 'This project has no type of item that holds others.'
        : 'This project has no type of item that holds no others.',
    );
  return { nodes: definition.items, left, fields: parts.fields };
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
  const { nodes, left, fields } = await fittedUnderLocks(
    transaction,
    context,
    projectId,
    stored,
    choices,
  );
  const now = clock.now();
  const today = await workspaceDay(transaction, context, now);
  const { items, told } = await createWorkItems(
    transaction,
    clock,
    context,
    permissions,
    itemsOf(projectId, templateId, nodes, id, choices, { now, today, fields }),
    inbox,
  );
  return { answer: { items: [...items], left: [...left] }, made: true, told };
};
