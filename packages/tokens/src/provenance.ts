/**
 * The application's design gate (D-399): hard on provenance and accessibility, a measured report on taste.
 *
 * Hard, each one refused unless a named exception (`exceptions.json`) covers it:
 * - a class that builds to nothing or to a raw value, and a class list assembled at runtime (`vocabulary.ts`);
 * - a use with no token behind it, a stylesheet's raw property, a `calc()` factor, a chain that leaves the files
 *   (`scale-audit.ts`);
 * - a place the scanner cannot read, and a numeric constant that draws (`scan.ts`).
 *
 * Reported, never failing: an off-scale token's use, a token of another family, a negative, a nudge, a component's
 * size borrowed by another (role misuse), the edge grammar (D-188), and a screen's count of type sizes and radii.
 * `bun run design:report` prints it per screen; CI writes it to the run's summary, new findings against the base first.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { GATES, judgeExceptions, type Exception, type Gate, type HardFinding } from './exceptions';
import {
  auditScale,
  generatedStylesheets,
  HARD_RULES,
  readModel,
  type Finding,
  type Rule,
} from './scale-audit';
import {
  scanSources,
  type NotUnderstood,
  type RawNumber,
  type ScannedClass,
  type VisualConstant,
} from './scan';
import {
  judgeClasses,
  loadDeclarations,
  MARKERS,
  resolveStylesheet,
  type VocabularyFinding,
} from './vocabulary';

/** A class use with what Tailwind builds from it. */
export interface AuditedUse {
  readonly file: string;
  readonly line: number;
  readonly candidate: string;
  readonly symbol: string;
  readonly declarations: readonly (readonly [string, string])[];
}

export type ReportRule =
  | Exclude<Rule, 'raw-value' | 'local-raw' | 'calc-factor' | 'unresolved'>
  | 'role-misuse'
  | 'edge-grammar'
  | 'proportion'
  | 'contrast';

export interface ReportFinding {
  readonly rule: ReportRule;
  readonly file: string;
  readonly line: number;
  /** By content, as an exception's site is: what the report diffs against the base by. */
  readonly site: string;
}

// ---- hard --------------------------------------------------------------------------------

const SCALE_GATES: Readonly<Record<string, Gate>> = {
  'raw-value': 'raw-value',
  'local-raw': 'local-raw',
  'calc-factor': 'calc-factor',
  unresolved: 'not-understood',
};

export const hardFindings = (input: {
  readonly vocabulary: readonly VocabularyFinding<ScannedClass>[];
  readonly scale: readonly Finding[];
  readonly notUnderstood: readonly NotUnderstood[];
  readonly constants: readonly VisualConstant[];
  readonly rawNumbers?: readonly RawNumber[];
}): readonly HardFinding[] => [
  ...input.vocabulary.map(({ use, verdict }): HardFinding => {
    const where = `${use.file}:${String(use.line)}`;
    if (verdict === 'dynamic')
      return { gate: 'not-understood', site: `class ${use.candidate} in ${use.symbol}`, where };
    const gate: Gate = verdict === 'raw' ? 'raw-value' : 'unknown-class';
    return { gate, site: `${gate} ${use.candidate} in ${use.symbol}`, where };
  }),
  ...input.scale.flatMap((finding): HardFinding[] => {
    const gate = SCALE_GATES[finding.rule];
    return gate === undefined
      ? []
      : [{ gate, site: finding.site, where: `${finding.file}:${String(finding.line)}` }];
  }),
  ...input.notUnderstood.map((site): HardFinding => ({
    gate: 'not-understood',
    site: site.key,
    where: `${site.file}:${String(site.line)}`,
  })),
  ...(input.rawNumbers ?? []).map((raw): HardFinding => ({
    gate: 'raw-value',
    site: raw.key,
    where: `${raw.file}:${String(raw.line)}`,
  })),
  ...input.constants.map((constant): HardFinding => ({
    gate: 'constant',
    site: constant.key,
    where: `${constant.file}:${String(constant.line)}`,
  })),
];

// ---- the report ----------------------------------------------------------------------------

const where = (use: AuditedUse): Pick<ReportFinding, 'file' | 'line'> => ({
  file: use.file,
  line: use.line,
});

/**
 * Role words a size, a radius or a space may name and still be shared: a control's ladder, a row, a card, an icon. A
 * role named for one component (`size-picker-row`) belongs to that component.
 */
const SHARED_ROLES = new Set([
  'control',
  'row',
  'card',
  'overlay',
  'icon',
  'touch',
  'small',
  'input',
  'badge',
  'face',
  'glyph',
  'hair',
  'sub',
  'focus',
  'avatar',
  'pill',
  'progress',
]);
const ROLE_TOKEN = /var\(--(size|radius)-([a-z][a-z0-9]*)-[\w-]+\)/;

