/**
 * What the Overview exports (approved design v1.6, spec §1 row 9 and §3 "Export dialog"): a spreadsheet, a Markdown file and a
 * summary to paste, of the projects on screen in meeting order. Made in the browser, in the reader's language. Pure: the hook
 * in `export-dialog.tsx` gives it the rows and the words.
 *
 * The spreadsheet starts with a byte-order mark, so Excel opens Turkish letters as they are, then a line naming the day and the
 * filter, so a file passed on says what it holds. Dates are ISO, so every spreadsheet sorts them; numbers stay numbers.
 */
import type { OverviewRow } from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { HEALTH_WORD } from '../health';
import { daysFrom, type DayOfInstant } from '../health-words';
import {
  finishedSince,
  kpis,
  narrowed,
  scoped,
  type DashboardFilters,
  type DashRow,
  type HealthFilter,
} from './model';

export type ExportFormat = 'csv' | 'md' | 'copy' | 'print';
export type Separator = ';' | ',' | 'tab';

/** The spreadsheet's columns, in the order they are written (design `XCOLS`). */
export const EXPORT_COLUMNS = [
  'project',
  'health',
  'why',
  'lead',
  'stage',
  'stage_due',
  'days',
  'done',
  'total',
  'pct',
  'open',
  'overdue',
  'start',
  'due',
  'note',
  'discussed',
] as const;
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

/** The meeting's own words stay on this device unless there is a meeting to tell: off at first otherwise. */
const OFF_AT_FIRST: ReadonlySet<ExportColumn> = new Set(['note', 'discussed']);
export const DEFAULT_COLUMNS: readonly ExportColumn[] = EXPORT_COLUMNS.filter(
  (column) => !OFF_AT_FIRST.has(column),
);

/**
 * The columns a sheet starts with: every one when there is a meeting to tell (the Weekly review, or a note or a tick kept on
 * this device), so its decisions are never left out of the file sent on; else the meeting's columns start off.
 */
export const startingColumns = (meeting: boolean): readonly ExportColumn[] =>
  meeting ? EXPORT_COLUMNS : DEFAULT_COLUMNS;

/** A column switched on or off, the order kept; a sheet with no column is never made, so the last one off leaves Project. */
export const toggleColumn = (
  columns: readonly ExportColumn[],
  column: ExportColumn,
  on: boolean,
): readonly ExportColumn[] => {
  const next = EXPORT_COLUMNS.filter((each) => (each === column ? on : columns.includes(each)));
  return next.length === 0 ? ['project'] : next;
};

/** Turkish Excel reads the comma as the decimal mark, so a Turkish reader's file is split by semicolons. */
export const defaultSeparator = (locale: Locale): Separator => (locale === 'tr' ? ';' : ',');

/** One project as it is exported: its words in the reader's language, its dates ISO, its counts numbers. */
export interface ExportRow {
  readonly group: HealthFilter;
  readonly health: string;
  readonly project: string;
  readonly why: string;
  readonly lead: string;
  readonly stage: string;
  /** ISO, empty without one. */
  readonly stageDue: string;
  /** Days left, minus when late; `null` when no date says. */
  readonly days: number | null;
  readonly done: number;
  readonly total: number;
  readonly open: number;
  readonly overdue: number;
  readonly start: string;
  /** The project's own due date, ISO, empty without one. */
  readonly due: string;
  readonly note: string;
  readonly discussed: boolean;
}

/** Late and at risk need the meeting: the summary lists only those. */
const needsMeeting = (row: ExportRow): boolean => row.group === 'late' || row.group === 'at_risk';

export interface Include {
  readonly done: boolean;
  readonly empty: boolean;
}

const MEETING_ORDER: Readonly<Record<HealthFilter, number>> = {
  late: 0,
  at_risk: 1,
  on_track: 2,
  empty: 3,
  done: 4,
};

/**
 * The rows an export holds: in meeting order, late first and done last; or, from the Table, in the order it lists them
 * (spec v1.7 §3: the file follows the table's filter and order).
 */
export const included = (
  rows: readonly ExportRow[],
  include: Include,
  order: 'meeting' | 'as-listed' = 'meeting',
): readonly ExportRow[] => {
  const kept = rows.filter(
    (row) => (include.done || row.group !== 'done') && (include.empty || row.group !== 'empty'),
  );
  return order === 'as-listed'
    ? kept
    : kept.toSorted((a, b) => MEETING_ORDER[a.group] - MEETING_ORDER[b.group]);
};

/**
 * The days column: minus the days late; for items overdue, minus the days since the earliest missed one; the days left when a
 * date is near or set; `null` when no date says.
 */
