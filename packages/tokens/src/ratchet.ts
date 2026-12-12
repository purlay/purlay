/**
 * The debt list only shrinks, or moves toward the scale (D-387, D-399).
 *
 * `tokens:check` holds `scale-debt.json` to what the tokens have *now*; it cannot see that a change added a debt in the
 * same breath as listing it. This compares the list with the base branch's: a new entry is refused, and so is a value
 * that moved away from its ladder or no nearer it. A value that moves toward its step is what the list is for, so it
 * passes (a debt moved from 10 to 9px is nearer 8). Removing an entry is the end of a debt.
 *
 * `ratchet-cli.ts` reads the list from the base and from the tree: `bun run scale:ratchet origin/main`.
 */
import type { Model } from './model';
import { readDebt } from './scale';
import { readModel } from './scale-audit';

/** The list's path, and its text on the base branch and here; `undefined` where the base has none yet. */
export interface Lists {
  readonly debt: {
    readonly path: string;
    readonly base: string | undefined;
    readonly head: string;
  };
}

const nearest = (value: number, steps: readonly number[]): number =>
  Math.min(...steps.map((step) => Math.abs(step - value)));
const offGrid = (value: number, grid: number): number => {
  const rest = Math.abs(value) % grid;
  return Math.min(rest, grid - rest);
};

/** How far each part of a debt's value is from its ladder: one part for a token, size, line and tracking for a style. */
const distances = (model: Model, name: string, value: string): readonly number[] | undefined => {
  const { scale } = model;
  const parts = value.split(' / ').map((part) => Number.parseFloat(part));
  if (parts.some((part) => Number.isNaN(part))) return undefined;
  const [first = 0, line = 0, tracking = 0] = parts;
  const types = scale.type.steps.map((step) => step.size);
  const trackings = scale.type.steps.map((step) => step.tracking);
  if (parts.length === 3)
    return [nearest(first, types), offGrid(line, scale.spacing.base), nearest(tracking, trackings)];
  if (name.startsWith('text-')) return [nearest(first, types)];
  if (name.startsWith('leading-')) return [offGrid(first, scale.spacing.base)];
  if (name.startsWith('tracking-')) return [nearest(first, trackings)];
  if (name.startsWith('space-'))
    return [nearest(first, [0, ...scale.spacing.steps, scale.spacing.hairline])];
  if (name.startsWith('radius-')) return [nearest(first, [0, ...scale.radius])];
  if (name.startsWith('size-'))
    return [Math.min(offGrid(first, scale.sizeGrid), nearest(first, scale.spacing.steps))];
  if (name.startsWith('stroke-'))
    return [nearest(first, [0, ...scale.stroke.line, ...scale.stroke.icon])];
  if (name.startsWith('duration-'))
    return [nearest(first, [0, ...scale.duration.steps, ...scale.duration.stagger])];
  return undefined;
};

/** A move toward the scale: no part further from its ladder, and one part nearer. */
const towardScale = (model: Model, name: string, before: string, after: string): boolean => {
  const was = distances(model, name, before);
  const now = distances(model, name, after);
  if (was === undefined || now?.length !== was.length) return false;
  const tidy = (n: number): number => Math.round(n * 1000) / 1000;
  return (
    now.every((part, at) => tidy(part) <= tidy(was[at] ?? 0)) &&
    now.some((part, at) => tidy(part) < tidy(was[at] ?? 0))
  );
};

/** Every way the list grew against the base; none when it held, shrank or moved toward the scale. */
export const grown = (lists: Lists, model: Model = readModel()): readonly string[] => {
  const problems: string[] = [];
  const { debt } = lists;
  if (debt.base === undefined) return problems;
  const base = readDebt(debt.base);
  for (const [name, value] of Object.entries(readDebt(debt.head))) {
    const before = base[name];
    if (before === undefined) problems.push(`${debt.path}: a new debt, ${name} (${value})`);
    else if (before !== value && !towardScale(model, name, before, value))
      problems.push(`${debt.path}: ${name} moved from ${before} to ${value}, no nearer the scale`);
  }
  return problems;
};
