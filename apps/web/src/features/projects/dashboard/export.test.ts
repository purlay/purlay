import { describe, expect, test } from 'bun:test';
import { exportCsv, exportMarkdown, summaryText, type ExportRow, type ExportWords } from './export';

const row = (given: Partial<ExportRow> = {}): ExportRow => ({
  health: 'Late',
  project: 'Yeni şube açılışı',
  lead: 'Ayşe Kaya',
  due: 'Dec 19',
  stage: 'Kira ve tadilat',
  open: 5,
  overdue: 2,
  why: 'Stage “Kira” was due Nov 21',
  start: 'IZM-14 Tadilat',
  note: '',
  discussed: false,
  needsMeeting: true,
  ...given,
});

const WORDS: ExportWords = {
  title: 'Weekly review',
  lead: 'Lead',
  summary: 'Compared with Tue, Nov 24.',
  leadLine: (each) => `Lead: ${each.lead}`,
  why: 'Why',
  start: 'Start with',
  note: 'Note',
  discussed: 'Discussed',
  changedTitle: 'Changed',
  changes: [],
  dueTitle: 'Due',
  dues: [],
  columns: [
    'health',
    'project',
    'lead',
    'due',
    'stage',
    'open',
    'overdue',
    'why',
    'start',
    'note',
    'discussed',
  ],
  yes: 'yes',
};

const lines = (csv: string): string[] => csv.replace(/^﻿/, '').split('\r\n');

describe('the spreadsheet', () => {
  test('starts with a byte-order mark, quotes every cell and doubles a quote inside one', () => {
    const csv = exportCsv([row({ note: 'say "yes"' })], WORDS);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines(csv)[1]).toContain('"say ""yes"""');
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
      WORDS,
    );
    const cells = lines(csv)[1] ?? '';
    expect(cells).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(cells).toContain(`"'@SUM(1)"`);
    expect(cells).toContain(`"'+1"`);
    expect(cells).toContain(`"'-2+3"`);
    expect(cells).toContain(`"'\tTab"`);
    expect(cells).toContain(`"'\rCR"`);
  });

  test('ordinary words and numbers are left as they are, a negative number too', () => {
    const csv = exportCsv([row({ open: -1, overdue: 0 })], WORDS);
    const cells = lines(csv)[1] ?? '';
    expect(cells).toContain('"Yeni şube açılışı"');
    expect(cells).toContain('"-1"');
    expect(cells).toContain('"0"');
  });
});

describe('the summary and the Markdown', () => {
  test('list only what needs the meeting, with its note and Discussed', () => {
    const rows = [
      row({ note: 'Decide by Friday', discussed: true }),
      row({ project: 'Calm', needsMeeting: false }),
    ];
    const summary = summaryText(rows, WORDS);
    expect(summary).toContain('LATE  Yeni şube açılışı  (Ayşe Kaya)');
    expect(summary).toContain('Note: Decide by Friday');
    expect(summary).not.toContain('Calm');
    expect(exportMarkdown(rows, WORDS)).toContain('## Late: Yeni şube açılışı');
  });
});

describe('the Markdown file', () => {
  test('text a person wrote is text: no live link, no heading, no list broken by a line break', () => {
    const md = exportMarkdown(
      [
        row({
          project: '# Ofis [taşıma](http://evil.example)',
          lead: '*Ayşe*',
          note: 'first line\n- not a bullet\n<img src=x onerror=alert(1)>',
        }),
      ],
      { ...WORDS, changes: ['[x](http://evil.example): became late'] },
    );
    expect(md).not.toContain('](http');
    expect(md).toContain('## Late: \\# Ofis \\[taşıma\\]\\(http://evil.example\\)');
    expect(md).toContain('Lead: \\*Ayşe\\*');
    expect(md).not.toMatch(/(^|[^\\])<img/);
    // The note's lines stay inside its bullet: each is indented under it, and none starts a list of its own.
    expect(md).toContain('- Note: first line  \n  \\- not a bullet  \n  \\<img');
    expect(md).not.toMatch(/^- not a bullet/m);
  });
});
