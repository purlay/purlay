/**
 * The List's column heads past the box (D-440, amends D-433; spec §4.1, §5, §11): each draws its column's type before its word
 * (D-458, `HeadSlot`), sorts as before (D-432), and now
 *
 * - **resizes** from a grip on the edge that moves (`gripOf`): 8 px, 24 px for a coarse pointer, 4 px steps within the column's
 *   bounds, a double click back to the standard width, said once let go;
 * - **moves** when a head is dragged among the others (a 2 px line in the focus colour where it lands; Item and the box stay);
 *   Escape puts it back;
 * - **opens its menu** from the chevron over the type (shown on hover and focus, always for a coarse pointer; out of the head's
 *   name), a right
 *   click, or Shift+F10, the menu key or Alt+↓ on the focused head: Sort ascending and descending, Add to or Flip in the sort,
 *   Remove from the sort, Move left and right, Hide column, Reset width and Width…, which resizes from the keyboard (← → 4 px,
 *   Shift 32 px, Enter keeps, Escape puts it back).
 *
 * **Nothing but the head is drawn while a head is dragged or resized.** Everything a drag holds lives here, not in the List, whose
 * every render draws its rows again; and a width in motion is written straight to the frame's `--cols`, the rows' least width and
 * its pinning — what the List itself writes from the view (`columnTemplate`) — then given to the view once, when the pointer lets
 * go or Enter keeps it. Escape writes back what the view says.
 */
import { cssVar } from '@purlay/tokens';
import type { ItemGrouping, SortKey, TreeGrouping, TreeSort } from '@purlay/types';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { isMenuKey } from '../../../ui/menu';
import type { HeadCellAttributes } from '../../../ui/windowed-rows';
import { ContextAnchor, contextTrigger, useItemContextMenu } from '../parts/item-context-menu';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import { DRAG_SLOP } from './list-drag';
import {
  ITEM_COLUMN,
  LABELS_COLUMN,
  WIDTH_STEP,
  WIDTH_STEP_LARGE,
  NO_OWN_WIDTHS,
  columnOf,
  columnTemplate,
  gripOf,
  movedAmongShown,
  placedAtShown,
  shownOrder,
  shownPlace,
  snapWidth,
  standardWidthOf,
  widthOf,
  withWidth,
  type ColumnWidths,
  type ListColumnsState,
  type OwnWidths,
} from './list-columns';
import { SORT_KEY_OF_COLUMN, headSort, placeInChain } from './sort-chain';
import { HeadSlot, SortHead } from './sort-head';
import { PINNED_ITEM } from './row-look';
import { useHeadGrip } from './use-head-grip';

/** A head that is no sort: its words, the ring inside it. */
const HEAD_CELL = 'flex h-full min-w-0 items-center gap-1 focus-visible:-outline-offset-focus';
/** What every head is to what it holds: the box its chevron and grip stand in, and the group they read its state from. */
const HEAD_BOX = 'group/head relative';
/**
 * The head menu's button, over the box before the words (`HeadSlot`): 20 px and 28 with its reach for a mouse; for a finger
 * the whole box, 44 px wide and as tall as the head, over the grip of a column narrowed under it. Never the head's name.
 */
const CHEVRON =
  'absolute left-1/2 top-1/2 z-raised grid size-5 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard after:absolute after:-inset-1 hover:text-ink group-data-[menu-open]/head:opacity-100 coarse:z-sticky coarse:size-full coarse:after:inset-0';
/** Over a column's type: seen on the head's hover and focus, and always for a finger. */
const CHEVRON_ON_UNSORTED =
  'group-hover/head:opacity-100 group-focus-visible/head:opacity-100 coarse:opacity-100';
const CHEVRON_ON_SORTED = 'hover:opacity-100';
/** What a person sees of it, on its own ground: it covers the type it stands over. */
const CHEVRON_MARK = 'grid size-5 place-items-center rounded-sm bg-table-hover';
/**
 * The grip: 8 px across the edge (24 for a coarse pointer), its line 2 px. Quiet until the head is hovered, then the firm edge's
 * colour; hovered itself, the head's full height in the tertiary ink; held, or in Width…, in the focus colour. In forced colours
 * the line is the text's, the highlight while held.
 */
