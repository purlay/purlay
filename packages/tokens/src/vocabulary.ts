/**
 * Does the interface speak only the token vocabulary?
 *
 * Lint (`purlay/no-raw-visual-value`) refuses what can be seen in the syntax: a
 * hex colour, `w-[13px]`, a pixel in a `style`. It cannot see the rest, because
 * the rest is decided by Tailwind: `z-50`, `duration-300` and `border-2` are
 * ordinary-looking classes that Tailwind builds from a bare number whether or not
 * the theme has an opinion (`docs/spikes/design-tokens.md` measured exactly this),
 * and a typo like `bg-surfac-100` is an ordinary-looking class that builds to
 * nothing.
 *
 * So this asks Tailwind itself. It takes every class the application writes down,
 * compiles it against the real entry stylesheet, and fails when
 *
 * - **a class builds to nothing** — it is not in the vocabulary, or it is a typo,
 *   and either way it would silently do nothing in the browser; or
 * - **a class builds to a raw value** — a colour, a length, a duration or an
 *   unnamed number: the vocabulary was bypassed rather than extended.
 *
 * Where the classes are found is the other half of the design. Tailwind's own
 * scanner takes every word in every file, which makes the prose in a comment
 * ("border", "shadow") a class; that is right for building CSS and wrong for
 * judging code. Here a class is a string in a place that is *for* classes — a JSX
 * `className`, or an argument to `cn`/`clsx`/`cva` — found with the TypeScript
 * parser, so a finding names a file and a line.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { __unstable__loadDesignSystem } from 'tailwindcss';
import { scanSources } from './scan';

export interface ClassUse {
  readonly file: string;
  readonly line: number;
  readonly candidate: string;
  /** A class list assembled at runtime: neither Tailwind nor this check can know what it spells. */
  readonly dynamic?: true;
}

/** Classes that mark an element for a variant (`group-hover:`) and generate no CSS of their own. */
export const MARKERS = /^(?:group|peer)(?:\/[\w-]+)?$/;

/**
 * The classes one source file writes down, with where: the scanner (`scan.ts`) run on that file alone. The application
 * is scanned as a whole (`provenance.ts`), so a class list imported from another file is read there too.
 */
export const classesIn = (file: string, source: string): readonly ClassUse[] =>
  scanSources([{ file, text: source }]).classes;

// ---- what counts as a raw value, in Tailwind's output ------------------------------

