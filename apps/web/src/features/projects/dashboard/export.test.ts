import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { OverviewRow } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import {
  DEFAULT_COLUMNS,
  EXPORT_COLUMNS,
  daysLeft,
  defaultSeparator,
  exportCsv,
  exportFileName,
  exportMarkdown,
  filterLabel,
  included,
  summaryLine,
  summaryText,
  toggleColumn,
  typeName,
  type ExportRow,
  type ExportWords,
  type Sheet,
} from './export';

const row = (given: Partial<ExportRow> = {}): ExportRow => ({
  group: 'late',
  health: 'Late',
  project: 'Yeni şube açılışı',
  why: 'Stage “Kira” was due Nov 21',
  lead: 'Ayşe Kaya',
  stage: 'Kira ve tadilat',
  stageDue: '2026-11-21',
  days: -10,
  done: 4,
  total: 9,
  open: 5,
  overdue: 2,
  start: 'IZM-14 Tadilat',
  due: '2026-12-19',
  note: '',
  discussed: false,
  ...given,
});

const WORDS: ExportWords = {
  locale: 'en',
  title: 'Weekly review, Nov 25 to Dec 1',
  filter: '',
  summary: '3 late, 2 at risk.',
  recorded: '',
  lead: 'Lead',
  due: 'due',
  stage: 'stage',
  why: 'Why',
  start: 'Start with',
  note: 'Note',
  discussed: 'Discussed',
  none: 'None',
  changedTitle: 'What changed, as recorded',
  changes: [],
  deliveredTitle: 'Delivered in the last 7 days',
  delivered: [],
  dueTitle: 'Due in the next 14 days',
  dues: [],
};

const NAMES = Object.fromEntries(
  EXPORT_COLUMNS.map((column) => [column, column]),
) as Sheet['names'];

const sheet = (given: Partial<Sheet> = {}): Sheet => ({
  separator: ',',
  columns: EXPORT_COLUMNS,
  meta: ['Purlay overview', '2026-12-01', 'No filter: every project'],
  names: NAMES,
  yes: 'yes',
  no: 'no',
  recorded: '',
  sections: [],
  ...given,
});

const lines = (csv: string): string[] => csv.replace(/^﻿/, '').split('\r\n');