export const daysLeft = (row: OverviewRow, today: string): number | null => {
  if (row.health === 'late' && row.daysOver !== null) return -row.daysOver;
  const reason = row.reason;
  if (reason?.code === 'items_overdue') return -daysFrom(reason.date, today);
  if (reason?.code === 'stage_due_soon' || reason?.code === 'project_due_soon') return reason.days;
  return row.daysOver === null ? null : -row.daysOver;
};

/** A health as the table and the ring say it: no work yet is its own word, never On track. */
export const healthWord = (t: Translate, group: HealthFilter): string =>
  group === 'empty' ? t('projects.overview.group.noWork') : t(HEALTH_WORD[group]);

/** The shipped templates' names, by the key the Type filter keeps (`typeOf`). */
const TEMPLATE_WORD = {
  blank: 'projects.template.blank',
  'simple-list': 'projects.template.simple-list',
  'software-team': 'projects.template.software-team',
  'staged-delivery': 'projects.template.staged-delivery',
} as const;

/** A Type in the reader's language: a shipped template by its key, any other name as it was written. */
export const typeName = (t: Translate, type: string): string =>
  Object.hasOwn(TEMPLATE_WORD, type) ? t(TEMPLATE_WORD[type as keyof typeof TEMPLATE_WORD]) : type;

/**
 * The filters on, named ("Lead = Ayşe Kaya, Type = Staged delivery"); empty with none. `overdue`: the Table's With overdue
 * items, which narrows its rows as much as a filter does.
 */
export const filterLabel = (
  filters: DashboardFilters,
  names: {
    readonly lead: (userId: string) => string;
    readonly type: (type: string) => string;
    readonly health: (health: HealthFilter) => string;
  },
  t: Translate,
  overdue = false,
): string =>
  [
    filters.lead === null
      ? null
      : t('projects.dashboard.xd.filter.lead', { name: names.lead(filters.lead) }),
    filters.type === null
      ? null
      : t('projects.dashboard.xd.filter.type', { name: names.type(filters.type) }),
    filters.health === null
      ? null
      : t('projects.dashboard.xd.filter.health', { name: names.health(filters.health) }),
    overdue ? t('projects.dashboard.xd.filter.overdue') : null,
  ]
    .filter((part): part is string => part !== null)
    .join(', ');

/** A file's name: what it is and today, and a word that says a filter narrowed it. */
export const exportFileName = (base: string, today: string, filtered: string | null): string =>
  `${base}-${today}${filtered ?? ''}`;

export interface SummaryCounts {
  readonly late: number;
  readonly risk: number;
  readonly onTrack: number;
  readonly empty: number;
  readonly doneThisMonth: number;
  readonly finished: number;
  readonly overdue: number;
}

/**
 * The counts the summary line says: the healths of the projects the lead and type keep (as the ring counts them), the items
 * finished and overdue of those the health filter keeps too (as the figures count them).
 */
export const summaryCounts = (
  rows: readonly DashRow[],
  filters: DashboardFilters,
  today: string,
  since: string,
  dayOf: DayOfInstant,
): SummaryCounts => {
  const scope = kpis(scoped(rows, filters), today, dayOf);
  const list = narrowed(rows, filters);
  return {
    late: scope.health.late,
    risk: scope.health.at_risk,
    onTrack: scope.health.on_track,
    empty: scope.health.empty,
    doneThisMonth: scope.doneThisMonth,
    finished: finishedSince(list, since),
    overdue: kpis(list, today, dayOf).overdue,
  };
};

/** The one line every export and the Weekly review start with: every health, then the items finished and overdue. */
export const summaryLine = (counts: SummaryCounts, t: Translate): string =>
  `${t('projects.dashboard.xd.summary.health', {
    late: counts.late,
    risk: counts.risk,
    onTrack: counts.onTrack,
    empty: counts.empty,
    done: counts.doneThisMonth,
  })} ${t('projects.dashboard.xd.summary.finished', { count: counts.finished })}, ${t(
    'projects.dashboard.xd.summary.overdue',
    { count: counts.overdue },
  )}.`;

/**
 * Words a file writes in the app's own voice with a person's in them (a name, an item's title): each person's part marked, so
 * the Markdown file escapes it and only it, and the plain text and the spreadsheet write it as it was written.
 */
export type Phrase = readonly (string | { readonly said: string })[];

/** A phrase as plain text: every part as it reads. */
export const plainPhrase = (phrase: Phrase): string =>
  phrase.map((part) => (typeof part === 'string' ? part : part.said)).join('');

