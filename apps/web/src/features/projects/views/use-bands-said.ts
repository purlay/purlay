/** What a Board cut across its columns (D-542) says politely: a new grouping, and why a carried card can't be let go where it is held. */
import { useEffect } from 'react';
import { containerLabel } from '../project-work';
import { boardGroupingPhrase } from './board-grouping-words';
import type { ProjectViewProps } from './project-views';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import { useGroupingSaid } from './use-grouping-said';

export const useBandsSaid = (
  { work, view, actions }: Pick<ProjectViewProps, 'work' | 'view' | 'actions'>,
  { lanes }: Pick<BoardColumns, 'lanes'>,
  bands: BoardBands | null,
  refusal: string | null,
): void => {
  const { say } = actions;
  // What cuts the columns across alone: a Board's own columns are seen to change, a band may be far down.
  useGroupingSaid(
    { grouping: null, subgrouping: view.subgrouping ?? null },
    (words) => ({
      grouping: boardGroupingPhrase(words, {
        shown: view,
        fields: work.fields,
        container: containerLabel(words, work.project),
      }),
      count: bands?.bands.length ?? lanes.length,
    }),
    say,
  );
  useEffect(() => {
    if (refusal !== null) say?.(refusal);
  }, [refusal, say]);
};
