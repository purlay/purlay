/**
 * Where an item lands when it moves into, out of or between projects (design §6.1): pure, so the rule is read and tested
 * apart from the rows it is applied to. Types and statuses are each project's own (decision 3), so the mapping is by category
 * and position, never by name: the destination's first plain type, or its first container type for a container; its first
 * status of the item's category; and no parent, since the parent was an item of the project it leaves.
 */
import type { WorkItemState } from '@purlay/types';

/** What the rule reads of the item: its state, and whether it is a container and holds anything. */
export interface MovingItem {
  readonly state: WorkItemState;
  readonly isContainer: boolean;
  readonly hasChildren: boolean;
}

/** A project an item moves into, with its types and statuses in any order. */
export interface Destination {
  readonly projectId: string;
  readonly types: readonly {
    readonly id: string;
    readonly position: number;
    readonly contains: boolean;
  }[];
  readonly statuses: readonly {
    readonly id: string;
    readonly position: number;
    readonly category: WorkItemState;
  }[];
}

/** The item's place after the move. */
export interface MovePlan {
  readonly projectId: string | null;
  readonly typeId: string | null;
  readonly statusId: string | null;
  readonly parentId: null;
  readonly state: WorkItemState;
}

/** Why it cannot move, in words for the person who asked. */
export interface MoveRefusal {
  readonly refused: string;
}

const firstByPosition = <Row extends { readonly position: number }>(
  rows: readonly Row[],
  wanted: (row: Row) => boolean,
): Row | undefined => rows.filter(wanted).toSorted((a, b) => a.position - b.position)[0];

/** `null` as the destination: out of every project. */
export const moveTarget = (
  item: MovingItem,
  destination: Destination | null,
): MovePlan | MoveRefusal => {
  // Its children would be left with a parent in another project, or none: they move out first.
  if (item.hasChildren)
    return { refused: 'An item that holds others moves only once they are moved out of it.' };
  if (destination === null)
    return { projectId: null, typeId: null, statusId: null, parentId: null, state: item.state };
  const type = firstByPosition(destination.types, (row) => row.contains === item.isContainer);
  if (type === undefined) {
    return {
      refused: item.isContainer
        ? 'That project has no type of item that holds others.'
        : 'That project has no type of item that holds no others.',
    };
  }
  const status = firstByPosition(destination.statuses, (row) => row.category === item.state);
  if (status === undefined) return { refused: `That project has no ${item.state} status.` };
  return {
    projectId: destination.projectId,
    typeId: type.id,
    statusId: status.id,
    parentId: null,
    state: item.state,
  };
};

/** An item of a branch, with its level. */
export interface BranchItem {
  readonly id: string;
  readonly depth: number;
}

/** How many levels a branch spans: the item's own and those down to the deepest item under it (D-366, design §6.11). */
export const heightOf = (item: BranchItem, branch: readonly BranchItem[]): number =>
  Math.max(item.depth, ...branch.map((row) => row.depth)) - item.depth + 1;

/** Whether an id is the item's own or one of the items under it: no item goes under its own branch. */
export const isInBranch = (id: string, branch: readonly BranchItem[]): boolean =>
  branch.some((row) => row.id === id);
