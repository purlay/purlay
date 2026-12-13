/**
 * The Calendar on a phone (design 2026-12-12, D-406): a month to choose a day from, each day marked with what falls due on it,
 * and under it the agenda from the chosen day: three weeks of days with something starting or falling due, each under a day
 * header that stays in sight as its items scroll past, items in 44px rows. Read, not moved: dates are changed in an item's panel.
 */
import { memo, useMemo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import {
  agendaOf,
  daysOfWeek,
  monthIndexOf,
  monthStartOf,
  monthWeeks,
  type CalendarEntry,
} from './calendar-model';
import { BAR_LOOK, type BarHue } from './timeline-look';
import { daysLate } from './timeline-model';
import type { TimelineWords } from './timeline-words';

/** A day's dots in the month: more than this are not drawn singly. */
const MOST_MARKS = 3;

type StatusOf = (statusId: string) => {
  readonly hue: BarHue;
  readonly shape: StatusShape;
  readonly name: string;
};

const Month = memo(function Month({
  entries,
  chosen,
  today,
  weekStart,
  words,
  weekdayShort,
  onChoose,
}: {
  readonly entries: readonly CalendarEntry[];
  readonly chosen: number;
  readonly today: number;
  readonly weekStart: number;
  readonly words: TimelineWords;
  readonly weekdayShort: (day: number) => string;
  readonly onChoose: (day: number) => void;
}): React.JSX.Element {
  const { t } = words;
  const monthFrom = monthStartOf(chosen);
  const weeks = useMemo(() => monthWeeks(monthFrom, weekStart), [monthFrom, weekStart]);
  const month = monthIndexOf(chosen);
  // What falls due on each day, in one pass.
  const due = useMemo(() => {
    const counts = new Map<number, { count: number; late: boolean }>();
    for (const entry of entries) {
      const held = counts.get(entry.last) ?? { count: 0, late: false };
      counts.set(entry.last, {
        count: held.count + 1,
        late: held.late || daysLate(entry.item, today) > 0,
      });
    }
    return counts;
  }, [entries, today]);
  return (
    <div
      role="group"
      aria-label={t('projects.calendar.agendaDays', { month: words.monthYear(chosen) })}
      className="shrink-0 border-b-hairline border-table-divider px-2 pb-2"
    >
      <div className="grid grid-cols-7">
        {daysOfWeek(weeks[0] ?? chosen).map((day) => (
          <div
            key={day}
            aria-hidden="true"
            className="py-1 text-center text-fine font-medium text-ink-tertiary"
          >
            {weekdayShort(day)}
          </div>
        ))}
      </div>
      {weeks.map((first) => (
        <div key={first} className="grid grid-cols-7">
          {daysOfWeek(first).map((day) => {
            const held = due.get(day);
            const count = held?.count ?? 0;
            return (
              <div key={day} className="grid place-items-center">
                <button
                  type="button"
                  aria-pressed={day === chosen}
                  aria-label={
                    count === 0
                      ? words.dayLong(day)
                      : `${words.dayLong(day)}, ${t('projects.calendar.itemCount', { count })}`
                  }
                  {...(day === today ? { 'aria-current': 'date' as const } : {})}
                  onClick={() => {
                    onChoose(day);
                  }}
                  className={cn(
                    'flex h-touch w-full flex-col items-center justify-center gap-0-5 rounded-2 text-fine-loose tabular-nums focus-visible:-outline-offset-focus',
                    monthIndexOf(day) === month ? 'text-ink' : 'text-ink-tertiary',
                    day === chosen && 'calendar-chosen-forced bg-table-selected',
                  )}
                >
                  <span
                    className={cn(
                      'inline-grid size-6 place-items-center rounded-pill font-medium',
                      day === today &&
                        'calendar-today-forced bg-timeline-today font-semibold text-timeline-today-ink',
                    )}
                  >
                    {new Date(day * 86_400_000).getUTCDate()}
                  </span>
                  <span aria-hidden="true" className="flex h-1 gap-0-5">
                    {Array.from({ length: Math.min(count, MOST_MARKS) }, (_, at) => (
                      <i
                        key={String(at)}
                        className={cn(
                          'size-1 rounded-pill',
                          held?.late === true ? 'bg-danger-text' : 'bg-ink-tertiary',
                        )}
                      />
                    ))}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
});

export const CalendarAgenda = ({
  entries,
  chosen,
  today,
  weekStart,
  words,
  weekdayShort,
  statusOf,
  keyOf,
  onChoose,
  onOpen,
}: {
  readonly entries: readonly CalendarEntry[];
  readonly chosen: number;
  readonly today: number;
  readonly weekStart: number;
  readonly words: TimelineWords;
  readonly weekdayShort: (day: number) => string;
  readonly statusOf: StatusOf;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly onChoose: (day: number) => void;
  readonly onOpen: (itemId: string) => void;
}): React.JSX.Element => {
  const { t } = words;
  const days = useMemo(() => agendaOf(entries, chosen), [entries, chosen]);
  const any = days.some((each) => each.entries.length > 0);
  return (
    <div data-calendar-agenda="" className="flex flex-col">
      <Month
        entries={entries}
        chosen={chosen}
        today={today}
        weekStart={weekStart}
        words={words}
        weekdayShort={weekdayShort}
        onChoose={onChoose}
      />
      {days.map(({ day, entries: held }) => (
        <section key={day} aria-label={words.dayLong(day)}>
          <h3 className="sticky top-0 z-sticky m-0 flex items-center justify-between border-b-hairline border-table-divider bg-table-head px-4 py-2 text-row font-semibold text-ink">
            {day === today
              ? t('projects.calendar.agendaToday', { date: words.day(day) })
              : words.dayLong(day)}
            <span className="font-normal text-ink-tertiary">
              {held.length === 0
                ? t('projects.calendar.agendaNothing')
                : t('projects.calendar.itemCount', { count: held.length })}
            </span>
          </h3>
          <ul className="m-0 list-none p-0">
            {held.map((entry) => {
              const status = statusOf(entry.item.statusId);
              const late = daysLate(entry.item, today);
              const { span } = entry;
              return (
                <li key={entry.item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onOpen(entry.item.id);
                    }}
                    className="flex min-h-touch w-full flex-col justify-center gap-1 border-b-hairline border-table-divider px-4 py-2 text-left focus-visible:-outline-offset-focus"
                  >
                    <span className="flex w-full items-center gap-2 text-row text-ink">
                      <span className="min-w-0 flex-1 truncate">{entry.item.title}</span>
                      <span className="flex shrink-0 items-center gap-1 text-fine-loose text-ink-secondary">
                        <StatusGlyph shape={status.shape} className={BAR_LOOK[status.hue].glyph} />
                        {status.name}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 text-fine-loose text-ink-tertiary tabular-nums">
                      <span>{keyOf(entry.item)}</span>
                      <span>
                        {span.kind === 'bar'
                          ? entry.last === day
                            ? t('projects.calendar.agendaDue', { date: words.day(span.start) })
                            : t('projects.calendar.agendaStarts', { date: words.day(span.end) })
                          : span.kind === 'milestone'
                            ? t('projects.timeline.due', { date: words.day(span.end) })
                            : t('projects.timeline.starts', { date: words.day(span.start) })}
                      </span>
                      {late > 0 ? (
                        <span className="text-danger-text">
                          {t('projects.timeline.late', { count: late })}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {any ? null : (
        <p className="m-0 p-4 text-row text-ink-tertiary">{t('projects.calendar.agendaEmpty')}</p>
      )}
    </div>
  );
};
