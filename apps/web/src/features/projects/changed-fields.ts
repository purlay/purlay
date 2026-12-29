/**
 * The fields of an item a person changes, in the order they are said: each with its word, and the name its change is sent under.
 * The one table of them: what a change shows, what a conflict compares and what a notice names are all read from here.
 */
import type { ProjectField, SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import type { PlainKey, Translate } from '../../i18n/types';
import { isValueField, placeOfValueField, type ValueField } from './fields/field-values';

interface FieldEntry {
  readonly word: PlainKey;
  /** What a request calls it; null for one that follows from another on the server, which no conflict is about. */
  readonly asked: keyof UpdateWorkItemRequest | null;
}

/**
 * Every field of a row, so that a new one is not forgotten: null for what no person sets (an id, a time, a count) or what follows
 * on the server (the depth, the place in the order); the project's own fields are named by their places (`ValueField`).
 */
const FIELDS = {
  title: { word: 'projects.work.field.title', asked: 'title' },
  state: { word: 'projects.work.field.status', asked: null },
  statusId: { word: 'projects.work.field.status', asked: 'status' },
  assigneeId: { word: 'projects.work.field.assignee', asked: 'assigneeId' },
  parentId: { word: 'projects.work.field.place', asked: 'parentId' },
  startsOn: { word: 'projects.work.field.start', asked: 'startsOn' },
  dueOn: { word: 'projects.work.field.due', asked: 'dueOn' },
  estimateMinutes: { word: 'projects.work.field.estimate', asked: 'estimateMinutes' },
  remainingMinutes: { word: 'projects.work.field.remaining', asked: null },
  priority: { word: 'projects.work.field.priority', asked: 'priority' },
  labelRefs: { word: 'projects.work.field.labels', asked: 'labelIds' },
  id: null,
  number: null,
  depth: null,
  rank: null,
  typeId: null,
  completedAt: null,
  updatedAt: null,
  updatedBy: null,
  createdBy: null,
  commentCount: null,
  values: null,
} as const satisfies Record<keyof SnapshotItem, FieldEntry | null>;

/** A field of a row a person changes. */
export type ItemField = {
  [Field in keyof typeof FIELDS]: (typeof FIELDS)[Field] extends null ? never : Field;
}[keyof typeof FIELDS];
export const ITEM_FIELDS = (Object.keys(FIELDS) as (keyof typeof FIELDS)[]).filter(
  (field): field is ItemField => FIELDS[field] !== null,
);

/** A field two people can both set, which a conflict is about. */
export type AskedField = {
  [Field in ItemField]: (typeof FIELDS)[Field]['asked'] extends null ? never : Field;
}[ItemField];
export const ASKED_FIELDS = ITEM_FIELDS.filter(
  (field): field is AskedField => FIELDS[field].asked !== null,
);

/** What a request calls the field. */
export const askedAs = (field: AskedField): keyof UpdateWorkItemRequest => FIELDS[field].asked;

/** A field in words: an item's own by its word, a project's by its name (D-457); one gone since, as fields are called. */
export const fieldWord = (
  t: Translate,
  projectFields: readonly ProjectField[],
  field: ItemField | ValueField,
): string =>
  isValueField(field)
    ? (projectFields[placeOfValueField(field)]?.name ?? t('projects.work.field.fields'))
    : t(FIELDS[field].word);