describe('the spreadsheet', () => {
  test('starts with a byte-order mark, the title, the day and the filter, a blank line, then the header and rows', () => {
    const csv = exportCsv([row()], sheet({ separator: ';' }));
    expect(csv.startsWith('﻿')).toBe(true);
    const [meta, blank, header, first, end] = lines(csv);
    expect(meta).toBe('Purlay overview;2026-12-01;No filter: every project');
    expect(blank).toBe('');
    expect(header?.split(';')[0]).toBe('project');
    expect(first?.split(';')[0]).toBe('Yeni şube açılışı');
    // The file ends with a line break, as a spreadsheet writes one.
    expect(end).toBe('');
  });

  test('a week recorded in part says so under the first line; what was delivered and what changed follow the rows', () => {
    const csv = exportCsv(
      [row()],
      sheet({
        separator: ';',
        recorded:
          'Recorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete.',
        sections: [
          { title: 'Delivered in the last 7 days', rows: [['Eski site', 'On time, 2026-12-01']] },
          { title: 'What changed, as recorded', rows: [] },
          {
            title: 'What changed, as recorded',
            rows: [['=Depo', 'became late (2026-12-01). Its due date passed']],
          },
        ],
      }),
    );
    expect(lines(csv)).toEqual([
      'Purlay overview;2026-12-01;No filter: every project',
      // A cell holding the separator of another reader is quoted, as every cell is.
      '"Recorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete."',
      '',
      expect.stringMatching(/^project;/) as unknown as string,
      expect.stringMatching(/^Yeni şube açılışı;/) as unknown as string,
      '',
      'Delivered in the last 7 days',
      'Eski site;"On time, 2026-12-01"',
      '',
      '"What changed, as recorded"',
      "'=Depo;became late (2026-12-01). Its due date passed",
      '',
    ]);
  });

  test('a filter is named on the first line, in the language’s words', () => {
    const csv = exportCsv(
      [],
      sheet({
        separator: ';',
        meta: ['Purlay genel bakış', '2026-12-01', 'Filtre: Proje sorumlusu = Ayşe Kaya'],
      }),
    );
    expect(lines(csv)[0]).toBe('Purlay genel bakış;2026-12-01;Filtre: Proje sorumlusu = Ayşe Kaya');
  });

  test('the separator is a semicolon, a comma or a tab', () => {
    const cells = ['Purlay overview', '2026-12-01', 'x'];
    expect(lines(exportCsv([], sheet({ separator: ',', meta: cells })))[0]).toBe(
      'Purlay overview,2026-12-01,x',
    );
    expect(lines(exportCsv([], sheet({ separator: 'tab', meta: cells })))[0]).toBe(
      'Purlay overview\t2026-12-01\tx',
    );
  });

  test('a cell is quoted only when it needs it, its quotes doubled', () => {
    const csv = exportCsv(
      [
        row({
          project: 'Plain',
          why: 'one; two',
          lead: 'a, b',
          note: 'say "yes"',
          start: 'two\nlines',
        }),
      ],
      sheet({ columns: ['project', 'why', 'lead', 'note', 'start'] }),
    );
    expect(lines(csv)[3]).toBe('Plain,"one; two","a, b","say ""yes""","two\nlines"');
  });

  test('dates are ISO and numbers stay numbers, a negative day too', () => {
    const csv = exportCsv(
      [row({ days: -10, done: 4, total: 9, open: 5, overdue: 2 })],
      sheet({
        separator: ';',
        columns: ['stage_due', 'days', 'done', 'total', 'pct', 'open', 'overdue', 'due'],
      }),
    );
    expect(lines(csv)[3]).toBe('2026-11-21;-10;4;9;44;5;2;2026-12-19');
  });

  test('an unknown day, a project with no work and a stage with no date are empty cells', () => {
    const csv = exportCsv(
      [row({ days: null, done: 0, total: 0, stageDue: '' })],
      sheet({ columns: ['stage_due', 'days', 'pct'] }),
    );
    expect(lines(csv)[3]).toBe(',,');
  });

  test('a cell a spreadsheet would read as a formula is written as text, every text column', () => {
    const csv = exportCsv(
      [
        row({
          project: '=HYPERLINK("http://x","y")',
          lead: '@SUM(1)',
          stage: '+1',
          why: '-2+3',
          start: '\tTab',
          note: '\rCR',
        }),
      ],
      sheet({ columns: ['project', 'lead', 'stage', 'why', 'start', 'note'] }),
    );
    const cells = lines(csv).slice(3).join('\r\n');
    expect(cells).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(cells).toContain(`'@SUM(1)`);
    expect(cells).toContain(`'+1`);
    expect(cells).toContain(`'-2+3`);
    expect(cells).toContain(`"'\tTab"`);
    expect(cells).toContain(`"'\rCR"`);
    expect(cells).not.toMatch(/(^|,)[=+@-]/m);
  });

  test('a filter or a title that starts like a formula is text too', () => {
    const csv = exportCsv([], sheet({ meta: ['=cmd', '2026-12-01', '@x'] }));
    expect(lines(csv)[0]).toBe(`'=cmd,2026-12-01,'@x`);
  });

  test('only the columns chosen are written, in the column order; Discussed says yes, or no when unticked (r5 PM 6)', () => {
    const csv = exportCsv(
      [row({ note: 'Decide by Friday', discussed: true }), row({ project: 'Calm' })],
      sheet({ columns: ['discussed', 'project', 'note'] }),
    );
    expect(lines(csv)[2]).toBe('discussed,project,note');
    expect(lines(csv)[3]).toBe('yes,Yeni şube açılışı,Decide by Friday');
    expect(lines(csv)[4]).toBe('no,Calm,');
  });
});

