/** What of a template its form changes (D-516), field by field, and what a save of some of them sends. */
import type {
  ItemTemplate,
  ItemTemplateDefinition,
  ItemTemplateNode,
  UpdateItemTemplateRequest,
  WorkItemPriority,
} from '@purlay/types';
import { savedViewName } from '@purlay/types';
import { begunForm, type ListField } from '../../../data/use-begun-form';
import type { DescriptionText } from '../description-editor';
import { itemItself } from './template-fill';

/**
 * A sub-item, in the template's order. A key says a place and not which sub-item stands there (`item-template-source.ts`): once
 * the template is replaced, another one has it.
 */
interface UnderField {
  readonly key: string;
  readonly parentKey: string | null;
  readonly title: string;
  /** What was written for a sub-item that is not there any more: shown as words, and never sent. */
  readonly homeless?: true;
}

export interface TemplateFields {
  readonly name: string;
  readonly title: string;
  readonly description: DescriptionText;
  readonly typeId: string;
  readonly statusId: string | null;
  readonly assigneeId: string | null;
  readonly priority: WorkItemPriority;
  readonly startAfter: number | null;
  readonly dueAfter: number | null;
  readonly under: readonly UnderField[];
}

/** Each field as the form calls it. */
export const FIELD_LABEL = {
  name: 'projects.itemTemplates.name',
  title: 'projects.newItem.title',
  description: 'projects.panel.description',
  typeId: 'projects.newItem.type',
  statusId: 'projects.panel.status',
  assigneeId: 'projects.panel.assignee',
  priority: 'projects.panel.priority',
  startAfter: 'projects.panel.start',
  dueAfter: 'projects.itemTemplates.dueAfter',
  under: 'projects.itemTemplates.underPart',
} as const satisfies Readonly<Record<keyof TemplateFields, string>>;

export const FIELDS = Object.keys(FIELD_LABEL) as readonly (keyof TemplateFields)[];

/** The sub-items the template has, without the words that have no place in it. */
export const placedOf = (under: readonly UnderField[]): readonly UnderField[] =>
  under.filter(({ homeless }) => homeless !== true);

const titleAt = (rows: readonly UnderField[], { key, parentKey }: UnderField): string | undefined =>
  placedOf(rows).find((row) => row.key === key && row.parentKey === parentKey)?.title;

/** The sub-items whose titles the person changed. */
export const retitled = (
  over: readonly UnderField[],
  mine: readonly UnderField[],
): readonly UnderField[] => placedOf(mine).filter((row) => titleAt(over, row) !== row.title);

/**
 * The titles the person changed, each on the sub-item it was written for: the one that stands where it stood, called what it
 * was called, or what the person calls it, for their own save. Every other one is kept as words without a place.
 */
const UNDER: ListField<readonly UnderField[]> = {
  lay: (over, mine, now) => {
    const homeless = mine.filter((row) => row.homeless === true);
    const home = new Map<string, string>();
    for (const row of retitled(over, mine)) {
      const there = titleAt(now, row);
      if (there !== undefined && (there === titleAt(over, row) || there === row.title.trim()))
        home.set(row.key, row.title);
      else homeless.push({ ...row, homeless: true });
    }
    return [...now.map((row) => ({ ...row, title: home.get(row.key) ?? row.title })), ...homeless];
  },
  // A title the save was made from is the saved one from here on, trimmed as it was sent.
  adopt: (mine, sent, saved) =>
    mine.map((row) =>
      row.homeless !== true && row.title === titleAt(sent, row)
        ? { ...row, title: titleAt(saved, row) ?? row.title }
        : row,
    ),
};

/** The form's words, kept by the template's id until they are saved or cleared (D-520). Nothing in it is secret. */
export const EDIT_TEMPLATE = begunForm<TemplateFields>(FIELDS, { under: UNDER });

export const fieldsOf = ({
  name,
  definition,
}: Pick<ItemTemplate, 'name' | 'definition'>): TemplateFields => {
  const node = itemItself(definition);
  return {
    name,
    title: node.title,
    description: { text: node.body, format: node.bodyFormat },
    typeId: node.typeId,
    statusId: node.statusId ?? null,
    assigneeId: node.assigneeId ?? null,
    priority: node.priority,
    startAfter: node.startOffsetDays ?? null,
    dueAfter: node.dueOffsetDays ?? null,
    under: definition.items
      .filter(({ key }) => key !== node.key)
      .map(({ key, parentKey, title }) => ({ key, parentKey: parentKey ?? null, title })),
  };
};

const nodeWith = (node: ItemTemplateNode, changes: Partial<TemplateFields>): ItemTemplateNode => {
  const { title, description, typeId, statusId, assigneeId, priority, startAfter, dueAfter } =
    changes;
  const next: ItemTemplateNode = {
    ...node,
    ...(title === undefined ? {} : { title: title.trim() }),
    ...(description === undefined
      ? {}
      : { body: description.text, bodyFormat: description.format }),
    ...(typeId === undefined ? {} : { typeId }),
    ...(statusId == null ? {} : { statusId }),
    ...(assigneeId == null ? {} : { assigneeId }),
    ...(priority === undefined ? {} : { priority }),
    ...(startAfter == null ? {} : { startOffsetDays: startAfter }),
    ...(dueAfter == null ? {} : { dueOffsetDays: dueAfter }),
  };
  if (assigneeId === null) delete next.assigneeId;
  if (startAfter === null) delete next.startOffsetDays;
  if (dueAfter === null) delete next.dueOffsetDays;
  return next;
};

/** What the template holds, with the person's changes in it and everything else as it is. */
const definitionWith = (
  definition: ItemTemplateDefinition,
  changes: Partial<TemplateFields>,
): ItemTemplateDefinition => {
  const itself = itemItself(definition).key;
  const titles = new Map(changes.under?.map(({ key, title }) => [key, title.trim()]));
  return {
    ...definition,
    items: definition.items.map((node) =>
      node.key === itself
        ? nodeWith(node, changes)
        : { ...node, title: titles.get(node.key) ?? node.title },
    ),
  };
};

/** Only what the person changed: a name somebody else gave meanwhile is not put back. */
export const requestOf = (
  template: ItemTemplate,
  { name, under = [], ...own }: Partial<TemplateFields>,
): Omit<UpdateItemTemplateRequest, 'expectedUpdatedAt'> => {
  const titles = retitled(fieldsOf(template).under, under);
  const held = { ...own, ...(titles.length === 0 ? {} : { under: titles }) };
  return {
    ...(name === undefined ? {} : { name: savedViewName(name) }),
    ...(Object.keys(held).length === 0
      ? {}
      : { definition: definitionWith(template.definition, held) }),
  };
};
