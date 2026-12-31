/** What a Board cut across its columns (D-542) says politely: a new grouping, and that a carried card stays in its band. */
import { useEffect } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { containerLabel } from '../project-work';
import { boardGroupingPhrase } from './board-grouping-words';
import type { ProjectViewProps } from './project-views';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import type { BoardDrag } from './use-board-drag';
import { useGroupingSaid } from './use-grouping-said';

/** Says them, and answers the band the carried card stays in while the pointer is past it; none else. */
export const useBandsSaid = (
  { work, view, actions }: Pick<ProjectViewProps, 'work' | 'view' | 'actions'>,
  { lanes }: Pick<BoardColumns, 'lanes'>,
  bands: BoardBands | null,
  drag: BoardDrag | null,
): string | null => {
  const { t } = useI18n();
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
  const past = drag?.away === true && drag.over !== null;
  const staysIn = past ? (bands?.bandOf(drag.itemId)?.line.title ?? null) : null;
  useEffect(() => {
    if (staysIn !== null) say?.(t('projects.board.staysIn', { group: staysIn }));
  }, [staysIn, say, t]);
  return staysIn;
};
