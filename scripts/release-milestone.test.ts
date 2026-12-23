/** A released version's milestone is closed when nothing is open in it (D-474). */
import { describe, expect, test } from 'bun:test';
import { finishedBy, type OpenMilestone } from './release-milestone-run';

const milestone = (title: string, openIssues = 0): OpenMilestone => ({
  number: title.length,
  title,
  openIssues,
});

describe('finishedBy', () => {
  test("a released version's milestone with nothing open in it is closed", () => {
    const done = milestone('v0.20.0');
    expect(finishedBy(['v0.20.0', 'v0.19.0'], [done])).toEqual({ close: [done], unfinished: [] });
  });

  test('one with an open issue stays open, and is said', () => {
    const left = milestone('v0.20.0', 2);
    expect(finishedBy(['v0.20.0'], [left])).toEqual({ close: [], unfinished: [left] });
  });

  test('a version that is not out, and a milestone that is no version, are left alone', () => {
    const later = [milestone('v0.21.0'), milestone('v0.x later'), milestone('v0.2.0', 1)];
    expect(finishedBy(['v0.20.0'], later)).toEqual({ close: [], unfinished: [] });
  });

  test('an earlier version whose last issue moved since is closed as well', () => {
    const earlier = milestone('v0.19.0');
    expect(finishedBy(['v0.20.0', 'v0.19.0'], [earlier]).close).toEqual([earlier]);
  });
});
