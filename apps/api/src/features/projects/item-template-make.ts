/**
 * What a stored definition makes (D-516): fitted to its project as it stands, under the locks a make of it needs, and laid out as items
 * from a day on. For whatever makes items of a definition: a use of a template (`item-template-use.ts`), and an item that repeats
 * (D-521).
 *
 * - **What was chosen wins** over the definition for the item itself, `null` for none, and is held to a make's rules: one that is not
 *   the project's is refused. What the definition names that is gone is never refused but left out, and said (`left`).
 * - **A reference** in its words to an item deleted since stays in them, as after an edit of an item: it is drawn as its label, and
 *   nothing is written for it.
 * - **Locks** (`lock-order.ts`), the caller holding the workspace's row: everybody named, by id; the project's row for no key update,
 *   under which its types, statuses, labels and fields stay as they are read here. The make then asks for the same again.
 */
import {
  addDays,
  messageIdAt,
  type FieldKind,
  type FieldValue,
  type ItemTemplateDefinition,
  type ItemTemplateLeft,
  type ItemTemplateNode,
  type UseItemTemplateRequest,
} from '@purlay/types';
import { assignableAmong } from './assignable';
import { peopleNamedIn } from './item-fields';
import { absentOwner, type ItemMaker } from './item-maker';
import { invalid } from './item-row';
import { fitTemplate, type TemplateGround } from './item-template-fit';
import { partsOf } from './item-template-ground';
import { holdProjects } from './lock-order';
import type { ItemToMake } from './make-items';
import { descriptionReferences } from './references';
import type { ProjectsTx } from './schema';

/** What is chosen for the item itself, in the definition's place. */
export type Choices = Omit<UseItemTemplateRequest, 'id'>;

/** A definition as its project stands, held. */
interface FittedToProject {
  readonly projectId: string;
  readonly nodes: readonly ItemTemplateNode[];
  readonly left: readonly ItemTemplateLeft[];
  readonly fields: TemplateGround['fields'];
}

/** One making of a definition. */
interface Making {
  /** The item's own id; those under it take theirs from `now`. */
  readonly id: string;
  readonly choices: Choices;
  /** The day its days are counted from. */
  readonly day: string;
  readonly now: Date;
  /** What the trail says of each item: ids, never words. */
  readonly trail: Readonly<Record<string, string>>;
}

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
  day: string,
  values: Readonly<Record<string, FieldValue>>,
  fields: ReadonlyMap<string, { readonly kind: FieldKind }>,
): Record<string, FieldValue> =>
  Object.fromEntries(
    Object.entries(values).map(([fieldId, value]) => [
      fieldId,
      fields.get(fieldId)?.kind === 'date' ? addDays(day, Number(value)) : value,
    ]),
  );

/** What the person gave for the item itself. A body without a format is plain, as a make's is. */
const choicesOf = ({ body, bodyFormat, ...given }: Choices): Partial<ItemToMake['input']> => ({
  ...given,
  ...(body === undefined ? {} : { body, bodyFormat: bodyFormat ?? 'plain' }),
});

/** The items to make: the definition's, fitted to the project, the first under the id given and with what was chosen for it. */
export const itemsOfDefinition = (
  { projectId, nodes, fields }: FittedToProject,
  { id, choices, day, now, trail }: Making,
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
        fieldValues: daysFrom(day, node.fieldValues, fields),
        ...(node.assigneeId === undefined ? {} : { assigneeId: node.assigneeId }),
        ...(node.startOffsetDays === undefined
          ? {}
          : { startsOn: addDays(day, node.startOffsetDays) }),
        ...(node.dueOffsetDays === undefined ? {} : { dueOn: addDays(day, node.dueOffsetDays) }),
        ...(at === 0 ? choicesOf(choices) : {}),
      },
      copied: new Set(descriptionReferences(node.body, node.bodyFormat)),
      trail,
    };
  });
  if (root === undefined) throw new Error('a template makes at least one item');
  return [root, ...under];
};

/** Reads a definition against its project under the locks a make of it needs: what is made of it, and what of it is gone. */
export const fittedUnderLocks = async (
  transaction: ProjectsTx,
  maker: ItemMaker,
  projectId: string,
  stored: ItemTemplateDefinition,
  choices: Choices,
): Promise<FittedToProject> => {
  // Everybody it names, whom the person chose, and an owner who is not at work, before the project (level 1): the make then asks
  // for nobody new.
  const people = await assignableAmong(
    transaction,
    maker.workspaceId,
    [
      ...new Set([
        ...[
          absentOwner(maker),
          choices.assigneeId,
          ...stored.items.map(({ assigneeId }) => assigneeId),
        ].filter((id) => id !== undefined && id !== null),
        ...(await peopleNamedIn(
          transaction,
          maker,
          ...stored.items.map(({ fieldValues }) => fieldValues),
        )),
      ]),
    ],
    maker.userId === null ? 'not suspended' : 'suspended too',
  );
  await holdProjects(transaction, maker, [], projectId);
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
  return { projectId, nodes: definition.items, left, fields: parts.fields };
};
