/**
 * A project's Calendar (design 2026-12-12 `timeline-calendar-v1`, D-397, D-406): a month or a week of days, each item a chip on
 * its due day, or across the days between its start and its due day while "Show spans" is on. Derived in the browser from the
 * snapshot, as every view is.
 *
 * - **Its controls** are its own line under the screen's toolbar: Month | Week, Show spans, and on the right the No dates tray's
 *   switch with how many items wait there; the month's name, its arrows and Today are in the calendar's head. A phone has the
 *   head and an agenda under a month to choose a day from.
 * - **Its choices** (month or week, spans, the tray) are the person's, per view, on this device (`calendar-prefs.ts`).
 * - **Changing dates** is for those who may: a chip dragged to another day, an item moved a day from the day's list, a No dates
 *   item dropped on a day or given the chosen one, a quick add on a day — it goes into the project's current stage with that
 *   day as its due day. Every move is shown at once, said with Undo once the server takes it, and a refusal is a toast
 *   (`calendar-moves.ts`). A guest is told the Calendar is for reading.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Kbd, keyHintsClasses } from '../../../ui/kbd';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useSession } from '../../session/session';
import { usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { currentStageOf, isContainer } from '../project-work';
import { SegmentTrack } from '../parts/segment-track';
import { TABLE_FRAME } from '../parts/table-frame';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkState } from '../parts/work-states';
import { segmentLook } from '../parts/density-switch';
import { CalendarAgenda } from './calendar-agenda';
import { startDayDrag } from './calendar-drag';
import { DayList, type DayListPlace } from './calendar-day-list';
import { CalendarGrid, type CalendarGridHandle } from './calendar-grid';
import {
  entriesOf,
  entriesOn,
  monthIndexOf,
  monthStartOf,
  monthWeeks,
  movedDays,
  type CalendarEntry,
} from './calendar-model';
import { useReschedule } from './calendar-moves';
import { calendarPrefsKey, useCalendarPrefs } from './calendar-prefs';
import { calendarTitle, weekdayShortOf } from './calendar-words';
import { useItemLooks } from './item-looks';
import type { ProjectViewProps } from './project-views';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useRefusalToasts } from './refusal-toasts';
import { AddItem } from './tree-add-item';
import { DAYS_IN_WEEK, dayName, dayNumber, undatedOf, weekOf, weekStartOf } from './timeline-model';
import { TimelineTray } from './timeline-tray';
import { timelineWords } from './timeline-words';

/** The tray is open at first from this width of the window on; narrower, the grid keeps the room. */
const TRAY_FROM_WIDTH = 1200;
const PRESSED_LOOK =
  'chosen-forced aria-pressed:border-button-edge-hover aria-pressed:bg-button-press';

/** The same day of the month `by` months on, held to the last day of a shorter month. */
const sameDayInMonth = (day: number, by: 1 | -1): number => {
  const dayOfMonth = day - monthStartOf(day);
  const start = monthStartOf(day, by);
  return Math.min(start + dayOfMonth, monthStartOf(day, by + 1) - 1);
};

interface ListOpen {
  readonly day: number;
  readonly place: DayListPlace;
}

/** A day's add line. What is said under it is over the days below: on a card with the line, then. */
const DayAddItem = (
  line: Pick<React.ComponentProps<typeof AddItem>, 'target' | 'placeholder' | 'onClose'>,
): React.JSX.Element => {
  const [said, setSaid] = useState(0);
  return (
    <div className={cn('rounded-md bg-table-surface', said > 0 && '-mt-1 pt-1 shadow-float-edge')}>
      <AddItem {...line} depth={1} insetStart="var(--space-2)" onSaid={setSaid} />
    </div>
  );
};

