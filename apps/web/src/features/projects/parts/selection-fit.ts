/**
 * How the bar for chosen rows fits its list (#2520). It gives up room in one order until everything fits: its actions leave from
 * the end into "⋯", those it keeps last; before them, where it says what could not be changed, the count gives way to that, as it
 * does on a phone (what stays chosen is exactly that). In the little an open panel leaves, a number alone stands for the words,
 * which head the menu of "⋯", and at the very last not even that. Clear and "⋯" never leave.
 *
 * What it says while a change runs folds nothing: it is drawn where the bar as it stands has the room (`waits`).
 */
import { firstThatFits, rowWidth } from './measured-fit';

export interface SelectionMeasures {
  /** The room the bar has, its own padding and the space at its sides taken off. */
  readonly room: number;
  /** The space at its two sides, which only the number takes. */
  readonly sides: number;
  /** The space between two of its parts, and between two of its actions. */
  readonly gap: number;
  readonly count: number;
  /** The number alone. */
  readonly number: number;
  readonly actions: readonly {
    readonly id: string;
    readonly width: number;
    /** In "⋯" only once all the others are. */
    readonly keeps: boolean;
    /** Into "⋯" before the others where the bar has no room for all (`first`), or there with any room (`always`). */
    readonly folds?: 'first' | 'always' | undefined;
  }[];
  readonly more: number;
  /** What could not be changed, with Retry; `null` while there is nothing to say. */
  readonly failure: number | null;
  /** What is said of a change on its way, in the place it takes: the count's, or what could not be changed's with Retry. */
  readonly wait: number | null;
  /** The line before Clear. */
  readonly line: number;
  readonly clear: number;
}

export interface SelectionFit {
  /** The actions in "⋯". */
  readonly folded: ReadonlySet<string>;
  /** Whether the count is drawn. */
  readonly counted: boolean;
  /** Whether what could not be changed is drawn, where there is any. */
  readonly told: boolean;
  /** Where neither is: whether a number stands for them, before "⋯" and Clear alone. */
  readonly tight: 'number' | 'bare' | null;
  /** Whether a change on its way is said in words. */
  readonly waits: boolean;
}

export const ALL_SHOWN: SelectionFit = {
  folded: new Set(),
  counted: true,
  told: true,
  tight: null,
  waits: true,
};

const widthOf = (m: SelectionMeasures, fit: SelectionFit): number => {
  if (fit.tight !== null)
    return rowWidth([...(fit.tight === 'number' ? [m.number] : []), m.more, m.clear], m.gap);
  const actions = m.actions.filter(({ id }) => !fit.folded.has(id)).map(({ width }) => width);
  if (fit.folded.size > 0) actions.push(m.more);
  return rowWidth(
    [
      ...(fit.counted ? [m.count] : []),
      rowWidth(actions, m.gap),
      ...(m.failure === null || !fit.told ? [] : [m.failure]),
      m.line,
      m.clear,
    ],
    m.gap,
  );
};

const alwaysFolded = (m: SelectionMeasures): string[] =>
  m.actions.filter(({ folds }) => folds === 'always').map(({ id }) => id);

/** Each step of the order after the roomiest, from there. */
function* narrower(m: SelectionMeasures): Generator<SelectionFit> {
  const folded = alwaysFolded(m);
  const fromTheEnd = m.actions.toReversed().filter(({ folds }) => folds !== 'always');
  const leaving = fromTheEnd.filter(({ keeps }) => !keeps);
  const first = leaving.filter(({ folds }) => folds === 'first');
  for (const { id } of [...first, ...leaving.filter(({ folds }) => folds === undefined)]) {
    folded.push(id);
    yield { ...ALL_SHOWN, folded: new Set(folded) };
  }
  const counted = m.failure === null;
  if (!counted) yield { ...ALL_SHOWN, folded: new Set(folded), counted };
  for (const { id } of fromTheEnd.filter(({ keeps }) => keeps)) {
    folded.push(id);
    yield { ...ALL_SHOWN, folded: new Set(folded), counted };
  }
  const unsaid = { folded: new Set(folded), counted: false, told: false, waits: false };
  yield { ...unsaid, tight: 'number' };
  yield { ...unsaid, tight: 'bare' };
}

/** Whether the words of a change on its way have room in the place they take, the bar otherwise as it stands. */
const hasRoomToWait = (m: SelectionMeasures, fit: SelectionFit): boolean => {
  if (m.wait === null) return true;
  const saying = m.failure === null ? { ...m, count: m.wait } : { ...m, failure: m.wait };
  return widthOf(saying, fit) <= m.room;
};

export const fitSelection = (m: SelectionMeasures): SelectionFit => {
  const fit = firstThatFits(
    { ...ALL_SHOWN, folded: new Set(alwaysFolded(m)) },
    narrower(m),
    (each) => widthOf(m, each) - (each.tight === null ? 0 : m.sides),
    m.room,
  );
  return { ...fit, waits: fit.tight === null && hasRoomToWait(m, fit) };
};

export const sameFit = (a: SelectionFit, b: SelectionFit): boolean =>
  a.counted === b.counted &&
  a.told === b.told &&
  a.tight === b.tight &&
  a.waits === b.waits &&
  a.folded.size === b.folded.size &&
  [...a.folded].every((id) => b.folded.has(id));
