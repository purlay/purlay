/**
 * The application's design gate, piece by piece (D-401): what is hard (provenance), and what the measured report says
 * (taste). The real application is judged in `packages/tokens/src/application.test.ts`; this plants one of each.
 */
import { describe, expect, test } from 'bun:test';
import { parseExceptions } from './exceptions';
import {
  edgeGrammar,
  hardFindings,
  judgeApplication,
  proportion,
  roleMisuse,
  type ApplicationAudit,
  type AuditedUse,
} from './provenance';

const use = (
  candidate: string,
  declarations: readonly (readonly [string, string])[],
  file = 'features/projects/views/timeline-tray.tsx',
  symbol = 'TrayRow',
): AuditedUse => ({ file, line: 7, candidate, symbol, declarations });

describe('the hard findings, one gate each', () => {
  test('a typo, a raw class, a list assembled at runtime, a raw use, a place not read and a visual constant', () => {
    const found = hardFindings({
      vocabulary: [
        {
          use: { file: 'a.tsx', line: 1, candidate: 'w-32', symbol: 'A' },
          verdict: 'unknown',
          message: '',
        },
        {
          use: { file: 'a.tsx', line: 2, candidate: '-ml-px', symbol: 'A' },
          verdict: 'raw',
          message: '',
        },
        {
          use: { file: 'a.tsx', line: 3, candidate: '`bg-${tone}`', symbol: 'A', dynamic: true },
          verdict: 'dynamic',
          message: '',
        },
      ],
      scale: [
        {
          file: 'a.css',
          line: 4,
          rule: 'local-raw',
          key: 'local-raw --x 3px',
          site: 'local-raw --x: 3px',
        },
        {
          file: 'a.css',
          line: 5,
          rule: 'unresolved',
          key: 'unresolved width var(--y)',
          site: 'unresolved width: var(--y)',
        },
        {
          file: 'a.css',
          line: 6,
          rule: 'negative',
          key: 'negative -8px',
          site: 'negative margin: -8px',
        },
      ],
      notUnderstood: [
        { file: 'b.tsx', line: 8, symbol: 'B', kind: 'style', key: 'style box in B' },
      ],
      constants: [
        { file: 'c.ts', line: 1, name: 'TINT_MS', key: 'TINT_MS = 1_200', sink: 'duration' },
      ],
    });
    expect(found.map((one) => `${one.gate} | ${one.site} | ${one.where}`)).toEqual([
      'unknown-class | unknown-class w-32 in A | a.tsx:1',
      'raw-value | raw-value -ml-px in A | a.tsx:2',
      'not-understood | class `bg-${tone}` in A | a.tsx:3',
      'local-raw | local-raw --x: 3px | a.css:4',
      'not-understood | unresolved width: var(--y) | a.css:5',
      'not-understood | style box in B | b.tsx:8',
      'constant | TINT_MS = 1_200 | c.ts:1',
    ]);
  });
});

describe('the report: role misuse', () => {
  test('a component’s size used outside that component, as the tray row borrows the picker’s row', () => {
    const tray = use('min-h-picker-row', [['min-height', 'var(--size-picker-row)']]);
    const picker = use(
      'min-h-picker-row',
      [['min-height', 'var(--size-picker-row)']],
      'features/projects/parts/work-picker.tsx',
      'PickerRow',
    );
    expect(roleMisuse([tray, picker]).map((one) => one.site)).toEqual([
      'role-misuse size-picker-row min-h-picker-row in TrayRow',
    ]);
  });

  test('a primitive or a shared role is used anywhere', () => {
    expect(
      roleMisuse([
        use('p-2', [['padding', 'var(--space-2)']]),
        use('rounded-card', [['border-radius', 'var(--radius-card)']]),
        use('h-touch', [['height', 'var(--size-touch)']]),
        use('size-icon-sm', [['width', 'var(--size-icon-sm)']]),
      ]),
    ).toEqual([]);
  });
});

describe('the report: the edge grammar (D-188)', () => {
  test('an edge that changes colour on hover unnamed, and an edge in ink, are reported', () => {
    expect(
      edgeGrammar([
        use('hover:border-accent-hover', []),
        use('hover:border-ink-muted', []),
        use('border-b-ink', []),
        use('border-ink-muted', []),
      ]).map((one) => one.site),
    ).toEqual([
      'edge-grammar hover:border-ink-muted in TrayRow',
      'edge-grammar border-b-ink in TrayRow',
    ]);
  });
});

describe('the report: proportion', () => {
  test('a screen with more than seven type sizes, or five radii, is reported with its count', () => {
    const sizes = [10, 11, 12, 13, 14, 16, 18, 20].map((px) =>
      use(
        `text-x${String(px)}`,
        [['font-size', `${String(px)}px`]],
        'features/projects/views/board.tsx',
      ),
    );
    const radii = [4, 8, 12].map((px) =>
      use(`rounded-x${String(px)}`, [['border-radius', `${String(px)}px`]], 'features/chat/a.tsx'),
    );
    expect(proportion([...sizes, ...radii]).map((one) => one.site)).toEqual([
      'proportion features/projects type sizes 8: 10 11 12 13 14 16 18 20',
    ]);
  });
});

describe('the verdict', () => {
  const audit: ApplicationAudit = {
    hard: [
      { gate: 'not-understood', site: 'style box in B', where: 'b.tsx:8' },
      { gate: 'constant', site: 'TINT_MS = 1_200', where: 'c.ts:1' },
    ],
    report: [],
    scanned: { classPositions: 10, classes: 30, styles: 2, constants: 5, stylesheets: 1 },
    notUnderstood: 1,
  };
  const exceptions = parseExceptions(
    JSON.stringify({
      exceptions: [
        {
          id: 'box',
          gate: 'not-understood',
          sites: ['style box in B'],
          value: 'v',
          reason: 'r',
          decision: 'D-401',
        },
        {
          id: 'soft',
          gate: 'contrast',
          sites: ['contrast a on b (light)'],
          value: 'v',
          reason: 'r',
          decision: 'D-401',
        },
      ],
    }),
  );
  const record = (): string => '`box` `soft`';

  test('says what it scanned and what it could not read, and refuses each hard finding no exception names', () => {
    const verdict = judgeApplication(audit, exceptions, record);
    expect(verdict.summary).toBe(
      'scanned 18 (10 class positions, 2 styles, 5 numeric constants, 1 stylesheet), not understood 1 (named exceptions: 1)',
    );
    expect(verdict.problems).toEqual([
      'c.ts:1  constant  TINT_MS = 1_200: a raw value that bypasses the tokens, or a place the scanner cannot read. Use a token, or name it in packages/tokens/exceptions.json with its reason and decision (D-401)',
    ]);
  });

  test('leaves the contrast exceptions to tokens:check, which sees the pairs', () => {
    const verdict = judgeApplication({ ...audit, hard: [audit.hard[0]!] }, exceptions, record);
    expect(verdict.problems).toEqual([]);
  });
});
