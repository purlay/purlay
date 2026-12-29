/**
 * What changed, as recorded (dashboard v1.7 §1.1, D-375): the week's lines grouped by day, each with its mark, the project, a
 * verb in the colour of what it means and the cause; a one-line summary; the note of a week recorded in part; and the sheet that
 * lists every line with chips by kind. The card, the sheet and the weekly review draw the same rows from one read.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, itemKeyOf, type ProjectEventSubject, type User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { shortDay } from '../health-words';
import { WorkIconButton } from '../parts/work-button';
import { CHANGE_GROUPS, changeCounts, changesOf, recordedFrom, type Change } from './changes';
import { weekdayDay } from './days';
import { plainPhrase, type Phrase } from './export';
import { typeOf, type DashboardFilters, type DashRow } from './model';
import { Glyph, Icon, dd, useDashboard } from './parts';
import { useProjectEvents } from './queries';
import { useWorkspaceDays } from '../workspace-days';

/** The week's changes under the dashboard's Lead and Type filters, and the day recording began when the week began before it. */
export interface RecordedWeek {
  readonly changes: readonly Change[];
  readonly from: string | null;
  readonly failed: boolean;
  readonly loading: boolean;
  /** Who made the changes, former members too: a line keeps naming its author. */
  readonly people: readonly User[];
}

export const useRecordedWeek = (
  rows: readonly DashRow[],
  filters: DashboardFilters,
  since: string,
): RecordedWeek => {
  const { dayOf } = useWorkspaceDays();
  const query = useProjectEvents();
  const page = query.data;
  return useMemo(() => {
    if (page === undefined)
      return {
        changes: [],
        from: null,
        failed: query.isError,
        loading: query.isPending,
        people: [],
      };
    const known = new Map(rows.map(({ row, counts }) => [row.projectId, typeOf(counts)]));
    return {
      changes: changesOf(page, filters, (projectId) => known.get(projectId) ?? null, dayOf),
      from: recordedFrom(page, since, dayOf),
      failed: false,
      loading: false,
      people: page.people,
    };
  }, [page, rows, filters, since, dayOf, query.isError, query.isPending]);
};

/** The verb of a line and its colour: worse in red, better in green, a late finish in red, the rest in ink. */
const verbOf = (
  t: Translate,
  change: Change,
): { readonly words: string; readonly tone: string } => {
  const event = change.event;
  switch (change.group) {
    case 'worse':
      if (event.kind === 'reopened')
        return { words: t('projects.dashboard.ev.reopened'), tone: 'worse' };
      return {
        words: t(
          event.toHealth === 'late'
            ? 'projects.dashboard.ev.becameLate'
            : 'projects.dashboard.ev.becameRisk',
        ),
        tone: 'worse',
      };
    case 'better':
      return { words: t('projects.dashboard.ev.back'), tone: 'better' };
    case 'fin':
      return change.lateDays === null
        ? { words: t('projects.dashboard.ev.finished'), tone: '' }
        : { words: t('projects.dashboard.ev.finishedLate'), tone: 'late' };
    case 'date':
      return {
        words: t(
          event.kind === 'stage_due_moved'
            ? 'projects.dashboard.ev.stageMoved'
            : event.kind === 'item_due_moved'
              ? 'projects.dashboard.ev.itemMoved'
              : 'projects.dashboard.ev.dueMoved',
        ),
        tone: '',
      };
  }
};

/** Where a person's words go in a sentence of the app's: a mark the catalogue never holds, numbered. */
const slot = (index: number): string => `\u0000${String(index)}\u0000`;

/** A sentence of the app's with each slot filled by its phrase, where a person's words are marked as theirs. */
const sentence = (text: string, filled: readonly Phrase[]): Phrase =>
  text
    .split(/\u0000(\d)\u0000/)
    .flatMap((part, index) => (index % 2 === 0 ? [part] : (filled[Number(part)] ?? [])))
    .filter((part) => part !== '');

/** A person's words, as a phrase of their own. */
const said = (words: string): Phrase => [{ said: words }];

/**
 * The item or stage a line names: its key and title (`keyed`) or its title alone. The key is the server's, never put together
 * here from the line's project while the server sends one: an item moved since is in another project, under another number
 * (G9.6 E1); an older server's line, with none, is named from the line's project as before. A deleted one is marked so and
 * named by its key alone, as the line keeps no title (D-375, projects/0022); `null` for a deleted one whose number the line
 * does not keep either (written before it kept names), which is said as a deleted item.
 */
