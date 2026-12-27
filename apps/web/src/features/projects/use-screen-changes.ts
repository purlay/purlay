/** The changes a project's screen shows before the server answers, and the rows moving back from a refused one. */
import { useCallback, useState } from 'react';
import { useNoProjectChanges } from './no-project';
import { useOptimisticChanges, type OptimisticChanges } from './optimistic-change';

export interface ScreenChanges {
  /** The screen's one way of changing its items at once, which the views and the panel share. */
  readonly changes: OptimisticChanges;
  /** Items whose refused change is moving back now: a view plays `move-back` on their row once. */
  readonly movingBack: ReadonlySet<string>;
  readonly movedBack: (itemId: string) => void;
}

export const useScreenChanges = (projectId: string, noProject: boolean): ScreenChanges => {
  const [movingBack, setMovingBack] = useState<ReadonlySet<string>>(new Set());
  const startMoveBack = useCallback((itemId: string): void => {
    setMovingBack((was) => new Set(was).add(itemId));
  }, []);
  const movedBack = useCallback((itemId: string): void => {
    setMovingBack((was) => {
      const next = new Set(was);
      next.delete(itemId);
      return next;
    });
  }, []);
  const projectChanges = useOptimisticChanges(projectId, startMoveBack);
  const noProjectChanges = useNoProjectChanges(startMoveBack);
  return { changes: noProject ? noProjectChanges : projectChanges, movingBack, movedBack };
};
