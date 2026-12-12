/**
 * The judgements that need the whole model rather than one token: is every pair
 * in `pairs.ts` readable in every theme, and has every colour been given a
 * contrast decision? Separate from `parseTokens` because a file can be well formed
 * and still be unreadable — and the two failures want different words.
 */
import { contrastRatio } from './contrast';
import type { Exception, HardFinding } from './exceptions';
import type { Model } from './model';
import { EXEMPT, PAIRS, type Pair } from './pairs';

/** A pair in one theme, measured: the ratio, or why it has none. */
interface Measured {
  readonly pair: Pair;
  readonly theme: string;
  readonly ratio?: number;
  readonly problem?: string;
}

const measure = (model: Model): readonly Measured[] => {
  const byName = new Map(model.colors.map((color) => [color.name, color]));
  const measured: Measured[] = [];
  for (const pair of PAIRS) {
    for (const theme of model.themes) {
      if (pair.theme !== undefined && pair.theme !== theme.id) continue;
      const foreground = byName.get(pair.foreground)?.resolved[theme.id];
      const background = byName.get(pair.background)?.resolved[theme.id];
      if (foreground === undefined || background === undefined) {
        measured.push({
          pair,
          theme: theme.id,
          problem: `pairs.ts names ${pair.foreground} on ${pair.background}, and tokens.json lacks one of them`,
        });
        break;
      }
      try {
        measured.push({ pair, theme: theme.id, ratio: contrastRatio(foreground, background) });
      } catch (error) {
        measured.push({
          pair,
          theme: theme.id,
          problem: `${pair.foreground} on ${pair.background} (${theme.id}): ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  }
  return measured;
};

/** A pair's content key: what an exception names. */
const siteOf = ({ pair, theme }: Measured): string =>
  `contrast ${pair.foreground} on ${pair.background} (${theme})`;

const underFloor = (one: Measured): boolean =>
  one.pair.tier !== 'surface' && one.ratio !== undefined && one.ratio < one.pair.minimum;

/** Every pair under its accessibility floor (4.5 text, 3 a boundary or a ring), as the contrast gate's findings. */
export const contrastFindings = (model: Model): readonly HardFinding[] =>
  measure(model)
    .filter(underFloor)
    .map((one) => ({ gate: 'contrast', site: siteOf(one), where: 'packages/tokens/src/pairs.ts' }));

/**
 * The taste a pair holds, measured: a surface under its step, an edge past its ceiling. Reported by
 * `design:report`, never refused (D-399).
 */
export const pairReport = (model: Model): readonly string[] =>
  measure(model).flatMap((one) => {
    const { pair, theme, ratio } = one;
    if (ratio === undefined) return [];
    const said = `${pair.foreground} on ${pair.background} (${theme}) is ${ratio.toFixed(2)}:1`;
    const lines: string[] = [];
    if (pair.tier === 'surface' && ratio < pair.minimum)
      lines.push(`${said}, its step is ${String(pair.minimum)}:1 — ${pair.why}`);
    if (pair.maximum !== undefined && ratio > pair.maximum)
      lines.push(`${said}, at most ${String(pair.maximum)}:1 — ${pair.why}`);
    return lines;
  });

/**
 * Every pair readable in every theme (a pair under its floor fails unless a named contrast exception covers it), and
 * every colour decided.
 */
export const audit = (model: Model, exceptions: readonly Exception[] = []): readonly string[] => {
  const problems: string[] = [];
  const byName = new Map(model.colors.map((color) => [color.name, color]));
  const excepted = new Set(
    exceptions.filter((one) => one.gate === 'contrast').flatMap((one) => one.sites),
  );
  for (const one of measure(model)) {
    if (one.problem !== undefined) problems.push(one.problem);
    else if (underFloor(one) && !excepted.has(siteOf(one)))
      problems.push(
        `${one.pair.foreground} on ${one.pair.background} (${one.theme}) is ${(one.ratio ?? 0).toFixed(2)}:1, needs ${String(one.pair.minimum)}:1 — ${one.pair.why}`,
      );
  }

  const judged = new Set<string>(Object.keys(EXEMPT));
  for (const pair of PAIRS) {
    judged.add(pair.foreground);
    judged.add(pair.background);
  }
  for (const color of model.colors) {
    if (!judged.has(color.name)) {
      problems.push(
        `colour "${color.name}" has no contrast decision: add it to a pair or to EXEMPT in pairs.ts`,
      );
    }
  }
  for (const name of Object.keys(EXEMPT)) {
    if (!byName.has(name)) problems.push(`EXEMPT names "${name}", which is not a colour token`);
  }
  return problems;
};
