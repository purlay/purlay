/**
 * Where the application leaves the proportional scale, use by use (D-387).
 *
 * `vocabulary.ts` asks whether a class builds to a token at all; `scale.ts` asks whether each token is on its ladder.
 * Neither sees what a *use* does with a token: a spacing step as a line height, a local `--dash-*` holding 13.5px,
 * `scale-110`, `-z-10`, a unitless `stroke-width: 12`, `calc(var(--space-1) * 3)`. This does. It follows every
 * value through its `var()` chain to the token and the literal underneath, and reports, with file and line:
 *
 * - `off-scale`: the literal is off its family's ladder (a 10px padding, a 13.5px size, a 120ms transition);
 * - `cross-family`: the token belongs to another family (a `--space-*` as a line height, radius or border width);
 * - `negative` and `nudge`: a negative spacing, and a 1–3px margin, inset or translate, the hand alignments a layout
 *   primitive should own;
 * - `local-raw`: a stylesheet's own custom property holding a raw length, colour, duration or angle;
 * - `calc-factor`: a `calc()` that multiplies or divides by anything but −1 and ½, an off-scale value made from a token.
 *
 * Everything found today is the allow-list (`apps/web/scale-allowlist.json`), counted per file; the count may only
 * fall. Pure: the caller reads the files and compiles the classes.
 */
import { readFileSync } from 'node:fs';
import type { Model } from './model';
import { isMotionException, parseTokens } from './model';

/** The real `tokens.json`, judged: the audit's scales. */
export const readModel = (): Model => {
  const parsed = parseTokens(
    JSON.parse(readFileSync(new URL('../tokens.json', import.meta.url), 'utf8')),
  );
  if (!parsed.ok) throw new Error(`tokens.json is not sound:\n${parsed.problems.join('\n')}`);
  return parsed.model;
};

/** The generated stylesheets every `var()` chain ends in. */
export const generatedStylesheets = (): readonly string[] =>
  ['tokens.css', 'theme.css'].map((name) =>
    readFileSync(new URL(`generated/${name}`, import.meta.url), 'utf8'),
  );

export type Rule =
  'off-scale' | 'cross-family' | 'negative' | 'nudge' | 'local-raw' | 'calc-factor';

export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly rule: Rule;
  /** What was found, without its place: the allow-list counts these per file. */
  readonly key: string;
}

export interface Stylesheet {
  /** Relative to the application's source root, as a class use names its file. */
  readonly file: string;
  readonly text: string;
}

export interface ClassDeclarations {
  readonly file: string;
  readonly line: number;
  readonly declarations: readonly (readonly [string, string])[];
}

export interface AuditInput {
  readonly model: Model;
  /** The generated `tokens.css` and `theme.css`: the custom properties every chain ends in. */
  readonly generated: readonly string[];
  readonly stylesheets: readonly Stylesheet[];
  readonly classes: readonly ClassDeclarations[];
}

/** What a property is, for the scale: the family whose ladder judges it. */
type Family =
  | 'font-size'
  | 'line-height'
  | 'letter-spacing'
  | 'spacing'
  | 'dimension'
  | 'radius'
  | 'border-width'
  | 'offset'
  | 'z-index'
  | 'duration'
  | 'easing'
  | 'transform';

/** Shorthands whose parts are judged one by one: a motion's duration, a line's width. */
type Shorthand = 'motion' | 'line';