const subjectWords = (
  t: Translate,
  projectKey: string,
  subject: ProjectEventSubject,
  keyed: boolean,
): Phrase | null => {
  const deleted = ` ${t('projects.dashboard.ev.deleted')}`;
  const key =
    subject.key !== undefined
      ? subject.key
      : subject.number === null
        ? null
        : itemKeyOf(projectKey, subject.number);
  if (subject.title === null) return key === null ? null : [...said(key), deleted];
  const name = keyed && key !== null ? `${key} ${subject.title}` : subject.title;
  return subject.deleted ? [...said(name), deleted] : said(name);
};

/**
 * Whose date a moved date's line names, before its days: a stage by its title, a task by its key and title, a deleted task
 * whose name the line does not keep as `unnamed` (a sentence's first words on screen, mid-sentence in a file); nothing for the
 * project's own date.
 */
const subjectOfMove = (t: Translate, change: Change, unnamed: string): Phrase => {
  const { event, project } = change;
  if (event.subject === null) return [];
  if (event.kind === 'stage_due_moved')
    return subjectWords(t, project.key, event.subject, false) ?? [];
  if (event.kind === 'item_due_moved')
    return subjectWords(t, project.key, event.subject, true) ?? [unnamed];
  return [];
};

/**
 * What caused a line, in words: the rule behind a worse health, or what cleared a better one. A date that cleared it names
 * whose date it was, from and to when the line keeps them, and who moved it. `dateWord` says a day: short on screen, ISO in a
 * file.
 */
const causeOf = (
  t: Translate,
  change: Change,
  nameOf: (userId: string | null) => string,
  dateWord: (day: string) => string,
): Phrase => {
  const { event, project } = change;
  const subject = event.subject;
  const item = subject === null ? null : subjectWords(t, project.key, subject, true);
  const stage = subject === null ? null : subjectWords(t, project.key, subject, false);
  if (change.group === 'fin')
    return [
      change.lateDays === null || event.toDate === null
        ? t('projects.dashboard.ev.onTime')
        : t('projects.dashboard.ev.daysLate', {
            count: change.lateDays,
            date: dateWord(event.toDate),
          }),
    ];
  switch (event.cause) {
    case 'item_overdue':
      return item === null
        ? [t('projects.dashboard.ev.anItemPassed')]
        : sentence(t('projects.dashboard.ev.itemPassed', { item: slot(0) }), [item]);
    case 'stage_overdue':
      return stage === null
        ? []
        : sentence(t('projects.dashboard.ev.stagePassed', { stage: slot(0) }), [stage]);
    case 'stage_window':
      return stage === null
        ? []
        : sentence(t('projects.dashboard.ev.stageWindow', { stage: slot(0) }), [stage]);
    case 'project_overdue':
      return [t('projects.dashboard.ev.projectPassed')];
    case 'project_window':
      return [t('projects.dashboard.ev.projectWindow')];
    case 'stage_closed':
      return stage === null
        ? []
        : sentence(t('projects.dashboard.ev.stageClosed', { stage: slot(0) }), [stage]);
    case 'items_done':
      return item === null
        ? []
        : sentence(t('projects.dashboard.ev.itemDone', { item: slot(0) }), [item]);
    case 'item_reopened':
      return item === null
        ? []
        : sentence(t('projects.dashboard.ev.itemReopened', { item: slot(0) }), [item]);
    case 'due_moved':
      return dateMovedCause(t, change, item, nameOf, dateWord);
    case 'no_items':
      return [t('projects.dashboard.ev.noWork')];
    case null:
      return [];
  }
};

/**
 * A moved date as the cause of a line: whose date (the project's only where the line names no item; else a stage's or task's,
 * a deleted one too), from and to when the line keeps them (a day missing on one side is none), and who moved it.
 */
const dateMovedCause = (
  t: Translate,
  change: Change,
  item: Phrase | null,
  nameOf: (userId: string | null) => string,
  dateWord: (day: string) => string,
): Phrase => {
  const { event } = change;
  // A stage is an item too, keyed and numbered, so one wording names either.
  const whose: Phrase =
    event.subject === null
      ? [t('projects.dashboard.ev.projectDateMoved')]
      : item === null
        ? [t('projects.dashboard.ev.deletedItemDateMoved')]
        : sentence(t('projects.dashboard.ev.itemDateMoved', { item: slot(0) }), [item]);
  const none = t('projects.dashboard.ev.noDate');
  const dates =
    event.fromDate === null && event.toDate === null
      ? []
      : [
          ` ${event.fromDate === null ? none : dateWord(event.fromDate)} → ${
            event.toDate === null ? none : dateWord(event.toDate)
          }`,
        ];
  const by =
    event.actorId === null
      ? []
      : [
          ', ',
          ...sentence(t('projects.dashboard.ev.by', { name: slot(0) }), [
            said(nameOf(event.actorId)),
          ]),
        ];
  return [...whose, ...dates, ...by];
};

