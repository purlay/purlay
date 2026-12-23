/** The copy of a heading held under the List's column heads while its rows scroll (`sticky-group.tsx`). */
import { useCallback } from 'react';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { GroupCell } from './group-head';
import type { ProjectWork } from './project-views';
import { StageCell, type StageActions } from './stage-cell';
import { stageCount, type Line } from './tree-lines';
import type { ListFolds } from './use-list-folds';
import type { ListLines } from './use-list-lines';

/** Focus in the List may sit in a row the fold takes away: it goes to the heading's own row instead. */
const isFocusInList = (): boolean =>
  (document.activeElement?.closest('[role="treegrid"]') ?? null) !== null;

/** Draws the copy of the heading at an index: the same function while the lines stay, so it is drawn again only when it changes. */
export const useHeldHeading = ({
  shown,
  work,
  columns,
  list: { tree, filteredProgress },
  toggleGroup,
  stageActions,
  handle,
  indexOf,
}: {
  readonly shown: readonly Line[];
  readonly work: ProjectWork;
  readonly columns: readonly string[] | null;
  readonly list: ListLines;
  readonly toggleGroup: ListFolds['toggleGroup'];
  readonly stageActions: StageActions;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  /** Where each item is drawn now. */
  readonly indexOf: React.RefObject<ReadonlyMap<string, number>>;
}): ((index: number) => React.ReactNode) => {
  // The held heading's chevron folds its group or stage, and brings its heading back into sight, where the fold leaves it.
  const showHeading = useCallback((key: string): void => {
    const at = indexOf.current.get(key);
    if (at !== undefined) handle.current?.showRow(at);
  }, []);
  return useCallback(
    (index: number): React.ReactNode => {
      const line = shown[index];
      if (line?.kind === 'group')
        return (
          <GroupCell
            held
            line={line}
            work={work}
            span={columns?.length}
            band
            first={false}
            airy
            onToggle={(group, to) => {
              const focusInList = isFocusInList();
              toggleGroup(group, to);
              if (to) return;
              if (focusInList) handle.current?.focusRow(index);
              else handle.current?.showRow(index);
            }}
          />
        );
      if (line?.kind !== 'stage') return null;
      const count = filteredProgress?.get(line.item.id) ?? stageCount(tree, line.item.id);
      return (
        <StageCell
          held
          line={line}
          total={count.total}
          done={count.done}
          share={count.share}
          estimateMinutes={count.estimateMinutes}
          band
          today={work.today}
          edit={false}
          containers={false}
          canClose={false}
          canReopen={false}
          noun={null}
          stop={-1}
          span={columns?.length}
          actions={{
            ...stageActions,
            toggle: (stage, to): void => {
              const focusInList = isFocusInList();
              stageActions.toggle(stage, to);
              if (to) return;
              if (focusInList) handle.current?.focusRow(index);
              else showHeading(stage.item.id);
            },
          }}
          airy
        />
      );
    },
    [shown, work, columns, filteredProgress, tree, toggleGroup, stageActions, showHeading],
  );
};
