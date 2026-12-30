/**
 * The Timeline's grid (design 2026-12-12 `timeline-calendar-v1`, D-398): the outline of the List's rows on the left, held in
 * place while the days scroll; the days on the right under a sticky scale of months and weeks (or days, months, quarters);
 * weekends shaded; today a blue line; each item a bar in its status's tone, a milestone, an assumed bar or an open one.
 *
 * **Drawn for 5 000 items.** The rows are windowed as the List's are (`windowOf`): only those in sight and a few either side are
 * in the page, each placed by `transform`, and the scale and the weekends are drawn only for the days in sight and a viewport's
 * width either side. A day's width is one custom property on the scroller (`--day`): every bar, line and label is placed by
 * `calc(var(--day) * n)`, so a zoom changes that property and the scroll once a frame, and the rows are not drawn again — only
 * the scale's labels, and the bars' inside labels once the zoom settles. Ctrl + wheel and a pinch zoom around the pointer.
 *
 * **Dependencies** (D-403): the arrows are one SVG layer under the rows, drawn for the rows in the window only; a bar says in
 * words what its arrow says (it starts before its blocker ends, it is on the critical path, its slack), and its row's name
 * says what blocks it.
 *
 * **Changing days.** A bar opens its item; the keys move it (D-407), the pointer drags it (D-408) or one of its edges (D-412).
 * Making items on the grid comes later.
 */
import { lengthPx } from '@purlay/tokens';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { SCROLLS_ROWS } from '../../../ui/rows-clear';
import { StatusGlyph } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { windowOf } from '../../../ui/windowed-rows';
import { WorkGlyph } from '../parts/work-glyph';
import { BAR_LOOK } from './timeline-look';
import { LaneNote } from './timeline-lane-note';
import { TimelineArrows } from './timeline-arrows';
import type { ItemMarks, TimelinePlan } from './timeline-plan';
import { TimelineCard, type CardPerson, type TimelineCardProps } from './timeline-card';
import {
  ZOOMS,
  anchoredScroll,
  daysLate,
  estimateDays,
  labelsTouch,
  nearestZoom,
  perDayOf,
  scaleOf,
  tierOf,
  weekendsIn,
  zoomBy,
  type Rollup,
  type Run,
  type Span,
  type TimelineRow,
  type ZoomId,
} from './timeline-model';
import { movedDays } from './calendar-model';
import { isMenuKey } from '../../../ui/menu';
import type { ItemContextMenu } from '../parts/item-context-menu';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { startBarDrag } from './timeline-drag';
import { daysAfterKey, resizedDays, type BarEdge, type KeyedDays } from './timeline-keys';
import {
  itemRowLabel,
  resizeWords,
  spanWords,
  stageRowLabel,
  whenWords,
  tickLabel,
  type TimelineWords,
} from './timeline-words';
import type { BarHue } from './timeline-look';
import type { StatusShape } from '../../../ui/status-glyph';

/** Rows drawn beyond each edge of the viewport. */
const OVERSCAN = 6;
/** How long the pointer rests on a bar before its card shows, and the zoom rests before the labels are laid out again. */
const CARD_DELAY_MS = 350;
/** How long the card waits after the pointer leaves its bar: long enough to reach the card, short enough to feel gone. */
const CARD_LEAVE_MS = 150;
const SETTLE_MS = 150;
/** A preset zoom's glide; none under reduced motion. */
const ZOOM_GLIDE_MS = 200;
/** How far a wheel's notch zooms: a factor of e per hundred of its delta. */
const WHEEL_RATE = 0.01;
/** Weekends are shaded from this width of a day on: narrower, the stripes would be noise. */
const WEEKEND_FROM = 6;
/** The Today label names the date from this width of a day on: narrower, its words would cover the month's. */
const TODAY_DATE_FROM = 9;
/** Today, after a jump to it, sits this far into the lane: some of the past stays in sight. */
const TODAY_AT = 0.3;
/** A bar's title goes inside it when the bar is this much wider than the words (its glyph and padding). */
const INSIDE_ROOM = 36;
/** A bar offers its edges from this width on: narrower, the two would leave no middle to drag it by, and the keys resize it. */
const EDGES_FROM = 32;
/** A bar draws its status glyph from this width on. */
const GLYPH_FROM = 28;
/**
 * The width of a character of a bar's label, for deciding whether a title fits inside (12px Inter, Latin letters, measured): a
 * wider script errs toward the words after the bar, and a title that does not quite fit is cut, never spilled.
 */
const CHARACTER_WIDTH = 6.6;
/** A scale tick's label starts this far in (its `px-1`), and the Today flag's words have this much padding in all (its `px-2`). */
const TICK_PADDING = 4;
const FLAG_PADDING = 16;
/** The room kept between the Today flag and the scale's words beside it. */
const FLAG_ROOM = 4;

export interface TimelineGridHandle {
  /** Zooms to a preset, gliding unless reduced motion asks not to. */
  readonly zoomTo: (zoom: ZoomId) => void;
  /** Scrolls today into sight. */
  readonly showToday: () => void;
  /** Focuses an item's row, scrolling it into sight: where the focus goes back to when the panel closes. */
  readonly focusItem: (itemId: string) => void;
}

interface StatusOf {
  readonly hue: BarHue;
  readonly shape: StatusShape;
  readonly name: string;
}

export interface TimelineGridProps {
  readonly rows: readonly TimelineRow[];
  readonly spans: ReadonlyMap<string, Span>;
  readonly rollups: ReadonlyMap<string, Rollup>;
  /** The project's links as the grid draws them: arrows, what each bar says of them, the critical path. */
  readonly plan: TimelinePlan;
  readonly range: { readonly first: number; readonly last: number };
  readonly today: number;
  readonly weekStart: number;
  readonly phone: boolean;
  readonly reduced: boolean;
  /** The zoom the view opens at, and where a change of the preset nearest the zoom is told. */
  readonly zoom: ZoomId;
  readonly onZoom: (zoom: ZoomId) => void;
  readonly words: TimelineWords;
  readonly label: string;
  readonly itemCount: number;
  readonly isContainer: (item: SnapshotItem) => boolean;
  readonly statusOf: (statusId: string) => StatusOf;
  readonly personOf: (userId: string | null) => CardPerson | null;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly open: (itemId: string) => void;
  readonly fold: (itemId: string, open: boolean) => void;
  /** Whether the person may change an item's days, and the write that does (a key on a focused bar, D-397). */
  readonly canMove: boolean;
  readonly move: (item: SnapshotItem, to: KeyedDays) => void;
  /** Said once a zoom settles: the preset it is nearest. */
  readonly say: (words: string) => void;
  /** An item's context menu (D-417), opened from its row or bar by a right click, Shift+F10 or the menu key. */
  readonly menu?: ItemContextMenu<string>;
}

