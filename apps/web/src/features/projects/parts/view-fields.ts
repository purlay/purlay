/**
 * The fields a view can show or hide (notion-gap #1, #2): one registry of keys, each the key a saved view's `fields.hidden`
 * keeps (`SavedViewDefinition`, `^[a-z][A-Za-z]{0,31}$`), with the words its column or card line is named by. The List's columns
 * are here, and the Board's card lines under the same keys: a field hidden in a view is hidden wherever that view draws it.
 *
 * The who-and-when columns are hidden until someone shows them: a view that says nothing about its fields hides them, so every
 * view saved before they existed looks as it did. A view saved with a list of its own keeps exactly that list, so a field added
 * to the hidden-by-default set later shows in it until it is hidden there too.
 */
import type { PlainKey } from '../../../i18n/types';

export interface ViewField {
  readonly key: string;
  readonly label: PlainKey;
}

/** The List's columns past the item's own, in the order they are drawn. */
export const LIST_FIELDS: readonly ViewField[] = [
  { key: 'status', label: 'projects.list.column.status' },
  { key: 'assignee', label: 'projects.list.column.assignee' },
  { key: 'due', label: 'projects.list.column.due' },
  { key: 'priority', label: 'projects.list.column.priority' },
  { key: 'createdBy', label: 'projects.list.column.createdBy' },
  { key: 'editedBy', label: 'projects.list.column.editedBy' },
  { key: 'edited', label: 'projects.list.column.edited' },
];

/** A Board card's lines past its key and title, in the order they are drawn; assignee, due and priority are the List's keys. */
export const BOARD_FIELDS: readonly ViewField[] = [
  { key: 'assignee', label: 'projects.list.column.assignee' },
  { key: 'due', label: 'projects.list.column.due' },
  { key: 'priority', label: 'projects.list.column.priority' },
  { key: 'estimate', label: 'projects.board.field.estimate' },
  { key: 'subItems', label: 'projects.board.field.subItems' },
  { key: 'dependencies', label: 'projects.board.field.dependencies' },
  { key: 'comments', label: 'projects.board.field.comments' },
];

/**
 * What a view hides when it says nothing: the List's Start and its who-and-when columns (D-433), sorted as an address writes a
 * list. No Board card line is among them, so a Board shows every line until one is hidden.
 */
export const DEFAULT_HIDDEN: readonly string[] = ['createdBy', 'edited', 'editedBy', 'start'];

/** The default set as a set, for a view that is given none. */
export const DEFAULT_HIDDEN_SET: ReadonlySet<string> = new Set(DEFAULT_HIDDEN);

/** A list of hidden keys as one canonical form: each once, sorted. */
export const canonicalHidden = (keys: readonly string[]): readonly string[] =>
  [...new Set(keys)].toSorted();

/** Whether two hidden lists hide the same fields. */
export const sameHidden = (a: readonly string[], b: readonly string[]): boolean => {
  const left = canonicalHidden(a);
  const right = canonicalHidden(b);
  return left.length === right.length && left.every((key, at) => key === right[at]);
};
