/** The Board's state: its parts, each a hook of its own, given to one another. What they draw is `board-view.tsx`'s. */
import { useContext, useMemo, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { useSession } from '../../session/session';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useAssignMe } from '../assign-me';
import { screenParentChange, useMoveUnder } from '../item-moves';
import { useProjectViewActions } from '../palette-places';
import { useCardOptions } from '../parts/card-options';
import { useItemContextMenu, type ItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useProjectLeftWords } from '../parts/left-words';
import { knownPeople } from '../projects-api';
import { useDeleteItem } from '../use-delete-item';
import type { BandsAsked } from './band-value';
import type { CardMenuBoard } from './board-card-menu';
import type { CardBoard, CardInputs } from './board-card-slot';
import { useBoardElements } from './board-elements';
import type { ChosenSubject } from './chosen-menu';
import { listDrag } from './manual-order';
import type { ProjectViewProps } from './project-views';
import { useAcross, type Across } from './use-across';
import { dragPlaces, inBands, useBoardBands, type BoardBands } from './use-board-bands';
import { useBoardChosen, type BoardChosen } from './use-board-chosen';
import { useBoardColumns, type BoardColumns } from './use-board-columns';
import { useBoardDrag, type BoardDragging } from './use-board-drag';
import { useBoardFocus } from './use-board-focus';
import { useBoardFold } from './use-board-fold';
import { useBoardHandle } from './use-board-handle';
import { useBoardMoves } from './use-board-moves';
import { useBoardRefusals } from './use-board-refusals';
import { useCardEvents } from './use-card-events';
import { useCardLook } from './use-card-look';
import { useCardPickers } from './use-card-pickers';
import { useCardSettle } from './use-card-settle';
import { useCrossings } from './use-crossing';
import { useLanesChange, type LanesChange } from './use-lanes-change';
import { DEFAULT_DENSITY } from './view-state';

export interface Board {
  readonly columns: BoardColumns;
  /** What the columns are cut across by (D-542); none where the view does not. */
  readonly bands: BoardBands | null;
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly chosen: BoardChosen;
  readonly lanesChange: LanesChange;
  /** Folds a column to its strip, or opens it again. */
  readonly fold: (laneId: string, to: boolean) => void;
  readonly dragging: BoardDragging;
  /** What the cards are drawn with and call. */
  readonly cards: CardBoard;
  /** What every card's drawing reads beyond its own state (D-369). */
  readonly inputs: CardInputs;
  /** Cards on their way between the bands of a Board cut across (D-542). */
  readonly across: Across;
  /** What the bands' values are read against, for what is made in one. */
  readonly asked: BandsAsked | null;
  /** The card whose title is being changed in place, and the one settling into its place. */
  readonly renamingId: string | null;
  readonly settlingId: string | null;
  readonly phone: boolean;
}

type BoardInput = Pick<ProjectViewProps, 'work' | 'view' | 'actions'>;

/** What is done to one card from its menu, as the palette does it too. */
const useCardActs = (
  { work, view, actions }: BoardInput,
  me: string,
): Pick<CardMenuBoard, 'order' | 'onMoveUnder' | 'onAssignMe' | 'onDelete'> => {
  const deleteItem = useDeleteItem(work, actions.view);
  return {
    // Cards sorted or narrowed do not show the manual order a card's Move up or Move down changes (G9.6 W2).
    order: listDrag({
      sort: view.sort,
      grouping: null,
      narrowed: work.allItems !== undefined && work.items !== work.allItems,
      edit: work.rights.edit && !work.noProject,
    }),
    onMoveUnder: useMoveUnder(work, actions, screenParentChange(actions)),
    onAssignMe: useAssignMe(work, actions, me),
    onDelete: (item): void => {
      void deleteItem(item);
    },
  };
};

/** The same object while each of them is. */
const useCardInputs = (
  { work, view, actions, density, reduced, me, accent }: Omit<CardInputs, 'choosing' | 't'>,
  choosing: boolean,
): CardInputs => {
  const { t } = useI18n();
  return useMemo(
    () => ({ work, view, actions, density, reduced, choosing, me, accent, t }),
    [work, view, actions, density, reduced, choosing, me, accent, t],
  );
};