export interface ExportWords {
  readonly locale: Locale;
  readonly title: string;
  /** "Filter: Lead = …", or empty with none. */
  readonly filter: string;
  readonly summary: string;
  /** The note of a week recorded in part ("Recorded since …, so this week is incomplete"), or empty for a whole week. */
  readonly recorded: string;
  readonly lead: string;
  readonly due: string;
  readonly stage: string;
  readonly why: string;
  readonly start: string;
  readonly note: string;
  readonly discussed: string;
  /** What an empty section says ("None"), so a file never shows a lone dash. */
  readonly none: string;
  readonly changedTitle: string;
  /** Each recorded change (D-375): the project (a person's words) and what happened, its cause and its ISO day. */
  readonly changes: readonly { readonly project: string; readonly what: Phrase }[];
  readonly deliveredTitle: string;
  /** Each project delivered in the week: the project, and on time or how late, with its ISO day. */
  readonly delivered: readonly { readonly project: string; readonly what: string }[];
  readonly dueTitle: string;
  /** Each date ahead: its ISO day, the project, and what is due (it may hold a stage's name, a person's words). */
  readonly dues: readonly {
    readonly day: string;
    readonly project: string;
    readonly what: string;
  }[];
}

/** Plain text to paste: the title and the summary line, then each project that needs the meeting. */
export const summaryText = (rows: readonly ExportRow[], words: ExportWords): string => {
  const lines = rows
    .filter(needsMeeting)
    .map((row) =>
      [
        `${row.health.toLocaleUpperCase(words.locale)}  ${row.project}  (${row.lead})`,
        `  ${row.why}`,
        ...(row.start === '' ? [] : [`  ${words.start}: ${row.start}`]),
        ...(row.note === ''
          ? []
          : [`  ${words.note}: ${row.note.replace(/\s*[\r\n]+\s*/g, ' / ')}`]),
        ...(row.discussed ? [`  ${words.discussed}`] : []),
      ].join('\n'),
    );
  const section = (
    title: string,
    list: readonly { readonly project: string; readonly what: string }[],
  ): string =>
    list.length === 0
      ? ''
      : `\n\n${title}\n${list.map((one) => `  ${one.project}: ${one.what}`).join('\n')}`;
  const changes = words.changes.map((change) => ({
    project: change.project,
    what: plainPhrase(change.what),
  }));
  const recorded = words.recorded === '' ? '' : `\n${words.recorded}`;
  return `${words.title}\n${words.summary}${recorded}\n\n${lines.join('\n\n')}${section(words.deliveredTitle, words.delivered)}${section(words.changedTitle, changes)}\n`;
};

/** What Markdown reads as markup anywhere in a line: a link, emphasis, code, a tag, a heading mark, a table cell. */
const MARKUP = /[\\`*_[\]()<>#|~!]/g;

/**
 * Text a person wrote, as one line of text (CWE-79 where the file is rendered: no live link, no tag): its breaks become
 * spaces, so nothing in it starts a list or a heading of its own; its markup escaped, and a list mark or a number at its start.
 */
const mdLine = (text: string): string =>
  text
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(MARKUP, '\\$&')
    // A bare address is a live link where the reader renders GFM's autolinks: its colon or its dot escaped, it reads the same.
    .replace(/\b(https?):\/\//gi, '$1\\://')
    .replace(/\bwww\./gi, (www) => `${www.slice(0, 3)}\\.`)
    .replace(/^(\s*)([-+])/, '$1\\$2')
    .replace(/^(\s*\d+)\./, '$1\\.');

/** A phrase as Markdown: a person's parts escaped, the app's own words written as they read. */
const mdPhrase = (phrase: Phrase): string =>
  phrase.map((part) => (typeof part === 'string' ? part : mdLine(part.said))).join('');

/** A list of lines already made safe; an empty one says `none` (r5 PM 3: a lone dash read as a broken file). */
const mdList = (lines: readonly string[], none: string): string =>
  lines.length === 0 ? none : lines.map((line) => `- ${line}`).join('\n');

/** A Markdown file: the title, the filter, the summary line, every project included, then what changed and what is due. */
export const exportMarkdown = (rows: readonly ExportRow[], words: ExportWords): string => {
  const projects = rows.map((row) =>
    [
      `## ${mdLine(row.health)}: ${mdLine(row.project)}`,
      '',
      `- ${words.lead}: ${mdLine(row.lead)}${row.due === '' ? '' : `, ${words.due} ${row.due}`}${
        row.stage === '' ? '' : `, ${words.stage} ${mdLine(row.stage)}`
      }`,
      `- ${words.why}: ${mdLine(row.why)}`,
      ...(row.start === '' ? [] : [`- ${words.start}: ${mdLine(row.start)}`]),
      ...(row.note === '' ? [] : [`- ${words.note}: ${mdLine(row.note)}`]),
      ...(row.discussed ? [`- ${words.discussed}`] : []),
      '',
    ].join('\n'),
  );
  return [
    `# ${mdLine(words.title)}`,
    '',
    ...(words.filter === '' ? [] : [mdLine(words.filter), '']),
    words.summary,
    '',
    ...(words.recorded === '' ? [] : [words.recorded, '']),
    ...projects,
    `## ${words.deliveredTitle}`,
    '',
    mdList(
      words.delivered.map((one) => `${mdLine(one.project)}: ${one.what}`),
      words.none,
    ),
    '',
    `## ${words.changedTitle}`,
    '',
    // Only a person's words are escaped (a name, an item's title): the app's own ("became late") are written as they read.
    mdList(
      words.changes.map((change) => `${mdLine(change.project)}: ${mdPhrase(change.what)}`),
      words.none,
    ),
    '',
    `## ${words.dueTitle}`,
    '',
    mdList(
      words.dues.map((due) => `${due.day}: ${mdLine(due.project)}, ${mdLine(due.what)}`),
      words.none,
    ),
    '',
  ].join('\n');
};

