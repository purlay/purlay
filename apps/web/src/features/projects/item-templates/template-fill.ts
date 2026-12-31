/**
 * How a template fills the New item window (D-516), pure: what it puts in each field, what stays the person's when another is
 * chosen, and what is sent, which is only what differs from the template.
 */
import {
  addDays,
  startsAfter,
  type ItemTemplate,
  type ItemTemplateDefinition,
  type ItemTemplateNode,
  type UseItemTemplateRequest,
  type WorkItemBodyFormat,
  type WorkItemPriority,
} from '@purlay/types';

/** What the window's own fields hold; `null` in a type or a status is the project's default. */
export interface ItemWindowFields {
  readonly title: string;
  readonly body: string;
  /** How `body` is written: in the editor as Markdown, or in a field for a plain text the editor cannot hold (#3028). */
  readonly bodyFormat: WorkItemBodyFormat;
  readonly priority: WorkItemPriority;
  readonly assigneeId: string | null;
  readonly dueOn: string | null;
  readonly typeId: string | null;
  readonly statusId: string | null;
}

/** What a person writes of an item. */
export type ItemWords = Pick<ItemWindowFields, 'title' | 'body' | 'bodyFormat'>;

/** The item itself: the first of a definition, which has at least one. */
export const itemItself = (definition: ItemTemplateDefinition): ItemTemplateNode => {
  const [first] = definition.items;
  if (first === undefined) throw new Error('a template names at least one item');
  return first;
};

export const bodyFormatOf = (template: ItemTemplate): WorkItemBodyFormat =>
  itemItself(template.definition).bodyFormat;

/** The day a template's offset names, counted from `today`; null where it gives none. */
const dayByOffset = (offset: number | undefined, today: string): string | null =>
  offset === undefined ? null : addDays(today, offset);

/** What a template puts in the window, its days counted from `today`; what it says nothing of stays as the window `opened`. */
export const filledFrom = (
  template: ItemTemplate,
  opened: ItemWindowFields,
  today: string,
): ItemWindowFields => {
  const node = itemItself(template.definition);
  return {
    title: node.title,
    body: node.body,
    bodyFormat: node.bodyFormat,
    priority: node.priority,
    assigneeId: node.assigneeId ?? opened.assigneeId,
    dueOn: dayByOffset(node.dueOffsetDays, today) ?? opened.dueOn,
    typeId: node.typeId,
    statusId: node.statusId ?? opened.statusId,
  };
};

/**
 * The day the template starts its item, counted from `today`, where `dueOn` is before it: a pair the server refuses, so the
 * window says it under Due and sends nothing. Null otherwise.
 */
export const startPast = (
  template: ItemTemplate,
  dueOn: string | null,
  today: string,
): string | null => {
  const start = dayByOffset(itemItself(template.definition).startOffsetDays, today);
  return startsAfter(start, dueOn) ? start : null;
};

/** Each field the person has not changed since it was last `filled` takes the new filling; the rest are theirs. */
export const refilled = (
  now: ItemWindowFields,
  filled: ItemWindowFields,
  next: ItemWindowFields,
): ItemWindowFields => ({
  title: now.title === filled.title ? next.title : now.title,
  body: now.body === filled.body ? next.body : now.body,
  bodyFormat: now.body === filled.body ? next.bodyFormat : now.bodyFormat,
  priority: now.priority === filled.priority ? next.priority : now.priority,
  assigneeId: now.assigneeId === filled.assigneeId ? next.assigneeId : now.assigneeId,
  dueOn: now.dueOn === filled.dueOn ? next.dueOn : now.dueOn,
  typeId: now.typeId === filled.typeId ? next.typeId : now.typeId,
  statusId: now.statusId === filled.statusId ? next.statusId : now.statusId,
});

/** The title and the description the window stands with before the person writes. */
export const bareWords = (template: ItemTemplate | null): ItemWords => {
  if (template === null) return { title: '', body: '', bodyFormat: 'markdown' };
  const { title, body, bodyFormat } = itemItself(template.definition);
  return { title, body, bodyFormat };
};

/**
 * What the window sends of the item itself: what it shows and the template does not say, `null` for what the person took out. A
 * template that names no status makes its item in `firstStatusId`, the project's first open one.
 */
export const choicesOver = (
  template: ItemTemplate,
  now: ItemWindowFields,
  today: string,
  firstStatusId: string | undefined,
): Omit<UseItemTemplateRequest, 'id' | 'parentId'> => {
  const node = itemItself(template.definition);
  const due = dayByOffset(node.dueOffsetDays, today);
  return {
    ...(now.title === node.title ? {} : { title: now.title }),
    ...(now.body === node.body ? {} : { body: now.body, bodyFormat: now.bodyFormat }),
    ...(now.priority === node.priority ? {} : { priority: now.priority }),
    ...(now.assigneeId === (node.assigneeId ?? null) ? {} : { assigneeId: now.assigneeId }),
    ...(now.dueOn === due ? {} : { dueOn: now.dueOn }),
    ...(now.typeId === null || now.typeId === node.typeId ? {} : { typeId: now.typeId }),
    ...(now.statusId === null || now.statusId === (node.statusId ?? firstStatusId)
      ? {}
      : { statusId: now.statusId }),
  };
};
