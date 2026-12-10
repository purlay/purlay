/**
 * The per-use audit, seen to find each way past the scale the token-system proposal measured (D-387), and seen to
 * pass what is on it. The real application is judged in `apps/web/src/scale.test.ts`; this plants one of each.
 */
import { describe, expect, test } from 'bun:test';
import {
  allowListProblems,
  auditScale,
  generatedStylesheets,
  growth,
  parseAllowList,
  readModel,
  tally,
  type ClassDeclarations,
  type Finding,
} from './scale-audit';

const model = readModel();
const generated = generatedStylesheets();

const inSheet = (css: string): readonly string[] =>
  auditScale({
    model,
    generated,
    stylesheets: [{ file: 'probe.css', text: css }],
    classes: [],
  }).map((finding) => finding.key);

const inClass = (...declarations: (readonly [string, string])[]): readonly string[] => {
  const classes: ClassDeclarations[] = [{ file: 'probe.tsx', line: 1, declarations }];
  return auditScale({ model, generated, stylesheets: [], classes }).map((finding) => finding.key);
};

describe('the seven ways past the scale are each found', () => {
  test('a stylesheet’s own custom property holding a raw length or colour', () => {
    expect(inSheet('.a { --dash-fs-why: 13.5px; }')).toContain('local-raw --dash-fs-why 13.5px');
    expect(inSheet('.a { --heat-0: #222226; }')).toContain('local-raw --heat-0 #222226');
    // …and what it holds is judged where it is used.
    expect(inSheet('.a { --dash-fs: 13.5px; font-size: var(--dash-fs); }')).toContain(
      'off-scale font-size 13.5px',
    );
  });

  test('scale-110: Tailwind’s scale variables, judged after they resolve, once for the class', () => {
    expect(inClass(['--tw-scale-x', '110%'], ['--tw-scale-y', '110%'])).toEqual([
      'off-scale transform 110%',
    ]);
    expect(inClass(['--tw-scale-x', '0%'], ['--tw-scale-y', '100%'])).toEqual([]);
  });

  test('-z-10, which Tailwind writes as a calc() the bare-number check did not read', () => {
    expect(inClass(['z-index', 'calc(10 * -1)'])).toEqual(['off-scale z-index -10']);
    expect(inClass(['z-index', 'var(--z-index-raised)'])).toEqual([]);
  });

  test('a unitless stroke-width in a stylesheet', () => {
    expect(inSheet('.a { stroke-width: 12; }')).toEqual(['off-scale border-width 12']);
    expect(inSheet('.a { stroke-width: var(--stroke-icon); }')).toEqual([]);
  });

  test('a calc() that makes an off-scale value out of a token', () => {
    expect(inSheet('.a { padding: calc(var(--space-1) * 3); }')).toContain('calc-factor * 3');
    expect(
      inSheet('.a { margin: calc(var(--space-2) * -1); width: calc(var(--space-8) / 2); }'),
    ).not.toContain('calc-factor * -1');
  });

  test('a token of another family: a spacing step as a line height, radius or border width', () => {
    expect(inSheet('.a { line-height: var(--space-4-5); }')).toEqual([
      'cross-family line-height spacing space-4-5',
    ]);
    expect(inSheet('.a { border-radius: var(--space-2); }')).toEqual([
      'cross-family radius spacing space-2',
    ]);
    expect(inSheet('.a { border-top: var(--space-hair) solid var(--border-subtle); }')).toEqual([
      'cross-family border-width spacing space-hair',
    ]);
  });

  test('an off-scale token, a negative margin and a 1–3px nudge, use by use', () => {
    expect(inClass(['padding-inline', 'var(--spacing-2-5)'])).toEqual(['off-scale spacing 10px']);
    expect(inClass(['margin-top', 'calc(var(--spacing-0-5) * -1)'])).toEqual([
      'negative -2px',
      'nudge -2px',
    ]);
  });
});

describe('what is on the scale passes', () => {
  test.each([
    ['padding', 'var(--spacing-2)'],
    ['gap', 'var(--spacing-0-5)'],
    ['width', 'var(--size-sidebar)'],
    ['border-radius', 'var(--radius-md)'],
    ['font-size', 'var(--text-label-size)'],
    ['line-height', 'var(--text-body-leading)'],
    ['transition-duration', 'var(--duration-overlay)'],
    ['transition-duration', 'var(--duration-reveal-draw)'],
    ['outline-offset', 'var(--outline-offset-focus)'],
    ['width', '100%'],
  ] as const)('%s: %s', (property, value) => {
    expect(inClass([property, value])).toEqual([]);
  });
});