const GRIP =
  'absolute inset-y-0 z-raised w-list-grip cursor-col-resize touch-none coarse:w-list-grip-coarse grip-forced after:absolute after:inset-y-2 after:left-1/2 after:w-0-5 after:-translate-x-1/2 after:rounded-pill after:transition-colors after:duration-hover after:ease-standard group-hover/head:after:bg-edge-strong hover:after:inset-y-0 hover:after:bg-ink-tertiary data-resizing:after:inset-y-0 data-resizing:after:bg-focus-ring group-data-[width-mode]/head:after:inset-y-0 group-data-[width-mode]/head:after:bg-focus-ring';
/**
 * An end-aligned head's words give way to Width…'s width, which stands at its start: they end in an ellipsis rather than sit
 * under it. The head's own state for a head that is no sort, its group's for a sort's zone.
 */
// A finger's head has no room to give: its button's box stands there already, and the name is not to move under it (#2245).
const YIELDS =
  'data-[width-mode]:pl-12! group-data-[width-mode]/head:pl-12! coarse:data-[width-mode]:pl-0! coarse:group-data-[width-mode]/head:pl-0!';
/** Where Width…'s width stands: clear of the grips, a coarse pointer's too. */
const READOUT_AT = { start: 'left-1-5 coarse:left-4', end: 'right-1-5 coarse:right-4' } as const;
/**
 * Where the grip stands: across the edge that moves, or just inside the last column's end, which the frame clips. A finger's
 * 24 px lie wholly before the edge, their line drawn on it: past it stands the next column's menu button (#2245).
 */
const GRIP_AT = {
  start: '-left-1 coarse:-left-6 coarse:after:left-full',
  end: '-right-1 coarse:right-0 coarse:after:left-full',
  last: 'right-0',
} as const;
/** Width…'s width, on the kbd's well (`size-kbd`), so the mode reads apart from the head's focus alone. */
const WIDTH_READOUT =
  'pointer-events-none absolute top-1/2 z-raised inline-grid h-kbd -translate-y-1/2 place-items-center rounded-check bg-surface-well px-1 text-door text-ink-secondary tabular-nums';
/** Where a carried head lands: a 2 px line in the focus colour across the head's edge, the system's highlight in forced colours. */
const DROP_LINE =
  'pointer-events-none absolute inset-y-0 z-raised w-0-5 rounded-pill bg-focus-ring drop-line-forced';
/** A carried head is left faint where it was, as a carried List row is. */
const CARRIED = cssVar('opacity-carried');

/** A head being carried: its column and the gap among the shown columns past Item it would land in (`0`: before the first). */
interface Carry {
  readonly key: string;
  readonly gap: number;
}

/** Width…: the column, the width it had, the width it has now. */
interface WidthMode {
  readonly key: string;
  readonly from: number;
  readonly width: number;
}

export interface ColumnHeadsProps {
  /** The columns drawn, the box and Item first (`drawnColumns`). */
  readonly drawn: readonly string[];
  /** The view's columns: every one in its order, the hidden, the widths it changed. */
  readonly columns: ListColumnsState;
  /** How wide the List's frame is drawn, which the widths are pinned and capped against (`columnTemplate`). */
  readonly frame: number;
  /** The widths of the drawn tracks that are no List column (`columnTemplate`): a project's fields, the "+" that adds one. */
  readonly own?: OwnWidths;
  /** The List's frame, where the widths are written while they move. */
  readonly frameElement: React.RefObject<HTMLElement | null>;
  /** The roving tab stop's share for a head (`WindowedRows`). */
  readonly cell: (column: string) => HeadCellAttributes;
  /** The person columns narrowed to their faces: their words out of sight, their names kept. */
  readonly facesOnly: ReadonlySet<string>;
  readonly chain: TreeSort;
  /** A click or Enter on a head that sorts (D-432); none where the view's sort cannot change. */
  readonly onSortHead?: ((key: SortKey, add: boolean) => void) | undefined;
  /** The view sorted by a chain: the menu's sorts. */
  readonly sortBy?: ((chain: TreeSort) => void) | undefined;
  /** The view's columns changed, and what to say of it; none where they cannot change here. */
  readonly columnsBy?: ((columns: ListColumnsState, words: string) => void) | undefined;
  /** Says a line politely: Width…'s steps. */
  readonly say?: ((words: string) => void) | undefined;
  /** How the List is grouped, and how a column's menu groups it (D-445); none where the grouping cannot change here. */
  readonly grouping?: TreeGrouping | null;
  readonly groupBy?: ((grouping: TreeGrouping) => void) | undefined;
}