describe('the columns', () => {
  test('all but the meeting note and Discussed are on at first', () => {
    expect(DEFAULT_COLUMNS).toHaveLength(14);
    expect(DEFAULT_COLUMNS).not.toContain('note');
    expect(DEFAULT_COLUMNS).not.toContain('discussed');
    expect(EXPORT_COLUMNS).toHaveLength(16);
  });

  test('a column switched on takes its place in the order', () => {
    expect(toggleColumn(['project', 'why'], 'health', true)).toEqual(['project', 'health', 'why']);
    expect(toggleColumn(['project', 'why'], 'why', false)).toEqual(['project']);
  });

  test('at least one column always stays checked: Project, when the last is switched off', () => {
    expect(toggleColumn(['why'], 'why', false)).toEqual(['project']);
    expect(toggleColumn(['project'], 'project', false)).toEqual(['project']);
  });
});

describe('what is included', () => {
  const rows = [
    row({ project: 'Done one', group: 'done' }),
    row({ project: 'Empty one', group: 'empty' }),
    row({ project: 'On track', group: 'on_track' }),
    row({ project: 'At risk', group: 'at_risk' }),
    row({ project: 'Late', group: 'late' }),
  ];

  test('every project in meeting order: late, at risk, on track, no work yet, done', () => {
    expect(included(rows, { done: true, empty: true }).map((each) => each.project)).toEqual([
      'Late',
      'At risk',
      'On track',
      'Empty one',
      'Done one',
    ]);
  });

  test('done projects and projects with no work yet can be left out', () => {
    expect(included(rows, { done: false, empty: true }).map((each) => each.project)).not.toContain(
      'Done one',
    );
    expect(included(rows, { done: true, empty: false }).map((each) => each.project)).not.toContain(
      'Empty one',
    );
  });

  test('the Table’s export keeps the Table’s order, sorted or flat (spec v1.7 §3)', () => {
    expect(
      included(rows, { done: true, empty: false }, 'as-listed').map((each) => each.project),
    ).toEqual(['Done one', 'On track', 'At risk', 'Late']);
  });
});

describe('the separator', () => {
  test('a semicolon in Turkish, where Excel reads the comma as the decimal mark; a comma otherwise', () => {
    expect(defaultSeparator('tr')).toBe(';');
    expect(defaultSeparator('en')).toBe(',');
  });
});

describe('the file name', () => {
  test('the name and today, and the filter’s word when one is on', () => {
    expect(exportFileName('purlay-overview', '2026-12-01', null)).toBe(
      'purlay-overview-2026-12-01',
    );
    expect(exportFileName('purlay-genel-bakis', '2026-12-01', '-filtreli')).toBe(
      'purlay-genel-bakis-2026-12-01-filtreli',
    );
  });
});

const enT = createTranslate('en', en);
const trT = createTranslate('tr', tr);