const CalendarBody = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  // N and T are single keys: their hints go with them while they are off (D-453).
  const singleKeys = useSingleKeys();
  const { user } = useSession();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const phone = usePhone();
  const { project } = work;
  const today = dayNumber(work.today);
  const words = useMemo(() => timelineWords(locale, t, today), [locale, t, today]);
  const weekdayShort = useMemo(() => weekdayShortOf(locale), [locale]);
  const weekdayLong = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    return (day: number): string => format.format(new Date(day * 86_400_000));
  }, [locale]);
  const weekStart = useMemo(() => weekStartOf(locale), [locale]);
  const container = useCallback((item: SnapshotItem) => isContainer(project, item), [project]);
  const { statusOf, personOf, keyOf } = useItemLooks(work);

  const [prefs, setPrefs] = useCalendarPrefs(
    calendarPrefsKey(user.id, project.id, view.id ?? 'calendar'),
  );
  // A phone draws its agenda: a month's chosen day, whatever mode was kept on a wider screen.
  const mode = phone ? 'month' : prefs.mode;
  const entries = useMemo(
    () => entriesOf(work.items, container, prefs.spans),
    [work.items, container, prefs.spans],
  );
  const undated = useMemo(() => undatedOf(work.items, container), [work.items, container]);

  const canEdit = work.rights.edit;
  // A guest reads the plan; an archived project says it is archived in the screen's own head, so it adds nothing here.
  const guest = !canEdit && project.archivedAt === null;

  const [chosen, setChosen] = useState(today);
  // The days drawn change with the week or the month the chosen day is in, not with the day: an arrow key inside them draws
  // only the cells whose chosen state changed, never the layout of a thousand items again.
  const shownFrom = mode === 'week' ? weekOf(chosen, weekStart) : monthStartOf(chosen);
  const weeks = useMemo(
    () => (mode === 'week' ? [shownFrom] : monthWeeks(shownFrom, weekStart)),
    [mode, shownFrom, weekStart],
  );
  const [wide] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= TRAY_FROM_WIDTH,
  );
  const trayOpen = !phone && (prefs.tray ?? (wide && undated.length > 0));
  const trayToggle = useRef<HTMLButtonElement>(null);
  const closeTray = useCallback(() => {
    setPrefs({ tray: false });
    trayToggle.current?.focus();
  }, [setPrefs]);

  const grid = useRef<CalendarGridHandle>(null);
  const frame = useRef<HTMLDivElement>(null);
  const reschedule = useReschedule(work, actions);
  useRefusalToasts(work, actions);
  const [said, setSaid] = useState('');

  const title = calendarTitle(words, mode, chosen, weeks[0] ?? chosen);
  const step = useCallback(
    (by: 1 | -1): void => {
      setChosen((was) => (mode === 'week' ? was + by * DAYS_IN_WEEK : monthStartOf(was, by)));
    },
    [mode],
  );
  // PageUp and PageDown keep the day of the month; in a week they are a week.
  const jump = useCallback(
    (by: 1 | -1): void => {
      setChosen((was) => (mode === 'week' ? was + by * DAYS_IN_WEEK : sameDayInMonth(was, by)));
    },
    [mode],
  );
  const goToday = useCallback(() => {
    setChosen(today);
  }, [today]);
  const lastTitle = useRef(title);
  useEffect(() => {
    if (lastTitle.current === title) return;
    lastTitle.current = title;
    setSaid(title);
  }, [title]);

  const open = useCallback(
    (itemId: string) => {
      actions.open(itemId);
    },
    [actions],
  );

  // A day's list, and the add line on a day: one open at a time.
  const [list, setList] = useState<ListOpen | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const openList = useCallback((day: number, element: HTMLElement) => {
    const outer = frame.current?.getBoundingClientRect();
    if (outer === undefined) return;
    const box = element.getBoundingClientRect();
    setAdding(null);
    setList({
      day,
      place: {
        left: box.left - outer.left,
        top: box.top - outer.top,
        bottom: box.bottom - outer.top,
      },
    });
  }, []);
  const closeList = useCallback((how: 'escape' | 'away') => {
    setList((was) => {
      if (was !== null && how === 'escape')
        requestAnimationFrame(() => grid.current?.focusDay(was.day));
      return null;
    });
  }, []);
  const startAdding = useCallback((day: number) => {
    setList(null);
    setChosen(day);
    setAdding(day);
  }, []);
  const stage = useMemo(
    () => currentStageOf(project, work.allItems ?? work.items),
    [project, work.allItems, work.items],
  );
  const made = useCallback(async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  }, [client, workspace.id]);
  const addLine = useCallback(
    (day: number): React.ReactNode => (
      <DayAddItem
        target={{
          requestOf: (asked) => ({
            title: asked,
            projectId: project.id,
            ...(stage === undefined ? {} : { parentId: stage.id }),
            dueOn: dayName(day),
          }),
          made,
          listMade: made,
        }}
        placeholder={t('projects.calendar.addPlaceholder', { date: words.day(day) })}
        onClose={(how) => {
          setAdding(null);
          if (how === 'cancel') requestAnimationFrame(() => grid.current?.focusDay(day));
        }}
      />
    ),
    [project.id, stage, made, t, words],
  );

  const onDrop = useCallback(
    (entry: CalendarEntry, grabbed: number | null, dropped: number) => {
      const by = dropped - (grabbed ?? entry.last);
      if (by === 0) return;
      reschedule(entry.item, movedDays(entry.item, by));
    },
    [reschedule],
  );
  const onCancelDrag = useCallback(() => {
    setSaid(t('projects.calendar.dragCancelled'));
  }, [t]);
  const scheduleOn = useCallback(
    (item: SnapshotItem, day: number) => {
      reschedule(item, { startsOn: null, dueOn: dayName(day) });
    },
    [reschedule],
  );
  // A drag from the tray ends where it is if the Calendar goes.
  const trayDrag = useRef<(() => void) | null>(null);
  useEffect(
    () => (): void => {
      trayDrag.current?.();
    },
    [],
  );
  const dragFromTray = useCallback(
    (item: SnapshotItem, event: React.PointerEvent<HTMLButtonElement>) => {
      trayDrag.current?.();
      trayDrag.current = startDayDrag({
        element: event.currentTarget,
        event: event.nativeEvent,
        from: null,
        onDrop: (day) => {
          if (day !== null) scheduleOn(item, day);
        },
        onCancel: onCancelDrag,
      });
    },
    [scheduleOn, onCancelDrag],
  );

  // The panel gives the focus back to the item's chip, and J and K step through the items in the order they fall.
  const order = useMemo(
    () =>
      entries
        .toSorted((a, b) => a.first - b.first || a.item.number - b.item.number)
        .map((entry) => entry.item.id),
    [entries],
  );
  useEffect(() => {
    actions.focusItem.current = (itemId): void => {
      const chips = frame.current?.querySelectorAll<HTMLElement>('[data-calendar-chip]') ?? [];
      const chip = [...chips].find((each) => each.dataset['itemId'] === itemId);
      if (chip !== undefined) chip.focus();
      else grid.current?.focusDay(chosen);
    };
    if (actions.stepItem !== undefined)
      actions.stepItem.current = (itemId, by): string | null => {
        const at = order.indexOf(itemId);
        return at === -1 ? null : (order[at + by] ?? null);
      };
    return (): void => {
      actions.focusItem.current = null;
      if (actions.stepItem !== undefined) actions.stepItem.current = null;
    };
  }, [actions, order, chosen]);

  const shownFirst = weeks[0] ?? chosen;
  const shownLast = (weeks.at(-1) ?? chosen) + DAYS_IN_WEEK - 1;
  const dated = entries.some((entry) => entry.last >= shownFirst && entry.first <= shownLast);
  const listed = list === null ? [] : entriesOn(entries, list.day);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 max-phone:overflow-y-auto" data-calendar="">
      {phone ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <SegmentTrack chosen={mode} role="group" aria-label={t('projects.calendar.range')}>
            {(['month', 'week'] as const).map((each) => (
              <button
                key={each}
                type="button"
                aria-pressed={mode === each}
                onClick={() => {
                  setPrefs({ mode: each });
                }}
                className={segmentLook(mode === each, 'control')}
              >
                {t(`projects.calendar.${each}`)}
              </button>
            ))}
          </SegmentTrack>
          <WorkButton
            glyph="timeline"
            aria-pressed={prefs.spans}
            onClick={() => {
              setPrefs({ spans: !prefs.spans });
            }}
            className={PRESSED_LOOK}
          >
            {t('projects.calendar.spans')}
          </WorkButton>
          <WorkButton
            ref={trayToggle}
            glyph="tray"
            aria-pressed={trayOpen}
            {...(trayOpen ? { 'aria-controls': 'timeline-tray' } : {})}
            onClick={() => {
              setPrefs({ tray: !trayOpen });
            }}
            className={cn('ml-auto', PRESSED_LOOK)}
          >
            {t('projects.timeline.noDates')}
            <span className="font-normal text-ink-tertiary tabular-nums">
              {words.number(undated.length)}
            </span>
          </WorkButton>
        </div>
      )}
      {guest ? (
        <p className="m-0 flex items-center gap-2 rounded-2 border-hairline border-pill-neutral-edge bg-pill-neutral-bg px-3 py-2 text-row text-pill-neutral-ink">
          <WorkGlyph name="lock" size="sm" />
          {t('projects.calendar.guestNote')}
        </p>
      ) : null}
      <div className="flex flex-1 gap-3 phone:min-h-calendar-month">
        <div
          ref={frame}
          className={cn('relative flex min-w-0 flex-1 flex-col max-phone:shrink-0', TABLE_FRAME)}
        >
          <div className="flex shrink-0 items-center gap-2 border-b-hairline border-table-divider px-4 py-3 max-phone:px-3">
            <h2 className="m-0 min-w-calendar-title text-heading font-semibold text-ink max-phone:min-w-0">
              {title}
            </h2>
            <WorkIconButton
              glyph="chevron-left"
              size="md"
              label={t(
                mode === 'week'
                  ? 'projects.calendar.previousWeek'
                  : 'projects.calendar.previousMonth',
              )}
              onClick={() => {
                step(-1);
              }}
              className="max-phone:size-touch"
            />
            <WorkIconButton
              glyph="chevron-right"
              size="md"
              label={t(
                mode === 'week' ? 'projects.calendar.nextWeek' : 'projects.calendar.nextMonth',
              )}
              onClick={() => {
                step(1);
              }}
              className="max-phone:size-touch"
            />
            <WorkButton glyph="calendar" phone="touch" onClick={goToday} className="ml-auto">
              {t('projects.calendar.today')}
            </WorkButton>
          </div>
          {phone ? (
            <CalendarAgenda
              entries={entries}
              chosen={chosen}
              today={today}
              weekStart={weekStart}
              words={words}
              weekdayShort={weekdayShort}
              statusOf={statusOf}
              keyOf={keyOf}
              onChoose={setChosen}
              onOpen={open}
            />
          ) : (
            <CalendarGrid
              handle={grid}
              mode={mode}
              weeks={weeks}
              month={monthIndexOf(chosen)}
              entries={entries}
              weekStart={weekStart}
              today={today}
              chosen={chosen}
              adding={adding}
              words={words}
              weekdayShort={weekdayShort}
              weekdayLong={weekdayLong}
              label={t('projects.calendar.label', { name: label })}
              canAdd={canEdit}
              canDrag={canEdit}
              statusOf={statusOf}
              personOf={personOf}
              keyOf={keyOf}
              onOpen={open}
              onChoose={setChosen}
              onMonth={jump}
              onToday={goToday}
              onList={openList}
              onAdd={startAdding}
              onDrop={onDrop}
              onCancelDrag={onCancelDrag}
              addLine={addLine}
            />
          )}
          {phone ? null : (
            <div className={keyHintsClasses}>
              <span className="flex items-center gap-1">
                {['←', '→', '↑', '↓'].map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
                {t('projects.calendar.hint.days')}
              </span>
              <span className="flex items-center gap-1">
                <Kbd>PgUp</Kbd>
                <Kbd>PgDn</Kbd>
                {t('projects.calendar.hint.months')}
              </span>
              <span className="flex items-center gap-1">
                <Kbd>Enter</Kbd>
                {t('projects.calendar.hint.day')}
              </span>
              {canEdit && singleKeys.on ? (
                <span className="flex items-center gap-1">
                  <Kbd>N</Kbd>
                  {t('projects.calendar.hint.add')}
                </span>
              ) : null}
              {singleKeys.on ? (
                <span className="flex items-center gap-1">
                  <Kbd>T</Kbd>
                  {t('projects.calendar.hint.today')}
                </span>
              ) : null}
            </div>
          )}
          {dated || phone ? null : (
            <div className="pointer-events-none absolute inset-x-0 top-24 bottom-0 grid place-items-center p-6">
              <div className="pointer-events-auto rounded-3 border-hairline border-edge-container bg-table-surface p-6 shadow-raised">
                <WorkState
                  glyph="calendar"
                  title={t('projects.calendar.emptyTitle', { range: title })}
                  body={
                    canEdit
                      ? t('projects.calendar.emptyBody')
                      : t('projects.calendar.emptyBodyRead')
                  }
                />
              </div>
            </div>
          )}
          {list === null || phone ? null : (
            <DayList
              day={list.day}
              entries={listed}
              place={list.place}
              bounds={{
                width: frame.current?.clientWidth ?? 0,
                height: frame.current?.clientHeight ?? 0,
              }}
              words={words}
              statusOf={statusOf}
              keyOf={keyOf}
              canMove={canEdit}
              onOpen={open}
              onMove={(entry, by) => {
                reschedule(entry.item, movedDays(entry.item, by));
              }}
              onClose={closeList}
            />
          )}
        </div>
        {trayOpen ? (
          <TimelineTray
            items={undated}
            words={words}
            statusOf={statusOf}
            keyOf={keyOf}
            open={open}
            onClose={closeTray}
            hint={canEdit ? t('projects.calendar.trayHint') : t('projects.calendar.trayHintRead')}
            {...(canEdit
              ? {
                  onDragStart: dragFromTray,
                  onSchedule: (item: SnapshotItem): void => {
                    scheduleOn(item, chosen);
                  },
                }
              : {})}
          />
        ) : null}
      </div>
      <VisuallyHidden>
        <span role="status">{said}</span>
      </VisuallyHidden>
    </div>
  );
};

/** One Calendar per view: the standard tab and each saved Calendar keep their own month or week, spans and tray. */
const CalendarView = (props: ProjectViewProps): React.JSX.Element => (
  <CalendarBody key={props.view.id ?? 'calendar'} {...props} />
);

export default CalendarView;