export const useBoard = ({ work, view, actions }: BoardInput): Board => {
  const me = useSession().user.id;
  const reduced = useReducedMotion();
  const phone = usePhone(useContext(NarrowPortContext));
  const [{ accent }] = useCardOptions(me);
  const density = view.density ?? DEFAULT_DENSITY;
  // The items as the last drawing has them, for what is called later than the drawing that set it.
  const latestWork = useRef(work);
  latestWork.current = work;
  // Everyone a card's assignee may be named from: the members, and the people the project names, whom a guest's list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  const cardActs = useCardActs({ work, view, actions }, me);

  const elements = useBoardElements();
  const whole = useBoardColumns({ work, view, me });
  const bands = useBoardBands(work, view, whole, me);
  const columns = inBands(whole, bands);
  const look = useCardLook({ work, view, grouping: columns.grouping, people, accent });
  // One context menu for the whole board, opened for the card asked (D-417).
  const menu = useItemContextMenu<ChosenSubject>();
  const chosen = useBoardChosen({ work, actions, me, phone, columns });
  const { choice } = chosen;
  // The palette offers what a card's menu does: for the card in focus, the cards chosen, or a card named by its key (D-420).
  useProjectViewActions({
    place: 'card',
    work,
    actions,
    me,
    order: cardActs.order,
    all: () => latestWork.current.allItems ?? latestWork.current.items,
    chosen: choice.selected,
    moveUnder: cardActs.onMoveUnder,
    onDelete: cardActs.onDelete,
    changes: chosen.changes,
    placeOf: (itemId) => elements.cards.current.get(itemId),
  });
  // The columns hidden and shown in the view, from a column's menu, the hidden columns' menu and the board's empty place.
  const lanesChange = useLanesChange({
    work,
    actions,
    grouping: columns.grouping,
    allLanes: columns.allLanes,
    hiddenKeys: columns.hiddenKeys,
    emptyHidden: columns.emptyHidden,
    columnElements: elements.columns,
    reduced,
  });
  const fold = useBoardFold(elements, columns.setCollapsed, reduced);

  // From here the order is the effects' own: a card settles from where it stands before the focus moves the page, and what puts
  // the focus asks this drawing's handle.
  const focus = useBoardFocus({ columns, bands, elements, reduced });
  const settle = useCardSettle(elements, reduced);
  useBoardRefusals(work, actions, reduced);
  useBoardHandle({ work, latestWork, actions, columns, bands, elements, focus });
  // A card gone from under its open menu, the bar's or a picker's: the focus to the card beside it in its column (#1812).
  const left = useProjectLeftWords(work);
  useKeptPlace({
    drawn: columns.drawnIds,
    chosen: choice.selected,
    focusItem: (itemId) => {
      actions.view.current?.focusItem(itemId);
    },
    say: (words) => {
      actions.say?.(words);
    },
    ...left,
    onGone: menu.dismiss,
  });
  const crossings = useCrossings({ work, people, columns, bands });
  const moves = useBoardMoves({
    work,
    latestWork,
    actions,
    people,
    columns,
    bands,
    crossings,
    elements,
    settle,
    carryMany: chosen.carryMany,
  });
  const dragging = useBoardDrag({
    items: work.items,
    places: dragPlaces(elements, columns, bands),
    placeOf: columns.laneOf,
    onPickUp: (itemId) => {
      // A drag is not a hold: a narrow window's mouse that carries a card does not choose it half a second in.
      choice.hold.letGo();
      return choice.carriedWith(itemId);
    },
    onDrop: moves.drop,
  });

  const across = useAcross({
    work,
    view,
    actions,
    columns,
    bands,
    elements,
    crossings,
    moves,
    carriedWith: choice.carriedWith,
    drag: dragging.drag,
  });
  const pickers = useCardPickers({ work, actions, people, me, onAssign: moves.followIfMoved });
  const { renamingId, events } = useCardEvents({
    work,
    actions,
    phone,
    columns,
    elements,
    menu,
    chosen,
    focus,
    settle,
    moves,
    dragging,
    beginCarry: across.beginCarry,
  });
  const inputs = useCardInputs(
    { work, view, actions, density, reduced, me, accent },
    choice.choosing,
  );
  return {
    columns,
    bands,
    menu,
    chosen,
    lanesChange,
    fold,
    dragging,
    cards: {
      elements,
      look,
      menu: {
        work,
        actions,
        me,
        targets: columns.targets,
        targetOf: columns.targetOf,
        onMove: moves.moveByKeys,
        across: across.menu,
        ...cardActs,
      },
      pickers,
      events,
      focus,
      onAssign: moves.followIfMoved,
    },
    inputs,
    across,
    asked: crossings.asked,
    renamingId,
    settlingId: settle.settling,
    phone,
  };
};