/** A component's own size or radius used outside that component: `min-h-picker-row` in the Timeline's tray. */
export const roleMisuse = (uses: readonly AuditedUse[]): readonly ReportFinding[] =>
  uses.flatMap((use) => {
    for (const [, value] of use.declarations) {
      const match = ROLE_TOKEN.exec(value);
      if (match === null) continue;
      const [token, family = '', owner = ''] = match;
      if (SHARED_ROLES.has(owner)) continue;
      const home = `${use.file} ${use.symbol}`.toLowerCase();
      if (home.includes(owner)) continue;
      const name = token.slice('var(--'.length, -1);
      return [
        {
          rule: 'role-misuse' as const,
          ...where(use),
          site: `role-misuse ${family === '' ? name : name} ${use.candidate} in ${use.symbol}`,
        },
      ];
    }
    return [];
  });

/**
 * The edge grammar (D-188): at rest a quiet or a firm line, hover changes the fill and not the line, selected is the
 * accent, a fault is danger. The few hover edges the approved designs draw are named; an edge in ink is never one.
 */
const HOVER_EDGES = new Set([
  'hover:border-accent-hover',
  'group-hover:border-nav-hover',
  'hover:border-composer-hover',
  'hover:border-control-edge-hover',
  'hover:border-edge-strong',
]);
const HOVER_EDGE = /(^|[:-])hover:border-/;
const INK_EDGE = /(^|:)border(-[trblxy])?-ink(?!-muted)/;

export const edgeGrammar = (uses: readonly AuditedUse[]): readonly ReportFinding[] =>
  uses
    .filter(
      (use) =>
        (HOVER_EDGE.test(use.candidate) && !HOVER_EDGES.has(use.candidate)) ||
        INK_EDGE.test(use.candidate),
    )
    .map((use) => ({
      rule: 'edge-grammar' as const,
      ...where(use),
      site: `edge-grammar ${use.candidate} in ${use.symbol}`,
    }));

/** How many type sizes and radii a screen may use before it reads as unplanned (polish round 2, §10). */
const MOST_TYPE_SIZES = 7;
const MOST_RADII = 5;
const PILL = 999;

/** A screen: a feature's area (`features/projects`), or the top folder (`ui`, `components`). */
const screenOf = (file: string): string => {
  const parts = file.split('/');
  return parts[0] === 'features' && parts.length > 2
    ? `${parts[0]}/${parts[1] ?? ''}`
    : (parts[0] ?? file);
};

/** A screen with more type sizes or radii than a planned one: the count and the values, per screen. */
export const proportion = (
  uses: readonly AuditedUse[],
  resolve: (value: string) => string | undefined = (value) => value,
): readonly ReportFinding[] => {
  const seen = new Map<string, { sizes: Set<number>; radii: Set<number>; first: AuditedUse }>();
  for (const use of uses) {
    for (const [property, value] of use.declarations) {
      const measured =
        property === 'font-size' ? 'sizes' : property === 'border-radius' ? 'radii' : undefined;
      if (measured === undefined) continue;
      const px = /^(\d+(?:\.\d+)?)px$/.exec(resolve(value) ?? '');
      // A pill's radius (9999px) is a shape, not a step.
      if (px === null || Number(px[1]) >= PILL) continue;
      const screen = screenOf(use.file);
      const entry = seen.get(screen) ?? { sizes: new Set(), radii: new Set(), first: use };
      entry[measured].add(Number(px[1]));
      seen.set(screen, entry);
    }
  }
  const found: ReportFinding[] = [];
  for (const [screen, { sizes, radii, first }] of [...seen].toSorted(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    const list = (values: Set<number>): string =>
      [...values]
        .toSorted((a, b) => a - b)
        .map(String)
        .join(' ');
    if (sizes.size > MOST_TYPE_SIZES)
      found.push({
        rule: 'proportion',
        ...where(first),
        site: `proportion ${screen} type sizes ${String(sizes.size)}: ${list(sizes)}`,
      });
    if (radii.size > MOST_RADII)
      found.push({
        rule: 'proportion',
        ...where(first),
        site: `proportion ${screen} radii ${String(radii.size)}: ${list(radii)}`,
      });
  }
  return found;
};

// ---- the application, read from disk -------------------------------------------------------

export interface ApplicationAudit {
  readonly hard: readonly HardFinding[];
  readonly report: readonly ReportFinding[];
  readonly scanned: {
    readonly classPositions: number;
    readonly classes: number;
    readonly styles: number;
    readonly constants: number;
    readonly stylesheets: number;
  };
  readonly notUnderstood: number;
}

/** The Overview dashboard's one class is its own stylesheet's, judged against that stylesheet. */
const DASHBOARD_CLASS = 'work-dash';
const DASHBOARD_STYLESHEET = 'features/projects/dashboard/dashboard.css';

/** The application under `root` (its `src`), judged whole: every source file but the tests and the test harness. */
export const auditApplication = async (root: string): Promise<ApplicationAudit> => {
  const entries = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  );
  const paths = (extension: RegExp): readonly string[] =>
    entries
      .filter((entry) => extension.test(entry.name))
      .map((entry) => relative(root, join(entry.parentPath, entry.name)))
      .filter((file) => !/\.test\.tsx?$/.test(file) && !file.startsWith('testing/'))
      .toSorted();
  const sources = paths(/\.tsx?$/).map((file) => ({
    file,
    text: readFileSync(join(root, file), 'utf8'),
  }));
  const stylesheets = paths(/\.css$/).map((file) => ({
    file,
    text: readFileSync(join(root, file), 'utf8'),
  }));
  const scan = scanSources(sources);
  const entry = join(root, 'index.css');
  const vocabulary = [
    ...(await judgeClasses({
      entry,
      resolve: resolveStylesheet,
      classes: scan.classes.filter((use) => use.candidate !== DASHBOARD_CLASS),
    })),
    ...(await judgeClasses({
      entry: join(root, DASHBOARD_STYLESHEET),
      resolve: resolveStylesheet,
      classes: scan.classes.filter((use) => use.candidate === DASHBOARD_CLASS),
    })),
  ];
  const declarationsOf = await loadDeclarations(entry, resolveStylesheet);
  const uses: AuditedUse[] = scan.classes
    .filter(
      (use) =>
        use.dynamic !== true && !MARKERS.test(use.candidate) && use.candidate !== DASHBOARD_CLASS,
    )
    .map((use) => ({ ...use, declarations: declarationsOf(use.candidate) }));
  const model = readModel();
  const generated = generatedStylesheets();
  const scale = auditScale({ model, generated, stylesheets, classes: uses });
  const tokens = tokenValues(generated);
  const hard = hardFindings({
    vocabulary,
    scale,
    notUnderstood: scan.notUnderstood,
    constants: scan.constants,
    rawNumbers: scan.rawNumbers,
  });
  return {
    hard,
    report: [
      ...scale
        .filter((finding) => !HARD_RULES.has(finding.rule))
        .map((finding) => ({
          rule: finding.rule as ReportRule,
          file: finding.file,
          line: finding.line,
          site: finding.site,
        })),
      ...roleMisuse(uses),
      ...edgeGrammar(uses),
      ...proportion(uses, tokens),
    ],
    scanned: {
      classPositions: scan.scanned.classPositions,
      classes: scan.classes.length,
      styles: scan.scanned.styles,
      constants: scan.scanned.constants,
      stylesheets: stylesheets.length,
    },
    notUnderstood: hard.filter((one) => one.gate === 'not-understood').length,
  };
};

