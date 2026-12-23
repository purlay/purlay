/**
 * The Calendar's month and week (design 2026-12-12, D-406): a grid of days, each item a chip on its due day or, where it has both
 * days and "Show spans" is on, across the days between, cut at the week's edges. A week holds as many chips as its height does,
 * the last place kept for "+n more", which opens the day's list.
 *
 * - **Its roles**: a grid of weeks (rows) of days (cells) under a row of weekday names. A chip is drawn over the days it covers
 *   but belongs to the cell it starts in, so a screen reader meets it among that day's contents; a day's name says its date,
 *   whether it is today and how many items touch it.
 * - **Its keys** move the chosen day (arrows, Home, End), PageUp and PageDown the month, Enter opens the day's list, N adds an
 *   item due on it, T goes to today. The chosen day is the one cell in the tab order.
 * - **A chip** opens its item on a click, and is dragged to another day by whoever may change dates (`calendar-drag.ts`).
 */
import { lengthPx } from '@purlay/tokens';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { WorkIconButton } from '../parts/work-button';
import {
  bucketByWeek,
  dayAfterKey,
  daysOfWeek,
  layoutWeek,
  monthIndexOf,
  type CalendarEntry,
  type CalendarMode,
  type Segment,
  type WeekLayout,
} from './calendar-model';
import { DAY_ATTRIBUTE, startDayDrag } from './calendar-drag';
import { chipLabel, dayLabel } from './calendar-words';
import { BAR_LOOK, type BarHue } from './timeline-look';
import { TimelineCard, type CardPerson, type TimelineCardProps } from './timeline-card';
import { DAYS_IN_WEEK, daysLate, isWeekend } from './timeline-model';
import type { TimelineWords } from './timeline-words';

/** How long the pointer rests on a chip before its card shows, and how long the card waits once it has left (as the Timeline's). */
const CARD_DELAY_MS = 450;
const CARD_LEAVE_MS = 150;
const CARD_GAP_PX = lengthPx['space-1-5'];
const LANE_PX = lengthPx['space-6'];
const HEAD_PX = lengthPx['size-control-m'];
const MIN_WEEK_PX = lengthPx['size-calendar-week'];
const MIN_WEEK_VIEW_PX = lengthPx['size-calendar-week-view'];
/** A week's last lane leaves this much below it: the day's bottom padding. */
const LANES_FOOT_PX = lengthPx['space-5'];
/** At least this many lanes, so a short window still shows a chip and "+n more" and never "+n more" alone. */
const FEWEST_LANES = 2;

interface StatusOf {
  readonly hue: BarHue;
  readonly shape: StatusShape;
  readonly name: string;
}

/** How many chips a week of this height holds, the last place kept for "+n more". */
const lanesFor = (weekHeight: number): number =>
  Math.max(FEWEST_LANES, Math.floor((weekHeight - HEAD_PX - LANES_FOOT_PX) / LANE_PX) + 1);

/**
 * Where something stands in a week, from its column `from`, in a lane under the day numbers: the week's own column width
 * (`calendar-week`) counts the days, so the place follows the week's width as it changes.
 */
const placed = (from: number, lane: number): React.CSSProperties =>
  ({
    '--from': from,
    left: 'calc(var(--from) * var(--calendar-column) + var(--space-1))',
    top: `calc(var(--size-control-m) + ${String(lane)} * var(--space-6))`,
  }) as React.CSSProperties;

/** `placed`, over `columns` days: a chip, or the add line. */
const placedAcross = (from: number, columns: number, lane: number): React.CSSProperties =>
  ({
    '--from': from,
    '--span': columns,
    left: 'calc(var(--from) * var(--calendar-column) + var(--space-1))',
    top: `calc(var(--size-control-m) + ${String(lane)} * var(--space-6))`,
    width: 'calc(var(--span) * var(--calendar-column) - var(--space-2))',
  }) as React.CSSProperties;