const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color|color-mix)\(/i;
const LENGTH = /(?<![\w.-])-?\d*\.?\d+(?:px|rem|em|ch|ex|pt|cm|mm|in|pc|ms|s|deg|turn|rad)\b/;
const BEZIER = /cubic-bezier\(|steps\(/;
/** Properties whose unitless number is a visual decision. */
const NUMERIC_PROPERTIES = new Set(['z-index', 'opacity', 'font-weight', 'line-height']);
/** The one raw colour Tailwind uses for "no shadow here": fully transparent black. */
const ALLOWED = /#0000\b/g;

const isVar = (value: string): boolean => /^var\(--[\w-]+(?:,.*)?\)$/.test(value);

/** Declarations in the CSS Tailwind emits for one utility, including its nested variants. */
const utilityDeclarations = (css: string): readonly (readonly [string, string])[] => {
  // The pinned emitter appends detached registrations and keyframes after the utility's rules.
  // A full build puts them outside `@layer utilities`, where their initial values are not judged.
  const rules = css.replace(/^@(?:property|keyframes) [^\n]*\{\n[\s\S]*?^}\n?/gm, '');
  return [...rules.matchAll(/^\s*([a-z-]+)\s*:\s*([^;{}]+);/gm)].map((match) => [
    match[1] ?? '',
    (match[2] ?? '').trim(),
  ]);
};

export const rawValueIn = (property: string, value: string): string | undefined => {
  if (property.startsWith('--')) return undefined;
  if (isVar(value)) return undefined;
  const scrubbed = value.replace(ALLOWED, '');
  if (COLOUR.test(scrubbed)) return `a colour (${value})`;
  if (LENGTH.test(scrubbed)) return `a size or duration (${value})`;
  if (BEZIER.test(scrubbed)) return `an easing curve (${value})`;
  // Tailwind writes `opacity-50` as `50%`; the number is the same unnamed decision.
  // One way to read each number — `5`, `1.5`, `.5` — so a long run of digits cannot backtrack.
  const amount = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(%?)$/.exec(value);
  if (NUMERIC_PROPERTIES.has(property) && amount !== null) {
    const n = Number(amount[1]) / (amount[2] === '%' ? 100 : 1);
    if (property === 'opacity' && (n === 0 || n === 1)) return undefined;
    if (property === 'z-index' && n === 0) return undefined;
    return `an unnamed ${property} (${value})`;
  }
  return undefined;
};

/**
 * `@import` ids → files, resolved the way Node resolves a package: the
 * bundler's answer, without running the bundler.
 */
export const resolveStylesheet = (id: string): string => fileURLToPath(import.meta.resolve(id));

export interface VocabularyInput {
  /** The stylesheet the application imports: the real one, so the real vocabulary is judged. */
  readonly entry: string;
  /** Resolves `@import` ids to files, the way the bundler would. */
  readonly resolve: (id: string) => string;
  readonly classes: readonly ClassUse[];
}

/** One utility's declarations, as Tailwind builds them from the real stylesheet. */
export type Declarations = (candidate: string) => readonly (readonly [string, string])[];

/**
 * The real stylesheet's design system, asked one candidate at a time. The pinned Tailwind API loads the stylesheet
 * once and emits CSS separately for each candidate; its incremental `build` carries earlier utilities forward and
 * misattributes their diagnostics (#385).
 */
export const loadDeclarations = async (
  entry: string,
  resolve: (id: string) => string,
): Promise<Declarations> => {
  const design = await __unstable__loadDesignSystem(readFileSync(entry, 'utf8'), {
    base: entry.slice(0, entry.lastIndexOf('/')),
    loadStylesheet: (id) => {
      const path = resolve(id);
      return Promise.resolve({
        path,
        base: path.slice(0, path.lastIndexOf('/')),
        content: readFileSync(path, 'utf8'),
      });
    },
  });
  const built = new Map<string, readonly (readonly [string, string])[]>();
  return (candidate) => {
    const known = built.get(candidate);
    if (known !== undefined) return known;
    const [css] = design.candidatesToCss([candidate]);
    const declarations = utilityDeclarations(css ?? '');
    built.set(candidate, declarations);
    return declarations;
  };
};

/** What the vocabulary says of one class use: a typo, a raw value, a list assembled at runtime. */
export interface VocabularyFinding<Use extends ClassUse = ClassUse> {
  readonly use: Use;
  readonly verdict: 'unknown' | 'raw' | 'dynamic';
  readonly message: string;
}

export const judgeClasses = async <Use extends ClassUse>(
  input: VocabularyInput & { readonly classes: readonly Use[] },
): Promise<readonly VocabularyFinding<Use>[]> => {
  const found: VocabularyFinding<Use>[] = [];
  const judged = new Map<string, Omit<VocabularyFinding, 'use'> | undefined>();
  let declarationsOf: Declarations | undefined;
  const judge = async (candidate: string): Promise<Omit<VocabularyFinding, 'use'> | undefined> => {
    declarationsOf ??= await loadDeclarations(input.entry, input.resolve);
    const declarations = declarationsOf(candidate);
    if (declarations.length === 0)
      return {
        verdict: 'unknown',
        message: 'builds to nothing: not in the token vocabulary, or a typo',
      };
    for (const [property, value] of declarations) {
      const raw = rawValueIn(property, value);
      if (raw !== undefined)
        return { verdict: 'raw', message: `builds to ${raw} instead of a token` };
    }
    return undefined;
  };
  for (const use of input.classes) {
    if (use.dynamic === true) {
      found.push({
        use,
        verdict: 'dynamic',
        message:
          'is assembled at runtime: write each whole class so it can be checked (and so Tailwind can build it)',
      });
      continue;
    }
    if (MARKERS.test(use.candidate)) continue;
    if (!judged.has(use.candidate)) judged.set(use.candidate, await judge(use.candidate));
    const verdict = judged.get(use.candidate);
    if (verdict !== undefined) found.push({ use, ...verdict });
  }
  return found;
};

export const checkVocabulary = async (input: VocabularyInput): Promise<readonly string[]> =>
  (await judgeClasses(input)).map(
    ({ use, message }) => `${use.file}:${String(use.line)}  ${use.candidate}  ${message}`,
  );
