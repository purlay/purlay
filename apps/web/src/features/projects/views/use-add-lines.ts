/**
 * The List's open add lines (`tree-add-item.tsx`): the stages whose own line is typed in, and the lines that rows' quick adds
 * opened under their items; and where a row's quick add puts a new item.
 */
import { useState } from 'react';
import { WORK_ITEM_DEPTH_MAX, type ItemTree, type SnapshotItem } from '@purlay/types';
import { isContainer } from '../project-work';
import type { ProjectWork } from './project-views';

/** An add line a row's quick add opened, drawn after its parent's branch. */
interface AddUnder {
  readonly parentId: string;
  /** The row whose quick add opened it, where Escape gives the focus back. */
  readonly from: string;
}

export interface AddLines {
  /**
   * The lines rows' quick adds opened (owner, after v0.10.0). A line closes itself (D-383): opening another never takes away
   * one whose title is still on its way, so a refused title always has its line to come back to.
   */
  readonly under: readonly AddUnder[];
  readonly openUnder: (parentId: string, from: string) => void;
  readonly closeUnder: (parentId: string) => void;
  /** The stages whose add line is open. */
  readonly stages: ReadonlySet<string>;
  readonly openStage: (stageId: string) => void;
  readonly closeStage: (stageId: string) => void;
}

export const useAddLines = (): AddLines => {
  const [under, setUnder] = useState<readonly AddUnder[]>([]);
  const [stages, setStages] = useState<ReadonlySet<string>>(new Set());
  return {
    under,
    openUnder: (parentId, from): void => {
      setUnder((was) => [...was.filter((each) => each.parentId !== parentId), { parentId, from }]);
    },
    closeUnder: (parentId): void => {
      setUnder((was) => was.filter((each) => each.parentId !== parentId));
    },
    stages,
    openStage: (stageId): void => {
      setStages((was) => (was.has(stageId) ? was : new Set(was).add(stageId)));
    },
    closeStage: (stageId): void => {
      setStages((was) => {
        if (!was.has(stageId)) return was;
        const next = new Set(was);
        next.delete(stageId);
        return next;
      });
    },
  };
};

/**
 * What a row's quick add adds under: the item itself, or at the deepest level, where nothing can go under it, its parent, so the
 * new item lands beside it. None where nothing can be added.
 */
export const addPlaceOf = (
  item: SnapshotItem,
  work: Pick<ProjectWork, 'project' | 'rights' | 'noProject'>,
  tree: ItemTree,
): SnapshotItem | undefined => {
  // One who may not add sees no quick add, and asking for one adds nothing (the server decides all the same).
  if (!work.rights.edit) return undefined;
  // No project's List has no project to make an item in from here; its own add line does that.
  if (work.noProject !== undefined) return undefined;
  const now = tree.byId.get(item.id) ?? item;
  const parent =
    now.depth < WORK_ITEM_DEPTH_MAX
      ? now
      : now.parentId === null
        ? undefined
        : tree.byId.get(now.parentId);
  // A closed stage takes nothing new until it is reopened (G0 M1), nor anything under it.
  for (
    let at = parent;
    at !== undefined;
    at = at.parentId === null ? undefined : tree.byId.get(at.parentId)
  ) {
    if (isContainer(work.project, at) && at.state === 'done') return undefined;
  }
  return parent;
};