/** What a row needs to draw itself; everything else stays out, so a row is drawn again only when its own part changes. */
interface RowViewProps {
  readonly row: TimelineRow;
  /** Its context menu is open: the row stays marked while the pointer is in the menu (D-417). */
  readonly menuFor: boolean;
  readonly index: number;
  readonly top: number;
  readonly span: Span | undefined;
  readonly rollup: Rollup | undefined;
  readonly marks: ItemMarks | undefined;
  readonly first: number;
  /** The width of a day the labels were laid out at: it follows the zoom once the zoom settles. */
  readonly laidOut: number;
  readonly today: number;
  readonly phone: boolean;
  readonly container: boolean;
  readonly active: boolean;
  readonly words: TimelineWords;
  readonly status: StatusOf;
  readonly itemKey: string;
  readonly assignee: string | null;
  readonly movable: boolean;
  readonly onShift: (item: SnapshotItem, days: number) => void;
  readonly onResize: (item: SnapshotItem, edge: BarEdge, days: number) => void;
  readonly onFocusRow: (itemId: string, row: HTMLElement) => void;
  readonly onOpen: (itemId: string) => void;
  readonly onFold: (itemId: string, open: boolean) => void;
  readonly onCard: (itemId: string, element: HTMLElement | null) => void;
}

/** The ring's strip reaches across the viewport and takes no room of its own: it is pulled back as far as it is wide. */
const NEGATIVE_VIEWPORT = `calc(var(--timeline-viewport) * ${String(-1)})`;

/** Whether a focus came from the keyboard; where the engine cannot say, it is taken to have. */
const keyboardFocus = (element: Element): boolean => {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
};

/** `calc(var(--day) * n)`: a length of `n` days at the current zoom. */
const days = (count: number): string => `calc(var(--day) * ${String(count)})`;

const RowView = memo(function RowView({
  row,
  menuFor,
  index,
  top,
  span,
  rollup,
  marks,
  first,
  laidOut,
  today,
  phone,
  container,
  active,
  words,
  status,
  itemKey,
  assignee,
  movable,
  onShift,
  onResize,
  onFocusRow,
  onOpen,
  onFold,
  onCard,
}: RowViewProps): React.JSX.Element {
  const { t } = words;
  const { item } = row;
  const late = daysLate(item, today);
  const label = container
    ? stageRowLabel(words, {
        title: item.title,
        done: rollup?.done ?? 0,
        total: rollup?.total ?? 0,
        start: rollup?.start ?? null,
        end: rollup?.end ?? null,
      })
    : itemRowLabel(words, {
        key: itemKey,
        title: item.title,
        status: status.name,
        span: span ?? null,
        late,
        assignee,
        ...(marks === undefined ? {} : { marks }),
      });
  return (
    <div
      role="row"
      data-timeline-row=""
      data-item-id={item.id}
      // The column names are the first row.
      aria-rowindex={index + 2}
      aria-level={row.depth + 1}
      {...(row.parent ? { 'aria-expanded': row.open } : {})}
      aria-label={label}
      tabIndex={active ? 0 : -1}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onFocusRow(item.id, event.currentTarget);
      }}
      style={{ transform: `translateY(${String(top)}px)` }}
      className="group/row absolute inset-x-0 top-0 flex h-timeline-row border-b-hairline border-table-divider outline-none max-phone:h-touch"
    >
      <span
        aria-hidden="true"
        data-row-ring=""
        style={{
          width: 'var(--timeline-viewport)',
          marginRight: NEGATIVE_VIEWPORT,
        }}
        className="pointer-events-none sticky left-0 z-popover shrink-0"
      />
      <div
        role="gridcell"
        onClick={() => {
          onOpen(item.id);
        }}
        style={{
          paddingLeft: phone
            ? `calc(var(--space-2) + var(--space-2) * ${String(Math.min(row.depth, 3))})`
            : `calc(var(--space-3) + var(--space-5) * ${String(Math.min(row.depth, 3))})`,
        }}
        className={cn(
          'sticky left-0 z-sticky flex w-timeline-outline shrink-0 cursor-pointer items-center gap-2 border-r-hairline border-table-divider pr-3 text-row group-hover/row:bg-table-hover max-phone:w-timeline-outline-phone',
          menuFor ? 'bg-table-hover' : 'bg-table-surface',
          active && 'group-focus-within/row:bg-table-selected',
          container ? 'font-semibold text-ink' : 'text-ink',
        )}
      >
        {row.parent ? (
          <button
            type="button"
            tabIndex={-1}
            aria-expanded={row.open}
            aria-label={t(row.open ? 'projects.work.collapse' : 'projects.work.expand', {
              title: item.title,
            })}
            onClick={(event) => {
              event.stopPropagation();
              onFold(item.id, !row.open);
            }}
            className="inline-grid size-5 shrink-0 place-items-center rounded-1 text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:size-touch"
          >
            <WorkGlyph
              name="chevron"
              size="sm"
              turned={!row.open}
              className="transition-transform duration-opening ease-standard"
            />
          </button>
        ) : (
          <span aria-hidden="true" className="w-5 shrink-0" />
        )}
        {container ? (
          <>
            <span className="min-w-0 flex-1 truncate max-phone:hidden">{item.title}</span>
            <span className="hidden min-w-0 flex-1 truncate text-fine-loose phone:hidden max-phone:inline">
              {item.title}
            </span>
            <span className="shrink-0 text-fine-loose font-normal text-ink-tertiary tabular-nums max-phone:hidden">
              {words.number(rollup?.done ?? 0)}/{words.number(rollup?.total ?? 0)}
            </span>
          </>
        ) : (
          <>
            <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
              {itemKey}
            </span>
            <span className="min-w-0 flex-1 truncate max-phone:text-fine-loose">{item.title}</span>
            {span === undefined ? (
              <span className="shrink-0 text-fine-loose text-ink-tertiary max-phone:hidden">
                {t('projects.timeline.noDates')}
              </span>
            ) : null}
          </>
        )}
      </div>
      <div role="gridcell" className="relative min-w-0 flex-1">
        {/* What the lane draws, in words, for a screen reader read cell by cell: the row's name says it whole. */}
        <VisuallyHidden>
          {container || (rollup !== undefined && span === undefined)
            ? rollup?.start == null || rollup.end === null
              ? t('projects.work.dates.none')
              : spanWords(words, rollup.start, rollup.end)
            : [
                whenWords(words, span ?? null),
                ...(late > 0 ? [t('projects.timeline.late', { count: late })] : []),
                ...(marks === undefined
                  ? []
                  : [
                      ...(marks.conflictsWith.length > 0
                        ? [
                            t('projects.timeline.conflictAfter', {
                              names: marks.conflictsWith.join(', '),
                            }),
                          ]
                        : []),
                      ...(marks.critical ? [t('projects.timeline.critical')] : []),
                      ...(marks.slackDays > 0
                        ? [t('projects.timeline.slack', { count: marks.slackDays })]
                        : []),
                    ]),
              ].join(', ')}
        </VisuallyHidden>
        {container || (rollup !== undefined && span === undefined) ? (
          <Summary rollup={rollup} first={first} words={words} phone={phone} />
        ) : span === undefined ? null : (
          <Bar
            item={item}
            span={span}
            rollup={rollup}
            marks={marks}
            first={first}
            laidOut={laidOut}
            late={late}
            phone={phone}
            status={status}
            words={words}
            movable={movable}
            onShift={onShift}
            onResize={onResize}
            onOpen={onOpen}
            onCard={onCard}
          />
        )}
      </div>
    </div>
  );
});

