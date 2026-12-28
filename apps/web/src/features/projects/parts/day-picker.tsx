/**
 * A day, picked from a month, the one way Projects picks one (UX §13): an item's due and start (the panel, a List cell, the
 * New item dialog), a project's (New project, Edit; `day-field.tsx`), the chosen rows' due date and a filter's days. Opened
 * from the value's own button, a field to type a day in, quick choices (Today, Tomorrow, Next week, No date), then the month as
 * a keyboard grid.
 *
 * - **The grid is a real widget**: arrows move a day or a week, PageUp/PageDown a month (with Shift a year), Home/End the
 *   week's Monday and Sunday, Enter or Space picks, Escape closes and changes nothing, focus going back to the button.
 * - **Today is marked** (the workspace's day, given by the caller from `useToday`), the chosen day filled, and the days from
 *   the start to the due date drawn as one band where the two days are a pair.
 * - **A day past a bound** (the start after the due date, the due date before the start) is shown and refused, not hidden.
 * - **A typed day** is read as the field writes it or day first with dots (24.12, 24.12.2026); anything else is said.
 *
 * Weeks run Monday to Sunday (design §6.17). The month turns with a short slide in the direction it went, none under reduced
 * motion. Built on `ui/calendar-month.ts`, the grid arithmetic `ui/date-field.tsx` uses.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { addMonths, isDay, monthGrid, monthOf } from '../../../ui/calendar-month';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { dayAfterKey, quickDays, rangePart, readTypedDay } from './day-picker-model';
import { useWorkPopoverLayer } from './work-menu';
import { shortDay } from '../health-words';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import type { EditEnd } from '../views/cell-edit';
import { compactFieldClasses, FieldError } from './work-field';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export interface DayPickerProps {
  /** The field's name: the picker's and its typed field's label. */
  readonly label: string;
  /**
   * `YYYY-MM-DD`, or `null` for no day. Left out where there is no one day (the bar's Due date for the chosen rows): no day is
   * marked chosen, every pick, No date too, is a change, and a typed day is taken by Enter only, not by leaving.
   */
  readonly value?: string | null;
  /** The workspace's day (`useToday`): what Today picks and what the grid marks. */
  readonly today: string;
  readonly min?: string;
  readonly max?: string;
  /** The start and the due date, where this day is one of the pair: the days between are drawn as a band. */
  readonly range?: { readonly from: string | null; readonly to: string | null };
  readonly onChange: (day: string | null) => void;
  /** The value's own button, which opens the picker and takes the focus back when it closes. */
  readonly trigger: React.ReactElement;
  /** What is said when a day past `min` or `max` is typed (the start after the due date); else that it is no date. */
  readonly refusal?: string;
  /** When the picker was asked for from elsewhere (the item menu's Change due date, D): it opens then, once each time. */
  readonly asked?: number;
  /** What takes the focus back where `trigger` is only the place it opens at (the bar's "⋯", whose menu asked for it). */
  readonly returnTo?: () => HTMLElement | null;
  /** The picker opened, by the person or asked for: what the day is then is what a pick is made against. */
  readonly onOpen?: () => void;
  /** The picker is closed, after any pick: it is not called while a pick's change is still to be made. */
  readonly onClose?: () => void;
  /** A line over the field saying what a change reaches (My work's: the due date changes for everyone on the project). */
  readonly note?: string;
  /**
   * Opened as a List cell's editor (D-448, spec §7): open as it is drawn, at `trigger` (an anchor over the cell), and how it
   * ended told once it has closed (a pick is `enter`); the List puts the focus back on the cell, not on `trigger`.
   */
  readonly inCell?: { readonly onEnd: (how: EditEnd) => void };
  /** While a change it made still runs (the bar's, on the chosen rows): it does not open, its button keeping the focus. */
  readonly waiting?: boolean;
  /** What No date is called where it means something else: a filter's day cleared, beside the filter for no due date. */
  readonly noneWords?: string;
}

/** A quick choice: a quiet row with its glyph, its words and the weekday it lands on. */
const quickRowClasses =
  'group flex h-control w-full items-center gap-2 rounded-md px-2 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard enabled:hover:bg-table-hover disabled:cursor-not-allowed disabled:text-ink-faint max-narrow:h-touch coarse:h-touch';