describe('the filter and the type', () => {
  const names = {
    lead: (): string => 'Ayşe Kaya',
    type: (key: string): string => typeName(enT, key),
    health: (): string => 'Late',
  };

  test('no filter is an empty label', () => {
    expect(filterLabel({ lead: null, type: null, health: null }, names, enT)).toBe('');
  });

  test('each filter on is named, joined by commas, in the language’s words', () => {
    expect(filterLabel({ lead: 'u1', type: 'staged-delivery', health: 'late' }, names, enT)).toBe(
      'Lead = Ayşe Kaya, Type = Staged delivery, Health = Late',
    );
    expect(filterLabel({ lead: 'u1', type: null, health: null }, names, trT)).toBe(
      'Proje sorumlusu = Ayşe Kaya',
    );
  });

  test('the Table’s With overdue items is named too, as it narrows the rows', () => {
    expect(filterLabel({ lead: null, type: null, health: 'late' }, names, enT, true)).toBe(
      'Health = Late, With overdue items',
    );
    expect(filterLabel({ lead: null, type: null, health: null }, names, trT, true)).toBe(
      'Gecikmiş işi olan',
    );
  });

  test('a shipped template is named in the reader’s language; any other name as it was written', () => {
    expect(typeName(trT, 'simple-list')).toBe(tr['projects.template.simple-list']);
    expect(typeName(enT, 'Kendi şablonum')).toBe('Kendi şablonum');
  });

  test('every template the server ships is named in words, never by its id, in English and Turkish', () => {
    const source = readFileSync(
      fileURLToPath(
        new URL('../../../../../api/src/features/projects/shipped-templates.ts', import.meta.url),
      ),
      'utf8',
    );
    const ids = [...source.matchAll(/^ {2}id: '([a-z-]+)',$/gm)].map((match) => match[1] ?? '');
    // A check that found nothing proves nothing: the four shipped today at least.
    expect(ids).toContain('blank');
    expect(ids.length).toBeGreaterThanOrEqual(4);
    for (const id of ids) {
      expect(typeName(enT, id)).toBe(en[`projects.template.${id}` as keyof typeof en] as string);
      expect(typeName(trT, id)).toBe(tr[`projects.template.${id}` as keyof typeof tr] as string);
      expect(typeName(enT, id)).not.toBe(id);
    }
  });
});

describe('the summary line', () => {
  const counts = {
    late: 3,
    risk: 2,
    onTrack: 11,
    empty: 2,
    doneThisMonth: 1,
    finished: 38,
    overdue: 16,
  };

  test('every health, then the items finished and overdue', () => {
    expect(summaryLine(counts, enT)).toBe(
      '3 late, 2 at risk, 11 on track, 2 with no work yet, 1 done this month. 38 items finished, 16 items overdue.',
    );
    expect(summaryLine(counts, trT)).toBe(
      '3 gecikmiş, 2 riskte, 11 yolunda, 2 henüz işi yok, bu ay 1 biten. 38 iş bitti, 16 iş gecikmiş.',
    );
  });

  test('one item is one item', () => {
    expect(summaryLine({ ...counts, finished: 1, overdue: 1 }, enT)).toContain(
      '1 item finished, 1 item overdue.',
    );
  });
});

describe('the days column', () => {
  const overview = (given: Partial<OverviewRow>): OverviewRow => ({
    projectId: 'p',
    name: 'P',
    leadId: null,
    health: 'on_track',
    reason: null,
    stage: null,
    stageDueOn: null,
    dueOn: null,
    date: null,
    daysOver: null,
    openItems: 0,
    overdueItems: 0,
    totalItems: 0,
    doneItems: 0,
    containerItems: 0,
    finishedAt: null,
    ...given,
  });
  const TODAY = '2026-12-01';

  test('late: minus the days late', () => {
    expect(
      daysLeft(
        overview({
          health: 'late',
          daysOver: 10,
          reason: { code: 'project_overdue', date: '2026-11-21' },
        }),
        TODAY,
      ),
    ).toBe(-10);
  });

  test('at risk by overdue items: minus the days since the earliest missed date', () => {
    expect(
      daysLeft(
        overview({
          health: 'at_risk',
          daysOver: -12,
          reason: { code: 'items_overdue', count: 2, date: '2026-11-26', title: null },
        }),
        TODAY,
      ),
    ).toBe(-5);
  });

  test('due soon: the days left', () => {
    expect(
      daysLeft(
        overview({
          health: 'at_risk',
          reason: { code: 'stage_due_soon', stage: 'S', days: 7, open: 3 },
        }),
        TODAY,
      ),
    ).toBe(7);
  });

  test('on track with a date: the days left; with none, or done: unknown', () => {
    expect(daysLeft(overview({ daysOver: -20 }), TODAY)).toBe(20);
    expect(daysLeft(overview({}), TODAY)).toBeNull();
    expect(daysLeft(overview({ health: 'done', reason: { code: 'all_done' } }), TODAY)).toBeNull();
  });
});

