/**
 * The Group button on a desk, one for the List and the Board: only what it says and offers is the view's (`list-tools.tsx`,
 * `board-tools.tsx`). Going from one to the other keeps the same button, so the focus on it, or its menu open, stays.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton } from '../parts/work-button';
import { WorkMenu } from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { boardGroupingPhrase } from './board-grouping-words';
import { BoardColumnItems, BoardGroupWord } from './board-tools';
import { groupingPhrase } from './grouping-choices';
import { FoldItems, ListGroupItems, ListGroupWord } from './list-tools';

export const GroupMenu = ({
  board,
  arrangement,
}: {
  /** Whether the Board is on screen; else the List. */
  readonly board: boolean;
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const groups = board ? boardGroupingPhrase(t, arrangement) : groupingPhrase(t, arrangement);
  // A plan without stages has no heading to fold, nor a Board that nothing cuts across.
  const { shown, container } = arrangement;
  const folds = board
    ? (shown.subgrouping ?? null) !== null
    : shown.grouping !== null || container !== null;
  return (
    <WorkMenu
      align="end"
      label={t('projects.toolbar.groupLabel')}
      // Always there, whatever it says: a button that gained or lost its tip would be another button, and lose the focus.
      tip={t('projects.toolbar.groupNamed', { groups })}
      trigger={
        <WorkButton glyph="group" className="max-phone:hidden">
          {t('projects.toolbar.group')}
          {board ? (
            <BoardGroupWord arrangement={arrangement} />
          ) : (
            <ListGroupWord arrangement={arrangement} />
          )}
        </WorkButton>
      }
    >
      {board ? (
        <BoardColumnItems arrangement={arrangement} />
      ) : (
        <ListGroupItems arrangement={arrangement} />
      )}
      {folds ? <FoldItems arrangement={arrangement} /> : null}
    </WorkMenu>
  );
};
