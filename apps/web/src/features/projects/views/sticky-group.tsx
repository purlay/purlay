/**
 * The List's stuck heading (D-445, review S18): while a group's or a stage's rows scroll under the column heads, a copy of its
 * heading is held under them, so the rows on screen always say whose they are. It is one element outside the rows
 * (`WindowedRows`' `stuck`), hidden from assistive technology and out of the tab order, its chevron folding by pointer; the real
 * heading row stays in its place for the keys and a screen reader. Swapped only when the heading it holds changes.
 */
import type { Line } from './tree-lines';

/** For each line, the index of the heading it sits under (a group's or a stage's, itself for a heading), or -1 for none. */
export const headingsOf = (lines: readonly Line[]): Int32Array => {
  const headings = new Int32Array(lines.length);
  let heading = -1;
  lines.forEach((line, at) => {
    if (line.kind === 'group' || line.kind === 'stage') heading = at;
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
