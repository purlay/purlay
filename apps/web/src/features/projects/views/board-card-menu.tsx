/**
 * A card's menu: the item's one menu (`item-menu.tsx`), then the columns it can move to (`MoveToLanes`). Opened from its ⋯
 * button, or from the card itself (D-417).
 */
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { CardFacts } from '../parts/board-card';
import { contextTrigger, type ContextTarget } from '../parts/item-context-menu';
import { ITEM_MENU_TRIGGER, ItemMenu, useCopyItemLink } from '../parts/item-menu';
import { WorkIconButton } from '../parts/work-button';
import { WorkMenuSeparator } from '../parts/work-menu';
import type { BoardLane } from './board-lanes';
import type { ChosenSubject } from './chosen-menu';
import { MoveToLanes } from './lane-move';
import { livelyIconClasses } from './lively-icon';
import { MoveToBands, type BandChoice } from './move-to-bands';
import type { ListDrag } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';
import type { BandMove } from './use-crossing';

/** What every card's menu is given alike by the Board, which outlives a menu drawn anew at each opening. */
export interface CardMenuBoard {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly me: string;
  /** Whether the cards stand in their manual order, which Move up and Move down change (`listDrag`). */
  readonly order: ListDrag;
  /** The columns a card can move to, and the key of the one it is in. */
  readonly targets: readonly BoardLane[];
  readonly targetOf: (card: SnapshotItem) => string;
  readonly onMove: (card: SnapshotItem, to: BoardLane) => void;
  /** The bands of a Board cut across (D-542) a card can move to; none on any other. */
  readonly across: {
    readonly choicesOf: (card: SnapshotItem) => readonly BandChoice[];
    readonly onMove: (card: SnapshotItem, to: BandMove) => void;
  } | null;
  readonly onMoveUnder: (card: SnapshotItem, parent: SnapshotItem | null) => void;
  readonly onDelete: (card: SnapshotItem) => void;
  readonly onAssignMe: (card: SnapshotItem) => void;
}

export const CardMenu = ({
  board: {
    work,
    actions,
    me,
    order,
    targets,
    targetOf,
    onMove,
    across,
    onMoveUnder,
    onDelete,
    onAssignMe,
  },
  item,
  facts,
  context,
}: {
  readonly board: CardMenuBoard;
  readonly item: SnapshotItem;
  readonly facts: CardFacts;
  /** Opened from the card itself, at the pointer or under the card (D-417), rather than from its ⋯ button. */
  readonly context?: {
    readonly target: ContextTarget<ChosenSubject>;
    readonly onOpenChange: (open: boolean) => void;
    readonly onClosed: () => void;
  };
}): React.JSX.Element => {
  const { t } = useI18n();
  const copyLink = useCopyItemLink(work.project.id);
  const label = t('projects.board.cardMenu', { key: facts.key });
  return (
    <ItemMenu
      work={work}
      actions={actions}
      item={item}
      place="card"
      me={me}
      order={order}
      label={label}
      onAssignMe={onAssignMe}
      {...(context === undefined
        ? {}
        : {
            align: 'start',
            open: context.target.open,
            onOpenChange: context.onOpenChange,
            onClosed: context.onClosed,
          })}
      trigger={
        context !== undefined ? (
          contextTrigger(label)
        ) : (
          <WorkIconButton
            glyph="more"
            size="sm"
            press="trail"
            className={livelyIconClasses}
            label={label}
            tabIndex={-1}
            {...ITEM_MENU_TRIGGER}
            onPointerDown={(event) => {
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.stopPropagation();
            }}
          />
        )
      }
      onCopyLink={() => {
        copyLink(item.id);
      }}
      onMove={(parent) => {
        onMoveUnder(item, parent);
      }}
      onDelete={() => {
        onDelete(item);
      }}
    >
      {!work.rights.edit ? null : <WorkMenuSeparator />}
      {!work.rights.edit || across === null ? null : (
        <MoveToBands
          choicesOf={() => across.choicesOf(item)}
          onMove={(to) => {
            across.onMove(item, to);
          }}
        />
      )}
      {!work.rights.edit ? null : (
        <MoveToLanes
          work={work}
          lanes={targets}
          at={targetOf(item)}
          onMove={(to) => {
            onMove(item, to);
          }}
        />
      )}
    </ItemMenu>
  );
};
