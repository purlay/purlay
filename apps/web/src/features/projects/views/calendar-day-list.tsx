/**
 * A day's items as a list (design 2026-12-12, D-406): what "+n more" and Enter on a day open, over the grid beside the day. The
 * focus goes to its first item; the arrows walk the items, Enter opens one, and Alt with Left or Right moves the focused item a
 * day for a person who may change dates, which is the keyboard's way to what a drag does. Escape, a click away or leaving it
 * with the focus closes it, and the focus goes back to the day.
 */
import { lengthPx } from '@purlay/tokens';
import { useEffect, useRef } from 'react';
import { askForFocus } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { useClippedTitleTip } from '../../../ui/clipped-title-tip';
import { WorkIconButton } from '../parts/work-button';
import { type CalendarEntry } from './calendar-model';
import { BAR_LOOK, type BarHue } from './timeline-look';
import { spanWords, whenWords, type TimelineWords } from './timeline-words';

/** The list keeps this far from the grid's edges. */
const EDGE_PX = lengthPx['space-2'];
const BELOW_PX = lengthPx['space-1'];

export interface DayListPlace {
  /** The anchor's box in px from the grid's: where the list stands, and flips above where it would not fit below. */
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

export const DayList = ({
  day,
  entries,
  place,
  bounds,
  words,
  statusOf,
  keyOf,
  canMove,
  onOpen,
  onMove,
  onClose,
}: {
  readonly day: number;
  readonly entries: readonly CalendarEntry[];
  readonly place: DayListPlace;
  /** The grid's box, which the list is kept within. */
  readonly bounds: { readonly width: number; readonly height: number };
  readonly words: TimelineWords;
  readonly statusOf: (statusId: string) => {
    readonly hue: BarHue;
    readonly shape: StatusShape;
    readonly name: string;
  };
  readonly keyOf: (item: CalendarEntry['item']) => string;
  readonly canMove: boolean;
  readonly onOpen: (itemId: string) => void;
  readonly onMove: (entry: CalendarEntry, by: 1 | -1) => void;
  /** `escape`: the person closed it, the focus goes back to the day; `away`: they went elsewhere, the focus is theirs. */
  readonly onClose: (how: 'escape' | 'away') => void;
}): React.JSX.Element => {
  const { t } = words;
  const { rowEvents, tip } = useClippedTitleTip();
  const box = useRef<HTMLDivElement>(null);
  const width = lengthPx['size-calendar-day-list'];
  const height = lengthPx['size-calendar-day-list-max'];
  const left = Math.max(EDGE_PX, Math.min(place.left, bounds.width - width - EDGE_PX));
  const below = place.bottom + BELOW_PX;
  const top =
    below + height > bounds.height ? Math.max(EDGE_PX, place.top - height - BELOW_PX) : below;

  // The first item takes the focus when the list opens; with none, its close button.
  useEffect(() => {
    const target =
      box.current?.querySelector<HTMLElement>('[data-day-list-item]') ??
      box.current?.querySelector<HTMLElement>('[data-day-list-close]');
    target?.focus();
  }, []);
  // An item moved a day leaves the list: the focus stays in it, on the list itself, so Escape still closes it.
  useEffect(() => {
    const list = box.current;
    askForFocus(list, () => {
      if (list === null || list.contains(document.activeElement)) return;
      // The item moved left the list: the focus goes to the one that is now first, so Alt with an arrow can go on with the next.
      (list.querySelector<HTMLElement>('[data-day-list-item]') ?? list).focus();
    });
  }, [entries]);
  // A click outside closes it.
  useEffect(() => {
    const away = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && box.current?.contains(target) !== true) onClose('away');
    };
    document.addEventListener('pointerdown', away, true);
    return (): void => {
      document.removeEventListener('pointerdown', away, true);
    };
  }, [onClose]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose('escape');
      return;
    }
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-day-list-item]') ?? [])];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      rows[event.key === 'Home' ? 0 : rows.length - 1]?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      rows[
        Math.max(0, Math.min(rows.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))
      ]?.focus();
    } else if (
      canMove &&
      event.altKey &&
      at !== -1 &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      const entry = entries.find((each) => each.item.id === rows[at]?.dataset['itemId']);
      if (entry !== undefined) onMove(entry, event.key === 'ArrowRight' ? 1 : -1);
    }
  };
  // Leaving the list with the focus (Tab) closes it, the focus going where Tab took it.
  const onBlur = (event: React.FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;
    if (next instanceof Node && !event.currentTarget.contains(next)) onClose('away');
  };

  return (
    <div
      ref={box}
      role="dialog"
      tabIndex={-1}
      aria-label={t('projects.calendar.dayList', { date: words.dayLong(day) })}
      data-calendar-day-list=""
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      style={{ left, top }}
      className="absolute z-popover flex max-h-calendar-day-list-max w-calendar-day-list flex-col rounded-popover card-edge-forced bg-table-surface p-2 shadow-float-edge outline-none animate-pop-in"
    >
      <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-2">
        <h3 className="m-0 text-row font-semibold text-ink">{words.dayLong(day)}</h3>
        <WorkIconButton
          glyph="close"
          size="sm"
          press="centred"
          label={t('projects.calendar.dayListClose')}
          data-day-list-close=""
          onClick={() => {
            onClose('escape');
          }}
        />
      </div>
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-0-5 overflow-auto p-0">
        {entries.length === 0 ? (
          <li className="px-2 py-2 text-row text-ink-tertiary">
            {t('projects.calendar.dayListEmpty')}
          </li>
        ) : (
          entries.map((entry) => {
            const status = statusOf(entry.item.statusId);
            return (
              <li key={entry.item.id}>
                <button
                  type="button"
                  data-day-list-item=""
                  {...rowEvents(entry.item.title)}
                  data-item-id={entry.item.id}
                  onClick={() => {
                    onOpen(entry.item.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    onOpen(entry.item.id);
                  }}
                  className={cn(
                    'flex min-h-control w-full items-center gap-2 rounded-2 px-2 text-left text-row text-ink hover:bg-table-hover max-phone:min-h-touch',
                    'focus-visible:-outline-offset-focus',
                  )}
                >
                  <StatusGlyph shape={status.shape} className={BAR_LOOK[status.hue].glyph} />
                  <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                    {keyOf(entry.item)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{entry.item.title}</span>
                  <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                    {entry.span.kind === 'bar'
                      ? spanWords(words, entry.span.start, entry.span.end)
                      : whenWords(words, entry.span)}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
      <p className="m-0 px-2 pt-2 pb-1 text-fine-loose text-ink-tertiary">
        {canMove ? t('projects.calendar.dayListKeys') : t('projects.calendar.dayListRead')}
      </p>
      {tip}
    </div>
  );
};