describe('the summary', () => {
  test('starts with the title and the summary line, then lists only what needs the meeting', () => {
    const rows = [
      row({ note: 'Decide by Friday', discussed: true }),
      row({ project: 'Calm', group: 'on_track', health: 'On track' }),
    ];
    const summary = summaryText(rows, WORDS);
    expect(summary.split('\n').slice(0, 3)).toEqual([WORDS.title, WORDS.summary, '']);
    expect(summary).toContain('LATE  Yeni şube açılışı  (Ayşe Kaya)');
    expect(summary).toContain('Note: Decide by Friday');
    expect(summary).toContain('Discussed');
    expect(summary).not.toContain('Calm');
  });

  test('a health is upper-cased in the reader’s language', () => {
    const summary = summaryText([row({ group: 'at_risk', health: 'Riskte' })], {
      ...WORDS,
      locale: 'tr',
    });
    expect(summary).toContain('RİSKTE');
  });
});

describe('the Markdown file', () => {
  test('the title, the filter, the summary line, every included project, then Changed and Due', () => {
    const md = exportMarkdown(
      [row(), row({ project: 'Calm', group: 'on_track', health: 'On track', start: '' })],
      {
        ...WORDS,
        filter: 'Filter: Lead = Ayşe Kaya',
        changes: [{ project: 'Calm', what: ['finished (Nov 30)'] }],
        dues: [{ day: '2026-12-04', project: 'Calm', what: 'project due' }],
      },
    );
    expect(md.split('\n').slice(0, 5)).toEqual([
      `# ${WORDS.title}`,
      '',
      'Filter: Lead = Ayşe Kaya',
      '',
      WORDS.summary,
    ]);
    expect(md).toContain('## Late: Yeni şube açılışı');
    expect(md).toContain('- Lead: Ayşe Kaya, due 2026-12-19, stage Kira ve tadilat');
    expect(md).toContain('- Start with: IZM-14 Tadilat');
    expect(md).toContain('## On track: Calm');
    // The app's own words are written as they read: no escape shows in the file.
    expect(md).toContain('## What changed, as recorded\n\n- Calm: finished (Nov 30)');
    expect(md).toContain('## Due in the next 14 days\n\n- 2026-12-04: Calm, project due');
  });

  test('no filter, no filter line; an empty section says None, never a lone dash (r5 PM 3)', () => {
    const md = exportMarkdown([row()], WORDS);
    expect(md.split('\n').slice(0, 3)).toEqual([`# ${WORDS.title}`, '', WORDS.summary]);
    expect(md).toContain('## Delivered in the last 7 days\n\nNone\n');
    expect(md).toContain('## What changed, as recorded\n\nNone\n');
    expect(md).toContain('## Due in the next 14 days\n\nNone\n');
    expect(md).not.toMatch(/^-$/m);
  });

  test('a bare address a person wrote is text, not a live link (r5 S4)', () => {
    const md = exportMarkdown(
      [row({ project: 'See https://evil.example and www.evil.example', note: 'HTTP://x.example' })],
      WORDS,
    );
    expect(md).toContain('See https\\://evil.example and www\\.evil.example');
    expect(md).toContain('HTTP\\://x.example');
    expect(md).not.toMatch(/(^|[^\\])https?:\/\//im);
    expect(md).not.toMatch(/(^|[^\\])www\.[a-z]/im);
  });

  test('text a person wrote is text, on one line: no live link, no heading, no tag, no list of its own', () => {
    const md = exportMarkdown(
      [
        row({
          project: '# Ofis [taşıma](http://evil.example)',
          lead: '*Ayşe*',
          note: 'first line\n- not a bullet\n<img src=x onerror=alert(1)>',
        }),
      ],
      {
        ...WORDS,
        filter: 'Filter: Lead = [x](http://evil.example)',
        changes: [{ project: '[x](http://evil.example)', what: ['became late (Dec 1)'] }],
        dues: [{ day: '2026-12-04', project: 'Calm', what: 'stage [y](http://evil.example)' }],
      },
    );
    expect(md).not.toContain('](http');
    expect(md).toContain('## Late: \\# Ofis \\[taşıma\\]\\(http\\://evil.example\\)');
    expect(md).toContain('Lead: \\*Ayşe\\*');
    expect(md).not.toMatch(/(^|[^\\])<img/);
    // The note's lines are one line inside its bullet: none starts a list or a tag of its own.
    expect(md).toContain('- Note: first line - not a bullet \\<img');
    expect(md).not.toMatch(/^- not a bullet/m);
    expect(md).not.toMatch(/^<img/m);
  });
});

describe('the recorded week in the files (D-375)', () => {
  const recorded: ExportWords = {
    ...WORDS,
    changes: [
      { project: 'Bayi *broşürü*', what: ['finished late (2026-11-30)'] },
      {
        project: 'Müşteri kurulumu',
        what: ['due date moved 2026-12-14 → 2026-11-30 (', { said: 'Can Öztürk' }, '), 2026-11-27'],
      },
    ],
    delivered: [{ project: 'Bayi *broşürü*', what: '4 days late, 2026-11-30' }],
  };

  test('a person’s name or an item’s title inside a change is escaped in Markdown, never a live image or link; plain text keeps it', () => {
    const words: ExportWords = {
      ...WORDS,
      changes: [
        {
          project: 'Kurulum',
          what: [
            'back on track (2026-12-01). Due date of ',
            { said: 'KUR-3 [a](javascript:1)' },
            ' moved, by ',
            { said: '![x](https://e.x)' },
          ],
        },
      ],
    };
    const md = exportMarkdown([], words);
    expect(md).not.toContain('](https://e.x)');
    expect(md).not.toContain('](javascript');
    expect(md).toContain(
      '- Kurulum: back on track (2026-12-01). Due date of KUR-3 \\[a\\]\\(javascript:1\\) moved, by \\!\\[x\\]\\(https\\://e.x\\)',
    );
    expect(summaryText([], words)).toContain(
      '  Kurulum: back on track (2026-12-01). Due date of KUR-3 [a](javascript:1) moved, by ![x](https://e.x)',
    );
  });

  test('a week recorded in part says so under the summary, in the Markdown file and the summary to paste', () => {
    const partial: ExportWords = {
      ...WORDS,
      recorded:
        'Recorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete.',
    };
    expect(exportMarkdown([], partial)).toContain(
      '3 late, 2 at risk.\n\nRecorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete.\n',
    );
    expect(summaryText([], partial).split('\n').slice(0, 3)).toEqual([
      WORDS.title,
      '3 late, 2 at risk.',
      'Recorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete.',
    ]);
    expect(exportMarkdown([], WORDS)).not.toContain('Recorded since');
  });

  test('Markdown says what was delivered, then what changed as recorded, before what is due; a name is escaped', () => {
    const text = exportMarkdown([], recorded);
    const delivered = text.indexOf('## Delivered in the last 7 days');
    const changed = text.indexOf('## What changed, as recorded');
    expect(delivered).toBeGreaterThan(-1);
    expect(changed).toBeGreaterThan(delivered);
    expect(text.indexOf('## Due in the next 14 days')).toBeGreaterThan(changed);
    expect(text).toContain('- Bayi \\*broşürü\\*: 4 days late, 2026-11-30');
    expect(text).toContain(
      '- Müşteri kurulumu: due date moved 2026-12-14 → 2026-11-30 (Can Öztürk), 2026-11-27',
    );
  });

  test('Copy summary ends with the same two sections; a week with none of either says neither', () => {
    const text = summaryText([], recorded);
    expect(text).toContain(
      'Delivered in the last 7 days\n  Bayi *broşürü*: 4 days late, 2026-11-30',
    );
    expect(text).toContain(
      'What changed, as recorded\n  Bayi *broşürü*: finished late (2026-11-30)',
    );
    expect(summaryText([], WORDS)).not.toContain('Delivered');
  });
});