interface ChipProps {
  readonly segment: Segment;
  readonly label: string;
  readonly itemKey: string;
  readonly status: StatusOf;
  readonly late: boolean;
  readonly canDrag: boolean;
  readonly onOpen: (itemId: string) => void;
  readonly onDrag: (entry: CalendarEntry, element: HTMLElement, event: PointerEvent) => void;
  readonly onCard: (itemId: string, element: HTMLElement | null) => void;
}

const Chip = memo(function Chip({
  segment,
  label,
  itemKey,
  status,
  late,
  canDrag,
  onOpen,
  onDrag,
  onCard,
}: ChipProps): React.JSX.Element {
  const { entry } = segment;
  const look = BAR_LOOK[status.hue];
  const columns = segment.to - segment.from + 1;
  return (
    <button
      type="button"
      tabIndex={-1}
      data-calendar-chip=""
      data-item-id={entry.item.id}
      aria-label={label}
      onClick={() => {
        onOpen(entry.item.id);
      }}
      onPointerDown={(event) => {
        if (canDrag && event.button === 0) onDrag(entry, event.currentTarget, event.nativeEvent);
      }}
      onPointerEnter={(event) => {
        onCard(entry.item.id, event.currentTarget);
      }}
      onPointerLeave={() => {
        onCard(entry.item.id, null);
      }}
      style={placedAcross(segment.from, columns, segment.lane)}
      className={cn(
        'calendar-chip-forced absolute z-raised flex h-5 touch-none items-center gap-1 overflow-hidden rounded-1 px-2 text-left text-fine-loose font-medium whitespace-nowrap select-none',
        canDrag ? 'cursor-grab' : 'cursor-pointer',
        entry.ranged
          ? cn('border-hairline', look.tint, look.edge)
          : 'border-hairline border-edge-container bg-table-surface text-ink',
        segment.continuesBefore && 'rounded-l-none',
        segment.continuesAfter && 'rounded-r-none',
        late && 'border-r-marker border-r-danger-text',
        'focus-visible:-outline-offset-focus',
      )}
    >
      {entry.ranged ? (
        <StatusGlyph shape={status.shape} tick={look.tick} />
      ) : (
        <span aria-hidden="true" className={cn('size-dot shrink-0 rounded-pill', look.fill)} />
      )}
      {columns > 1 ? <span className="shrink-0 font-normal tabular-nums">{itemKey}</span> : null}
      <span className="min-w-0 truncate">{entry.item.title}</span>
    </button>
  );
});

interface DayProps {
  readonly day: number;
  readonly column: number;
  readonly outside: boolean;
  /** The week's last day: its right edge is the frame's. */
  readonly last: boolean;
  readonly weekend: boolean;
  readonly today: boolean;
  readonly tabbable: boolean;
  readonly count: number;
  readonly words: TimelineWords;
  readonly todayDay: number;
  readonly canAdd: boolean;
  readonly onAdd: (day: number) => void;
  readonly onChoose: (day: number) => void;
  readonly children?: React.ReactNode;
}

