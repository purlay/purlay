/**
 * How the views bar fits in its width (views spec §2, V17: labels first), measured on every resize and never a fixed count. It
 * gives up room in one order until everything fits: the Modified cluster tightens; saved views leave from the end into "N more";
 * then standard views that are not current show their icon only, from the end; then they leave, from the end. The first step
 * of that order that fits is taken, so the room left over is at most the next view's width, and the current view never leaves.
 */
export interface BarMeasures {
  /** The room the bar has. */
  readonly width: number;
  /** The space between two of its parts. */
  readonly gap: number;
  readonly standard: readonly {
    readonly id: string;
    readonly full: number;
    readonly compact: number;
  }[];
  readonly saved: readonly { readonly id: string; readonly full: number }[];
  readonly currentId: string;
  /** The current view's options chevron, beside its tab; 0 where it has none. */
  readonly option: number;
  /** The line between the standard and the saved views, with its margins. */
  readonly divider: number;
  /** "N more", measured with its widest words. */
  readonly more: number;
  /** "+"; 0 where it is not offered. */
  readonly add: number;
  /** Modified · Reset · Save view, whole and tightened; `null` while nothing is modified. */
  readonly cluster: { readonly full: number; readonly tight: number } | null;
}

export interface BarFit {
  readonly hidden: ReadonlySet<string>;
  readonly compact: ReadonlySet<string>;
  readonly tight: boolean;
}

const widthOf = (m: BarMeasures, fit: BarFit): number => {
  const parts: number[] = [];
  for (const view of m.standard) {
    if (fit.hidden.has(view.id)) continue;
    parts.push(fit.compact.has(view.id) ? view.compact : view.full);
  }
  const saved = m.saved.filter((view) => !fit.hidden.has(view.id));
  if (saved.length > 0) parts.push(m.divider, ...saved.map((view) => view.full));
  if (m.option > 0) parts.push(m.option);
  if (fit.hidden.size > 0) parts.push(m.more);
  if (m.add > 0) parts.push(m.add);
  if (m.cluster !== null) parts.push(fit.tight ? m.cluster.tight : m.cluster.full);
  return parts.reduce((sum, part) => sum + part, 0) + m.gap * Math.max(0, parts.length - 1);
};

/** Each step of the order, from the roomiest; the caller takes the first that fits. */
function* steps(m: BarMeasures): Generator<BarFit> {
  const hidden = new Set<string>();
  const compact = new Set<string>();
  let tight = false;
  const step = (): BarFit => ({ hidden: new Set(hidden), compact: new Set(compact), tight });
  yield step();
  if (m.cluster !== null) {
    tight = true;
    yield step();
  }
  const leaving = (ids: readonly string[]): readonly string[] =>
    ids.filter((id) => id !== m.currentId).reverse();
  for (const id of leaving(m.saved.map((view) => view.id))) {
    hidden.add(id);
    yield step();
  }
  const standard = leaving(m.standard.map((view) => view.id));
  for (const id of standard) {
    compact.add(id);
    yield step();
  }
  for (const id of standard) {
    compact.delete(id);
    hidden.add(id);
    yield step();
  }
}

export const fitBar = (m: BarMeasures): BarFit => {
  let last: BarFit | undefined;
  for (const fit of steps(m)) {
    if (widthOf(m, fit) <= m.width) return fit;
    last = fit;
  }
  // `steps` always yields at least the roomiest step; the narrowest is what is left when nothing fits.
  return last ?? { hidden: new Set(), compact: new Set(), tight: false };
};
