/**
 * How the bar for chosen rows fits its list (#2520). It gives up room in one order until everything fits: its actions leave from
 * the end into "⋯", those it keeps last; before them, where it says what could not be changed, the count gives way to that, as it
 * does on a phone (what stays chosen is exactly that). In the little an open panel leaves, the count goes too, and at the very
 * last what could not be changed, which the toast has said. Clear and "⋯" never leave.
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
    /** In "⋯" only once all the others are. */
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
  /** Whether what could not be changed is drawn, where there is any. */
  readonly told: boolean;
}

export const ALL_SHOWN: SelectionFit = { folded: new Set(), counted: true, told: true };

const widthOf = (m: SelectionMeasures, fit: SelectionFit): number => {
  const actions = m.actions.filter(({ id }) => !fit.folded.has(id)).map(({ width }) => width);
  if (fit.folded.size > 0) actions.push(m.more);
  return rowWidth(
    [
      ...(fit.counted ? [m.count] : []),
      rowWidth(actions, m.gap),
      ...(m.failure === null || !fit.told ? [] : [m.failure]),
      ...m.end,
    ],
    m.gap,
  );
};

/** Each step of the order after everything shown, from the roomiest. */
function* narrower(m: SelectionMeasures): Generator<SelectionFit> {
  const folded: string[] = [];
  const fromTheEnd = m.actions.toReversed();
  for (const { id } of fromTheEnd.filter(({ keeps }) => !keeps)) {
    folded.push(id);
    yield { folded: new Set(folded), counted: true, told: true };
  }
  const counted = m.failure === null;
  if (!counted) yield { folded: new Set(folded), counted, told: true };
  for (const { id } of fromTheEnd.filter(({ keeps }) => keeps)) {
    folded.push(id);
    yield { folded: new Set(folded), counted, told: true };
  }
  if (counted) yield { folded: new Set(folded), counted: false, told: true };
  else yield { folded: new Set(folded), counted, told: false };
}

export const fitSelection = (m: SelectionMeasures): SelectionFit =>
  firstThatFits(ALL_SHOWN, narrower(m), (fit) => widthOf(m, fit), m.room);

export const sameFit = (a: SelectionFit, b: SelectionFit): boolean =>
  a.counted === b.counted &&
  a.told === b.told &&
  a.folded.size === b.folded.size &&
  [...a.folded].every((id) => b.folded.has(id));