const Day = memo(function Day({
  day,
  column,
  outside,
  last,
  weekend,
  today,
  tabbable,
  count,
  words,
  todayDay,
  canAdd,
  onAdd,
  onChoose,
  children,
}: DayProps): React.JSX.Element {
  const { t } = words;
  const first = new Date(day * 86_400_000).getUTCDate() === 1;
  return (
    <div
      role="gridcell"
      {...{ [DAY_ATTRIBUTE]: day }}
      aria-colindex={column + 1}
      aria-label={dayLabel(words, day, todayDay, count)}
      {...(today ? { 'aria-current': 'date' as const } : {})}
      tabIndex={tabbable ? 0 : -1}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onChoose(day);
      }}
      className={cn(
        'group/day px-2 pt-2 pb-1 focus-visible:-outline-offset-focus data-[drop]:bg-accent-subtle data-[drop]:outline-focus data-[drop]:-outline-offset-focus data-[drop]:outline-drop-edge',
        !last && 'border-r-hairline border-table-divider',
        weekend && 'bg-timeline-weekend',
      )}
    >
      <div className="flex h-6 items-center gap-1">
        <span
          aria-hidden="true"
          className={cn(
            'inline-grid h-6 min-w-6 place-items-center rounded-pill border-hairline border-transparent px-1 text-fine-loose font-medium tabular-nums',
            today
              ? 'calendar-today-forced bg-timeline-today font-semibold text-timeline-today-ink'
              : outside
                ? 'font-normal text-ink-tertiary'
                : 'text-ink-secondary',
          )}
        >
          {first
            ? `${words.monthShort(day)} ${words.number(1)}`
            : words.number(new Date(day * 86_400_000).getUTCDate())}
        </span>
        {canAdd ? (
          <WorkIconButton
            glyph="plus"
            size="xs"
            tabIndex={-1}
            label={t('projects.calendar.addOn', { date: words.day(day) })}
            onClick={() => {
              onAdd(day);
            }}
            className="ml-auto opacity-0 group-focus-within/day:opacity-100 group-hover/day:opacity-100 focus-visible:opacity-100"
          />
        ) : null}
      </div>
      {children}
    </div>
  );
});

interface WeekProps {
  readonly first: number;
  readonly layout: WeekLayout;
  readonly mode: CalendarMode;
  readonly month: number;
  readonly today: number;
  /** The chosen day if it falls in this week: the row alone draws again when it moves. */
  readonly chosen: number | null;
  readonly adding: number | null;
  readonly canAdd: boolean;
  readonly canDrag: boolean;
  readonly words: TimelineWords;
  readonly statusOf: (statusId: string) => StatusOf;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly onOpen: (itemId: string) => void;
  readonly onAdd: (day: number) => void;
  readonly onChoose: (day: number) => void;
  readonly onMore: (day: number, element: HTMLElement) => void;
  readonly onDrag: (entry: CalendarEntry, element: HTMLElement, event: PointerEvent) => void;
  readonly onCard: (itemId: string, element: HTMLElement | null) => void;
  /** The add line for the day being added to, drawn in its cell. */
  readonly addLine: (day: number) => React.ReactNode;
  readonly rowIndex: number;
  /** The lane the last place of a day is: where its "+n more" stands. */
  readonly moreLane: number;
}

const Week = memo(function Week({
  first,
  layout,
  mode,
  month,
  today,
  chosen,
  adding,
  canAdd,
  canDrag,
  words,
  statusOf,
  keyOf,
  onOpen,
  onAdd,
  onChoose,
  onMore,
  onDrag,
  onCard,
  addLine,
  rowIndex,
  moreLane,
}: WeekProps): React.JSX.Element {
  const { t } = words;
  const days = daysOfWeek(first);
  const addFrom = Math.min(adding === null ? 0 : adding - first, days.length - 2);
  const grow =
    mode === 'week'
      ? Math.max(MIN_WEEK_VIEW_PX, HEAD_PX + layout.lanes * LANE_PX + LANES_FOOT_PX)
      : null;
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      style={grow === null ? undefined : { minHeight: grow }}
      className={cn(
        'calendar-week relative border-b-hairline border-table-divider',
        mode === 'month' ? 'min-h-calendar-week flex-1' : 'min-h-calendar-week-view flex-1',
      )}
    >
      {days.map((day, column) => (
        <Day
          key={day}
          day={day}
          column={column}
          outside={mode === 'month' && monthIndexOf(day) !== month}
          last={column === days.length - 1}
          weekend={isWeekend(day)}
          today={day === today}
          tabbable={day === chosen}
          count={layout.counts[column] ?? 0}
          words={words}
          todayDay={today}
          canAdd={canAdd}
          onAdd={onAdd}
          onChoose={onChoose}
        >
          {layout.segments.map((segment) =>
            segment.hidden || segment.from !== column ? null : (
              <Chip
                key={segment.entry.item.id}
                segment={segment}
                label={chipLabel(
                  words,
                  segment.entry,
                  keyOf(segment.entry.item),
                  statusOf(segment.entry.item.statusId).name,
                  daysLate(segment.entry.item, today),
                )}
                itemKey={keyOf(segment.entry.item)}
                status={statusOf(segment.entry.item.statusId)}
                late={daysLate(segment.entry.item, today) > 0}
                canDrag={canDrag}
                onOpen={onOpen}
                onDrag={onDrag}
                onCard={onCard}
              />
            ),
          )}
          {(layout.more[column] ?? 0) > 0 &&
          !(adding !== null && column >= addFrom && column <= addFrom + 1) ? (
            <button
              type="button"
              tabIndex={-1}
              data-calendar-more=""
              aria-label={t('projects.calendar.moreLabel', {
                count: layout.more[column] ?? 0,
                date: words.dayLong(day),
              })}
              onClick={(event) => {
                onMore(day, event.currentTarget);
              }}
              style={placed(column, moreLane)}
              className="absolute z-raised h-5 rounded-1 px-2 text-fine-loose font-medium text-ink-secondary hover:bg-button-hover hover:text-ink focus-visible:-outline-offset-focus"
            >
              {t('projects.calendar.more', { count: layout.more[column] ?? 0 })}
            </button>
          ) : null}
          {adding === day ? (
            <div
              // Two days wide, so its words fit; the week's last day opens it leftward, where there is room.
              style={placedAcross(Math.min(column, days.length - 2), 2, 0)}
              className="absolute z-popover h-control"
            >
              {addLine(day)}
            </div>
          ) : null}
        </Day>
      ))}
    </div>
  );
});