/** A stage's span: a thin line over the days its work covers, filled as far as its work is done, and its numbers after it. */
const Summary = ({
  rollup,
  first,
  words,
  phone,
}: {
  readonly rollup: Rollup | undefined;
  readonly first: number;
  readonly words: TimelineWords;
  readonly phone: boolean;
}): React.JSX.Element | null => {
  if (rollup === undefined || rollup.start === null || rollup.end === null) return null;
  const share = rollup.total === 0 ? 0 : rollup.done / rollup.total;
  const done = words.t('projects.timeline.stageDone', { done: rollup.done, total: rollup.total });
  return (
    <>
      <span
        aria-hidden="true"
        data-timeline-summary=""
        style={{ left: days(rollup.start - first), width: days(rollup.end - rollup.start + 1) }}
        className="absolute top-1/2 flex h-3 -translate-y-1/2 items-center"
      >
        <span className="block h-2 w-full overflow-clip rounded-pill border-hairline border-timeline-summary bg-progress-track">
          <span
            className="block h-full origin-left bg-timeline-summary"
            style={{ transform: `scaleX(${String(share)})` }}
          />
        </span>
        {/* Its ends, as a bracket's: a stage too short to be a line still reads as a span, never a dot. */}
        <span className="absolute inset-y-0 left-0 w-0-5 bg-timeline-summary" />
        <span className="absolute inset-y-0 right-0 w-0-5 bg-timeline-summary" />
      </span>
      <LaneNote left={days(rollup.end + 1 - first)} className="tabular-nums">
        {phone ? done : `${done} · ${spanWords(words, rollup.start, rollup.end)}`}
      </LaneNote>
    </>
  );
};

