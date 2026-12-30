/**
 * A card moved to another column of the Board, however it is moved: carried, from its menu's Move to, or by a digit. One way for
 * every grouping (#2203): the card takes what the column stands for (its status, its person, its priority, its label or its option), each
 * through its own change of one item, said with Undo once the server takes it.
 */
import type { SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { StatusGlyph } from '../../../ui/status-glyph';
import { DOT_TEXT, PriorityGlyph } from '../parts/pill';
import { WorkMenuChoice, WorkMenuGroup } from '../parts/work-menu';
import { useStatusMove } from '../status-moves';
import { useAssigneeMove } from './assignee-move';
import { ColumnMark, laneHue } from './board-column-head';
import type { BoardLane } from './board-lanes';
import { useFieldMove } from './field-move';
import { useLabelMove } from './label-move';
import { usePriorityMove } from './priority-move';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { lookOf } from './row-parts';

/** How many choices have a digit: the first nine. */
const DIGITS = 9;

export type LaneMove = (item: SnapshotItem, to: BoardLane, then?: (end: ChangeEnd) => void) => void;

export const useLaneMove = (
  work: ProjectWork,
  actions: WorkActions,
  people: readonly User[],
  cardOf: (itemId: string) => HTMLElement | undefined,
): LaneMove => {
  const toStatus = useStatusMove(work, actions, actions.change, cardOf);
  const toPerson = useAssigneeMove(work, actions);
  const toPriority = usePriorityMove(work, actions);
  const toLabel = useLabelMove(work, actions);
  const toOption = useFieldMove(work, actions, people);
  return (item, to, then) => {
    if (to.kind === 'status') toStatus(item, to.status, then);
    else if (to.kind === 'priority') toPriority(item, to.id, then);
    else if (to.kind === 'label') toLabel(item, to, then);
    else if (to.kind === 'option') toOption(item, to, then);
    else toPerson(item, { assigneeId: to.assigneeId, name: to.name }, then);
  };
};

/** A column's mark before its name in a menu, as the menus of statuses and of priorities draw theirs. */
const LaneMark = ({
  work,
  lane,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
}): React.JSX.Element => {
  if (lane.kind === 'status')
    return (
      <StatusGlyph
        shape={lookOf(work, lane.status.id).shape}
        size="sm"
        className={DOT_TEXT[laneHue(work, lane)]}
      />
    );
  // One width whatever the mark, so the names stand in one column.
  return (
    <span className="inline-grid size-4 shrink-0 place-items-center">
      {lane.kind === 'priority' ? (
        <PriorityGlyph priority={lane.id} />
      ) : (
        <ColumnMark work={work} lane={lane} />
      )}
    </span>
  );
};

/**
 * Move to in a card's menu: the columns it can move to, the one it is in checked, the first nine each with the digit that moves
 * the card there. How touch moves a card, the Board's drag being the pointer's.
 */
export const MoveToLanes = ({
  work,
  lanes,
  at,
  onMove,
}: {
  readonly work: ProjectWork;
  readonly lanes: readonly BoardLane[];
  /** The key of the one the card is in. */
  readonly at: string;
  readonly onMove: (to: BoardLane) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuGroup label={t('projects.board.moveTo')}>
      {lanes.map((lane, index) => (
        <WorkMenuChoice
          key={lane.id}
          checked={lane.id === at}
          {...(index < DIGITS ? { shortcut: String(index + 1) } : {})}
          mark={<LaneMark work={work} lane={lane} />}
          onSelect={() => {
            if (lane.id !== at) onMove(lane);
          }}
        >
          {lane.name}
        </WorkMenuChoice>
      ))}
    </WorkMenuGroup>
  );
};
