/**
 * Beside the Timeline's grid (design 2026-12-12, D-398): the No dates tray, the work with neither a start nor a due day, each
 * opening its item; and on a phone the List under the chart's switch, each stage's items by their start with their days.
 * Dragging an item from the tray onto a day comes with the grid's moves (D-398): this stage lists them.
 */
import { lengthPx } from '@purlay/tokens';
import { memo, useCallback, useMemo } from 'react';
import type { ItemTree, SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { WindowedRows } from '../../../ui/windowed-rows';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { Tooltip } from '../../../ui/tooltip';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import type { ItemMarks } from './timeline-plan';
import { daysLate, estimateDays, type Rollup, type Span } from './timeline-model';
import { BAR_LOOK, type BarHue } from './timeline-look';
import { spanWords, type TimelineWords } from './timeline-words';

/** The tray lists this many; the rest are found by searching. */
const TRAY_MOST = 200;

interface StatusOf {
  readonly hue: BarHue;
  readonly shape: StatusShape;
  readonly name: string;
}

export const TimelineTray = memo(function TimelineTray({
  items,
  words,
  statusOf,
  keyOf,
  open,
  onClose,
  hint,
  onDragStart,
  onSchedule,
}: {
  readonly items: readonly SnapshotItem[];
  readonly words: TimelineWords;
  readonly statusOf: (statusId: string) => StatusOf;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly open: (itemId: string) => void;
  readonly onClose: () => void;
  /** What the tray says under its title where it is not the Timeline's (the Calendar's items are dragged onto a day, D-406). */
  readonly hint?: string;
  /** A press on an item that may become a drag onto the grid (the Calendar's, for a person who may change dates). */
  readonly onDragStart?: (item: SnapshotItem, event: React.PointerEvent<HTMLButtonElement>) => void;
  /** Shift + Enter on an item: the keyboard's way to give it the grid's chosen day. */
  readonly onSchedule?: (item: SnapshotItem) => void;
}): React.JSX.Element {
  const { t } = words;
  const listed = items.slice(0, TRAY_MOST);
  return (
    <aside
      id="timeline-tray"
      aria-labelledby="timeline-tray-title"
      className="flex w-timeline-tray shrink-0 flex-col rounded-xl border-hairline border-edge-container bg-table-surface shadow-container"
    >
      <header className="flex items-center gap-2 py-2 pr-2 pl-4">
        <h2 id="timeline-tray-title" className="m-0 flex-1 text-row font-semibold text-ink">
          {t('projects.timeline.noDates')}{' '}
          <span className="font-normal text-ink-tertiary tabular-nums">
            {words.number(items.length)}
          </span>
        </h2>
        <WorkIconButton
          glyph="close"
          size="sm"
          label={t('projects.timeline.noDatesClose')}
          onClick={onClose}
        />
      </header>
      <p className="m-0 px-4 pb-2 text-fine-loose text-ink-tertiary">
        {hint ?? t('projects.timeline.trayHint')}
      </p>
      {items.length === 0 ? (
        <p className="m-0 p-4 text-row text-ink-tertiary">{t('projects.timeline.trayEmpty')}</p>
      ) : (
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-1 overflow-auto px-2 pb-3">
          {listed.map((item) => {
            const status = statusOf(item.statusId);
            const estimate = estimateDays(item.estimateMinutes);
            return (
              <li key={item.id}>
                <Tooltip look="slip" side="bottom" content={item.title} onlyWhenClipped>
                  <button
                    type="button"
                    data-tray-item=""
                    onClick={() => {
                      open(item.id);
                    }}
                    onPointerDown={(event) => {
                      if (event.button === 0) onDragStart?.(item, event);
                    }}
                    onKeyDown={(event) => {
                      if (onSchedule === undefined || event.key !== 'Enter' || !event.shiftKey)
                        return;
                      event.preventDefault();
                      onSchedule(item);
                    }}
                    className="flex min-h-timeline-tray-row w-full items-center gap-2 rounded-2 px-2 py-2 text-left text-row text-ink hover:bg-table-hover"
                  >
                    <StatusGlyph shape={status.shape} className={BAR_LOOK[status.hue].glyph} />
                    <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                      {keyOf(item)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    {estimate === null ? null : (
                      <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                        {t('projects.timeline.estimateDays', { count: estimate })}
                      </span>
                    )}
                  </button>
                </Tooltip>
              </li>
            );
          })}
          {items.length > TRAY_MOST ? (
            <li className="px-2 py-2 text-fine-loose text-ink-tertiary">
              {t('projects.timeline.trayMore', { count: items.length - TRAY_MOST })}
            </li>
          ) : null}
        </ul>
      )}
    </aside>
  );
});

/** An item's days on a phone's list: its span, its due day, its start, or none. */
const daysOf = (words: TimelineWords, span: Span | undefined): string => {
  const { t } = words;
  if (span === undefined) return t('projects.work.dates.none');
  if (span.kind === 'milestone' || span.kind === 'assumed')
    return t('projects.timeline.due', { date: words.day(span.end) });
  if (span.kind === 'open') return t('projects.timeline.starts', { date: words.day(span.start) });
  return spanWords(words, span.start, span.end);
};

/** A line of the phone's list: a stage's heading, or an item at its depth under it. */
type ListLine =
  | { readonly kind: 'head'; readonly item: SnapshotItem }
  | { readonly kind: 'item'; readonly item: SnapshotItem; readonly depth: number };

/**
 * The phone's list in reading order: the items in no stage first, then each stage's heading and every item under it at every
 * depth, siblings by their start (the undated last), each parent before what it holds.
 */
const listLinesOf = (
  tree: ItemTree,
  spans: ReadonlyMap<string, Span>,
  isContainer: (item: SnapshotItem) => boolean,
): readonly ListLine[] => {
  const byStart = (a: SnapshotItem, b: SnapshotItem): number =>
    (spans.get(a.id)?.start ?? Number.MAX_SAFE_INTEGER) -
    (spans.get(b.id)?.start ?? Number.MAX_SAFE_INTEGER);
  const lines: ListLine[] = [];
  const walk = (items: readonly SnapshotItem[], depth: number): void => {
    for (const item of [...items].sort(byStart)) {
      lines.push({ kind: 'item', item, depth });
      walk(tree.children.get(item.id) ?? [], depth + 1);
    }
  };
  walk(
    tree.roots.filter((root) => !isContainer(root)),
    0,
  );
  for (const root of tree.roots.filter(isContainer)) {
    lines.push({ kind: 'head', item: root });
    walk(tree.children.get(root.id) ?? [], 0);
  }
  return lines;
};

/**
 * The Timeline as a list, a phone's other way to read it: each stage's items by their start, today's tinted, drawn in windows
 * as the List is, so a project of thousands of items stays light on a phone.
 */
export const TimelineList = ({
  tree,
  spans,
  rollups,
  marks,
  today,
  words,
  label,
  isContainer,
  statusOf,
  keyOf,
  open,
}: {
  readonly tree: ItemTree;
  readonly spans: ReadonlyMap<string, Span>;
  readonly rollups: ReadonlyMap<string, Rollup>;
  /** What each item's links say: a phone has no arrows, so the list says which items start before a blocker ends. */
  readonly marks: ReadonlyMap<string, ItemMarks>;
  readonly today: number;
  readonly words: TimelineWords;
  readonly label: string;
  readonly isContainer: (item: SnapshotItem) => boolean;
  readonly statusOf: (statusId: string) => StatusOf;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly open: (itemId: string) => void;
}): React.JSX.Element => {
  const { t } = words;
  const lines = useMemo(() => listLinesOf(tree, spans, isContainer), [tree, spans, isContainer]);
  // An item that starts before a blocker ends has a line more, saying so.
  const heightOf = useCallback(
    (line: ListLine): number =>
      line.kind === 'head'
        ? lengthPx['size-touch']
        : lengthPx['size-row-phone'] +
          ((marks.get(line.item.id)?.conflictsWith.length ?? 0) > 0
            ? lengthPx['size-icon-compact'] + lengthPx['space-1']
            : 0),
    [marks],
  );
  return (
    <div data-timeline-list="" className="min-h-0 flex-1">
      <WindowedRows
        label={label}
        rows={lines}
        rowHeight={lengthPx['size-row-phone']}
        heightOf={heightOf}
        rowKey={(line) => `${line.kind}:${line.item.id}`}
        renderRow={(line, attributes) => {
          if (line.kind === 'head') {
            const rollup = rollups.get(line.item.id);
            return (
              <div
                {...attributes}
                role="row"
                className={cn(
                  attributes.className,
                  'flex items-center justify-between gap-2 border-b-hairline border-table-divider bg-table-head px-4 text-row font-semibold text-ink',
                )}
              >
                <span role="rowheader" className="min-w-0 truncate">
                  {line.item.title}
                </span>
                <span className="shrink-0 font-normal text-ink-tertiary tabular-nums">
                  {rollup === undefined || rollup.start === null || rollup.end === null
                    ? t('projects.work.dates.none')
                    : spanWords(words, rollup.start, rollup.end)}
                </span>
              </div>
            );
          }
          const { item } = line;
          const span = spans.get(item.id);
          const status = statusOf(item.statusId);
          const late = daysLate(item, today);
          const conflicts = marks.get(item.id)?.conflictsWith ?? [];
          const now = span !== undefined && span.start <= today && span.end >= today;
          return (
            <div
              {...attributes}
              role="row"
              data-item-id={item.id}
              onClick={() => {
                open(item.id);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                open(item.id);
              }}
              style={{
                ...attributes.style,
                paddingLeft: `calc(var(--space-4) + var(--space-3) * ${String(Math.min(line.depth, 3))})`,
              }}
              className={cn(
                attributes.className,
                'flex cursor-pointer flex-col justify-center gap-1 border-b-hairline border-table-divider pr-4',
                now ? 'bg-table-selected' : 'hover:bg-table-hover',
              )}
            >
              <span role="gridcell" className="flex w-full items-center gap-2 text-row text-ink">
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                <span className="flex shrink-0 items-center gap-1 text-fine-loose text-ink-secondary">
                  <StatusGlyph shape={status.shape} className={BAR_LOOK[status.hue].glyph} />
                  {status.name}
                </span>
              </span>
              <span className="flex items-center gap-2 text-fine-loose text-ink-tertiary tabular-nums">
                <span>{keyOf(item)}</span>
                <span>{daysOf(words, span)}</span>
                {late > 0 ? (
                  <span className="text-danger-text">
                    {t('projects.timeline.late', { count: late })}
                  </span>
                ) : null}
              </span>
              {conflicts.length === 0 ? null : (
                <span
                  role="gridcell"
                  className="flex items-center gap-1 text-fine-loose font-medium text-timeline-conflict"
                >
                  <WorkGlyph name="alert" size="sm" className="shrink-0" />
                  <span className="min-w-0 truncate">
                    {t('projects.timeline.conflictAfter', { names: conflicts.join(', ') })}
                  </span>
                </span>
              )}
            </div>
          );
        }}
      />
    </div>
  );
};