/** An item on the lane: a bar (its start assumed, or its end open) or a milestone, and the words after it. */
const Bar = ({
  item,
  span,
  rollup,
  marks,
  first,
  laidOut,
  late,
  phone,
  status,
  words,
  movable,
  onShift,
  onResize,
  onOpen,
  onCard,
}: {
  readonly item: SnapshotItem;
  readonly span: Span;
  readonly rollup: Rollup | undefined;
  readonly marks: ItemMarks | undefined;
  readonly first: number;
  readonly laidOut: number;
  readonly late: number;
  readonly phone: boolean;
  readonly status: StatusOf;
  readonly words: TimelineWords;
  /** Whether the bar may be dragged to other days, and the write of how many (D-408). */
  readonly movable: boolean;
  readonly onShift: (item: SnapshotItem, days: number) => void;
  /** The write of an edge moved (D-412): only a bar of two real days has edges to hold. */
  readonly onResize: (item: SnapshotItem, edge: BarEdge, days: number) => void;
  readonly onOpen: (itemId: string) => void;
  readonly onCard: (itemId: string, element: HTMLElement | null) => void;
}): React.JSX.Element => {
  const { t } = words;
  const look = BAR_LOOK[status.hue];
  const count = rollup === undefined || rollup.total === 0 ? null : rollup;
  const after: React.ReactNode[] = [];
  const pointer = {
    onClick: (event: React.MouseEvent): void => {
      event.stopPropagation();
      onOpen(item.id);
    },
    onPointerEnter: (event: React.PointerEvent<HTMLElement>): void => {
      onCard(item.id, event.currentTarget);
    },
    onPointerLeave: (): void => {
      onCard(item.id, null);
    },
    // A touch drags the grid itself, so a finger moves nothing; the keys and the panel change days there.
    ...(movable
      ? {
          onPointerDown: (event: React.PointerEvent<HTMLElement>): void => {
            if (event.button !== 0 || event.pointerType === 'touch') return;
            startBarDrag({
              element: event.currentTarget,
              event: event.nativeEvent,
              dayWidth: laidOut,
              onStart: () => {
                onCard(item.id, null);
              },
              onDrop: (count) => {
                onShift(item, count);
              },
            });
          },
        }
      : {}),
  };
  const lateWords =
    late > 0 ? (
      <span key="late" className="inline-flex items-center gap-1 font-medium text-danger-text">
        <WorkGlyph name="alert" size="sm" />
        {t('projects.timeline.late', { count: late })}
      </span>
    ) : null;
  // What the item's links say after it (D-403), in words as well as in the arrow and the ring: colour is never the only cue.
  const slack = marks?.slack ?? null;
  const linkWords = [
    marks === undefined || marks.conflictsWith.length === 0 ? null : (
      <span
        key="conflict"
        className="inline-flex items-center gap-1 font-medium text-timeline-conflict"
      >
        <WorkGlyph name="alert" size="sm" />
        {t('projects.timeline.conflictAfter', { names: marks.conflictsWith.join(', ') })}
      </span>
    ),
    marks?.critical === true ? (
      <span key="critical" className="font-semibold text-timeline-critical">
        {t('projects.timeline.critical')}
      </span>
    ) : null,
    slack === null ? null : (
      <span key="slack" className="text-ink-tertiary">
        {t('projects.timeline.slack', { count: slack.days })}
      </span>
    ),
  ];
  const slackBar =
    slack === null ? null : (
      <span
        aria-hidden="true"
        data-timeline-slack=""
        style={{ left: days(slack.from - first), width: days(slack.to - slack.from + 1) }}
        className="timeline-slack pointer-events-none absolute top-1/2 h-2 -translate-y-1/2 rounded-pill border-hairline border-timeline-hatch"
      />
    );
  if (span.kind === 'milestone') {
    return (
      <>
        {slackBar}
        <span
          aria-hidden="true"
          data-timeline-milestone=""
          {...pointer}
          style={{ left: `calc(${days(span.start - first)} + var(--day) / 2)` }}
          className="absolute top-1/2 z-raised size-4 -translate-1/2 cursor-pointer"
        >
          <svg viewBox="0 0 16 16" focusable="false" className="size-4 overflow-visible">
            {marks?.critical === true ? (
              <path
                d="M8 0 16 8 8 16 0 8Z"
                strokeLinejoin="round"
                className="fill-none stroke-timeline-critical stroke-2"
              />
            ) : null}
            <path
              d="M8 1.5 14.5 8 8 14.5 1.5 8Z"
              strokeLinejoin="round"
              className={cn('glyph-ring', look.diamond)}
            />
          </svg>
        </span>
        <LaneNote
          left={
            slack === null
              ? `calc(${days(span.start - first)} + var(--day) / 2 + var(--space-3-5) - var(--space-2))`
              : days(slack.to + 1 - first)
          }
        >
          <span>
            {item.title} · {words.day(span.end)}
          </span>
          {lateWords}
          {linkWords}
        </LaneNote>
      </>
    );
  }
  const length = span.end - span.start + 1;
  const width = length * laidOut;
  const named =
    count === null
      ? item.title
      : `${item.title} ${words.number(count.done)}/${words.number(count.total)}`;
  const inside = !phone && width >= named.length * CHARACTER_WIDTH + INSIDE_ROOM;
  // Only a bar of two real days has edges: an assumed start or an open end is no day to pull, and pulling it would move the bar.
  const edges = movable && span.kind === 'bar' && width >= EDGES_FROM;
  const holdEdge =
    (edge: BarEdge) =>
    (event: React.PointerEvent<HTMLElement>): void => {
      // The edge's press is not the bar's: only this end moves.
      event.stopPropagation();
      const bar = event.currentTarget.parentElement;
      if (event.button !== 0 || event.pointerType === 'touch' || bar === null) return;
      startBarDrag({
        element: bar,
        event: event.nativeEvent,
        dayWidth: laidOut,
        resize: {
          side: edge,
          length,
          describe: (count) =>
            resizeWords(
              words,
              span.start + (edge === 'start' ? count : 0),
              span.end + (edge === 'end' ? count : 0),
            ),
          // The days in sight: right of the outline, which stays in place over them, to the scroller's edge.
          lane: () => {
            const box = (bar.closest('[data-timeline-scroller]') ?? bar).getBoundingClientRect();
            return { left: box.left + lengthPx['size-timeline-outline'], right: box.right };
          },
        },
        onStart: () => {
          onCard(item.id, null);
        },
        onDrop: (count) => {
          onResize(item, edge, count);
        },
      });
    };
  if (span.kind === 'assumed')
    after.push(
      <span key="assumed">
        {t('projects.timeline.assumed', {
          count: estimateDays(item.estimateMinutes) ?? length,
        })}
      </span>,
    );
  if (span.kind === 'open') after.push(<span key="open">{t('projects.timeline.noDue')}</span>);
  if (!inside) after.unshift(<span key="name">{named}</span>);
  if (lateWords !== null) after.push(lateWords);
  after.push(...linkWords.filter((each) => each !== null));
  return (
    <>
      {slackBar}
      <span
        aria-hidden="true"
        data-timeline-bar={span.kind}
        {...pointer}
        style={{
          left: days(span.start - first),
          // A held edge adds to the width as the pointer goes, without a draw (`startBarDrag`).
          width: edges ? `calc(${days(length)} + var(--bar-grow, 0px))` : days(length),
        }}
        className={cn(
          'group/bar peer/bar absolute top-1/2 z-raised flex h-timeline-bar -translate-y-1/2 cursor-pointer items-center gap-1 overflow-clip rounded-1 border-hairline px-2 text-fine-loose font-medium',
          look.tint,
          look.edge,
          'data-dragging:cursor-grabbing data-dragging:shadow-raised data-resizing:cursor-col-resize data-resizing:shadow-raised',
          span.kind === 'assumed' && 'timeline-hatch',
          span.kind === 'open' && 'timeline-open-end rounded-r-none',
          marks?.critical === true && 'ring-2 ring-timeline-critical',
        )}
      >
        {width >= GLYPH_FROM ? (
          <StatusGlyph shape={status.shape} className={look.glyph} tick={look.tick} />
        ) : null}
        {inside ? (
          <>
            <span className="min-w-0 truncate">{item.title}</span>
            {count === null ? null : (
              <span className="ml-auto shrink-0 pl-1 tabular-nums">
                {words.number(count.done)}/{words.number(count.total)}
              </span>
            )}
          </>
        ) : null}
        {count === null ? null : (
          <span
            data-timeline-progress=""
            className="absolute inset-x-0 bottom-0 h-0-5 rounded-pill"
          >
            <span
              className={cn('block h-full rounded-pill', look.fill)}
              style={{ width: `${String((count.done / count.total) * 100)}%` }}
            />
          </span>
        )}
        {late > 0 ? <span className="absolute inset-y-0 right-0 w-0-5 bg-danger-fill" /> : null}
        {edges
          ? (['start', 'end'] as const).map((edge) => (
              <span
                key={edge}
                data-timeline-edge={edge}
                onPointerDown={holdEdge(edge)}
                className={cn(
                  'absolute inset-y-0 flex w-2 cursor-col-resize items-center justify-center',
                  edge === 'start' ? 'left-0' : 'right-0',
                )}
              >
                {/* Its grip, in the bar's ink: shown under the pointer, while held, and on the row the keyboard is on. */}
                <span className="h-3 w-0-5 rounded-pill bg-current opacity-0 transition-opacity duration-hover ease-standard group-hover/bar:opacity-100 group-focus-visible/row:opacity-100 group-data-resizing/bar:opacity-100" />
              </span>
            ))
          : null}
      </span>
      {after.length === 0 ? null : (
        <LaneNote
          left={days((slack?.to ?? span.end) + 1 - first)}
          // Under a held edge the bar would run over its words: the slip says its days instead.
          className="peer-data-resizing/bar:invisible"
        >
          {after.flatMap((part, at) =>
            at === 0 ? [part] : [<span key={`dot-${String(at)}`}>·</span>, part],
          )}
        </LaneNote>
      )}
    </>
  );
};

