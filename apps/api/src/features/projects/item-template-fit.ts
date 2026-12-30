/**
 * A template's definition read against its project as it stands (D-516): what it names that is gone is left out and counted, so a
 * template that outlived a label or a person still reads, saves and makes. Pure: `item-templates.ts` reads the project.
 *
 * - **A type** gone, or one that no longer holds others where the item did, is the project's first of the same kind; the item
 *   under another is always of a kind that holds none. A project with no type of the kind has nothing to put there (`untyped`),
 *   which a write refuses: another kind would change what the item is and who may make it.
 * - **A status** gone, or done now, is left to the project's first open one.
 * - **A label, a field, an option, a person** is dropped; a multi-select keeps the options that remain.
 */
import {
  ITEM_TEMPLATE_DAYS_MAX,
  ITEM_TEMPLATE_LEFT_KINDS,
  fieldValueFits,
  type FieldKind,
  type FieldValue,
  type ItemTemplateDefinition,
  type ItemTemplateLeft,
  type ItemTemplateLeftKind,
  type ItemTemplateNode,
  type WorkItemState,
} from '@purlay/types';

/** What a definition may name in its project. */
export interface TemplateGround {
  /** In the project's order. */
  readonly types: readonly { readonly id: string; readonly contains: boolean }[];
  readonly statuses: readonly { readonly id: string; readonly category: WorkItemState }[];
  readonly labels: ReadonlySet<string>;
  readonly fields: ReadonlyMap<
    string,
    { readonly kind: FieldKind; readonly options: ReadonlySet<string> }
  >;
  /** Of the people the definition names, those who may be given an item. */
  readonly people: ReadonlySet<string>;
}

export interface FittedDefinition {
  readonly definition: ItemTemplateDefinition;
  readonly left: readonly ItemTemplateLeft[];
  /** The project has no type of the kind an item needs; its own type id stands in the definition. */
  readonly untyped: boolean;
  /** A value is none of its field's kind; it is left out. No write of the API's keeps one. */
  readonly misfit: boolean;
}

/** Everybody a definition names: whom its items are given to, and the values of the project's person fields. */
export const peopleNamedInTemplate = (
  definition: ItemTemplateDefinition,
  fields: TemplateGround['fields'],
): readonly string[] => [
  ...new Set(
    definition.items.flatMap(({ assigneeId, fieldValues }) => [
      ...(assigneeId === undefined ? [] : [assigneeId]),
      ...Object.entries(fieldValues).flatMap(([fieldId, value]) =>
        fields.get(fieldId)?.kind === 'person' && fieldValueFits('person', value)
          ? [String(value)]
          : [],
      ),
    ]),
  ),
];

/** Whether a value a template keeps is one of its field's kind: a day is kept as days after the day of use. */
const templateValueFits = (kind: FieldKind, value: FieldValue): boolean =>
  kind === 'date'
    ? typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= ITEM_TEMPLATE_DAYS_MAX
    : fieldValueFits(kind, value);

export const fitTemplate = (
  definition: ItemTemplateDefinition,
  ground: TemplateGround,
): FittedDefinition => {
  const counts = new Map<ItemTemplateLeftKind, number>();
  const leave = (kind: ItemTemplateLeftKind, count = 1): void => {
    if (count > 0) counts.set(kind, (counts.get(kind) ?? 0) + count);
  };
  let untyped = false;
  let misfit = false;

  const typeOf = (typeId: string, contains: boolean): string => {
    if (ground.types.some((type) => type.id === typeId && type.contains === contains))
      return typeId;
    leave('type');
    const instead = ground.types.find((type) => type.contains === contains);
    if (instead === undefined) untyped = true;
    return instead?.id ?? typeId;
  };

  const statusOf = (statusId: string | undefined): { statusId?: string } => {
    if (statusId === undefined) return {};
    if (ground.statuses.some(({ id, category }) => id === statusId && category === 'open'))
      return { statusId };
    leave('status');
    return {};
  };

  const personOf = (assigneeId: string | undefined): { assigneeId?: string } => {
    if (assigneeId === undefined) return {};
    if (ground.people.has(assigneeId)) return { assigneeId };
    leave('person');
    return {};
  };

  /** A value with what is gone taken out of it, or null for none left. */
  const valueOf = (fieldId: string, value: FieldValue): FieldValue | null => {
    const field = ground.fields.get(fieldId);
    if (field === undefined) {
      leave('field');
      return null;
    }
    if (!templateValueFits(field.kind, value)) {
      misfit = true;
      return null;
    }
    if (field.kind === 'person' && !ground.people.has(String(value))) {
      leave('person');
      return null;
    }
    if (field.kind === 'select' && !field.options.has(String(value))) {
      leave('option');
      return null;
    }
    if (!Array.isArray(value)) return value;
    const kept = value.filter((option) => field.options.has(option));
    leave('option', value.length - kept.length);
    return kept.length === 0 ? null : kept;
  };

  const nodeOf = (
    { statusId, assigneeId, ...node }: ItemTemplateNode,
    contains: boolean,
  ): ItemTemplateNode => {
    const labelIds = node.labelIds.filter((label) => ground.labels.has(label));
    leave('label', node.labelIds.length - labelIds.length);
    return {
      ...node,
      // Kept as an item's is, without the spaces at its edges, which its length does not count.
      title: node.title.trim(),
      typeId: typeOf(node.typeId, contains),
      ...statusOf(statusId),
      ...personOf(assigneeId),
      labelIds,
      fieldValues: Object.fromEntries(
        Object.entries(node.fieldValues).flatMap(([fieldId, value]) => {
          const kept = valueOf(fieldId, value);
          return kept === null ? [] : [[fieldId, kept]];
        }),
      ),
    };
  };

  const fitted: ItemTemplateDefinition = {
    v: 1,
    contains: definition.contains,
    items: definition.items.map((node, at) => nodeOf(node, at === 0 && definition.contains)),
  };
  return {
    definition: fitted,
    left: ITEM_TEMPLATE_LEFT_KINDS.flatMap((kind) => {
      const count = counts.get(kind);
      return count === undefined ? [] : [{ kind, count }];
    }),
    untyped,
    misfit,
  };
};

/** What a project with no type of the kind a template's item needs is told. */
export const noTypeOfKind = (contains: boolean): string =>
  contains
    ? 'This project has no type of item that holds others.'
    : 'This project has no type of item that holds no others.';
