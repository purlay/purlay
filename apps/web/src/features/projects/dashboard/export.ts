/**
 * What the weekly meeting takes away (spec v1.5 §3 "Export"): the projects that are not done, in meeting order, as a short
 * summary to paste, a Markdown file and a spreadsheet. Made in the browser from what is on screen, in the reader's language;
 * the spreadsheet starts with a byte-order mark and quotes every cell, so Excel opens Turkish letters as they are.
 */

export interface ExportRow {
  readonly health: string;
  readonly project: string;
  readonly lead: string;
  readonly due: string;
  readonly stage: string;
  readonly open: number;
  readonly overdue: number;
  readonly why: string;
  readonly start: string;
  readonly note: string;
  readonly discussed: boolean;
  /** Late and at risk need the meeting; on track is listed in the spreadsheet only. */
  readonly needsMeeting: boolean;
}

export interface ExportWords {
  readonly title: string;
  readonly lead: string;
  readonly summary: string;
  readonly leadLine: (row: ExportRow) => string;
  readonly why: string;
  readonly start: string;
  readonly note: string;
  readonly discussed: string;
  readonly changedTitle: string;
  readonly changes: readonly string[];
  readonly dueTitle: string;
  readonly dues: readonly string[];
  readonly columns: readonly string[];
  readonly yes: string;
}

export const summaryText = (rows: readonly ExportRow[], words: ExportWords): string => {
  const lines = rows
    .filter((row) => row.needsMeeting)
    .map((row) =>
      [
        `${row.health.toLocaleUpperCase()}  ${row.project}  (${row.lead})`,
        `  ${row.why}`,
        ...(row.start === '' ? [] : [`  ${words.start}: ${row.start}`]),
        ...(row.note === '' ? [] : [`  ${words.note}: ${row.note}`]),
        ...(row.discussed ? [`  ${words.discussed}`] : []),
      ].join('\n'),
    );
  return `${words.title}\n\n${lines.join('\n\n')}\n`;
};

/** What Markdown reads as markup anywhere in a line: a link, emphasis, code, a tag, a heading mark, a table cell. */
const MARKUP = /[\\`*_[\]()<>#|~!]/g;

/** One line of text a person wrote, as text: its markup escaped, and a list mark or a number at its start too. */
const textLine = (line: string): string =>
  line
    .replace(MARKUP, '\\$&')
    .replace(/^(\s*)([-+])/, '$1\\$2')
    .replace(/^(\s*\d+)\./, '$1\\.');

/** Text for a bullet: each of its lines escaped, a line break kept inside the bullet (a hard break, indented under it). */
const mdText = (text: string): string =>
  text
    .split(/\r\n|\r|\n/)
    .map(textLine)
    .join('  \n  ');

/** Text for a heading, which is one line: its breaks become spaces. */
const mdLine = (text: string): string => textLine(text.replace(/[\r\n]+/g, ' '));

/** A row with every text a person wrote made safe for Markdown (CWE-79 where the file is rendered: no live link, no tag). */
const mdRow = (row: ExportRow): ExportRow => ({
  ...row,
  health: mdLine(row.health),
  project: mdLine(row.project),
  lead: mdText(row.lead),
  due: mdText(row.due),
  stage: mdText(row.stage),
  why: mdText(row.why),
  start: mdText(row.start),
  note: mdText(row.note),
});

export const exportMarkdown = (rows: readonly ExportRow[], words: ExportWords): string => {
  const need = rows
    .filter((row) => row.needsMeeting)
    .map(mdRow)
    .map((row) =>
      [
        `## ${row.health}: ${row.project}`,
        '',
        `- ${words.leadLine(row)}`,
        `- ${words.why}: ${row.why}`,
        ...(row.start === '' ? [] : [`- ${words.start}: ${row.start}`]),
        ...(row.note === '' ? [] : [`- ${words.note}: ${row.note}`]),
        ...(row.discussed ? [`- ${words.discussed}`] : []),
        '',
      ].join('\n'),
    )
    .join('\n');
  const list = (items: readonly string[]): string =>
    items.map((item) => `- ${mdText(item)}`).join('\n');
  return [
    `# ${words.title}`,
    '',
    words.summary,
    '',
    need,
    `## ${words.changedTitle}`,
    '',
    list(words.changes),
    '',
    `## ${words.dueTitle}`,
    '',
    list(words.dues),
    '',
  ].join('\n');
};

const BYTE_ORDER_MARK = '﻿';
/** What a spreadsheet reads as the start of a formula, in a cell of text (CWE-1236). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A cell, quoted with its quotes doubled. Text a person wrote (a project's name, a note) that begins as a formula would is
 * written after an apostrophe, so the spreadsheet shows it as text and never runs it; a number stays a number.
 */
const quoted = (value: string | number): string => {
  const text = typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : String(value);
  return `"${text.replaceAll('"', '""')}"`;
};

export const exportCsv = (rows: readonly ExportRow[], words: ExportWords): string =>
  BYTE_ORDER_MARK +
  [
    words.columns.map(quoted).join(','),
    ...rows.map((row) =>
      [
        row.health,
        row.project,
        row.lead,
        row.due,
        row.stage,
        row.open,
        row.overdue,
        row.why,
        row.start,
        row.note,
        row.discussed ? words.yes : '',
      ]
        .map(quoted)
        .join(','),
    ),
  ].join('\r\n');