/** `var(--x)` → the literal the generated stylesheets end its chain in. */
const tokenValues = (generated: readonly string[]): ((value: string) => string | undefined) => {
  const held = new Map<string, string>();
  for (const text of generated)
    for (const match of text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      if (!held.has(match[1] ?? '')) held.set(match[1] ?? '', (match[2] ?? '').trim());
  return (value) => {
    let at = value;
    for (let depth = 0; depth < 12; depth += 1) {
      const name = /^var\((--[\w-]+)\)$/.exec(at)?.[1];
      if (name === undefined) return at;
      const next = held.get(name);
      if (next === undefined) return undefined;
      at = next;
    }
    return undefined;
  };
};

/** The gates the application's audit judges; contrast is `tokens:check`'s, which sees the pairs. */
export const APPLICATION_GATES: readonly Gate[] = GATES.filter((gate) => gate !== 'contrast');

export interface Verdict {
  /** `scanned N (…), not understood M (named exceptions: K)`: printed by every run. */
  readonly summary: string;
  /** Each hard finding no exception names, and each exception that is stale or not in its record. */
  readonly problems: readonly string[];
}

export const judgeApplication = (
  audit: ApplicationAudit,
  exceptions: readonly Exception[],
  decisionText: (id: string) => string | undefined,
): Verdict => {
  const judged = judgeExceptions(audit.hard, exceptions, decisionText, APPLICATION_GATES);
  const { classPositions, styles, constants, stylesheets } = audit.scanned;
  const scanned = classPositions + styles + constants + stylesheets;
  const unread = audit.hard.filter((one) => one.gate === 'not-understood');
  const unreadRefused = judged.refused.filter((one) => one.gate === 'not-understood').length;
  const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;
  return {
    summary: `scanned ${String(scanned)} (${plural(classPositions, 'class position')}, ${plural(styles, 'style')}, ${plural(constants, 'numeric constant')}, ${plural(stylesheets, 'stylesheet')}), not understood ${String(audit.notUnderstood)} (named exceptions: ${String(unread.length - unreadRefused)})`,
    problems: [
      ...judged.refused.map(
        (one) =>
          `${one.where}  ${one.gate}  ${one.site}: a raw value that bypasses the tokens, or a place the scanner cannot read. Use a token, or name it in packages/tokens/exceptions.json with its reason and decision (D-399)`,
      ),
      ...judged.problems,
    ],
  };
};
