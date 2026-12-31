/**
 * The List's stuck heading (D-445, review S18): while a group's or a stage's rows scroll under the column heads, a copy of its
 * heading is held under them, so the rows on screen always say whose they are. It is one element outside the rows
 * (`WindowedRows`' `stuck`), hidden from assistive technology and out of the tab order, its chevron folding by pointer; the real
 * heading row stays in its place for the keys and a screen reader. Swapped only when the heading it holds changes.
 */
import type { WindowedStuck } from '../../../ui/held-headings';
import type { LineHeights } from './use-line-heights';
import type { Line } from './tree-lines';

/**
 * For each line, the index of the heading it sits under (a group's or a stage's, itself for a heading), or -1 for none: the
 * nearest one, a sub-group's too, or with `deepest` 1 the first level's alone.
 */
export const headingsOf = (lines: readonly Line[], deepest: 1 | 2 = 2): Int32Array => {
  const headings = new Int32Array(lines.length);
  let heading = -1;
  lines.forEach((line, at) => {
    if (line.kind === 'stage' || (line.kind === 'group' && line.level <= deepest)) heading = at;
    // Add stage closes the plan: no stage holds it.
    headings[at] = line.kind === 'add-stage' ? -1 : heading;
  });
  return headings;
};

/** The heading a line sits under, by its index, from `headingsOf`; none past the lines or under no heading. */
export const headingAt = (headings: Int32Array, index: number): number | null => {
  const heading = headings[index];
  return heading === undefined || heading < 0 ? null : heading;
};

/** The levels of headings held under the column heads: a group's or a stage's, and under it, in two levels, its sub-group's. */
export const heldLevels = (
  lines: readonly Line[],
  headings: Int32Array,
  { heading, subheading }: Pick<LineHeights, 'heading' | 'subheading'>,
): WindowedStuck['levels'] => {
  const isSub = (at: number | null): boolean => {
    const line = at === null ? undefined : lines[at];
    return line?.kind === 'group' && line.level === 2;
  };
  if (!lines.some((_, at) => isSub(at)))
    return [{ height: heading, headOf: (index) => headingAt(headings, index) }];
  const groups = headingsOf(lines, 1);
  return [
    { height: heading, headOf: (index) => headingAt(groups, index) },
    {
      height: subheading,
      headOf: (index): number | null => {
        const nearest = headingAt(headings, index);
        return isSub(nearest) ? nearest : null;
      },
    },
  ];
};