/** A part of the sheet under the projects: its title on a line of its own, then a line for each of its rows. */
interface SheetSection {
  readonly title: string;
  readonly rows: readonly (readonly string[])[];
}

/**
 * One sheet: its separator and columns, its first line (title, day, filter), the note of a week recorded in part (empty for a
 * whole one), its column names, and the parts under the projects (what was delivered, what changed); a part with no row is
 * left out.
 */
export interface Sheet {
  readonly separator: Separator;
  readonly columns: readonly ExportColumn[];
  readonly meta: readonly string[];
  readonly recorded: string;
  readonly names: Readonly<Record<ExportColumn, string>>;
  readonly yes: string;
  /** What an unticked Discussed says: a blank read as not filled in (r5 PM 6). */
  readonly no: string;
  readonly sections: readonly SheetSection[];
}

const BYTE_ORDER_MARK = '﻿';
const SEPARATOR_CHARACTER: Readonly<Record<Separator, string>> = { ';': ';', ',': ',', tab: '\t' };
/** What a spreadsheet reads as the start of a formula, in a cell of text (CWE-1236). */
const FORMULA_START = /^[=+\-@\t\r]/;
/** What a cell holding it must be quoted for, whichever separator: a reader may open the file with another one. */
const NEEDS_QUOTES = /["\r\n;,\t]/;

/** A cell's value: words, an ISO day, a number, or empty. */
export const cellOf = (
  row: ExportRow,
  column: ExportColumn,
  { yes, no }: Pick<Sheet, 'yes' | 'no'>,
): string | number => {
  switch (column) {
    case 'project':
      return row.project;
    case 'health':
      return row.health;
    case 'why':
      return row.why;
    case 'lead':
      return row.lead;
    case 'stage':
      return row.stage;
    case 'stage_due':
      return row.stageDue;
    case 'days':
      return row.days ?? '';
    case 'done':
      return row.done;
    case 'total':
      return row.total;
    case 'pct':
      return row.total === 0 ? '' : Math.round((row.done / row.total) * 100);
    case 'open':
      return row.open;
    case 'overdue':
      return row.overdue;
    case 'start':
      return row.start;
    case 'due':
      return row.due;
    case 'note':
      return row.note;
    case 'discussed':
      return row.discussed ? yes : no;
  }
};

/**
 * A cell as text. Text a person wrote (a project's name, a note) that begins as a formula would is written after an
 * apostrophe, so the spreadsheet shows it as text and never runs it; a number stays a number, a negative one too.
 */
export const asText = (value: string | number): string =>
  typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : String(value);

/** A cell as the file writes it: quoted, its quotes doubled, only when it holds a quote, a break or a separator. */
const csvCell = (value: string | number): string => {
  const text = asText(value);
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const exportCsv = (rows: readonly ExportRow[], sheet: Sheet): string => {
  const separator = SEPARATOR_CHARACTER[sheet.separator];
  const line = (cells: readonly (string | number)[]): string => cells.map(csvCell).join(separator);
  return `${BYTE_ORDER_MARK}${[
    line(sheet.meta),
    ...(sheet.recorded === '' ? [] : [line([sheet.recorded])]),
    '',
    line(sheet.columns.map((column) => sheet.names[column])),
    ...rows.map((row) => line(sheet.columns.map((column) => cellOf(row, column, sheet)))),
    ...sheet.sections
      .filter((part) => part.rows.length > 0)
      .flatMap((part) => ['', line([part.title]), ...part.rows.map(line)]),
  ].join('\r\n')}\r\n`;
};
