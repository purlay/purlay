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