const familyOf = (property: string): Family | Shorthand | undefined => {
  if (property === 'font-size') return 'font-size';
  if (property === 'line-height') return 'line-height';
  if (property === 'letter-spacing') return 'letter-spacing';
  if (
    /^(?:padding|margin|gap|row-gap|column-gap|scroll-margin|scroll-padding)(?:-|$)/.test(
      property,
    ) ||
    /^(?:inset|top|right|bottom|left)(?:-|$)/.test(property) ||
    /^--tw-(?:translate|space)-/.test(property)
  ) {
    return 'spacing';
  }
  if (
    /^(?:min-|max-)?(?:width|height|inline-size|block-size)$/.test(property) ||
    property === 'flex-basis'
  ) {
    return 'dimension';
  }
  if (property.endsWith('radius')) return 'radius';
  if (/^border(?:-[a-z]+)*-width$/.test(property) || /^(?:outline|stroke)-width$/.test(property))
    return 'border-width';
  if (property === 'outline-offset') return 'offset';
  if (property === 'z-index') return 'z-index';
  if (/^(?:transition|animation)-(?:duration|delay)$/.test(property)) return 'duration';
  if (/^(?:transition|animation)-timing-function$/.test(property)) return 'easing';
  if (/^--tw-(?:scale|rotate)-/.test(property) || property === 'scale' || property === 'rotate')
    return 'transform';
  if (property === 'transition' || property === 'animation') return 'motion';
  if (
    property === 'border' ||
    property === 'outline' ||
    /^border-(?:top|right|bottom|left|block|inline)(?:-start|-end)?$/.test(property)
  ) {
    return 'line';
  }
  return undefined;
};

/** The token families each property family may read; a text style's own variables count as type. */
const READS: Readonly<Record<Family, readonly string[]>> = {
  'font-size': ['fontSize'],
  'line-height': ['leading'],
  'letter-spacing': ['tracking'],
  spacing: ['spacing', 'size'],
  dimension: ['size', 'spacing'],
  radius: ['radius'],
  'border-width': ['borderWidth'],
  offset: ['size', 'spacing', 'borderWidth'],
  'z-index': ['zIndex'],
  duration: ['duration'],
  easing: ['easing'],
  transform: [],
};

const NUDGE = /^(?:margin|inset|top|right|bottom|left)(?:-|$)|^--tw-translate-/;
const TEXT_STYLE_PART = /^--text-([\w-]+)-(?:size|leading|tracking|weight|family)$/;
const RAW_LOCAL =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color|color-mix)\(|(?<![\w.-])-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|ch|ex|ms|s|deg|turn|rad)\b/i;

// ---- reading values ----------------------------------------------------------------

/** `a b, c(d e)` → `a`, `b`, `c(d e)`: the parts of a value, split outside parentheses. */
const partsOf = (value: string): readonly string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0 && (char === ' ' || char === ',')) {
      if (current !== '') parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current !== '') parts.push(current);
  return parts;
};

const VAR = /var\((--[\w-]+)(?:,((?:[^()]|\([^()]*\))*))?\)/g;
const MAX_DEPTH = 12;

/** Every custom property a stylesheet declares, the first declaration of each name winning. */
const variablesIn = (texts: readonly string[]): ReadonlyMap<string, string> => {
  const found = new Map<string, string>();
  for (const text of texts) {
    for (const match of withoutComments(text).matchAll(
      /(?<![\w-])(--[\w-]+)\s*:\s*([^;{}\s][^;{}]*);/g,
    )) {
      const [, name = '', value = ''] = match;
      if (!found.has(name)) found.set(name, value.trim());
    }
  }
  return found;
};

/** A comment's text, with its line breaks kept so a declaration keeps its line. */
const withoutComments = (text: string): string => {
  let kept = '';
  let at = 0;
  for (let start = text.indexOf('/*'); start !== -1; start = text.indexOf('/*', at)) {
    const end = text.indexOf('*/', start + 2);
    const stop = end === -1 ? text.length : end + 2;
    kept += text.slice(at, start) + text.slice(start, stop).replace(/[^\n]/g, ' ');
    at = stop;
  }
  return kept + text.slice(at);
};

interface Number_ {
  readonly n: number;
  readonly unit: string;
}

/**
 * A `calc()` of numbers in one unit, evaluated: `calc(10px * -1)`, `calc((40px - 26px) / 2)`. Anything else (a
 * percentage beside a length, a function) is not a number here, and is left unjudged.
 */
