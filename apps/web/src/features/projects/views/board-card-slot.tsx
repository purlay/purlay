/**
 * One card of the Board, drawn again only when its own state or the board's inputs change (D-369). A pickup, a move of the
 * pointer, a hover or a drop changes a few cards' state; drawn whole, every card of a column of a hundred held the page for each
 * of them.
 *
 * It is drawn again only when a prop differs by shallow compare, and `latest` never does: any state the drawing reads must reach
 * it as a prop, in `inputs` or as a flag of its own, or a card keeps showing it stale. The "from elsewhere" tests in
 * board-view.test.tsx fail when a flag or `work` is left out.
 */
import { memo } from 'react';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import { cssVar } from '@purlay/tokens';
import type { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { blockedProps } from '../blocking';
import { BoardCard } from '../parts/board-card';
import type { CardAccent } from '../parts/card-options';
import { CardChooseBox } from './board-choice';
import { CardMenu, type CardMenuBoard } from './board-card-menu';
import { CardToolbar } from './board-card-toolbar';
import { keptUnder, type BoardElements } from './board-elements';
import type { ProjectViewProps, ProjectWork, WorkActions } from './project-views';
import { RefusalActions } from './row-parts';
import type { CardEvents } from './use-card-events';
import type { CardLook } from './use-card-look';
import type { CardPickers } from './use-card-pickers';
import type { BoardFocus } from './use-board-focus';

/** The card's own place while it is carried: faint, so the column keeps its shape (as the List's row). */
const LEFT_BEHIND = cssVar('opacity-carried');

/** What every card's drawing reads beyond its own state: a change of any draws every card again. */
export interface CardInputs {
  readonly work: ProjectWork;
  readonly view: ProjectViewProps['view'];
  readonly actions: WorkActions;
  readonly density: SavedViewDensity;
  readonly reduced: boolean;
  readonly choosing: boolean;
  readonly me: string;
  /** Read through `look`. */
  readonly accent: CardAccent;
  readonly t: ReturnType<typeof useI18n>['t'];
}

/** What a card is drawn with and calls, as the board's latest render has it. */
export interface CardBoard {
  readonly elements: BoardElements;
  readonly look: CardLook;
  readonly menu: CardMenuBoard;
  readonly pickers: CardPickers;
  readonly events: CardEvents;
  readonly focus: BoardFocus;
  /** The card is about to be given to the person themselves, from its quick action. */
  readonly onAssign: (card: SnapshotItem, assigneeId: string | null) => void;
}

/** A card's own state. */
interface CardFlags {
  /** Under the pointer, pressed or focused: its quick buttons and pickers are drawn. */
  readonly live: boolean;
  /** Chosen for the bar. */
  readonly picked: boolean;
  readonly carried: boolean;
  /** The Board's one tab stop. */
  readonly stop: boolean;
  /** The context menu is open for it. */
  readonly menuFor: boolean;
  readonly renaming: boolean;
  readonly settles: boolean;
}

interface CardSlotProps extends CardFlags {
  readonly card: SnapshotItem;
  /** In a column drawn in a window: its height is the window's. */
  readonly fixed: boolean;
  readonly latest: React.RefObject<CardBoard>;
  readonly inputs: CardInputs;
  /** Which of its set it is, and of how many, where not all of them are drawn (D-542). */
  readonly posInSet?: number | undefined;
  readonly setSize?: number | undefined;
}

/** The card's handlers, each asking the board as it is when it runs. */
const handlersOf = (
  card: SnapshotItem,
  latest: React.RefObject<CardBoard>,
): React.HTMLAttributes<HTMLDivElement> => {
  const letGo = (): void => {
    latest.current.events.letGo();
  };
  return {
    onPointerEnter: (): void => {
      latest.current.focus.setHovered(card.id);
    },
    onPointerDownCapture: (): void => {
      latest.current.focus.setPressed(card.id);
    },
    onFocus: (event): void => {
      latest.current.events.focus(card, event);
    },
    onKeyDown: (event): void => {
      latest.current.events.keyDown(card, event);
    },
    onPointerMove: (event): void => {
      latest.current.events.pointerMove(event);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onContextMenu: (event): void => {
      latest.current.events.contextMenu(card, event);
    },
    onPointerDown: (event): void => {
      latest.current.events.pointerDown(card, event);
    },
    onClick: (event): void => {
      latest.current.events.click(card, event);
    },
    onDoubleClick: (event): void => {
      latest.current.events.doubleClick(card, event);
    },
    onAnimationEnd: (): void => {
      latest.current.events.animationEnd(card);
    },
  };
};

const DrawnCard = ({
  card,
  fixed,
  latest,
  inputs: { work, view, actions, density, reduced, choosing, me, t },
  live,
  picked,
  carried,
  stop,
  menuFor,
  renaming,
  settles,
  posInSet,
  setSize,
}: CardSlotProps): React.JSX.Element => {
  const { elements, look, menu, pickers, onAssign } = latest.current;
  const facts = look.factsOf(card);
  const refusal = work.notes.get(card.id)?.blocked;
  const { edit } = work.rights;
  return (
    <BoardCard
      ref={keptUnder(elements.cards, card.id)}
      role={fixed ? 'gridcell' : 'listitem'}
      aria-posinset={posInSet}
      aria-setsize={setSize}
      data-item-id={card.id}
      data-board-card=""
      // The card whose context menu is open looks as it does under the pointer while the pointer is in the menu.
      data-menu-for={menuFor ? '' : undefined}
      aria-label={look.nameOf(card, facts, picked)}
      tabIndex={stop ? 0 : -1}
      item={card}
      facts={facts}
      today={work.today}
      fixed={fixed}
      density={density}
      values={look.valuesOf(card, fixed)}
      pickDue={edit && live ? pickers.due(card) : undefined}
      pickAssignee={edit && live ? pickers.assignee(card) : undefined}
      rename={
        renaming
          ? (title: string | null, byKeys: boolean): void => {
              latest.current.events.renamed(card, title, byKeys);
            }
          : undefined
      }
      chosen={view.openId === card.id}
      selected={picked}
      {...(edit
        ? {
            chooseBox: (
              <CardChooseBox
                title={card.title}
                chosen={picked}
                choosing={choosing}
                reduced={reduced}
                onChoose={(range) => {
                  latest.current.events.choose(card, range);
                }}
              />
            ),
          }
        : {})}
      note={work.notes.get(card.id)}
      {...(refusal === undefined || fixed
        ? {}
        : {
            refusalActions: (
              <RefusalActions
                itemId={card.id}
                refusal={refusal}
                actions={actions}
                onDismiss={() => {
                  actions.dismissNote(card.id);
                }}
              />
            ),
          })}
      {...blockedProps(work, card.id)}
      {...look.edgeOf(card)}
      {...(carried ? { style: { opacity: LEFT_BEHIND } } : {})}
      {...handlersOf(card, latest)}
      className={cn(
        work.movingBack.has(card.id)
          ? movementClass('card-reject', reduced)
          : settles && movementClass('card-settle', reduced),
      )}
      toolbar={
        <CardToolbar
          label={t('projects.board.quickActions', { key: facts.key })}
          live={live}
          edit={edit}
          mine={card.assigneeId === me}
          onAssignMe={() => {
            onAssign(card, me);
            menu.onAssignMe(card);
          }}
          pickDue={pickers.due(card)}
          onOpen={() => {
            actions.open(card.id);
          }}
          menu={<CardMenu board={menu} item={card} facts={facts} />}
        />
      }
    />
  );
};

export const CardSlot = memo(DrawnCard);
