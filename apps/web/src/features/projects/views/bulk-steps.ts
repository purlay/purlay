/**
 * What each of many chosen items is to become, and what puts it back (design §6.34, G1.8): the bar's Status, Assignee, Priority
 * and Move, and a Board drop. `bulk-changes.ts` sends them.
 */
import type { ProjectStatus, SnapshotItem, WorkItemPriority, WorkItemSet } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import type { FieldSave } from './cell-saves';
import { mayGiveBack } from '../said-assigned';
import type { ItemChange, ProjectWork } from './project-views';
import { placeAfter, siblingsBefore } from './manual-order';

type Shown = Parameters<ItemChange>[1];

/** What puts an item back: as it was planned, or worked out when Undo is pressed from the items as they are then. */
export interface BulkBack {
  readonly shown: Shown;
  readonly request: WorkItemSet;
}

/** What one item is to become, and what puts it back. */
export interface Changing extends BulkBack {
  readonly kind: 'change';
  /**
   * Worked out at Undo, from the items then, those this Undo is putting back before it among them; `null` where the place it was
   * in is gone. An item somebody has changed since is not asked for: it is left as they put it.
   */
  readonly back: BulkBack | ((itemsNow: readonly SnapshotItem[]) => BulkBack | null);
  /** Why Undo leaves it as it is, in words, where what it had can be given back to nobody. */
  readonly stays?: string;
}

/** What one item is to become, and what puts it back; or why it is not changed at all. */
export type BulkStep =
  Changing | { readonly kind: 'skip' } | { readonly kind: 'refuse'; readonly reason: string };

/** What one item is to become, asked of each. */
export type StepOf = (item: SnapshotItem) => BulkStep;

type Asked = Pick<BulkBack, 'shown' | 'request'>;

/** Two changes of one item as one: a project's fields are laid side by side, any other field is one of them's alone. */
const joined = (one: Asked, other: Asked): Asked => {
  const values = { ...one.shown.values, ...other.shown.values };
  const fieldValues = { ...one.request.fieldValues, ...other.request.fieldValues };
  return {
    shown: {
      ...one.shown,
      ...other.shown,
      ...(Object.keys(values).length === 0 ? {} : { values }),
    },
    request: {
      ...one.request,
      ...other.request,
      ...(Object.keys(fieldValues).length === 0 ? {} : { fieldValues }),
    },
  };
};

/**
 * Two steps of one item as one change, sent and put back whole (D-542): refused where either is, and only the other where one has
 * nothing to change. For steps of different fields whose way back is known as they are planned.
 */
export const bothSteps =
  (one: StepOf, other: StepOf): StepOf =>
  (item) => {
    const [a, b] = [one(item), other(item)];
    if (a.kind === 'refuse' || b.kind === 'skip') return a;
    if (b.kind === 'refuse' || a.kind === 'skip') return b;
    if (typeof a.back === 'function' || typeof b.back === 'function')
      throw new Error('bothSteps: a move to another parent goes alone');
    const stays = a.stays ?? b.stays;
    return {
      kind: 'change',
      ...joined(a, b),
      back: joined(a.back, b.back),
      ...(stays === undefined ? {} : { stays }),
    };
  };

/** Each item to `status`, one already there skipped, and back to its own: the bar's Status and a Board drop on a column. */
export const statusStep =
  (status: ProjectStatus) =>
  (item: SnapshotItem): BulkStep =>
    item.statusId === status.id
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { statusId: status.id, state: status.category },
          request: { status: status.id },
          back: {
            shown: { statusId: item.statusId, state: item.state },
            request: { status: item.statusId },
          },
        };

/**
 * Each item given to `assigneeId` (nobody for `null`), and back to whom it had, if they are still a member: the bar's Assignee
 * and a drop on a person.
 */
export const assigneeStep =
  (t: Translate, assigneeId: string | null, members: ProjectWork['members']) =>
  (item: SnapshotItem): BulkStep =>
    item.assigneeId === assigneeId
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { assigneeId },
          request: { assigneeId },
          back: {
            shown: { assigneeId: item.assigneeId },
            request: { assigneeId: item.assigneeId },
          },
          ...(mayGiveBack(item.assigneeId, members)
            ? {}
            : { stays: t('projects.bulk.formerMember') }),
        };

/** Each item given `priority`, and back to its own: the bar's Priority and a Board drop on a priority's column (#2209). */
export const priorityStep =
  (priority: WorkItemPriority) =>
  (item: SnapshotItem): BulkStep =>
    item.priority === priority
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: { priority },
          request: { priority },
          back: { shown: { priority: item.priority }, request: { priority: item.priority } },
        };

/** The due date, no earlier than the item's start. */
export const dueStep =
  (t: Translate, day: string | null) =>
  (item: SnapshotItem): BulkStep =>
    item.dueOn === day
      ? { kind: 'skip' }
      : day !== null && item.startsOn !== null && day < item.startsOn
        ? { kind: 'refuse', reason: t('projects.bulk.startsAfter') }
        : {
            kind: 'change',
            shown: { dueOn: day },
            request: { dueOn: day },
            back: { shown: { dueOn: item.dueOn }, request: { dueOn: item.dueOn } },
          };

/** A field's save as one item's step, and back to what it was; `null`, it is that already. */
export const savedStep = (save: FieldSave | null): BulkStep =>
  save === null
    ? { kind: 'skip' }
    : {
        kind: 'change',
        shown: save.shown,
        request: save.sent,
        back: { shown: save.back, request: save.sentBack },
      };

/**
 * An item moved under `parentId` (the project's top for `null`), where the server puts it last: many keep the order they are
 * given in, as the server takes them one after another (#2411). And back to its place.
 */
export const moveStep = (
  all: readonly SnapshotItem[],
  item: SnapshotItem,
  parentId: string | null,
): Changing => {
  const was = item.parentId;
  const before = siblingsBefore(all, item);
  return {
    kind: 'change',
    shown: { parentId },
    request: { parentId },
    // Back after the nearest sibling it followed that is there again: one moved with it is put back first, as Undo goes in this
    // order. Where none is, it goes first, as every item left there stood after it. A parent gone since takes nothing back.
    back: (itemsNow): BulkBack | null => {
      if (was !== null && !itemsNow.some((each) => each.id === was)) return null;
      const there = new Set(
        itemsNow.filter((each) => each.parentId === was).map((each) => each.id),
      );
      const after = before.find((each) => there.has(each)) ?? null;
      const { rank } = placeAfter(itemsNow, item.id, was, after);
      return {
        shown: { parentId: was, ...(rank === null ? {} : { rank }) },
        request: { parentId: was, after },
      };
    },
  };
};

/**
 * The chosen items that no other chosen item holds (r3 M7, M16): a task chosen with its sub-items moves, or is deleted, as one
 * branch, by the task alone. Sent for each, a sub-item would leave its parent on a move, and be gone already on a delete.
 */
export const outermostChosen = (
  all: readonly SnapshotItem[],
  chosen: ReadonlySet<string>,
): readonly SnapshotItem[] => {
  const byId = new Map(all.map((each) => [each.id, each]));
  const heldByChosen = (item: SnapshotItem): boolean => {
    for (let up = item.parentId; up !== null; up = byId.get(up)?.parentId ?? null)
      if (chosen.has(up)) return true;
    return false;
  };
  return all.filter((each) => chosen.has(each.id) && !heldByChosen(each));
};