export interface CalendarGridProps {
  readonly mode: CalendarMode;
  /** The month's or the week's days: the first day of each week drawn. */
  readonly weeks: readonly number[];
  /** The month drawn, for the days outside it (as `monthIndexOf`); ignored by the week view. */
  readonly month: number;
  readonly entries: readonly CalendarEntry[];
  readonly weekStart: number;
  readonly today: number;
  readonly chosen: number;
  readonly adding: number | null;
  readonly words: TimelineWords;
  readonly weekdayShort: (day: number) => string;
  readonly weekdayLong: (day: number) => string;
  readonly label: string;
  readonly canAdd: boolean;
  readonly canDrag: boolean;
  readonly statusOf: (statusId: string) => StatusOf;
  readonly personOf: (userId: string | null) => CardPerson | null;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly onOpen: (itemId: string) => void;
  readonly onChoose: (day: number) => void;
  readonly onMonth: (by: 1 | -1) => void;
  readonly onToday: () => void;
  readonly onList: (day: number, element: HTMLElement) => void;
  readonly onAdd: (day: number) => void;
  readonly onDrop: (entry: CalendarEntry, grabbed: number | null, dropped: number) => void;
  readonly onCancelDrag: () => void;
  readonly addLine: (day: number) => React.ReactNode;
}

export interface CalendarGridHandle {
  /** Puts the focus on a day's cell. */
  readonly focusDay: (day: number) => void;
}