/**
 * A change as a file says it, in the app's words with ISO days, a person's words marked: "became late (2026-12-01). KUR-3
 * Kurulum passed its date", "due date moved 2026-12-14 → 2026-11-30 (Can Öztürk), 2026-11-27". The project's name is the
 * file's to escape.
 */
export const recordedWords = (
  t: Translate,
  locale: Locale,
  change: Change,
  nameOf: (userId: string | null) => string,
): Phrase => {
  const { event } = change;
  const verb = verbOf(t, change).words.toLocaleLowerCase(locale);
  if (change.group !== 'date') {
    const cause = causeOf(t, change, nameOf, (day) => day);
    return [`${verb} (${change.day})`, ...(cause.length === 0 ? [] : ['. ', ...cause])];
  }
  const none = t('projects.dashboard.ev.noDate');
  const named = subjectOfMove(
    t,
    change,
    t('projects.dashboard.ev.aDeletedItem').toLocaleLowerCase(locale),
  );
  const stage: Phrase = named.length === 0 ? [] : [', ', ...named, ':'];
  const who: Phrase = event.actorId === null ? [] : [' (', { said: nameOf(event.actorId) }, ')'];
  return [
    verb,
    ...stage,
    ` ${event.fromDate ?? none} → ${event.toDate ?? none}`,
    ...who,
    `, ${change.day}`,
  ];
};

/** The reader's name of a day of the week: Today; Yesterday, Mon, Nov 30; Sat, Nov 28. */
const dayName = (t: Translate, locale: Locale, today: string, day: string): string =>
  day === today
    ? t('projects.dashboard.today')
    : day === addDays(today, -1)
      ? t('projects.dashboard.ev.yesterday', { day: weekdayDay(locale, day) })
      : weekdayDay(locale, day);

