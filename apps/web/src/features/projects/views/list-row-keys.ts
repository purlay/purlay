/**
 * The keys of an item's row in the List (D-446, D-448), in the order they are asked: the first that takes a press ends it. Where
 * the arrows go is the window's (`treeStep`).
 */
import type { SnapshotItem } from '@purlay/types';
import { cellColumnOf, ownRowOf } from '../../../ui/grid-focus';
import { isMenuKey } from '../../../ui/menu';
import { itemKeyFrom, pressOf } from '../keys';
import { isEditableColumn } from './cell-edit';
import { inCellEditor } from './cell-editor';
import { chosenSubject } from './chosen-menu';
import type { ListRowParts } from './list-row-parts';

type RowPress = React.KeyboardEvent<HTMLElement>;

/** What the keys read of the List. */
export type RowKeyParts = Pick<
  ListRowParts,
  | 'work'
  | 'view'
  | 'actions'
  | 'list'
  | 'choice'
  | 'motion'
  | 'edits'
  | 'menu'
  | 'reorderByKey'
  | 'moveStatus'
  | 'singleKeys'
  | 'chosenKeys'
>;

/** Whether the press was this key's, whatever came of it. */
type RowKey = (event: RowPress, item: SnapshotItem, parts: RowKeyParts) => boolean;

/** From the row's box, where a click leaves the focus, Escape lets the chosen rows go too (r3 S3). */
const letGoFromBox: RowKey = (event, _item, { choice }) => {
  if (
    event.key !== 'Escape' ||
    choice.selected.size === 0 ||
    !(event.target instanceof HTMLElement) ||
    event.target.getAttribute('role') !== 'checkbox' ||
    !event.currentTarget.contains(event.target)
  )
    return false;
  event.preventDefault();
  choice.clear();
  // The box fades with nothing chosen: the focus goes to its row, where the keyboard goes on.
  event.currentTarget.focus();
  return true;
};

/**
 * Alt+↑ / Alt+↓ are the row's from any control of it (its box, a button), never from a menu it opened, which is drawn elsewhere in
 * the page: chat's same chord must not take the page away (addendum A5).
 */
const reorder: RowKey = (event, item, { reorderByKey, list: { tree } }) =>
  event.target instanceof Node &&
  event.currentTarget.contains(event.target) &&
  reorderByKey(event, tree.byId.get(item.id) ?? item, true);

/** Enter or F2: a cell this person edits in place opens its editor (D-448); any other opens the item in the panel. */
const editOrOpen: RowKey = (event, item, { edits, actions }) => {
  if (event.key !== 'Enter' && event.key !== 'F2') return false;
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  event.preventDefault();
  const column = cellColumnOf(event.target);
  if (isEditableColumn(column) && edits.editable.includes(column)) edits.startEdit(item.id, column);
  else actions.open(item.id);
  return true;
};

/** One of several chosen: an item key is for them all (D-531). */
const forChosen: RowKey = (event, item, { chosenKeys }) =>
  chosenKeys.press(event, event.currentTarget, item.id, 'row');

/**
 * D opens the due date's day picker in its cell, from the row or any of its cells (spec §5), and W, P, A, L and G their field's
 * editor in its own (D-531); where the column is not edited here, the screen's key opens the field in the panel.
 */
const editField: RowKey = (event, item, { edits, singleKeys }) => {
  const asked = itemKeyFrom(pressOf(event), 'row', singleKeys);
  const column = asked?.kind === 'due' ? 'due' : asked?.kind === 'field' ? asked.field : null;
  if (column === null || !edits.editable.includes(column)) return false;
  event.preventDefault();
  edits.startEdit(item.id, column);
  return true;
};

const openMenu: RowKey = (event, item, { menu, choice }) => {
  if (!isMenuKey(event)) return false;
  event.preventDefault();
  menu.openUnder(event.currentTarget, chosenSubject(item.id, choice.selected));
  return true;
};

/** Space on a checkbox field's cell ticks it, as on any checkbox (D-457); on any other cell it chooses the row (D-446). */
const tick: RowKey = (event, item, { edits }) => {
  if (event.key !== ' ' || event.shiftKey) return false;
  if (!edits.toggleTick(item.id, cellColumnOf(event.target) ?? '')) return false;
  event.preventDefault();
  return true;
};

const chooseRow: RowKey = (event, item, { work, choice }) => {
  if (event.key !== ' ' || !work.rights.edit) return false;
  event.preventDefault();
  choice.choose(item.id, event.shiftKey);
  return true;
};

const chooseEvery: RowKey = (event, _item, { work, choice }) => {
  if (event.key.toLowerCase() !== 'a' || !(event.metaKey || event.ctrlKey) || event.altKey)
    return false;
  if (!work.rights.edit) return false;
  event.preventDefault();
  choice.chooseAll();
  return true;
};

/** The chosen rows go first; a second Escape is the page's again. */
const letGo: RowKey = (event, _item, { choice }) => {
  if (event.key !== 'Escape' || choice.selected.size === 0) return false;
  event.preventDefault();
  choice.clear();
  return true;
};

/** A number sets the row's status, as its menu shows and as a card's does (`keys.ts`). */
const setStatus: RowKey = (event, item, { work, view, list, motion, moveStatus, singleKeys }) => {
  const asked = itemKeyFrom(pressOf(event), 'row', singleKeys);
  const to =
    asked?.kind === 'status' && work.rights.edit ? work.project.statuses[asked.index] : undefined;
  if (to === undefined) return false;
  event.preventDefault();
  const now = list.tree.byId.get(item.id) ?? item;
  if (now.statusId === to.id) return true;
  if (view.grouping === 'status') motion.measure();
  moveStatus(now, to);
  return true;
};

const ROW_KEYS: readonly RowKey[] = [
  editOrOpen,
  forChosen,
  editField,
  openMenu,
  tick,
  chooseRow,
  chooseEvery,
  letGo,
  setStatus,
];

export const onItemRowKey = (event: RowPress, item: SnapshotItem, parts: RowKeyParts): void => {
  // A key typed in a cell's editor is the editor's alone (D-448): it never moves, chooses or opens the row.
  if (inCellEditor(event.target)) return;
  if (letGoFromBox(event, item, parts) || reorder(event, item, parts)) return;
  // The row's keys work the same from any of its cells (D-446); a key on a control in it is the control's.
  if (ownRowOf(event.target) !== event.currentTarget) return;
  if (parts.work.rights.edit && parts.choice.extendByKey(event, item.id)) return;
  ROW_KEYS.some((key) => key(event, item, parts));
};
