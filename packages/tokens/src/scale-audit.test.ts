/**
 * The per-use audit, seen to find each way past the scale the token-system proposal measured (D-387), and seen to
 * pass what is on it. The real application is judged in `packages/tokens/src/application.test.ts`; this plants one of each.
 */
import { describe, expect, test } from 'bun:test';
import {
  auditScale,
  generatedStylesheets,
  HARD_RULES,
  readModel,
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

const use = (
  declarations: readonly (readonly [string, string])[],
  file = 'probe.tsx',
): ClassDeclarations => ({ file, line: 1, candidate: 'probe', symbol: 'Probe', declarations });
const inSheetSites = (css: string): readonly string[] =>
  auditScale({
    model,
    generated,
    stylesheets: [{ file: 'probe.css', text: css }],
    classes: [],
  }).map((finding) => finding.site);
const findingsOf = (...classes: ClassDeclarations[]): readonly Finding[] =>
  auditScale({ model, generated, stylesheets: [], classes });
const inClass = (...declarations: (readonly [string, string])[]): readonly string[] =>
  findingsOf(use(declarations)).map((finding) => finding.key);
const hard = (findings: readonly Finding[]): readonly Finding[] =>
  findings.filter((finding) => HARD_RULES.has(finding.rule));

describe('the seven ways past the scale are each found', () => {
  test('a stylesheet’s own custom property holding a raw length or colour', () => {
    expect(inSheet('.a { --dash-fs-why: 13.5px; }')).toContain('local-raw --dash-fs-why 13.5px');
    expect(inSheet('.a { --heat-0: #222226; }')).toContain('local-raw --heat-0 #222226');
    // A bare number is an opacity, a layer or a ratio nobody named (D-401): raw too. Zero is nothing.
    expect(inSheet('.a { --dash-dim: 0.35; --dash-z-over: 2; --none: 0; }')).toEqual([
      'local-raw --dash-dim 0.35',
      'local-raw --dash-z-over 2',
    ]);
    // …and what it holds is judged where it is used.
    expect(inSheet('.a { --dash-fs: 13.5px; font-size: var(--dash-fs); }')).toContain(
      'raw-value font-size 13.5px',
    );
  });

  test('scale-110: Tailwind’s scale variables, judged after they resolve, once for the class', () => {
    expect(inClass(['--tw-scale-x', '110%'], ['--tw-scale-y', '110%'])).toEqual([
      'raw-value transform 110%',
    ]);
    expect(inClass(['--tw-scale-x', '0%'], ['--tw-scale-y', '100%'])).toEqual([]);
  });

  test('-z-10, which Tailwind writes as a calc() the bare-number check did not read', () => {
    expect(inClass(['z-index', 'calc(10 * -1)'])).toEqual(['raw-value z-index -10']);
    expect(inClass(['z-index', 'var(--z-index-raised)'])).toEqual([]);
  });

  test('a unitless stroke-width in a stylesheet', () => {
    expect(inSheet('.a { stroke-width: 12; }')).toEqual(['raw-value border-width 12']);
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

describe('what fails and what is reported (D-401)', () => {
  test('a value no token holds, a local raw property and a calc() factor are hard; the rest is reported', () => {
    expect([...HARD_RULES].toSorted()).toEqual([
      'calc-factor',
      'local-raw',
      'raw-value',
      'unresolved',
    ]);
    const sheet = auditScale({
      model,
      generated,
      stylesheets: [
        {
          file: 'probe.css',
          text: '.a { --x: 3px; padding: calc(var(--space-1) * 3); z-index: 2; margin-top: -2px; line-height: var(--space-4); }',
        },
      ],
      classes: [],
    });
    expect(hard(sheet).map((finding) => finding.rule)).toEqual([
      'local-raw',
      'calc-factor',
      'raw-value',
    ]);
    expect(
      sheet.filter((finding) => !HARD_RULES.has(finding.rule)).map((finding) => finding.rule),
    ).toEqual(['negative', 'nudge', 'cross-family']);
  });

  test('an off-scale token is reported, not refused: its debt is the token’s (scale-debt.json)', () => {
    const found = findingsOf(use([['padding-inline', 'var(--spacing-2-5)']]));
    expect(found.map((finding) => finding.rule)).toEqual(['off-scale']);
    expect(hard(found)).toEqual([]);
  });

  test('a negative moving onto the scale is not refused: −10 → −8 (wrong refusal 1, D-387 §10)', () => {
    const before = findingsOf(use([['margin-left', 'calc(var(--spacing-2-5) * -1)']]));
    const after = findingsOf(use([['margin-left', 'calc(var(--spacing-2) * -1)']]));
    expect(before.map((finding) => finding.key)).toEqual([
      'off-scale spacing -10px',
      'negative -10px',
    ]);
    expect(after.map((finding) => finding.key)).toEqual(['negative -8px']);
    expect(hard(before)).toEqual([]);
    expect(hard(after)).toEqual([]);
  });

  test('a finding’s site is its content: the class and the symbol, never the file (wrong refusal 3)', () => {
    const declarations = [['z-index', 'calc(10 * -1)']] as const;
    const [here] = findingsOf(use(declarations, 'features/a/b.tsx'));
    const [moved] = findingsOf(use(declarations, 'features/c/renamed.tsx'));
    expect(here?.site).toBe('raw-value z-index -10 probe in Probe');
    expect(moved?.site).toBe(here?.site);
    // A declaration's site carries its rule's selector, so one exception does not admit the same text anywhere.
    expect(inSheetSites('.a { --heat-0: #222226; }')).toEqual([
      'local-raw .a { --heat-0: #222226 }',
    ]);
    expect(inSheetSites(".w {\n  & [data-d~='ring']\n    .arc { stroke-width: 12; }\n}")).toEqual([
      "raw-value & [data-d~='ring'] .arc { stroke-width: 12 }",
    ]);
  });

  test('a chain the audit cannot end (a cycle) is not read, and says so', () => {
    expect(inSheet('.a { --x: var(--y); --y: var(--x); width: var(--x); }')).toEqual([
      'unresolved width var(--x)',
    ]);
  });
});

describe('values the audit reads', () => {
  test.each([
    // A calc() of one unit is evaluated, parentheses and all; one that mixes units, or is broken, is left.
    ['.a { width: calc((40px - 26px) / 2); }', ['raw-value dimension 7px']],
    ['.a { width: calc(100% - 2px); }', []],
    ['.a { width: calc(4px +); }', []],
    // Shorthands: their durations and widths are judged, their colours and keywords are not.
    ['.a { transition: opacity var(--duration-hover) var(--easing-standard); }', []],
    [
      '.a { animation: glow calc(var(--duration-arrive) * 4) var(--easing-standard); }',
      ['calc-factor * 4', 'off-scale duration 800ms'],
    ],
    ['.a { transition: opacity 0.12s ease-in; }', ['raw-value duration 0.12s']],
    ['.a { animation-timing-function: ease-in; }', ['raw-value easing ease-in']],
    ['.a { border: 3px solid var(--border-subtle); }', ['raw-value border-width 3px']],
    ['.a { border-top: var(--stroke-hairline) solid var(--border-subtle); }', []],
    ['.a { z-index: auto; transition-duration: 1.5turn; }', []],
    ['.a { rotate: 45deg; scale: 1; }', ['raw-value transform 45deg']],
    [
      '.a { letter-spacing: 0.3px; line-height: 1.5em; }',
      ['raw-value letter-spacing 0.3px', 'raw-value line-height 1.5em'],
    ],
    // A chain that leaves the files is not read, and says so: the gate refuses it unless an exception names it.
    [
      '.a { font-size: var(--missing); padding: 1rem; display: flex; }',
      ['unresolved font-size var(--missing)'],
    ],
    // Tailwind's composition variables are set by another class, judged there.
    ['.a { transition-timing-function: var(--tw-ease, ease); }', []],
    ['.a { border-top-width: calc(var(--stroke-hairline) * var(--tw-divide-y-reverse)); }', []],
    ['.a { width: calc(2px * (3px); height: calc(4px * ); }', []],
  ] as const)('%s', (css, expected) => {
    expect(inSheet(css)).toEqual([...expected]);
  });
});