/** The scale over the days in the window, the weekends and the lines under it: drawn again as the window or the zoom moves. */
const Scale = memo(function Scale({
  from,
  to,
  first,
  perDay,
  weekStart,
  today,
  flag,
  words,
}: {
  readonly from: number;
  readonly to: number;
  readonly first: number;
  readonly perDay: number;
  readonly weekStart: number;
  readonly today: number;
  /** What the Today flag covers of the lower line: a tick's words that would run into it are left out. */
  readonly flag: Run;
  readonly words: TimelineWords;
}): React.JSX.Element {
  const tier = tierOf(perDay);
  const scale = scaleOf(tier, from, to, weekStart);
  return (
    <>
      {scale.top.map((tick) => (
        <span
          key={`top-${String(tick.day)}`}
          style={{ left: days(tick.day - first), width: days(tick.days) }}
          className="absolute top-0 flex h-6 items-center overflow-clip border-l-hairline border-edge-strong text-fine-loose font-medium whitespace-nowrap text-ink-secondary"
        >
          <span className="sticky px-2" style={{ left: 'var(--timeline-outline)' }}>
            {tickLabel(words, 'top', tier, tick.day, tick.days, perDay)}
          </span>
        </span>
      ))}
      {scale.bottom.map((tick) => {
        const label = tickLabel(words, 'bottom', tier, tick.day, tick.days, perDay);
        const from = (tick.day - first) * perDay + TICK_PADDING;
        const clear = !labelsTouch(
          flag,
          { from, to: from + label.length * CHARACTER_WIDTH },
          FLAG_ROOM,
        );
        return (
          <span
            key={`bottom-${String(tick.day)}`}
            style={{ left: days(tick.day - first), width: days(tick.days) }}
            className={cn(
              'absolute top-6 flex h-6 items-center overflow-clip border-l-hairline border-table-divider px-1 text-fine-loose whitespace-nowrap tabular-nums',
              tier === 'day' && tick.day === today ? 'font-semibold text-ink' : 'text-ink-tertiary',
            )}
          >
            {clear ? label : null}
          </span>
        );
      })}
    </>
  );
});

const Backdrop = memo(function Backdrop({
  from,
  to,
  first,
  perDay,
  weekStart,
}: {
  readonly from: number;
  readonly to: number;
  readonly first: number;
  readonly perDay: number;
  readonly weekStart: number;
}): React.JSX.Element {
  const tier = tierOf(perDay);
  const lines = tier === 'day' ? [] : scaleOf(tier, from, to, weekStart).bottom;
  return (
    <>
      {perDay >= WEEKEND_FROM
        ? weekendsIn(from, to).map((saturday) => (
            <span
              key={`weekend-${String(saturday)}`}
              data-timeline-weekend=""
              style={{ left: days(saturday - first), width: days(2) }}
              className="absolute inset-y-0 bg-timeline-weekend"
            />
          ))
        : null}
      {lines.map((tick) => (
        <span
          key={`line-${String(tick.day)}`}
          style={{ left: days(tick.day - first) }}
          className="absolute inset-y-0 w-hair bg-table-divider"
        />
      ))}
    </>
  );
});

interface Shown {
  readonly start: number;
  readonly end: number;
  /** The days the scale and the weekends are drawn for: those in sight and a viewport either side. */
  readonly from: number;
  readonly to: number;
}