const evaluate = (text: string): Number_ | undefined => {
  const tokens = [
    ...text.replace(/^calc/, '').matchAll(/(-?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]*)|([()*/+-])|(\S)/g),
  ];
  let unit = '';
  let at = 0;
  /** Not a number this can read: NaN, which every operation carries to the end. */
  const fail = (): number => Number.NaN;
  const peek = (): string | undefined => tokens[at]?.[3];
  const primary = (): number => {
    const token = tokens[at];
    if (token === undefined || token[4] !== undefined) return fail();
    at += 1;
    if (token[3] === '(') {
      const inner = sum();
      if (tokens[at]?.[3] !== ')') return fail();
      at += 1;
      return inner;
    }
    if (token[3] === '-') return -primary();
    if (token[1] === undefined) return fail();
    const tokenUnit = token[2] ?? '';
    if (tokenUnit !== '') {
      if (unit !== '' && unit !== tokenUnit) return fail();
      unit = tokenUnit;
    }
    return Number(token[1]);
  };
  const product = (): number => {
    let value = primary();
    while (peek() === '*' || peek() === '/') {
      const operator = peek();
      at += 1;
      const right = primary();
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (peek() === '+' || peek() === '-') {
      const operator = peek();
      at += 1;
      const right = product();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  const n = sum();
  return at === tokens.length && Number.isFinite(n) ? { n, unit } : undefined;
};

const numberOf = (literal: string): Number_ | undefined => {
  const plain = /^(-?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]*)$/.exec(literal);
  if (plain !== null) return { n: Number(plain[1]), unit: plain[2] ?? '' };
  return literal.startsWith('calc(') || literal.startsWith('(') ? evaluate(literal) : undefined;
};

/** The text of every `calc(…)` in a value, nested ones within their parent's. */
const calcsIn = (value: string): readonly string[] => {
  const found: string[] = [];
  for (let at = value.indexOf('calc('); at !== -1; at = value.indexOf('calc(', at + 1)) {
    let depth = 0;
    for (let end = at + 4; end < value.length; end += 1) {
      if (value[end] === '(') depth += 1;
      if (value[end] === ')') depth -= 1;
      if (depth === 0) {
        found.push(value.slice(at, end + 1));
        break;
      }
    }
  }
  return found;
};

/**
 * The factors a `calc()` scales by that are not −1 (a negation) or ½ (a centre): `* 3`, `/ 4`. A factor turns a token
 * into a value the scale never named.
 */
const offFactors = (value: string): readonly string[] =>
  calcsIn(value).flatMap((calc) =>
    [...calc.matchAll(/([*/])\s*(-?(?:\d+(?:\.\d+)?|\.\d+))(?![\w.%])/g)]
      .filter(([, operator, number]) => {
        const factor = Number(number);
        return !(
          (operator === '*' && (factor === -1 || factor === 0.5)) ||
          (operator === '/' && factor === 2)
        );
      })
      .map(([, operator = '', number = '']) => `${operator} ${number}`),
  );

/** Round away float noise: `calc(13px * 1.5)` is 19.5, not 19.499999. */
const tidy = (n: number): number => Math.round(n * 1000) / 1000;

// ---- the audit ---------------------------------------------------------------------

export const auditScale = (input: AuditInput): readonly Finding[] => {
  const { model } = input;
  const { scale } = model;
  const variables = variablesIn([
    ...input.generated,
    ...input.stylesheets.map((each) => each.text),
  ]);
  const familyOfToken = new Map<string, string>();
  const valueOfToken = new Map<string, string>();
  for (const family of [
    'fontSize',
    'leading',
    'tracking',
    'spacing',
    'radius',
    'size',
    'zIndex',
    'borderWidth',
    'duration',
    'easing',
  ] as const) {
    for (const token of model[family]) {
      familyOfToken.set(`--${token.name}`, family);
      valueOfToken.set(`--${token.name}`, token.value);
    }
  }
  const styles = new Set(model.text.map((style) => style.name));

  /** The token a part reads first, following its chain: a model token, a text style's variable, or none. */
  const tokenOf = (
    part: string,
  ): { readonly name: string; readonly family: string } | undefined => {
    let name = /var\((--[\w-]+)/.exec(part)?.[1];
    for (let depth = 0; name !== undefined && depth < MAX_DEPTH; depth += 1) {
      const family = familyOfToken.get(name);
      if (family !== undefined) return { name: name.slice(2), family };
      const style = TEXT_STYLE_PART.exec(name)?.[1];
      if (style !== undefined && styles.has(style)) return { name: name.slice(2), family: 'text' };
      name = /var\((--[\w-]+)/.exec(variables.get(name) ?? '')?.[1];
    }
    return undefined;
  };

  /** A part with every `var()` replaced by what it holds: a literal, or undefined when a chain leaves the files. */
  const resolved = (part: string): string | undefined => {
    let text = part;
    const held = (name: string, fallback: string | undefined): string | undefined =>
      valueOfToken.get(name) ?? variables.get(name) ?? fallback?.trim();
    for (let depth = 0; depth < MAX_DEPTH && text.includes('var('); depth += 1) {
      if (
        [...text.matchAll(VAR)].some(
          ([, name = '', fallback]) => held(name, fallback) === undefined,
        )
      )
        return undefined;
      text = text.replace(
        VAR,
        (_whole, name: string, fallback: string | undefined) => held(name, fallback) ?? '',
      );
    }
    return text.includes('var(') ? undefined : text.trim();
  };

  const typeSizes = new Set(scale.type.steps.map((step) => step.size));
  const trackings = scale.type.steps.map((step) => step.tracking);
  const spacingSteps = new Set([0, ...scale.spacing.steps, scale.spacing.hairline]);
  const radii = new Set([0, ...scale.radius]);
  const strokes = new Set([0, ...scale.stroke.line, ...scale.stroke.icon]);
  const durations = new Set([0, ...scale.duration.steps, ...scale.duration.stagger]);

  /** Is a literal on its family's ladder? Undefined when it is not a number this can judge (`auto`, `50%`). */
  const onScale = (
    family: Family,
    literal: string,
    token: string | undefined,
  ): boolean | undefined => {
    // An easing is a token or it is a curve or keyword written by hand.
    if (family === 'easing')
      return token !== undefined || !/^(?:ease|linear|step|cubic-bezier)/.test(literal);
    if (family === 'z-index') {
      if (token !== undefined) return true;
      if (literal === 'auto') return undefined;
      const z = numberOf(literal);
      return z === undefined ? undefined : z.n === 0;
    }
    if (family === 'duration' && token !== undefined && isMotionException(token)) return true;
    const number = numberOf(literal);
    if (number === undefined) return undefined;
    const n = Math.abs(tidy(number.n));
    /** A length in px, or a bare 0; a stroke's width may be a bare number, in its SVG's own units. */
    const length = number.unit === 'px' || (number.unit === '' && n === 0);
    switch (family) {
      case 'transform':
        if (number.unit === '%') return n === 0 || n === 100;
        return number.unit === '' ? n === 0 || n === 1 : n === 0;
      case 'duration':
        if (number.unit === 's') return durations.has(n * 1000);
        return number.unit === 'ms' ? durations.has(n) : undefined;
      case 'letter-spacing':
        return number.unit === 'em' || n === 0
          ? trackings.some((step) => Math.abs(step - number.n) < 1e-9)
          : false;
      case 'line-height':
        // A unitless ratio is a text style's, judged with its style; a length sits on the grid.
        if (number.unit === '') return undefined;
        return number.unit === 'px' ? n % scale.spacing.base === 0 : false;
      case 'font-size':
        return length ? typeSizes.has(n) : undefined;
      case 'spacing':
      case 'offset':
        return length ? spacingSteps.has(n) : undefined;
      case 'dimension':
        return length ? n % scale.sizeGrid === 0 || spacingSteps.has(n) : undefined;
      case 'radius':
        return length ? radii.has(n) : undefined;
      case 'border-width':
        return length || number.unit === '' ? strokes.has(n) : undefined;
    }
  };

  const findings: Finding[] = [];
  const judge = (
    file: string,
    line: number,
    property: string,
    family: Family,
    part: string,
  ): void => {
    const add = (rule: Rule, key: string): void => {
      findings.push({ file, line, rule, key: `${rule} ${key}` });
    };
    // Tailwind's composition variables (`var(--tw-ease, ease)`) are set by another class on the element, where that
    // class is judged; their fallback is not a choice anyone wrote.
    if (part.startsWith('var(--tw-')) return;
    const token = tokenOf(part);
    // A text style's own variable is judged with the style (`scale.ts`).
    if (token?.family === 'text') return;
    if (token !== undefined && !READS[family].includes(token.family)) {
      add('cross-family', `${family} ${token.family} ${token.name}`);
      return;
    }
    const literal = resolved(part);
    if (literal === undefined) return;
    const verdict = onScale(family, literal, token?.name);
    const shown = numberOf(literal);
    const label = shown === undefined ? literal : `${String(tidy(shown.n))}${shown.unit}`;
    if (verdict === false) add('off-scale', `${family} ${label}`);
    if (family === 'spacing' && shown !== undefined && shown.n < 0) add('negative', label);
    if (
      family === 'spacing' &&
      NUDGE.test(property) &&
      shown?.unit === 'px' &&
      Math.abs(shown.n) >= 1 &&
      Math.abs(shown.n) <= 3
    ) {
      add('nudge', label);
    }
  };

  const declaration = (file: string, line: number, property: string, value: string): void => {
    const family = familyOf(property);
    if (family === undefined) return;
    if (family === 'motion' || family === 'line') {
      for (const part of partsOf(value)) {
        const token = tokenOf(part);
        const literal = resolved(part) ?? '';
        if (family === 'motion') {
          if (token?.family === 'duration' || /^-?(?:\d+(?:\.\d+)?|\.\d+)m?s$/.test(literal))
            judge(file, line, property, 'duration', part);
        } else if (
          (token !== undefined && token.family !== 'text' && token.family !== 'zIndex') ||
          /^-?(?:\d+(?:\.\d+)?|\.\d+)px$/.test(literal)
        ) {
          // A line's width; its style (`solid`) and its colour are not lengths.
          if (token === undefined || ['spacing', 'borderWidth', 'size'].includes(token.family))
            judge(file, line, property, 'border-width', part);
        }
      }
      return;
    }
    for (const part of partsOf(value)) judge(file, line, property, family, part);
  };

  // One class is one use: `size-x` sets a width and a height, `scale-110` three axes, and each is one finding.
  for (const use of input.classes) {
    const from = findings.length;
    for (const [property, value] of use.declarations)
      declaration(use.file, use.line, property, value);
    const keys = new Set<string>();
    const own = findings.splice(from).filter((finding) => {
      if (keys.has(finding.key)) return false;
      keys.add(finding.key);
      return true;
    });
    findings.push(...own);
  }

  for (const sheet of input.stylesheets) {
    const text = withoutComments(sheet.text);
    for (const match of text.matchAll(
      /(?<![\w-])(--[\w-]+|[a-z][a-z-]*)\s*:\s*([^;{}\s][^;{}]*);/g,
    )) {
      const [, property = '', raw = ''] = match;
      const value = raw.trim();
      const line = text.slice(0, match.index).split('\n').length;
      for (const factor of offFactors(value)) {
        findings.push({
          file: sheet.file,
          line,
          rule: 'calc-factor',
          key: `calc-factor ${factor}`,
        });
      }
      if (property.startsWith('--')) {
        if (!property.startsWith('--tw-') && RAW_LOCAL.test(value))
          findings.push({
            file: sheet.file,
            line,
            rule: 'local-raw',
            key: `local-raw ${property} ${value.replace(/\s+/g, ' ')}`,
          });
        if (!/^--tw-(?:scale|rotate|translate|space)-/.test(property)) continue;
      }
      declaration(sheet.file, line, property, value);
    }
  }
  return findings;
};

// ---- the ratchet ---------------------------------------------------------------------

/** `{ file: { key: count } }`: what the allow-list holds, and what an audit found. */
export type Tally = Readonly<Record<string, Readonly<Record<string, number>>>>;

export const tally = (findings: readonly Finding[]): Tally => {
  // Maps, not objects: a file or a finding is any string, `__proto__` among them.
  const counted = new Map<string, Map<string, number>>();
  for (const finding of findings) {
    const file = counted.get(finding.file) ?? new Map<string, number>();
    counted.set(finding.file, file);
    file.set(finding.key, (file.get(finding.key) ?? 0) + 1);
  }
  const sorted = <T>(entries: Iterable<readonly [string, T]>): (readonly [string, T])[] =>
    [...entries].toSorted(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(
    sorted(counted).map(([file, keys]) => [file, Object.fromEntries(sorted(keys))]),
  );
};

/**
 * Where the audit and the allow-list disagree. More than listed is a new deviation, named with its lines; fewer is
 * a list that must shrink with the code, in the same change.
 */
export const allowListProblems = (
  findings: readonly Finding[],
  allowed: Tally,
): readonly string[] => {
  const found = tally(findings);
  const problems: string[] = [];
  const files = new Set([...Object.keys(found), ...Object.keys(allowed)]);
  for (const file of [...files].toSorted()) {
    const now = found[file] ?? {};
    const listed = allowed[file] ?? {};
    for (const key of new Set([...Object.keys(now), ...Object.keys(listed)])) {
      const count = now[key] ?? 0;
      const limit = listed[key] ?? 0;
      if (count > limit) {
        const lines = findings
          .filter((finding) => finding.file === file && finding.key === key)
          .map((finding) => String(finding.line));
        problems.push(
          `${file}:${lines.join(',')}  ${key}  is ${String(count)}, the allow-list holds ${String(limit)}: use a token on the scale (D-387)`,
        );
      } else if (count < limit) {
        problems.push(
          `${file}  ${key}  is ${String(count)} now: lower the allow-list from ${String(limit)} to ${String(count)}`,
        );
      }
    }
  }
  return problems;
};

/** Where `head` holds more than `base`: an allow-list that grew, which a change may never do. */
export const growth = (base: Tally, head: Tally): readonly string[] => {
  const grown: string[] = [];
  for (const [file, keys] of Object.entries(head)) {
    for (const [key, count] of Object.entries(keys)) {
      const before = base[file]?.[key] ?? 0;
      if (count > before) grown.push(`${file}  ${key}: ${String(before)} → ${String(count)}`);
    }
  }
  return grown;
};

/** `apps/web/scale-allowlist.json`: the uses counted per file, and the numeric constants lint lets through. */
export interface AllowList {
  readonly uses: Tally;
  /** `file NAME`: a module constant holding a bare number that lint refuses anywhere else (D-387). */
  readonly constants: readonly string[];
}

const isCounts = (value: unknown): value is Readonly<Record<string, number>> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((count) => Number.isInteger(count) && Number(count) > 0);

export const parseAllowList = (text: string): AllowList => {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null)
    throw new Error('scale-allowlist.json: not an object');
  const uses = 'uses' in parsed ? parsed.uses : undefined;
  const constants = 'constants' in parsed ? parsed.constants : undefined;
  if (
    typeof uses !== 'object' ||
    uses === null ||
    Array.isArray(uses) ||
    !Object.values(uses).every(isCounts)
  ) {
    throw new Error(
      'scale-allowlist.json: "uses" must map each file to { finding: count }, counts above zero',
    );
  }
  if (
    !Array.isArray(constants) ||
    !constants.every((entry) => typeof entry === 'string' && /^\S+ [A-Z][A-Z0-9_]*$/.test(entry))
  ) {
    throw new Error('scale-allowlist.json: "constants" must list "file NAME" entries');
  }
  const counted: Record<string, Readonly<Record<string, number>>> = {};
  for (const [file, keys] of Object.entries(uses)) if (isCounts(keys)) counted[file] = keys;
  return { uses: counted, constants: constants.filter((entry) => typeof entry === 'string') };
};