/** One line: its mark, the project, the verb and the cause; in the sheet its time on the right. */
const ChangeLine = ({
  change,
  sheet,
}: {
  readonly change: Change;
  readonly sheet: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const days = useWorkspaceDays();
  const { openProject, nameOf } = useDashboard();
  const { event, project } = change;
  const verb = verbOf(t, change);
  const cause = plainPhrase(causeOf(t, change, nameOf, (day) => shortDay(locale, day)));
  const whose = plainPhrase(subjectOfMove(t, change, t('projects.dashboard.ev.aDeletedItem')));
  // The clock of the workspace's zone, the one the line's day is in, so a line just after its midnight reads 00:10 there.
  const time = days.format.inputValue(event.occurredAt).slice(11);
  return (
    <button
      type="button"
      data-d="wk-ch e17"
      onClick={() => {
        openProject(project.id);
      }}
    >
      <span data-d="ev" aria-hidden="true">
        {change.group === 'date' ? (
          <Icon name="calendar" />
        ) : (
          <Glyph health={event.toHealth ?? 'on_track'} />
        )}
      </span>
      <span data-d="t1">
        {project.name}
        {project.archived ? (
          <span data-d="arch"> · {t('projects.dashboard.ev.archived')}</span>
        ) : null}
      </span>
      {sheet ? (
        <time dateTime={event.occurredAt}>
          {event.actorId === null ? t('projects.dashboard.ev.check', { time }) : time}
        </time>
      ) : (
        <span />
      )}
      <span data-d="t2">
        <b data-d={verb.tone === '' ? undefined : verb.tone}>{verb.words}.</b>
        {change.group === 'date' ? (
          <>
            {' '}
            {whose === '' ? null : `${whose}: `}
            <span data-d="mv">
              <span data-d="sr">{t('projects.dashboard.ev.from')} </span>
              <s>
                {event.fromDate === null
                  ? t('projects.dashboard.ev.noDate')
                  : shortDay(locale, event.fromDate)}
              </s>
              {' → '}
              <span data-d="sr">{t('projects.dashboard.ev.to')} </span>
              {event.toDate === null
                ? t('projects.dashboard.ev.noDate')
                : shortDay(locale, event.toDate)}
            </span>
            {event.actorId === null
              ? '.'
              : `, ${t('projects.dashboard.ev.by', { name: nameOf(event.actorId) })}.`}
          </>
        ) : cause === '' ? null : (
          ` ${cause}`
        )}
      </span>
    </button>
  );
};

/** The lines grouped by day, the first `limit` of them. */
export const ChangeLines = ({
  changes,
  limit,
  sheet = false,
}: {
  readonly changes: readonly Change[];
  readonly limit?: number;
  readonly sheet?: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { today } = useDashboard();
  const shown = limit === undefined ? changes : changes.slice(0, limit);
  return (
    <>
      {shown.map((change, index) => (
        <div key={change.event.id} data-d="ch17-line">
          {index === 0 || shown[index - 1]?.day !== change.day ? (
            <div data-d="ch17-day">{dayName(t, locale, today, change.day)}</div>
          ) : null}
          <ChangeLine change={change} sheet={sheet} />
        </div>
      ))}
    </>
  );
};

/** "5 got worse, 2 back on track, 2 finished, 2 dates moved": worse in red, better in green; groups with none left out. */
export const ChangeSummary = ({
  changes,
}: {
  readonly changes: readonly Change[];
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const counts = changeCounts(changes);
  const parts = CHANGE_GROUPS.filter((group) => counts[group] > 0);
  if (parts.length === 0) return null;
  const words = {
    worse: t('projects.dashboard.ev.sum.worse'),
    better: t('projects.dashboard.ev.sum.better'),
    fin: t('projects.dashboard.ev.sum.fin'),
    date: t(
      counts.date === 1 ? 'projects.dashboard.ev.sum.dateOne' : 'projects.dashboard.ev.sum.dates',
    ),
  };
  return (
    <p data-d="ch17-sum">
      {parts.map((group, index) => (
        <span key={group}>
          {index === 0 ? null : ', '}
          <b data-d={group === 'worse' ? 'wo' : group === 'better' ? 'be' : undefined}>
            {format.number(counts[group])}
          </b>{' '}
          {words[group]}
        </span>
      ))}
    </p>
  );
};

/** The amber note of a week recorded in part: from which day, and that nothing before it is filled in. */
export const RecordedNote = ({
  from,
}: {
  readonly from: string | null;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  if (from === null) return null;
  // The day is a time of its own, as every date the dashboard prints is: what a screenshot masks, so today's picture holds
  // tomorrow. The sentence is the catalogue's, cut where the day goes.
  const [before = '', after = ''] = t('projects.dashboard.ev.partial', { day: DAY_SLOT }).split(
    DAY_SLOT,
  );
  return (
    <p data-d="rec17 warn">
      <Icon name="clock" />
      <span>
        {before}
        <time dateTime={from}>{weekdayDay(locale, from)}</time>
        {after}
      </span>
    </p>
  );
};
/** Where the day stands in the sentence: a private-use character no sentence holds. */
const DAY_SLOT = '\u{E000}';

const CHIP_WORDS = {
  worse: 'projects.dashboard.ev.chip.worse',
  better: 'projects.dashboard.ev.chip.better',
  fin: 'projects.dashboard.ev.chip.fin',
  date: 'projects.dashboard.ev.chip.date',
} as const;

/** Every line of the week, with chips by kind: a parallel panel beside the dashboard, as the drill list is. */
export const ChangesSheet = ({
  open,
  week,
  onClose,
}: {
  readonly open: boolean;
  readonly week: RecordedWeek;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { since } = useDashboard();
  const [kind, setKind] = useState<Change['group'] | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setKind(null);
    if (open) requestAnimationFrame(() => close.current?.focus());
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && document.querySelector('[role="menu"]') === null) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return (): void => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  const counts = changeCounts(week.changes);
  const shown =
    kind === null ? week.changes : week.changes.filter((change) => change.group === kind);
  const chip = (group: Change['group'] | null, label: string, count: number): React.JSX.Element => (
    <button
      key={group ?? 'all'}
      type="button"
      data-d="dchip"
      className="chosen-forced"
      aria-pressed={kind === group}
      onClick={() => {
        setKind(group);
      }}
    >
      {label}
      <span data-d="n">{format.number(count)}</span>
    </button>
  );
  return (
    <div data-d="drill-frame">
      <aside
        data-d={dd('drill', open && 'on')}
        aria-hidden={!open}
        aria-labelledby="changes-title"
        {...(open ? {} : { inert: true })}
      >
        <div data-d="drill-h">
          <div data-d="min0">
            <h2 id="changes-title">{t('projects.dashboard.ev.sheet')}</h2>
            <div data-d="sub">
              {t('projects.dashboard.week.since', { date: shortDay(locale, since) })}
            </div>
          </div>
          <WorkIconButton
            ref={close}
            glyph="close"
            label={t('projects.dashboard.drill.close')}
            onClick={onClose}
          />
        </div>
        <div data-d="drill-chips" role="group" aria-label={t('projects.dashboard.ev.kinds')}>
          {chip(null, t('projects.dashboard.ev.all'), week.changes.length)}
          {CHANGE_GROUPS.filter((group) => counts[group] > 0).map((group) =>
            chip(group, t(CHIP_WORDS[group]), counts[group]),
          )}
        </div>
        <div data-d="dstatic">
          <RecordedNote from={week.from} />
          <ChangeLines changes={shown} sheet />
          <p data-d="note17">
            <Icon name="info" />
            <span>{t('projects.dashboard.ev.note')}</span>
          </p>
        </div>
      </aside>
    </div>
  );
};
