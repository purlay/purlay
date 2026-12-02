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

export const exportMarkdown = (rows: readonly ExportRow[], words: ExportWords): string => {
  const need = rows
    .filter((row) => row.needsMeeting)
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
  const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join('\n');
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