describe('the allow-list', () => {
  const found: readonly Finding[] = [
    { file: 'a.tsx', line: 3, rule: 'off-scale', key: 'off-scale spacing 10px' },
    { file: 'a.tsx', line: 9, rule: 'off-scale', key: 'off-scale spacing 10px' },
  ];

  test('counts per file and finding, both in order, so the list diffs line by line', () => {
    const many: readonly Finding[] = [
      { file: 'b.tsx', line: 1, rule: 'nudge', key: 'nudge 1px' },
      { file: 'a.tsx', line: 2, rule: 'nudge', key: 'nudge 2px' },
      { file: 'a.tsx', line: 3, rule: 'nudge', key: 'nudge 1px' },
      { file: 'a.tsx', line: 4, rule: 'nudge', key: 'nudge 1px' },
    ];
    const counted = tally(many);
    expect(Object.keys(counted)).toEqual(['a.tsx', 'b.tsx']);
    expect(counted['a.tsx']).toEqual({ 'nudge 1px': 2, 'nudge 2px': 1 });
    expect(Object.keys(counted['a.tsx'] ?? {})).toEqual(['nudge 1px', 'nudge 2px']);
  });

  test('passes exactly what was found', () => {
    expect(allowListProblems(found, tally(found))).toEqual([]);
  });

  test('refuses one more than it holds, naming the lines', () => {
    expect(allowListProblems(found, { 'a.tsx': { 'off-scale spacing 10px': 1 } })).toEqual([
      'a.tsx:3,9  off-scale spacing 10px  is 2, the allow-list holds 1: use a token on the scale (D-387)',
    ]);
  });

  test('refuses a count above what is found, so the list shrinks with the code', () => {
    expect(allowListProblems(found, { 'a.tsx': { 'off-scale spacing 10px': 3 } })).toEqual([
      'a.tsx  off-scale spacing 10px  is 2 now: lower the allow-list from 3 to 2',
    ]);
  });

  test('may never grow against its base: a new key, or a higher count', () => {
    const base = { 'a.tsx': { 'off-scale spacing 10px': 2 } };
    expect(growth(base, base)).toEqual([]);
    expect(growth(base, { 'a.tsx': { 'off-scale spacing 10px': 1 } })).toEqual([]);
    expect(
      growth(base, { 'a.tsx': { 'off-scale spacing 10px': 3 }, 'b.tsx': { 'nudge 1px': 1 } }),
    ).toEqual(['a.tsx  off-scale spacing 10px: 2 → 3', 'b.tsx  nudge 1px: 0 → 1']);
  });
});

describe('values the audit reads', () => {
  test.each([
    // A calc() of one unit is evaluated, parentheses and all; one that mixes units, or is broken, is left.
    ['.a { width: calc((40px - 26px) / 2); }', ['off-scale dimension 7px']],
    ['.a { width: calc(100% - 2px); }', []],
    ['.a { width: calc(4px +); }', []],
    // Shorthands: their durations and widths are judged, their colours and keywords are not.
    ['.a { transition: opacity var(--duration-hover) var(--easing-standard); }', []],
    [
      '.a { animation: glow calc(var(--duration-arrive) * 4) var(--easing-standard); }',
      ['calc-factor * 4', 'off-scale duration 800ms'],
    ],
    ['.a { transition: opacity 0.12s ease-in; }', ['off-scale duration 0.12s']],
    ['.a { animation-timing-function: ease-in; }', ['off-scale easing ease-in']],
    ['.a { border: 3px solid var(--border-subtle); }', ['off-scale border-width 3px']],
    ['.a { border-top: var(--stroke-hairline) solid var(--border-subtle); }', []],
    ['.a { z-index: auto; transition-duration: 1.5turn; }', []],
    ['.a { rotate: 45deg; scale: 1; }', ['off-scale transform 45deg']],
    [
      '.a { letter-spacing: 0.3px; line-height: 1.5em; }',
      ['off-scale letter-spacing 0.3px', 'off-scale line-height 1.5em'],
    ],
    ['.a { font-size: var(--missing); padding: 1rem; display: flex; }', []],
    ['.a { width: calc(2px * (3px); height: calc(4px * ); }', []],
  ] as const)('%s', (css, expected) => {
    expect(inSheet(css)).toEqual([...expected]);
  });
});

describe('the allow-list file', () => {
  test('reads the uses and the constants', () => {
    expect(
      parseAllowList('{"constants": ["a.ts GAP"], "uses": {"a.tsx": {"nudge 1px": 2}}}'),
    ).toEqual({ constants: ['a.ts GAP'], uses: { 'a.tsx': { 'nudge 1px': 2 } } });
  });

  test.each([
    ['null', 'not an object'],
    ['{"constants": [], "uses": {"a.tsx": {"nudge 1px": 0}}}', '"uses" must map'],
    ['{"constants": [], "uses": []}', '"uses" must map'],
    ['{"constants": ["a lower-case name"], "uses": {}}', '"constants" must list'],
    ['{"uses": {}}', '"constants" must list'],
  ])('refuses %s', (text, fragment) => {
    expect(() => parseAllowList(text)).toThrow(fragment);
  });
});