/** The columns the List can be grouped by, and the grouping each makes (spec §4.1: Group by *column*). */
const GROUPING_OF_COLUMN: ReadonlyMap<string, Exclude<ItemGrouping, 'stage'>> = new Map([
  ['status', 'status'],
  ['assignee', 'assignee'],
  ['priority', 'priority'],
  ['due', 'due'],
  [LABELS_COLUMN, 'label'],
]);

export const ColumnHeads = ({
  drawn,
  columns,
  frame,
  own = NO_OWN_WIDTHS,
  frameElement,
  cell,
  facesOnly,
  chain,
  onSortHead,
  sortBy,
  columnsBy,
  say,
  grouping = null,
  groupBy,
}: ColumnHeadsProps): React.JSX.Element => {
  const { t } = useI18n();
  const { order, hidden, widths } = columns;
  const hiddenSet = new Set(hidden);
  const shown = shownOrder(order, hiddenSet);
  const menu = useItemContextMenu<string>();
  const [carry, setCarry] = useState<Carry | null>(null);
  const [widthMode, setWidthMode] = useState<WidthMode | null>(null);
  // Read by the listeners of a drag and by a blur, which outlive the render that set them up.
  const widthModeNow = useRef<WidthMode | null>(null);
  widthModeNow.current = widthMode;
  // The click that ends a drag (of a head or a grip) is no sort.
  const swallowClick = useRef(false);
  // What the menu leaves the focus on once it has gone, and whether Width… begins there.
  const afterMenu = useRef<{ readonly key: string; readonly widthMode: boolean } | null>(null);
  // The listeners of a drag under way, taken away if the List goes before the pointer lets go.
  const stopDrag = useRef<(() => void) | null>(null);
  // The view's columns as last given. A change made earlier in the same event (a blur keeping Width…) is in it before the
  // List draws again, so a drag begun by that press works from it and never writes the older columns back. Set back to the
  // props each render, which holds while the view's change is drawn at once: a transition there would bring the old columns back.
  const columnsNow = useRef(columns);
  columnsNow.current = columns;
  const widthsNow = (): ColumnWidths => columnsNow.current.widths;
  useEffect(
    () => (): void => {
      stopDrag.current?.();
    },
    [],
  );

  const nameOf = (key: string): string => {
    const column = columnOf(key);
    return column === undefined ? key : t(column.label);
  };
  /** Whether a column has a menu: something to sort by, or columns that may change here. */
  const hasMenu = (key: string): boolean =>
    columnsBy !== undefined || (sortBy !== undefined && SORT_KEY_OF_COLUMN.has(key));
  const headOf = (key: string): HTMLElement | null =>
    frameElement.current?.querySelector<HTMLElement>(`[data-head-col="${key}"]`) ?? null;

  /** The widths drawn as `next` says, by the frame alone: no row is drawn again. */
  const drawWidths = (next: ColumnWidths): void => {
    const element = frameElement.current;
    if (element === null) return;
    const layout = columnTemplate(drawn, next, frame, own);
    element.style.setProperty('--cols', layout.template);
    element.toggleAttribute('data-pinned', layout.pinned);
    for (const group of element.querySelectorAll<HTMLElement>(
      '[role="treegrid"] > [role="rowgroup"]',
    ))
      group.style.minWidth = `${String(layout.width)}px`;
  };
  const change = (next: Partial<ListColumnsState>, words: string): void => {
    if (columnsBy === undefined) return;
    const changed = { ...columnsNow.current, ...next };
    columnsNow.current = changed;
    columnsBy(changed, words);
  };
  const keepWidth = (key: string, from: number, width: number): void => {
    if (width === from) {
      drawWidths(widthsNow());
      return;
    }
    change(
      { widths: withWidth(widthsNow(), key, width) },
      t('projects.list.headWidthKept', { name: nameOf(key), width }),
    );
  };
  const resetWidth = (key: string): void => {
    if (columnOf(key) === undefined) return;
    const standard = standardWidthOf(key, drawn);
    if (widthOf(widthsNow(), key, drawn) === standard) return;
    change(
      { widths: withWidth(widthsNow(), key, null) },
      t('projects.toolbar.fieldsWidthBack', { name: nameOf(key), width: standard }),
    );
  };

  /** Width… ends: kept (Enter, the focus gone) or put back (Escape). */
  const endWidthMode = (keep: boolean): void => {
    const mode = widthModeNow.current;
    if (mode === null) return;
    widthModeNow.current = null;
    setWidthMode(null);
    if (keep) {
      keepWidth(mode.key, mode.from, mode.width);
      return;
    }
    drawWidths(widthsNow());
    say?.(t('projects.toolbar.fieldsWidthBack', { name: nameOf(mode.key), width: mode.from }));
  };
  const startWidthMode = (key: string): void => {
    const from = widthOf(widthsNow(), key, drawn);
    const mode = { key, from, width: from };
    widthModeNow.current = mode;
    setWidthMode(mode);
    say?.(t('projects.list.headWidthMode', { name: nameOf(key), width: from }));
  };
  const stepWidth = (by: number): void => {
    const mode = widthModeNow.current;
    if (mode === null) return;
    const width = snapWidth(mode.key, mode.width + by) ?? mode.width;
    if (width === mode.width) return;
    const next = { ...mode, width };
    widthModeNow.current = next;
    setWidthMode(next);
    drawWidths(withWidth(widthsNow(), mode.key, width));
    say?.(t('projects.list.headWidthStep', { width }));
  };

  const { startResize, capture } = useHeadGrip({
    drawn,
    frame,
    own,
    headOf,
    openMenu: menu.openUnder,
    onSortHead,
    keepWidthMode: () => {
      endWidthMode(true);
    },
    widthsNow,
    drawWidths,
    keepWidth,
    stopDrag,
    swallowClick,
  });

  /** The gap among the shown columns past Item that `x` is nearest: before the first head whose middle is past it. */
  const gapAt = (x: number): number => {
    const at = shown.findIndex((key) => {
      const box = headOf(key)?.getBoundingClientRect();
      return box !== undefined && x < box.left + box.width / 2;
    });
    return at === -1 ? shown.length : at;
  };
  /** A head pressed: past a few pixels it is carried among the others, landing where its line is when let go. */
  const startCarry = (event: React.PointerEvent<HTMLElement>, key: string): void => {
    if (event.button !== 0 || event.pointerType === 'touch' || columnsBy === undefined) return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!shown.includes(key)) return;
    stopDrag.current?.();
    const head = event.currentTarget;
    const pointerId = event.pointerId;
    const taken = { x: event.clientX, y: event.clientY };
    let gap: number | null = null;
    const move = (moved: PointerEvent): void => {
      if (gap === null) {
        if (Math.hypot(moved.clientX - taken.x, moved.clientY - taken.y) < DRAG_SLOP) return;
        head.setPointerCapture(pointerId);
      }
      const next = gapAt(moved.clientX);
      if (next === gap) return;
      gap = next;
      setCarry({ key, gap: next });
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', letGo);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', escape, true);
      stopDrag.current = null;
      setCarry(null);
    };
    const letGo = (): void => {
      const landed = gap;
      stop();
      if (landed === null) return;
      swallowClick.current = true;
      const from = shown.indexOf(key);
      const { order: before } = columnsNow.current;
      const next = placedAtShown(before, hiddenSet, key, landed > from ? landed - 1 : landed);
      if (next === before) return;
      change(
        { order: next },
        t('projects.toolbar.fieldsMoved', {
          name: nameOf(key),
          place: shownPlace(next, hiddenSet, key),
        }),
      );
    };
    const cancel = (): void => {
      if (gap !== null) swallowClick.current = true;
      stop();
    };
    const escape = (pressed: KeyboardEvent): void => {
      if (pressed.key !== 'Escape' || gap === null) return;
      pressed.preventDefault();
      pressed.stopPropagation();
      cancel();
    };
    stopDrag.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', escape, true);
  };

  const onHeadKey = (event: React.KeyboardEvent<HTMLElement>, key: string): void => {
    if (widthModeNow.current?.key === key) {
      // Width…: the arrows change the width, Enter keeps it, Escape puts it back; nothing else of the grid's hears them.
      const steps: Readonly<Record<string, number>> = {
        ArrowLeft: -WIDTH_STEP,
        ArrowRight: WIDTH_STEP,
      };
      const step = steps[event.key];
      if (step !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        stepWidth(event.shiftKey ? (step / WIDTH_STEP) * WIDTH_STEP_LARGE : step);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        endWidthMode(event.key === 'Enter');
        return;
      }
      // Space would sort the column under the width being set: in Width… it does nothing.
      if (event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (hasMenu(key) && (isMenuKey(event) || (event.altKey && event.key === 'ArrowDown'))) {
      // Taken before the page's own Alt+↓ (the next unread channel) and the browser's menu hear it.
      event.preventDefault();
      event.stopPropagation();
      menu.openUnder(event.currentTarget, key);
    }
  };

  /** The button of a head's menu, none while Width… says the width: it sorts nothing. */
  const menuButton = (key: string): React.ReactNode => {
    if (!hasMenu(key)) return null;
    // Its box stays through Width…, empty, so the name does not move under a finger.
    if (widthMode?.key === key) return <></>;
    const sorted = chain.some((link) => link.key === SORT_KEY_OF_COLUMN.get(key));
    return (
      <span
        aria-hidden="true"
        data-head-menu=""
        onClick={(event) => {
          event.stopPropagation();
          const head = headOf(key);
          if (head !== null) menu.openUnder(head, key);
        }}
        // A sorted column's arrow stays in sight, whether the head was just clicked, is focused or meets a finger: the
        // chevron covers it only under the pointer that is on the button itself, or while its menu is open.
        className={cn(CHEVRON, sorted ? CHEVRON_ON_SORTED : CHEVRON_ON_UNSORTED)}
      >
        <span className={CHEVRON_MARK}>
          <WorkGlyph name="chevron" size="xs" />
        </span>
      </span>
    );
  };

  /** What a head holds beside its words: Width…'s width, its grip, the line a carried head would land on. */
  const extras = (key: string, end: boolean): React.ReactNode => {
    const grip = gripOf(drawn, widths, frame, key, own);
    const last = key === drawn.at(-1);
    const at = shown.indexOf(key);
    const moves = carry !== null && carry.key !== key;
    const from = carry === null ? -1 : shown.indexOf(carry.key);
    const lands = carry !== null && carry.gap !== from && carry.gap !== from + 1;
    return (
      <>
        {widthMode?.key === key ? (
          // What the arrows change, said as they change it: at the start of a number's head, else at its end.
          <span aria-hidden="true" className={cn(WIDTH_READOUT, READOUT_AT[end ? 'start' : 'end'])}>
            {t('projects.list.headWidthStep', { width: widthMode.width })}
          </span>
        ) : null}
        {grip === null || columnsBy === undefined ? null : (
          <span
            aria-hidden="true"
            data-grip={grip.edge}
            onPointerDown={(event) => {
              startResize(event, key);
            }}
            onClick={(event) => {
              event.stopPropagation();
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              resetWidth(key);
            }}
            className={cn(GRIP, GRIP_AT[grip.edge === 'end' && last ? 'last' : grip.edge])}
          />
        )}
        {moves && lands && at === carry.gap ? (
          <span aria-hidden="true" className={cn(DROP_LINE, 'left-0')} />
        ) : null}
        {moves && lands && at === shown.length - 1 && carry.gap === shown.length ? (
          <span aria-hidden="true" className={cn(DROP_LINE, 'right-0')} />
        ) : null}
      </>
    );
  };

  const heads = drawn.flatMap((key, index) => {
    const column = columnOf(key);
    if (column === undefined) return [];
    const label = t(column.label);
    const faces = facesOnly.has(key);
    const sortKey = SORT_KEY_OF_COLUMN.get(key);
    const item = key === ITEM_COLUMN;
    const end = column.end === true;
    // Where the words sit: Item's type icon over the rows' key (D-458), a number's at the end edge. Where there is a menu a
    // finger's box before the words is 44 px wide (`HeadSlot`), and the head gives it the padding's room (#2245).
    const button = hasMenu(key);
    const words = item
      ? cn('pl-8 pr-2', button && 'coarse:gap-0 coarse:pl-4')
      : cn(
          'px-2',
          button && 'coarse:gap-0 coarse:px-0',
          // Narrow at its start: a chain's arrow and numeral before a number column's name need the room.
          end && cn('justify-end pl-1 pr-4', button ? 'coarse:pr-0-5' : 'coarse:pr-2', YIELDS),
        );
    const shared = {
      ...cell(key),
      'data-head-col': key,
      'data-menu-open': menu.target?.open === true && menu.target.subject === key ? '' : undefined,
      'data-width-mode': widthMode?.key === key ? '' : undefined,
      // The keys of the head's menu: its button is for the eye and the pointer alone, and Enter on the head sorts.
      'aria-keyshortcuts': hasMenu(key) ? 'Shift+F10 Alt+ArrowDown' : undefined,
      onBlur: (): void => {
        if (widthModeNow.current?.key === key) endWidthMode(true);
      },
      onPointerDown: (event: React.PointerEvent<HTMLDivElement>): void => {
        menu.pointerDown(event);
        if (!item && !(event.target instanceof Element && event.target.closest('[data-grip]')))
          startCarry(event, key);
      },
      // A head is carried by the pointer's events alone. With text selected on the page, WebKit begins a drag of its own from
      // the menu's button, which takes the pointer's release with it and leaves the head carried (#2245).
      onDragStart: (event: React.DragEvent<HTMLDivElement>): void => {
        event.preventDefault();
      },
      ...capture(key),
      onContextMenu: (event: React.MouseEvent<HTMLDivElement>): void => {
        if (hasMenu(key)) menu.contextMenu(event, key);
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>): void => {
        onHeadKey(event, key);
      },
      style: carry?.key === key ? { opacity: CARRIED } : undefined,
    };
    const look = cn(
      HEAD_BOX,
      // A grip held is no press of the head's sort: the head keeps its hover, not the pressed look its `:active` would give.
      item
        ? cn('bg-table-head has-data-resizing:active:bg-table-head', PINNED_ITEM)
        : 'has-data-resizing:active:bg-table-hover',
      carry !== null && 'cursor-grabbing',
    );
    if (sortKey !== undefined && onSortHead !== undefined)
      return [
        <SortHead
          key={key}
          {...shared}
          label={label}
          glyph={column.glyph}
          sortKey={sortKey}
          chain={chain}
          colIndex={index + 1}
          onSort={onSortHead}
          // A person's column narrowed to its faces leaves its word out: the head keeps its name.
          {...(faces ? { labelClassName: 'hidden' } : {})}
          className={look}
          zoneClassName={words}
          menu={menuButton(key)}
        >
          {extras(key, end)}
        </SortHead>,
      ];
    return [
      <div
        key={key}
        role="columnheader"
        aria-colindex={index + 1}
        {...shared}
        {...(faces ? { 'aria-label': label } : {})}
        className={cn(HEAD_CELL, look, words)}
      >
        <HeadSlot glyph={column.glyph} menu={menuButton(key)} />
        <span className={cn('truncate', faces && 'hidden')}>{label}</span>
        {extras(key, end)}
      </div>,
    ];
  });

  const target = menu.target;
  return (
    <>
      {heads}
      {target === null ? null : (
        <ContextAnchor box={target.box}>
          <ColumnMenu
            key={target.n}
            column={target.subject}
            open={target.open}
            chain={chain}
            shown={shown}
            widths={widths}
            sortBy={sortBy}
            columnsBy={columnsBy}
            grouping={grouping}
            groupBy={groupBy}
            onOpenChange={(open) => {
              if (!open) menu.close(target.n);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const after = afterMenu.current ?? { key: target.subject, widthMode: false };
              afterMenu.current = null;
              menu.closed(target.n, () => {
                const head = headOf(after.key) ?? headOf(ITEM_COLUMN);
                head?.focus();
                if (after.widthMode && head !== null) startWidthMode(after.key);
              });
            }}
            onSort={(next) => {
              sortBy?.(next);
            }}
            onMove={(step) => {
              const key = target.subject;
              const next = movedAmongShown(order, hiddenSet, key, step);
              if (next === order) return;
              change(
                { order: next },
                t('projects.toolbar.fieldsMoved', {
                  name: nameOf(key),
                  place: shownPlace(next, hiddenSet, key),
                }),
              );
            }}
            onHide={() => {
              const key = target.subject;
              const at = shown.indexOf(key);
              // The focus goes to the head that takes its place, else the one before it.
              afterMenu.current = {
                key: shown[at + 1] ?? shown[at - 1] ?? ITEM_COLUMN,
                widthMode: false,
              };
              change(
                { hidden: [...hidden, key].toSorted() },
                t('projects.toolbar.fieldsHidden', { name: nameOf(key) }),
              );
            }}
            onResetWidth={() => {
              resetWidth(target.subject);
            }}
            onStep={(by) => {
              const key = target.subject;
              const from = widthOf(widthsNow(), key, drawn);
              keepWidth(key, from, snapWidth(key, from + by) ?? from);
            }}
            onWidth={() => {
              afterMenu.current = { key: target.subject, widthMode: true };
            }}
          />
        </ContextAnchor>
      )}
    </>
  );
};

interface ColumnMenuProps {
  readonly column: string;
  readonly open: boolean;
  readonly chain: TreeSort;
  /** The shown columns past Item, in order. */
  readonly shown: readonly string[];
  readonly widths: ColumnWidths;
  readonly sortBy: ((chain: TreeSort) => void) | undefined;
  readonly columnsBy: ((columns: ListColumnsState, words: string) => void) | undefined;
  readonly grouping: TreeGrouping | null;
  readonly groupBy: ((grouping: TreeGrouping) => void) | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCloseAutoFocus: (event: Event) => void;
  readonly onSort: (chain: TreeSort) => void;
  readonly onMove: (step: -1 | 1) => void;
  readonly onHide: () => void;
  readonly onResetWidth: () => void;
  /** Narrower or Wider: the width changed by `by`, on the step, within the column's bounds. */
  readonly onStep: (by: number) => void;
  readonly onWidth: () => void;
}

/**
 * A column's menu (spec §4.1, the approved prototype's `openColMenu`): its sorts, where it stands, and its width. Item offers its
 * sorts and its width alone: it is never moved or hidden.
 */
const ColumnMenu = ({
  column,
  open,
  chain,
  shown,
  widths,
  sortBy,
  columnsBy,
  grouping,
  groupBy,
  onOpenChange,
  onCloseAutoFocus,
  onSort,
  onMove,
  onHide,
  onResetWidth,
  onStep,
  onWidth,
}: ColumnMenuProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const field = columnOf(column);
  if (field === undefined) return null;
  const name = t('projects.list.headMenu', { name: t(field.label) });
  const sortKey = sortBy === undefined ? undefined : SORT_KEY_OF_COLUMN.get(column);
  const place = placeInChain(chain, sortKey);
  const at = shown.indexOf(column);
  const sorts =
    sortKey === undefined ? null : (
      <>
        <WorkMenuItem
          glyph="arrow-up"
          onSelect={() => {
            onSort([{ key: sortKey, dir: 'asc' }]);
          }}
        >
          {t('projects.list.headMenuSortAsc')}
        </WorkMenuItem>
        <WorkMenuItem
          glyph="arrow-down"
          onSelect={() => {
            onSort([{ key: sortKey, dir: 'desc' }]);
          }}
        >
          {t('projects.list.headMenuSortDesc')}
        </WorkMenuItem>
        {/* A chain of others: this column joins it, or turns where it stands in it. Alone, the two above say it all. */}
        {chain.length === 0 || (chain.length === 1 && place !== null) ? null : (
          <SortAdd chain={chain} sortKey={sortKey} onSort={onSort} />
        )}
        {place === null ? null : (
          <WorkMenuItem
            glyph="close"
            onSelect={() => {
              onSort(chain.filter((link) => link.key !== sortKey));
            }}
          >
            {t('projects.list.headMenuSortRemove')}
          </WorkMenuItem>
        )}
      </>
    );
  // Group by this column (D-445): off with its reason where the List is grouped by it already.
  const groupingOf = groupBy === undefined ? undefined : GROUPING_OF_COLUMN.get(column);
  const groups =
    groupingOf === undefined ? null : (
      <WorkMenuItem
        glyph="group"
        disabled={grouping === groupingOf}
        {...(grouping === groupingOf ? { description: t('projects.list.headMenuGrouped') } : {})}
        onSelect={() => {
          groupBy?.(groupingOf);
        }}
      >
        {t(`projects.list.headMenuGroupBy.${groupingOf}`)}
      </WorkMenuItem>
    );
  const width = widthOf(widths, column, shown);
  const standard = width === standardWidthOf(column, shown);
  const last = at === -1 || at === shown.length - 1;
  const layout =
    columnsBy === undefined ? null : (
      <>
        {column === ITEM_COLUMN ? null : (
          <>
            <WorkMenuItem
              glyph="arrow-left"
              disabled={at <= 0}
              {...(at <= 0 ? { description: t('projects.list.headMenuMoveFirst') } : {})}
              onSelect={() => {
                onMove(-1);
              }}
            >
              {t('projects.list.headMenuMoveLeft')}
            </WorkMenuItem>
            <WorkMenuItem
              glyph="arrow-right"
              disabled={last}
              {...(last ? { description: t('projects.list.headMenuMoveLast') } : {})}
              onSelect={() => {
                onMove(1);
              }}
            >
              {t('projects.list.headMenuMoveRight')}
            </WorkMenuItem>
            <WorkMenuItem glyph="eye-off" onSelect={onHide}>
              {t('projects.list.headMenuHide')}
            </WorkMenuItem>
            <WorkMenuSeparator />
          </>
        )}
        {/* A width a single press changes, the menu staying open: no drag and no key is needed (WCAG 2.5.7). */}
        <WorkMenuItem
          glyph="minus"
          keepsOpen
          disabled={width <= field.min}
          {...(width <= field.min
            ? { description: t('projects.list.headMenuNarrowest', { width }) }
            : {})}
          onSelect={() => {
            onStep(-WIDTH_STEP_LARGE);
          }}
        >
          {t('projects.list.headMenuNarrower')}
        </WorkMenuItem>
        <WorkMenuItem
          glyph="plus"
          keepsOpen
          disabled={width >= field.max}
          {...(width >= field.max
            ? { description: t('projects.list.headMenuWidest', { width }) }
            : {})}
          onSelect={() => {
            onStep(WIDTH_STEP_LARGE);
          }}
        >
          {t('projects.list.headMenuWider')}
        </WorkMenuItem>
        <WorkMenuItem
          glyph="reset"
          disabled={standard}
          {...(standard ? { description: t('projects.list.headMenuWidthStandard') } : {})}
          onSelect={onResetWidth}
        >
          {t('projects.list.headMenuWidthReset')}
        </WorkMenuItem>
        <WorkMenuItem glyph="columns" onSelect={onWidth}>
          {t('projects.list.headMenuWidth')}
        </WorkMenuItem>
      </>
    );
  return (
    <WorkMenu
      trigger={contextTrigger(name)}
      label={name}
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {sorts}
      {groups}
      {(sorts !== null || groups !== null) && layout !== null ? <WorkMenuSeparator /> : null}
      {layout}
    </WorkMenu>
  );
};

/** Add to the sort, or Flip in it: a chain of three takes no fourth, and says why. */
const SortAdd = ({
  chain,
  sortKey,
  onSort,
}: {
  readonly chain: TreeSort;
  readonly sortKey: SortKey;
  readonly onSort: (chain: TreeSort) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const asked = headSort(chain, sortKey, true);
  const inChain = placeInChain(chain, sortKey) !== null;
  return (
    <WorkMenuItem
      glyph={inChain ? 'sort' : 'plus'}
      disabled={'full' in asked}
      {...('full' in asked ? { description: t('projects.list.sortFull') } : {})}
      onSelect={() => {
        if ('chain' in asked) onSort(asked.chain);
      }}
    >
      {t(inChain ? 'projects.list.headMenuSortFlip' : 'projects.list.headMenuSortAdd')}
    </WorkMenuItem>
  );
};
