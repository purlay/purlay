/**
 * How the bar for chosen rows fits its list (#2520). It gives up room in one order until everything fits: its actions leave from
 * the end into "⋯", but those it keeps; then, where it says what could not be changed, the count gives way to that, as it does on
 * a phone (what stays chosen is exactly that). Clear never leaves.
 */
import { firstThatFits, rowWidth } from './measured-fit';

export interface SelectionMeasures {
  /** The room the bar has, its own padding taken off. */
  readonly room: number;
  /** The space between two of its parts, and between two of its actions. */
  readonly gap: number;
  readonly count: number;
  readonly actions: readonly {
    readonly id: string;
    readonly width: number;
    /** Never in "⋯". */
    readonly keeps: boolean;
  }[];
  readonly more: number;
  /** What could not be changed, with Retry; `null` while there is nothing to say. */
  readonly failure: number | null;
  /** The line before Clear, and Clear. */
  readonly end: readonly number[];
}

export interface SelectionFit {
  /** The actions in "⋯". */
  readonly folded: ReadonlySet<string>;
  /** Whether the count is drawn. */
  readonly counted: boolean;
}

export const ALL_SHOWN: SelectionFit = { folded: new Set(), counted: true };

const widthOf = (m: SelectionMeasures, fit: SelectionFit): number => {
  const actions = m.actions.filter(({ id }) => !fit.folded.has(id)).map(({ width }) => width);
  if (fit.folded.size > 0) actions.push(m.more);
  return rowWidth(
    [
      ...(fit.counted ? [m.count] : []),
      rowWidth(actions, m.gap),
      ...(m.failure === null ? [] : [m.failure]),
      ...m.end,
    ],
    m.gap,
  );
};

/** Each step of the order after everything shown, from the roomiest. */
function* narrower(m: SelectionMeasures): Generator<SelectionFit> {
  const folded: string[] = [];
  for (const { id, keeps } of m.actions.toReversed()) {
    if (keeps) continue;
    folded.push(id);
    yield { folded: new Set(folded), counted: true };
  }
  if (m.failure !== null) yield { folded: new Set(folded), counted: false };
}

export const fitSelection = (m: SelectionMeasures): SelectionFit =>
  firstThatFits(ALL_SHOWN, narrower(m), (fit) => widthOf(m, fit), m.room);

export const sameFit = (a: SelectionFit, b: SelectionFit): boolean =>
  a.counted === b.counted &&
  a.folded.size === b.folded.size &&
  [...a.folded].every((id) => b.folded.has(id));
