/** What an issue nobody planned is given, called a default, and never given twice (D-474). */
import { describe, expect, test } from 'bun:test';
import type { BoardIssue } from './board-rules';
import { defaultsFor, givenIn, givenLines, withDefaults, type Field } from './issue-defaults';
import { boardIssue, weighedIssue } from './testing/board-issue';

const NOW = new Date('2026-12-23T04:41:00Z');
const OLD = '2026-12-20T00:00:00Z';
const VERSIONS = ['v0.20.0', 'v0.21.0', 'v0.22.0'];

const wanted = (
  issue: BoardIssue,
  everSet: readonly Field[] = [],
  others: readonly BoardIssue[] = [],
  released: readonly string[] = [],
): object =>
  defaultsFor(issue, {
    all: new Map([issue, ...others].map((each) => [each.number, each])),
    versions: VERSIONS,
    released,
    everSet,
    now: NOW,
  });
const bare = (over = {}): BoardIssue =>
  boardIssue({ number: 1, type: 'Bug', createdAt: OLD, ...over });

describe('defaultsFor', () => {
  test('an empty priority and effort are Medium, and the version is the one after the current', () => {
    expect(wanted(bare())).toEqual({ priority: 'Medium', effort: 'Medium', milestone: 'v0.21.0' });
  });
  test('an epic is always High effort (CONTRIBUTING §7)', () => {
    expect(wanted(bare({ type: 'Epic' }))).toMatchObject({ effort: 'High' });
  });
  test('a value somebody gave stays, one the lists do not know too', () => {
    const own = weighedIssue({ number: 1, createdAt: OLD, milestone: 'v0.20.0' });
    expect(wanted(own)).toEqual({});
    expect(wanted({ ...own, priority: 'Someday', milestone: 'v0.x later' })).toEqual({});
  });
  test('a field that ever had a value is not given one: whoever cleared it meant to', () => {
    expect(wanted(bare(), ['priority', 'milestone'])).toEqual({ effort: 'Medium' });
    expect(wanted(bare(), ['priority', 'effort', 'milestone'])).toEqual({});
  });
  test('an issue of the last day is left to whoever is still filling it in', () => {
    expect(wanted(bare({ createdAt: '2026-12-22T04:41:01Z' }))).toEqual({});
    expect(wanted(bare({ createdAt: '2026-12-22T04:41:00Z' }))).not.toEqual({});
  });
  test('a version that contradicts a blocker or the parent is not guessed', () => {
    const later = boardIssue({ number: 2, milestone: 'v0.22.0' });
    expect(wanted(bare({ waitsOn: ['#2'] }), [], [later])).not.toHaveProperty('milestone');
    const whole = boardIssue({ number: 3, milestone: 'v0.20.0' });
    expect(wanted(bare({ parent: 3 }), [], [whole])).not.toHaveProperty('milestone');
  });
  test('nor is one that contradicts what waits on the issue, or a part of it', () => {
    const waiting = boardIssue({ number: 2, milestone: 'v0.20.0', waitsOn: ['#1'] });
    expect(wanted(bare(), [], [waiting])).toEqual({ priority: 'Medium', effort: 'Medium' });
    expect(wanted(bare(), [], [{ ...waiting, milestone: 'v0.21.0' }])).toHaveProperty('milestone');
    const part = boardIssue({ number: 3, milestone: 'v0.22.0', parent: 1 });
    expect(wanted(bare(), [], [part])).not.toHaveProperty('milestone');
  });
  test('a plan of others that could not be kept before is not held against it', () => {
    const later = boardIssue({ number: 3, milestone: 'v0.22.0' });
    const torn = boardIssue({ number: 2, milestone: 'v0.21.0', waitsOn: ['#1', '#3'] });
    expect(wanted(bare(), [], [torn, later])).toMatchObject({ milestone: 'v0.21.0' });
  });
  test('a version that is out is neither guessed nor under way, though its milestone is still open', () => {
    expect(wanted(bare(), [], [], ['v0.20.0'])).toMatchObject({ milestone: 'v0.22.0' });
    expect(wanted(bare(), [], [], ['v0.21.0'])).toMatchObject({ milestone: 'v0.22.0' });
  });
  test('with no version after the current one there is none to guess', () => {
    const issue = bare();
    expect(
      defaultsFor(issue, {
        all: new Map(),
        versions: ['v0.20.0'],
        released: [],
        everSet: [],
        now: NOW,
      }),
    ).toEqual({ priority: 'Medium', effort: 'Medium' });
  });
  test('a patch is never guessed, nor taken for the version under way', () => {
    const among = (versions: readonly string[]): object =>
      defaultsFor(bare(), { all: new Map(), versions, released: [], everSet: [], now: NOW });
    expect(among(['v0.20.0', 'v0.20.1', 'v0.21.0'])).toMatchObject({ milestone: 'v0.21.0' });
    // v0.20.0 is out: v0.21.0 is under way, and full.
    expect(among(['v0.20.1', 'v0.21.0', 'v0.22.0'])).toMatchObject({ milestone: 'v0.22.0' });
  });
  test('a version that is closed is the release’s to hand over, not an empty field', () => {
    const left = weighedIssue({
      number: 1,
      createdAt: OLD,
      milestone: 'v0.19.0',
      milestoneClosed: true,
    });
    expect(wanted(left)).toEqual({});
  });
});

describe('what the note remembers', () => {
  const given = { priority: 'Medium', milestone: 'v0.21.0' };

  test('is read back from its own lines', () => {
    const issue = withDefaults(bare(), given);
    expect(givenIn(givenLines(issue, given).join('\n'))).toEqual(given);
    expect(givenIn('a note with none')).toEqual({});
    expect(givenLines(issue, {})).toEqual([]);
  });
  test('is called a default while it stands, and no longer once a person chose', () => {
    const lines = givenLines(withDefaults(bare(), given), given).join('\n');
    expect(lines).toContain('- Priority: Medium (a default)');
    expect(lines).toContain('- Version: v0.21.0 (a default)');
    const chosen = givenLines(bare({ priority: 'High', milestone: 'v0.21.0' }), given).join('\n');
    expect(chosen).not.toContain('- Priority');
    expect(chosen).toContain('- Version');
    expect(givenIn(chosen)).toEqual(given);
  });
});