export const TimelineGrid = forwardRef<TimelineGridHandle, TimelineGridProps>(function TimelineGrid(
  {
    rows,
    spans,
    rollups,
    plan,
    range,
    today,
    weekStart,
    phone,
    reduced,
    zoom,
    onZoom,
    words,
    label,
    itemCount,
    isContainer,
    statusOf,
    personOf,
    keyOf,
    open,
    fold,
    canMove,
    move,
    say,
    menu,
  },
  handle,
) {
  const { t } = words;
  // T is a single key (D-453); the zoom's + and − and the arrows never ask.
  const singleKeys = useSingleKeys();
  const scroller = useRef<HTMLDivElement>(null);
  const rowHeight = phone ? lengthPx['size-touch'] : lengthPx['size-timeline-row'];
  const outline = phone
    ? lengthPx['size-timeline-outline-phone']
    : lengthPx['size-timeline-outline'];
  const [perDay, setPerDay] = useState(() => perDayOf(zoom));
  const [laidOut, setLaidOut] = useState(perDay);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [shown, setShown] = useState<Shown>({
    start: 0,
    end: 0,
    from: range.first,
    to: range.first,
  });
  // The row with the tab stop, by its item: a fold, a search or a change above it never hands the stop to another item.
  const [activeId, setActiveId] = useState<string | null>(null);
  const lastActive = useRef(0);
  /** The item under the pointer or the keyboard: its arrows are lit. */
  const [lit, setLit] = useState<string | null>(null);
  const [card, setCard] = useState<{
    readonly id: string;
    readonly left: number;
    readonly top: number;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const cardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The day under the pointer a zoom keeps in place, and the width it was at, until the zoom is drawn. */
  const anchor = useRef<{ readonly at: number; readonly from: number } | null>(null);
  const glide = useRef(0);
  const focusing = useRef(0);
  const placed = useRef(false);
  /** The width drawn now, and the width last asked for: a zoom's anchor is from what is drawn, the next step from what was asked. */
  const drawnPerDay = useRef(perDay);
  const askedPerDay = useRef(perDay);
  /** The first day the grid was drawn from: when the items move it, the scroll follows so the days in sight stay put. */
  const drawnFirst = useRef(range.first);

  const laneWidth = Math.max(0, viewport.width - outline);
  const last = Math.max(range.last, range.first + Math.ceil(laneWidth / perDay) + 7);
  const dayCount = last - range.first + 1;
  const height = rows.length * rowHeight;

  /** What is in sight at a scroll and a zoom: the rows' window and the days', kept while the sight stays inside them. */
  const sightOf = useCallback(
    (element: HTMLDivElement, at: number, was: Shown | null): Shown => {
      const { start, end } = windowOf({
        scrollTop: element.scrollTop,
        height: element.clientHeight,
        rowHeight,
        count: rows.length,
        overscan: OVERSCAN,
      });
      const lane = Math.max(0, element.clientWidth - outline);
      const firstSeen = range.first + Math.floor(element.scrollLeft / at);
      const lastSeen = range.first + Math.ceil((element.scrollLeft + lane) / at);
      const reach = Math.ceil(lane / at);
      const keep = was !== null && was.from <= firstSeen && was.to >= lastSeen;
      return {
        start,
        end,
        from: keep ? was.from : firstSeen - reach,
        to: keep ? was.to : lastSeen + reach,
      };
    },
    [rowHeight, rows.length, outline, range.first],
  );

  const look = useCallback(
    (at: number): void => {
      const element = scroller.current;
      if (element === null) return;
      setShown((was) => {
        const next = sightOf(element, at, was);
        return next.start === was.start &&
          next.end === was.end &&
          next.from === was.from &&
          next.to === was.to
          ? was
          : next;
      });
    },
    [sightOf],
  );

  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const measure = (): void => {
      setViewport((was) =>
        was.width === element.clientWidth && was.height === element.clientHeight
          ? was
          : { width: element.clientWidth, height: element.clientHeight },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, []);

  // The zoom is drawn: the day under the pointer is put back under it, then what is in sight is worked out at the new width.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const held = anchor.current;
    if (held !== null) {
      element.scrollLeft = anchoredScroll({
        scrollLeft: element.scrollLeft,
        anchor: held.at,
        from: held.from,
        to: perDay,
      });
      anchor.current = null;
    }
    drawnPerDay.current = perDay;
    look(perDay);
  }, [perDay, look, rows, viewport]);

  // The items moved the grid's first day (a search, a change, a new item): every bar moved by as much, and the scroll with them.
  useLayoutEffect(() => {
    const element = scroller.current;
    const was = drawnFirst.current;
    drawnFirst.current = range.first;
    if (element === null || was === range.first || !placed.current) return;
    element.scrollLeft = Math.max(0, element.scrollLeft + (was - range.first) * perDay);
    look(perDay);
  }, [range.first, perDay, look]);

  // Opened at today, some of the past in sight.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null || placed.current || viewport.width === 0) return;
    placed.current = true;
    element.scrollLeft = Math.max(0, (today - range.first) * perDay - laneWidth * TODAY_AT);
    look(perDay);
  }, [viewport.width, today, range.first, perDay, laneWidth, look]);

  // The labels follow the zoom once it rests, and the preset nearest it is told.
  useEffect(() => {
    const timer = setTimeout(() => {
      setLaidOut(perDay);
      // A preset's glide says its own preset when it lands; a pause on its way is not a choice.
      if (glide.current === 0) onZoom(nearestZoom(perDay));
    }, SETTLE_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [perDay, onZoom]);

  /** Zooms to a width, the day at `at` px into the lane kept under it; the middle of the lane when none is given. */
  const zoomAt = useCallback(
    (next: number, at: number | null): void => {
      const to = zoomBy(next, 1);
      if (to === askedPerDay.current) return;
      askedPerDay.current = to;
      // Back at the width drawn now, nothing is drawn again: an anchor kept for it would be a later zoom's by mistake.
      if (to === drawnPerDay.current) {
        anchor.current = null;
        setPerDay(to);
        return;
      }
      const element = scroller.current;
      const middle = element === null ? 0 : (element.clientWidth - outline) / 2;
      // Two zooms in one frame keep the first's anchor: the scroll is still the drawn width's.
      anchor.current ??= { at: at ?? middle, from: drawnPerDay.current };
      setPerDay(to);
    },
    [outline],
  );
  /** A wheel or a pinch takes over from a preset's glide. */
  const stopGlide = useCallback((): void => {
    cancelAnimationFrame(glide.current);
    glide.current = 0;
  }, []);

  const zoomTo = useCallback(
    (preset: ZoomId): void => {
      cancelAnimationFrame(glide.current);
      const target = perDayOf(preset);
      say(t('projects.timeline.zoomSaid', { zoom: t(`projects.timeline.zoom.${preset}`) }));
      if (reduced || typeof performance === 'undefined') {
        zoomAt(target, null);
        return;
      }
      const from = askedPerDay.current;
      const started = performance.now();
      // The frame's own clock is read, not the callback's argument, whose origin an engine may not share with it.
      const step = (): void => {
        const progress = Math.min(1, (performance.now() - started) / ZOOM_GLIDE_MS);
        const eased = 1 - (1 - progress) ** 3;
        zoomAt(Math.exp(Math.log(from) + (Math.log(target) - Math.log(from)) * eased), null);
        glide.current = progress < 1 ? requestAnimationFrame(step) : 0;
      };
      glide.current = requestAnimationFrame(step);
    },
    [reduced, say, t, zoomAt],
  );

  const flagWords =
    perDay >= TODAY_DATE_FROM
      ? t('projects.timeline.todayFlag', { date: words.day(today) })
      : t('projects.timeline.today');
  const flagWidth = flagWords.length * CHARACTER_WIDTH + FLAG_PADDING;
  const showToday = useCallback((): void => {
    const element = scroller.current;
    if (element === null) return;
    const left = Math.max(0, (today - range.first) * perDay - laneWidth * TODAY_AT);
    element.scrollTo({ left, behavior: reduced ? 'auto' : 'smooth' });
    look(perDay);
  }, [today, range.first, perDay, laneWidth, reduced, look]);

  // Ctrl or ⌘ with the wheel (a trackpad's pinch arrives so) zooms around the pointer, once a frame whatever the events.
  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    let factor = 1;
    let at = 0;
    let frame = 0;
    const wheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      factor *= Math.exp(-event.deltaY * WHEEL_RATE);
      at = event.clientX - element.getBoundingClientRect().left - outline;
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const by = factor;
        factor = 1;
        stopGlide();
        zoomAt(askedPerDay.current * by, at);
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return (): void => {
      element.removeEventListener('wheel', wheel);
      cancelAnimationFrame(frame);
    };
  }, [outline, zoomAt, stopGlide]);

  // Two fingers on a touch screen zoom between them.
  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const touches = new Map<number, { readonly x: number; readonly y: number }>();
    let startDistance = 0;
    let startPerDay = 0;
    const apart = (): number => {
      const [a, b] = [...touches.values()];
      return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
    };
    const down = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch') return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2) {
        startDistance = apart();
        startPerDay = askedPerDay.current;
        stopGlide();
      }
    };
    const move = (event: PointerEvent): void => {
      if (!touches.has(event.pointerId)) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size !== 2 || startDistance === 0) return;
      const [a, b] = [...touches.values()];
      if (a === undefined || b === undefined) return;
      const middle = (a.x + b.x) / 2 - element.getBoundingClientRect().left - outline;
      zoomAt(startPerDay * (apart() / startDistance), middle);
    };
    const up = (event: PointerEvent): void => {
      touches.delete(event.pointerId);
      if (touches.size < 2) startDistance = 0;
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    return (): void => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
    };
  }, [outline, zoomAt, stopGlide]);

  useEffect(
    () => (): void => {
      cancelAnimationFrame(glide.current);
      cancelAnimationFrame(focusing.current);
      if (cardTimer.current !== null) clearTimeout(cardTimer.current);
    },
    [],
  );

  const onCard = useCallback((itemId: string, element: HTMLElement | null): void => {
    if (cardTimer.current !== null) clearTimeout(cardTimer.current);
    if (element === null) {
      setLit(null);
      // A moment's grace, so the pointer can cross from the bar onto the card and stay there (WCAG 1.4.13).
      cardTimer.current = setTimeout(() => {
        setCard(null);
      }, CARD_LEAVE_MS);
      return;
    }
    cardTimer.current = setTimeout(() => {
      // The arrows are lit once the pointer rests, as the card shows: a scroll under a still pointer lights nothing.
      setLit(itemId);
      const frame = box.current;
      if (frame === null || !element.isConnected) return;
      const outer = frame.getBoundingClientRect();
      const mark = element.getBoundingClientRect();
      const cardWidth = lengthPx['size-hovercard'];
      const gap = lengthPx['space-2'];
      const left = Math.min(
        Math.max(gap, mark.left - outer.left),
        Math.max(gap, outer.width - cardWidth - gap),
      );
      setCard({ id: itemId, left, top: mark.bottom - outer.top + gap });
    }, CARD_DELAY_MS);
  }, []);

  // Escape closes the card wherever the focus is, before anything behind it takes the key.
  const cardOpen = card !== null;
  useEffect(() => {
    if (!cardOpen) return;
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setCard(null);
    };
    document.addEventListener('keydown', escape, true);
    return (): void => {
      document.removeEventListener('keydown', escape, true);
    };
  }, [cardOpen]);

  const count = rows.length;
  const indexOf = useMemo(() => new Map(rows.map((row, at) => [row.item.id, at])), [rows]);
  const found = activeId === null ? undefined : indexOf.get(activeId);
  const current = found ?? Math.min(lastActive.current, Math.max(0, count - 1));
  lastActive.current = current;

  /** Scrolls a row into sight, the least that shows it whole, and its bar too when it is out of sight sideways. */
  const showRow = useCallback(
    (index: number): void => {
      const element = scroller.current;
      const row = rows[index];
      if (element === null || row === undefined) return;
      const top = index * rowHeight;
      const head = lengthPx['size-timeline-head'];
      const room = element.clientHeight - head;
      if (top < element.scrollTop) element.scrollTop = top;
      else if (top + rowHeight > element.scrollTop + room)
        element.scrollTop = top + rowHeight - room;
      const span = spans.get(row.item.id) ?? null;
      const rollup = rollups.get(row.item.id);
      const start = span?.start ?? rollup?.start ?? null;
      const end = span?.end ?? rollup?.end ?? null;
      if (start !== null && end !== null) {
        const lane = element.clientWidth - outline;
        const x0 = (start - range.first) * perDay;
        const x1 = (end + 1 - range.first) * perDay;
        if (x1 < element.scrollLeft || x0 > element.scrollLeft + lane)
          element.scrollLeft = Math.max(0, x0 - lane * TODAY_AT);
      }
      look(perDay);
    },
    [rows, rowHeight, spans, rollups, outline, range.first, perDay, look],
  );

  const goTo = useCallback(
    (index: number): void => {
      showRow(index);
      const itemId = rows[index]?.item.id;
      if (itemId === undefined) return;
      setActiveId(itemId);
      cancelAnimationFrame(focusing.current);
      focusing.current = requestAnimationFrame(() => {
        scroller.current
          ?.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`)
          ?.focus({ preventScroll: true });
      });
    },
    [showRow, rows],
  );

  useImperativeHandle(
    handle,
    () => ({
      zoomTo,
      showToday,
      focusItem: (itemId): void => {
        const index = rows.findIndex((row) => row.item.id === itemId);
        if (index !== -1) goTo(index);
      },
    }),
    [zoomTo, showToday, rows, goTo],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const element = scroller.current;
    if (element === null || !(event.target instanceof HTMLElement)) return;
    const key = event.key;
    // Ctrl, or ⌘ on a Mac whose Ctrl with the arrows is the system's: the start alone (D-412).
    const mod = event.ctrlKey || event.metaKey;
    // A leaf's own days move with Left and Right (Alt: its due day only, Ctrl or ⌘ its start). A stage's days are what it holds,
    // and a row with children keeps the plain arrows for folding (Shift, Alt, Ctrl or ⌘ still move it); an item with no day has
    // none, so for all of these the key goes on walking the tree.
    const moving = rows[current];
    if (
      canMove &&
      moving !== undefined &&
      !isContainer(moving.item) &&
      (!moving.parent || event.shiftKey || event.altKey || mod) &&
      event.target.getAttribute('aria-rowindex') !== null
    ) {
      const to = daysAfterKey(moving.item, key, {
        shift: event.shiftKey,
        alt: event.altKey,
        mod,
      });
      // Alt, or ⌘, with an arrow is the browser's Back and Forward: on a bar it resizes, or does nothing where that end is held.
      const resizing = event.altKey !== mod && (key === 'ArrowLeft' || key === 'ArrowRight');
      if (to !== null || resizing) event.preventDefault();
      if (to !== null) {
        move(moving.item, to);
        return;
      }
    }
    if (mod || event.altKey) return;
    if ((key === 't' || key === 'T') && singleKeys.allowed(key)) {
      event.preventDefault();
      showToday();
      return;
    }
    const at = ZOOMS.findIndex((each) => each.id === nearestZoom(perDay));
    if (key === '+' || key === '=' || key === '-') {
      const preset = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + (key === '-' ? 1 : -1)))];
      if (preset !== undefined) {
        event.preventDefault();
        zoomTo(preset.id);
      }
      return;
    }
    if (event.target.getAttribute('aria-rowindex') === null || count === 0) return;
    const row = rows[current];
    if (row === undefined) return;
    const page = Math.max(1, Math.floor(element.clientHeight / rowHeight) - 1);
    let next: number | null = null;
    if (key === 'ArrowDown') next = Math.min(count - 1, current + 1);
    else if (key === 'ArrowUp') next = Math.max(0, current - 1);
    else if (key === 'PageDown') next = Math.min(count - 1, current + page);
    else if (key === 'PageUp') next = Math.max(0, current - page);
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = count - 1;
    else if (key === 'ArrowRight' && row.parent) {
      if (row.open) next = current + 1;
      else fold(row.item.id, true);
    } else if (key === 'ArrowLeft') {
      if (row.parent && row.open) fold(row.item.id, false);
      else
        for (let back = current - 1; back >= 0; back -= 1)
          if ((rows[back]?.depth ?? 0) < row.depth) {
            next = back;
            break;
          }
    } else if (menu !== undefined && isMenuKey(event) && !isContainer(row.item)) {
      event.preventDefault();
      menu.openUnder(event.target, row.item.id);
      return;
    } else if (key === 'Enter') {
      event.preventDefault();
      open(row.item.id);
      return;
    } else return;
    event.preventDefault();
    if (next !== null) goTo(next);
  };

  const drawn = Array.from(
    { length: Math.max(0, shown.end - shown.start) },
    (_, at) => shown.start + at,
  );
  // The row with the tab stop stays in the page wherever the grid is scrolled, so the focus is never lost to a row that left.
  if (count > 0 && (current < shown.start || current >= shown.end)) drawn.unshift(current);

  const cardItem =
    card === null ? null : (rows.find((row) => row.item.id === card.id)?.item ?? null);
  const cardProps: TimelineCardProps | null =
    card === null || cardItem === null
      ? null
      : {
          item: cardItem,
          itemKey: keyOf(cardItem),
          span: spans.get(cardItem.id) ?? null,
          status: statusOf(cardItem.statusId),
          assignee: personOf(cardItem.assigneeId),
          rollup: rollups.get(cardItem.id),
          marks: plan.marks.get(cardItem.id),
          late: daysLate(cardItem, today),
          words,
          left: card.left,
          top: card.top,
        };

  const onFocusRow = useCallback(
    (itemId: string, row: HTMLElement): void => {
      setActiveId(itemId);
      // From the keyboard, the focused row's card shows as the pointer's does: what a bar says is not the pointer's alone.
      const mark = row.querySelector<HTMLElement>('[data-timeline-bar], [data-timeline-milestone]');
      if (!keyboardFocus(row)) return;
      if (mark !== null) onCard(itemId, mark);
      else setLit(itemId);
    },
    [onCard],
  );
  const shiftBy = useCallback(
    (item: SnapshotItem, count: number): void => {
      move(item, movedDays(item, count));
    },
    [move],
  );
  const resizeBy = useCallback(
    (item: SnapshotItem, edge: BarEdge, count: number): void => {
      const to = resizedDays(item, edge, count);
      if (to !== null) move(item, to);
    },
    [move],
  );
  const onOpen = useCallback(
    (itemId: string): void => {
      setCard(null);
      open(itemId);
    },
    [open],
  );

  return (
    <div ref={box} className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        role="treegrid"
        aria-label={label}
        aria-rowcount={count + 1}
        data-timeline-scroller=""
        {...SCROLLS_ROWS}
        onKeyDown={onKeyDown}
        onPointerDownCapture={menu?.pointerDown}
        onContextMenu={(event) => {
          // An item's row or its bar opens the item's menu; a stage's row, the head and the empty lane keep the browser's.
          const row =
            event.target instanceof Element ? event.target.closest('[data-timeline-row]') : null;
          const item = rows.find((each) => each.item.id === row?.getAttribute('data-item-id'));
          if (menu === undefined || row === null || item === undefined || isContainer(item.item))
            return;
          menu.contextMenu(event, item.item.id, row);
        }}
        onScroll={() => {
          // A card on its way would show for a bar that has moved: the scroll takes it, and the one shown.
          if (cardTimer.current !== null) clearTimeout(cardTimer.current);
          if (card !== null) setCard(null);
          setLit(null);
          look(perDay);
        }}
        onBlur={(event) => {
          // Focus gone from the grid takes the focused row's card with it.
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setCard(null);
            setLit(null);
          }
        }}
        style={
          {
            '--day': `${String(perDay)}px`,
            '--timeline-viewport': `${String(viewport.width)}px`,
            '--timeline-outline': phone
              ? 'var(--size-timeline-outline-phone)'
              : 'var(--size-timeline-outline)',
          } as React.CSSProperties
        }
        className="relative min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-x-contain contain-strict"
      >
        <div
          className="relative"
          style={{
            width: `calc(var(--timeline-outline) + ${days(dayCount)})`,
            minHeight: `calc(var(--size-timeline-head) + ${String(height)}px)`,
          }}
        >
          <div
            aria-hidden="true"
            className="sticky top-0 z-popover flex h-timeline-head border-b-hairline border-edge-strong bg-table-head"
          >
            <div className="sticky left-0 z-sticky flex w-timeline-outline shrink-0 items-center justify-between gap-2 border-r-hairline border-table-divider bg-table-head px-4 text-fine-loose max-phone:w-timeline-outline-phone max-phone:px-2">
              <span className="font-medium text-ink-secondary">
                {t('projects.timeline.outline')}
              </span>
              <span className="text-ink-tertiary tabular-nums max-phone:hidden">
                {t('projects.timeline.itemCount', { count: itemCount })}
              </span>
            </div>
            <div className="relative min-w-0 flex-1 overflow-clip">
              <Scale
                from={Math.max(range.first, shown.from)}
                to={Math.min(last, shown.to)}
                first={range.first}
                perDay={perDay}
                weekStart={weekStart}
                today={today}
                flag={{
                  from: (today - range.first) * perDay + perDay / 2 - flagWidth / 2,
                  to: (today - range.first) * perDay + perDay / 2 + flagWidth / 2,
                }}
                words={words}
              />
              <span
                data-timeline-today-flag=""
                style={{ left: `calc(${days(today - range.first)} + var(--day) / 2)` }}
                className="absolute top-6 z-raised flex h-6 -translate-x-1/2 items-center"
              >
                <span className="inline-flex h-5 items-center rounded-1 bg-timeline-today px-2 ring-2 ring-table-head text-fine-loose font-semibold whitespace-nowrap text-timeline-today-ink">
                  {flagWords}
                </span>
              </span>
            </div>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 overflow-clip"
            style={{ top: 'var(--size-timeline-head)', left: 'var(--timeline-outline)' }}
          >
            <Backdrop
              from={Math.max(range.first, shown.from)}
              to={Math.min(last, shown.to)}
              first={range.first}
              perDay={perDay}
              weekStart={weekStart}
            />
            <span
              data-timeline-today=""
              style={{ left: `calc(${days(today - range.first)} + var(--day) / 2)` }}
              className="absolute inset-y-0 z-raised w-0-5 -translate-x-1/2 bg-timeline-today"
            />
          </div>
          <VisuallyHidden>
            <div role="row" aria-rowindex={1}>
              <span role="columnheader">{t('projects.timeline.outline')}</span>
              <span role="columnheader">{t('projects.timeline.card.dates')}</span>
            </div>
          </VisuallyHidden>
          <div
            role="rowgroup"
            className="absolute inset-x-0"
            style={{ top: 'var(--size-timeline-head)' }}
          >
            {phone ? null : (
              <TimelineArrows
                start={shown.start}
                end={shown.end}
                rowHeight={rowHeight}
                perDay={perDay}
                first={range.first}
                indexOf={indexOf}
                rows={rows}
                links={plan.links}
                critical={plan.critical}
                lit={lit}
              />
            )}
            {drawn.map((index) => {
              const row = rows[index];
              if (row === undefined) return null;
              const { item } = row;
              const person = personOf(item.assigneeId);
              return (
                <RowView
                  key={item.id}
                  row={row}
                  menuFor={menu?.target?.open === true && menu.target.subject === item.id}
                  index={index}
                  top={index * rowHeight}
                  span={spans.get(item.id)}
                  rollup={rollups.get(item.id)}
                  marks={plan.marks.get(item.id)}
                  first={range.first}
                  laidOut={laidOut}
                  today={today}
                  phone={phone}
                  container={isContainer(item)}
                  active={index === current}
                  words={words}
                  status={statusOf(item.statusId)}
                  itemKey={keyOf(item)}
                  assignee={person?.name ?? null}
                  movable={canMove && !phone && !isContainer(item)}
                  onShift={shiftBy}
                  onResize={resizeBy}
                  onFocusRow={onFocusRow}
                  onOpen={onOpen}
                  onFold={fold}
                  onCard={onCard}
                />
              );
            })}
          </div>
        </div>
      </div>
      {cardProps === null ? null : (
        <TimelineCard
          {...cardProps}
          onPointerEnter={() => {
            if (cardTimer.current !== null) clearTimeout(cardTimer.current);
          }}
          onPointerLeave={() => {
            onCard(cardProps.item.id, null);
          }}
        />
      )}
    </div>
  );
});