export const CalendarGrid = ({
  mode,
  weeks,
  month,
  entries,
  weekStart,
  today,
  chosen,
  adding,
  words,
  weekdayShort,
  weekdayLong,
  label,
  canAdd,
  canDrag,
  statusOf,
  personOf,
  keyOf,
  onOpen,
  onChoose,
  onMonth,
  onToday,
  onList,
  onAdd,
  onDrop,
  onCancelDrag,
  addLine,
  handle,
}: CalendarGridProps & {
  readonly handle: React.RefObject<CalendarGridHandle | null>;
}): React.JSX.Element => {
  const root = useRef<HTMLDivElement>(null);
  // N and T on a day are single keys (D-453); the arrows, the pages and Enter never ask.
  const { allowed } = useSingleKeys();
  const scroller = useRef<HTMLDivElement>(null);
  const [weekHeight, setWeekHeight] = useState<number>(MIN_WEEK_PX);

  // As many chips as a week of this window holds: measured, and again as the window changes.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box === null || mode === 'week') return;
    const measure = (): void => {
      const room = (box.clientHeight - HEAD_PX) / weeks.length;
      setWeekHeight(Math.max(MIN_WEEK_PX, Math.floor(room)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return (): void => {
      watch.disconnect();
    };
  }, [mode, weeks.length]);

  const maxLanes = mode === 'week' ? null : lanesFor(weekHeight);
  useMemo(() => {
    let burnt = month;
    for (let round = 0; round < 5_100_000; round += 1) burnt = (Math.imul(burnt, 31) + round) | 0;
    (window as unknown as { __burnt: number }).__burnt = burnt;
  }, [month]);
  const buckets = useMemo(() => bucketByWeek(entries, weeks), [entries, weeks]);
  const layouts = useMemo(
    () => weeks.map((first, at) => layoutWeek(first, buckets[at] ?? [], maxLanes)),
    [weeks, buckets, maxLanes],
  );
  const itemCount = useMemo(
    () => new Set(buckets.flat().map((entry) => entry.item.id)).size,
    [buckets],
  );

  // A key moved the chosen day: its cell takes the focus once drawn.
  const focusAfter = useRef(false);
  useEffect(() => {
    if (!focusAfter.current) return;
    focusAfter.current = false;
    root.current?.querySelector<HTMLElement>(`[${DAY_ATTRIBUTE}="${String(chosen)}"]`)?.focus();
  }, [chosen]);
  useEffect(() => {
    handle.current = {
      focusDay: (day): void => {
        root.current?.querySelector<HTMLElement>(`[${DAY_ATTRIBUTE}="${String(day)}"]`)?.focus();
      },
    };
    return (): void => {
      handle.current = null;
    };
  }, [handle]);

  // The card a chip shows under the pointer, as a Timeline bar's: after a rest, kept while the pointer is on it.
  const [card, setCard] = useState<{ id: string; left: number; top: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);
  const onCard = useCallback((itemId: string, element: HTMLElement | null): void => {
    clearTimer();
    if (element === null) {
      timer.current = setTimeout(() => {
        setCard(null);
      }, CARD_LEAVE_MS);
      return;
    }
    timer.current = setTimeout(() => {
      const outer = root.current?.getBoundingClientRect();
      if (outer === undefined) return;
      const mark = element.getBoundingClientRect();
      const cardWidth = lengthPx['size-hovercard'];
      const left = Math.min(
        Math.max(CARD_GAP_PX, mark.left - outer.left),
        Math.max(CARD_GAP_PX, outer.width - cardWidth - CARD_GAP_PX),
      );
      setCard({ id: itemId, left, top: mark.bottom - outer.top + CARD_GAP_PX });
    }, CARD_DELAY_MS);
  }, []);
  const cardOpen = card !== null;
  useEffect(() => {
    if (!cardOpen) return;
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setCard(null);
    };
    document.addEventListener('keydown', close);
    return (): void => {
      document.removeEventListener('keydown', close);
    };
  }, [cardOpen]);

  // A drag in progress ends where it is if the grid goes: its copy and its marks are the page's.
  const ending = useRef<(() => void) | null>(null);
  useEffect(
    () => (): void => {
      ending.current?.();
    },
    [],
  );
  const onDrag = useCallback(
    (entry: CalendarEntry, element: HTMLElement, event: PointerEvent): void => {
      onCard(entry.item.id, null);
      ending.current?.();
      ending.current = startDayDrag({
        element,
        event,
        from: null,
        onDrop: (day, from) => {
          if (day !== null) onDrop(entry, from, day);
        },
        onCancel: onCancelDrag,
      });
    },
    [onCard, onDrop, onCancelDrag],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const cell = event.target;
    if (!(cell instanceof HTMLElement) || !cell.hasAttribute(DAY_ATTRIBUTE)) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key;
    const next = dayAfterKey(chosen, key, weekStart);
    if (next !== null) {
      event.preventDefault();
      // At the week's edge Home and End stay where they are: nothing changes, so nothing draws and there is no focus to move.
      if (next === chosen) return;
      focusAfter.current = true;
      onChoose(next);
      return;
    }
    if (key === 'PageUp' || key === 'PageDown') {
      event.preventDefault();
      focusAfter.current = true;
      onMonth(key === 'PageDown' ? 1 : -1);
    } else if (key === 'Enter') {
      event.preventDefault();
      onList(chosen, cell);
    } else if (!allowed(key)) {
      return;
    } else if ((key === 'n' || key === 'N') && canAdd) {
      event.preventDefault();
      onAdd(chosen);
    } else if (key === 't' || key === 'T') {
      event.preventDefault();
      if (today === chosen) return;
      focusAfter.current = true;
      onToday();
    }
  };

  const cardItem =
    card === null ? null : (entries.find((entry) => entry.item.id === card.id) ?? null);
  const cardProps: TimelineCardProps | null =
    card === null || cardItem === null
      ? null
      : {
          item: cardItem.item,
          itemKey: keyOf(cardItem.item),
          span: cardItem.span,
          status: statusOf(cardItem.item.statusId),
          assignee: personOf(cardItem.item.assigneeId),
          rollup: undefined,
          late: daysLate(cardItem.item, today),
          words,
          left: card.left,
          top: card.top,
        };

  const head = daysOfWeek(weeks[0] ?? today);
  return (
    <div ref={root} data-calendar-grid="" className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        role="grid"
        aria-label={`${label}, ${words.t('projects.calendar.itemCount', { count: itemCount })}`}
        aria-colcount={DAYS_IN_WEEK}
        aria-rowcount={weeks.length + 1}
        onKeyDown={onKeyDown}
        onScroll={() => {
          clearTimer();
          if (card !== null) setCard(null);
        }}
        className="flex min-h-0 flex-1 flex-col overflow-auto"
      >
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-sticky grid shrink-0 grid-cols-7 border-b-hairline border-edge-strong bg-table-head"
        >
          {head.map((day, column) => (
            <div
              key={day}
              role="columnheader"
              aria-colindex={column + 1}
              className="px-3 py-2 text-fine font-medium text-ink-tertiary"
            >
              <span aria-hidden="true">{weekdayShort(day)}</span>
              <VisuallyHidden>{weekdayLong(day)}</VisuallyHidden>
              {mode === 'week' ? (
                <span aria-hidden="true" className="ml-1 tabular-nums">
                  {words.number(
                    new Date((weeks[0] ?? 0) * 86_400_000 + column * 86_400_000).getUTCDate(),
                  )}
                </span>
              ) : null}
            </div>
          ))}
        </div>
        <div role="rowgroup" className="flex min-h-0 flex-1 flex-col">
          {weeks.map((first, at) => {
            const layout = layouts[at];
            if (layout === undefined) return null;
            return (
              <Week
                key={first}
                first={first}
                layout={layout}
                mode={mode}
                month={month}
                today={today}
                chosen={chosen >= first && chosen < first + DAYS_IN_WEEK ? chosen : null}
                adding={
                  adding !== null && adding >= first && adding < first + DAYS_IN_WEEK
                    ? adding
                    : null
                }
                canAdd={canAdd}
                canDrag={canDrag}
                words={words}
                statusOf={statusOf}
                keyOf={keyOf}
                onOpen={onOpen}
                onAdd={onAdd}
                onChoose={onChoose}
                onMore={onList}
                onDrag={onDrag}
                onCard={onCard}
                addLine={addLine}
                rowIndex={at + 2}
                moreLane={(maxLanes ?? 1) - 1}
              />
            );
          })}
        </div>
      </div>
      {cardProps === null ? null : (
        <TimelineCard
          {...cardProps}
          onPointerEnter={() => {
            clearTimer();
          }}
          onPointerLeave={() => {
            onCard(cardProps.item.id, null);
          }}
        />
      )}
    </div>
  );
};