/** A month button: the design's quiet square, its chevron leaning the way it turns under the pointer. */
const monthButtonClasses =
  'group inline-grid size-control place-items-center rounded-md text-ink-secondary transition-colors duration-hover ease-standard hover:bg-button-hover hover:text-ink active:bg-button-press max-narrow:size-touch coarse:size-touch';

/** The field a day is typed into: a form's compact field, a finger's height where the rows are. */
const typedFieldClasses = cn(compactFieldClasses, 'tabular-nums max-narrow:h-touch coarse:h-touch');

/** The picker's formatters, built once per language for every picker: constructing one is the costly part of formatting. */
const FORMATTERS = new Map<
  string,
  {
    readonly dayName: Intl.DateTimeFormat;
    readonly monthName: Intl.DateTimeFormat;
    readonly weekday: Intl.DateTimeFormat;
    readonly weekdayLong: Intl.DateTimeFormat;
  }
>();
const formattersFor = (locale: string): NonNullable<ReturnType<(typeof FORMATTERS)['get']>> => {
  const known = FORMATTERS.get(locale);
  if (known !== undefined) return known;
  const made = {
    dayName: new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }),
    monthName: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }),
    weekdayLong: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }),
  };
  FORMATTERS.set(locale, made);
  return made;
};

export const DayPicker = ({
  label,
  value,
  today,
  min,
  max,
  range,
  onChange,
  trigger,
  refusal,
  asked,
  returnTo,
  onOpen,
  onClose,
  note,
  inCell,
  waiting = false,
  noneWords,
}: DayPickerProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const layer = useWorkPopoverLayer();
  const reduced = useReducedMotion();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(value ?? today);
  // Which way the month last turned: the grid slides in from that side.
  const [turned, setTurned] = useState<'next' | 'previous' | null>(null);
  const [typed, setTyped] = useState('');
  // What was refused, and whether it was the typed day (the field is then the invalid one) or a day pressed on the grid.
  const [problem, setProblem] = useState<{
    readonly words: string;
    readonly typed: boolean;
  } | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  // Set when the keyboard moved the day: only then does focus follow it into the grid.
  const followFocus = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  /**
   * The focus goes back to the picker's button as it closes from within, not once its fade has run (Radix's own return):
   * for that fade the focus was on the page, where a key pressed then would land (audit 2 L10).
   */
  // Closing from within (a pick, Escape): the focus it gives back is not a person leaving with a typed day.
  const closing = useRef(false);
  // A cell's picker: how it ended (a press outside unless a key or a pick said otherwise), and whether it has opened yet.
  const ended = useRef<EditEnd>('away');
  const hasOpened = useRef(false);
  const inCellNow = useRef(inCell);
  inCellNow.current = inCell;
  const giveFocusBack = (): void => {
    closing.current = true;
    // A cell's picker gives the focus back to its cell, which the List does.
    if (inCellNow.current !== undefined) return;
    const own = content.current;
    if (!own?.contains(document.activeElement)) return;
    const button =
      returnTo === undefined
        ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(own.id)}"]`)
        : returnTo();
    button?.focus();
  };

  const allowed = (day: string): boolean =>
    (min === undefined || day >= min) && (max === undefined || day <= max);
  const quick = quickDays(today);

  const begin = (): void => {
    onOpen?.();
    closing.current = false;
    setFocused(
      value !== undefined && value !== null && isDay(value)
        ? value
        : allowed(today)
          ? today
          : (min ?? max ?? today),
    );
    setTurned(null);
    setTyped('');
    setProblem(null);
  };
  useEffect(() => {
    if (asked === undefined && inCellNow.current === undefined) return;
    begin();
    followFocus.current = true;
    setOpen(true);
    // Only a new ask opens it (a cell's opens as it is drawn): `begin` reads the value as it is then.
  }, [asked]);

  // A pick closes the picker and then makes its change, in one event: told once the event is over.
  useEffect(() => {
    if (open) {
      hasOpened.current = true;
      return;
    }
    onClose?.();
    if (hasOpened.current) inCellNow.current?.onEnd(ended.current);
  }, [open]);

  useEffect(() => {
    if (!open || !followFocus.current) return;
    followFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [open, focused]);

  const { dayName, monthName, weekday, weekdayLong } = formattersFor(locale);
  const asUtc = (day: string): Date => new Date(`${day}T00:00:00Z`);

  const refused = refusal ?? t('projects.day.refused');
  const choose = (day: string | null): void => {
    if (day !== null && !allowed(day)) {
      // Said, not silent: a press on a day past a bound tells why nothing happened, on the day that keeps the focus.
      setProblem({ words: refused, typed: false });
      return;
    }
    ended.current = 'enter';
    giveFocusBack();
    setOpen(false);
    if (day !== value) onChange(day);
  };
  const move = (day: string): void => {
    if (monthOf(day) !== monthOf(focused)) setTurned(day > focused ? 'next' : 'previous');
    followFocus.current = true;
    setFocused(day);
    // A reason for a day pressed goes with the next move: it lies over the quick choices, which come back.
    setProblem((was) => (was?.typed === false ? null : was));
  };
  const turn = (by: 1 | -1): void => {
    setProblem((was) => (was?.typed === false ? null : was));
    setTurned(by === 1 ? 'next' : 'previous');
    setFocused(addMonths(focused, by));
  };

  const onGridKey = (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(focused);
      return;
    }
    const next = dayAfterKey(event.key, focused, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    move(next);
  };

  const readTyped = (): void => {
    const read = readTypedDay(typed, today, locale);
    if (read === 'unreadable') {
      setProblem({ words: t('projects.day.unreadable'), typed: true });
      return;
    }
    const { day } = read;
    if (day !== null && !allowed(day)) {
      // The day as read is named: without a year it is the next such day, which may be next year's.
      setProblem({
        words: t('projects.day.readAs', { day: dayName.format(asUtc(day)), reason: refused }),
        typed: true,
      });
      return;
    }
    choose(day);
  };

  // The month is worked out only while the picker is open: a closed picker (two in every panel) costs nothing.
  const weeks = open ? monthGrid(focused) : [];
  const header = weeks[0] ?? [];
  const month = monthName.format(asUtc(focused));
  const problemId = `${id}-problem`;
  const from = range?.from ?? null;
  const to = range?.to ?? null;

  const quickChoices: readonly {
    readonly glyph: WorkGlyphName;
    readonly words: string;
    readonly day: string;
  }[] = [
    { glyph: 'calendar', words: t('date.today'), day: quick.today },
    { glyph: 'arrow-right', words: t('projects.day.tomorrow'), day: quick.tomorrow },
    { glyph: 'timeline', words: t('projects.day.nextWeek'), day: quick.nextWeek },
  ];

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next && waiting) return;
        if (next) {
          begin();
          followFocus.current = true;
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          // A day typed and left by a click elsewhere is picked, as a field saves on leaving; what is no day changes nothing.
          // Escape is not this: it puts the day back.
          ref={content}
          onEscapeKeyDown={() => {
            ended.current = 'escape';
            giveFocusBack();
          }}
          {...(inCell === undefined
            ? {}
            : {
                [CELL_EDITOR]: '',
                onCloseAutoFocus: (event: Event): void => {
                  event.preventDefault();
                },
              })}
          onInteractOutside={() => {
            // With no one day (the bar's, for every chosen row) a typed day is taken by Enter alone: a stray press outside
            // must not change many items at once.
            if (closing.current || value === undefined) return;
            const read = readTypedDay(typed, today, locale);
            if (read === 'unreadable' || read.day === null || !allowed(read.day)) return;
            if (read.day !== value) onChange(read.day);
          }}
          onOpenAutoFocus={(event) => {
            // The grid's day takes the focus, not the first field.
            event.preventDefault();
            followFocus.current = false;
            if (event.currentTarget instanceof HTMLElement)
              event.currentTarget.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus();
          }}
          // Its edge is clear until forced colours draw it, where the shadow that sets it apart is dropped.
          className={cn(
            layer,
            'work-type work-surface rounded-popover border-hairline border-transparent bg-table-surface p-2 text-ink shadow-float-edge data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
            // Never taller than the room the window leaves it (a List cell mid-window, a phone's panel, a form's field): past
            // that it scrolls inside, never past the window's edge (D-401, #2024).
            'max-h-popover-room overflow-y-auto',
          )}
        >
          {/* Escape is the picker's: Radix closes it, and nothing under it (the item panel) must close too. */}
          <div
            className="flex w-max flex-col gap-1"
            onKeyDown={(event) => {
              if (event.key === 'Escape') event.stopPropagation();
            }}
          >
            {note === undefined ? null : (
              <p className="m-0 flex max-w-tip items-start gap-2 px-1 pt-1 pb-2 text-pill-small text-ink-tertiary">
                <WorkGlyph name="people" size="sm" className="mt-hair shrink-0" />
                {note}
              </p>
            )}
            <label className="flex flex-col gap-1">
              <VisuallyHidden>{label}</VisuallyHidden>
              <input
                value={typed}
                autoComplete="off"
                spellCheck={false}
                // With no one day (the bar's) only Enter takes a typed day, so the hint says so.
                placeholder={t(
                  value === undefined
                    ? 'projects.day.typeEnterPlaceholder'
                    : 'projects.day.typePlaceholder',
                )}
                aria-invalid={problem?.typed === true ? true : undefined}
                aria-describedby={problem?.typed === true ? problemId : undefined}
                onChange={(event) => {
                  setTyped(event.target.value);
                  setProblem(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  readTyped();
                }}
                className={typedFieldClasses}
              />
            </label>
            {/* The reason lies over the quick choices, under the field, as wide as the month: nothing under it moves, so the
                day pressed stays under the pointer (#2024). It goes with the next key typed or the next move. */}
            <div className="relative flex flex-col py-1">
              {problem !== null && (
                <div className="absolute inset-x-0 top-0 bg-table-surface pt-1 pb-2">
                  <FieldError id={problemId}>{problem.words}</FieldError>
                </div>
              )}
              {quickChoices.map((choice) => (
                <button
                  key={choice.glyph}
                  type="button"
                  disabled={!allowed(choice.day)}
                  onClick={() => {
                    choose(choice.day);
                  }}
                  className={quickRowClasses}
                >
                  <WorkGlyph
                    name={choice.glyph}
                    size="sm"
                    className="text-ink-tertiary transition-transform duration-hover ease-standard group-enabled:group-hover:translate-x-0-5 group-enabled:group-hover:text-ink-secondary motion-reduce:transform-none"
                  />
                  <span className="min-w-0 flex-1 truncate">{choice.words}</span>
                  <span className="text-fine-loose text-ink-tertiary tabular-nums">
                    {`${weekday.format(asUtc(choice.day))}, ${shortDay(locale, choice.day)}`}
                  </span>
                </button>
              ))}
              <button
                type="button"
                disabled={value === null}
                onClick={() => {
                  choose(null);
                }}
                className={quickRowClasses}
              >
                <WorkGlyph
                  name="close"
                  size="sm"
                  className="text-ink-tertiary transition-colors duration-hover ease-standard group-enabled:group-hover:text-pill-red-ink"
                />
                <span className="min-w-0 flex-1 truncate">
                  {noneWords ?? t('projects.day.none')}
                </span>
              </button>
            </div>
            <div className="border-t-hairline border-table-divider pt-2">
              <div className="mb-1 flex items-center gap-1 pl-2">
                <span
                  aria-live="polite"
                  className="min-w-0 flex-1 text-control font-medium text-ink"
                >
                  {month}
                </span>
                <button
                  type="button"
                  aria-label={t('date.previousMonth')}
                  onClick={() => {
                    turn(-1);
                  }}
                  className={monthButtonClasses}
                >
                  <WorkGlyph
                    name="chevron-left"
                    size="sm"
                    className="transition-transform duration-hover ease-standard group-hover:-translate-x-0-5 motion-reduce:transform-none"
                  />
                </button>
                <button
                  type="button"
                  aria-label={t('date.nextMonth')}
                  onClick={() => {
                    turn(1);
                  }}
                  className={monthButtonClasses}
                >
                  <WorkGlyph
                    name="chevron-right"
                    size="sm"
                    className="transition-transform duration-hover ease-standard group-hover:translate-x-0-5 motion-reduce:transform-none"
                  />
                </button>
              </div>
              {/* Named by the field once: the month is said by the live heading above, and in each day's own name. */}
              <div ref={grid} role="grid" aria-label={label} onKeyDown={onGridKey}>
                <div role="row" className="grid grid-cols-7">
                  {header.map((day) => (
                    <span
                      key={day}
                      role="columnheader"
                      aria-label={weekdayLong.format(asUtc(day))}
                      className="flex h-control items-center justify-center text-fine-loose text-ink-tertiary"
                    >
                      {weekday.format(asUtc(day))}
                    </span>
                  ))}
                </div>
                <div
                  key={monthOf(focused)}
                  role="rowgroup"
                  className={
                    turned === null
                      ? undefined
                      : movementClass(turned === 'next' ? 'step-in' : 'step-back', reduced)
                  }
                >
                  {weeks.map((week) => (
                    <div key={week[0]} role="row" className="grid grid-cols-7">
                      {week.map((day) => (
                        <DayCell
                          key={day}
                          day={day}
                          name={dayName.format(asUtc(day))}
                          selected={day === value}
                          today={day === today}
                          focused={day === focused}
                          outside={monthOf(day) !== monthOf(focused)}
                          allowed={allowed(day)}
                          part={rangePart(day, from, to)}
                          partWords={
                            from !== null && to !== null && from < to
                              ? day === from
                                ? t('projects.panel.start')
                                : day === to
                                  ? t('projects.panel.due')
                                  : null
                              : null
                          }
                          chosenWords={t('projects.day.chosen')}
                          // A day pressed and refused is said on the day the focus is on, not on the typed field.
                          {...(day === focused && problem?.typed === false
                            ? { describedBy: problemId }
                            : {})}
                          onPick={() => {
                            choose(day);
                          }}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

/** One day of the grid: its number, today's mark, the chosen fill, its part of the range, refused past a bound. */
const DayCell = ({
  day,
  name,
  selected,
  today,
  focused,
  outside,
  allowed,
  part,
  partWords,
  chosenWords,
  describedBy,
  onPick,
}: {
  readonly day: string;
  readonly name: string;
  readonly selected: boolean;
  readonly today: boolean;
  readonly focused: boolean;
  readonly outside: boolean;
  readonly allowed: boolean;
  readonly part: 'start' | 'end' | 'between' | null;
  readonly partWords: string | null;
  readonly chosenWords: string;
  /** The reason a press on a refused day gave, on the day the focus is on. */
  readonly describedBy?: string;
  readonly onPick: () => void;
}): React.JSX.Element => (
  <span
    role="gridcell"
    aria-selected={selected}
    data-range={part ?? undefined}
    className="relative flex justify-center"
  >
    {part !== null && (
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 bg-accent-subtle',
          part === 'start' && 'right-0 left-1/2',
          part === 'end' && 'right-1/2 left-0',
          part === 'between' && 'inset-x-0',
        )}
      />
    )}
    <button
      type="button"
      data-day={day}
      tabIndex={focused ? 0 : -1}
      aria-disabled={allowed ? undefined : true}
      // The chosen state is said on the day the focus is on: a reader speaks the button, not the cell round it.
      aria-label={[name, partWords, selected ? chosenWords : null]
        .filter((part) => part !== null)
        .join(', ')}
      aria-current={today ? 'date' : undefined}
      aria-describedby={describedBy}
      onClick={onPick}
      // A refused day does not take the focus from the pointer: the day the keyboard is on stays the grid's.
      onMouseDown={(event) => {
        if (!allowed) event.preventDefault();
      }}
      className={cn(
        'relative flex size-control items-center justify-center rounded-md text-control tabular-nums transition-colors duration-hover ease-standard max-narrow:size-touch coarse:size-touch',
        // The chosen day and today have edges clear until forced colours draw them, where the fills are dropped.
        selected
          ? 'border-hairline border-transparent bg-accent font-medium text-on-accent'
          : cn(
              allowed ? 'hover:bg-table-hover' : 'cursor-not-allowed text-ink-faint day-off-forced',
              allowed && (outside ? 'text-ink-tertiary' : 'text-ink'),
              (part === 'start' || part === 'end') &&
                allowed &&
                'bg-accent-subtle font-medium text-accent-text',
            ),
        today && !selected && 'border-b-hairline border-transparent font-semibold',
      )}
    >
      {Number(day.slice(8))}
      {/* Today: a dot under its number, in the number's own ink, so it shows on the chosen fill too. */}
      {today && (
        <span aria-hidden="true" className="absolute bottom-1 size-1 rounded-pill bg-current" />
      )}
    </button>
  </span>
);
