import { describe, expect, test } from 'bun:test';
import {
  byPriority,
  claimRefusal,
  idleDays,
  isEpic,
  sameAreaInProgress,
  stageOf,
  type BoardIssue,
} from './board-rules';
import { boardIssue as issue, weighedIssue } from './testing/board-issue';

const world = (...issues: BoardIssue[]): ReadonlyMap<number, BoardIssue> =>
  new Map(issues.map((i) => [i.number, i]));

describe('isEpic', () => {
  test("is the issue's type, not its labels or its title", () => {
    expect(isEpic(issue({ number: 1, type: 'Epic' }))).toBe(true);
    expect(isEpic(issue({ number: 2, type: 'Feature', title: 'Epic: x', labels: ['epic'] }))).toBe(
      false,
    );
    expect(isEpic(issue({ number: 3 }))).toBe(false);
  });
});

describe('stageOf', () => {
  test('an open pull request that closes it is In review, even assigned and blocked', () => {
    const i = issue({ number: 1, waitsOn: ['#9'], assignees: ['a'], closingPullRequests: [50] });
    expect(stageOf(i)).toBe('In review');
  });
  test('an assignee makes it In progress, even when blocked', () => {
    expect(stageOf(issue({ number: 1, waitsOn: ['#9'], assignees: ['a'] }))).toBe('In progress');
  });
  test('an open blocker makes it Backlog', () => {
    expect(stageOf(issue({ number: 1, waitsOn: ['purlay/purlay-apple#9'] }))).toBe('Backlog');
  });
  test('an issue that waits on nothing is Ready', () => {
    expect(stageOf(issue({ number: 1 }))).toBe('Ready');
  });
});

describe('byPriority', () => {
  const order = (...issues: BoardIssue[]): number[] => issues.sort(byPriority).map((i) => i.number);

  test('the most urgent comes first, and an issue with no priority last', () => {
    expect(
      order(
        issue({ number: 1 }),
        issue({ number: 2, priority: 'Low' }),
        issue({ number: 3, priority: 'Medium' }),
        issue({ number: 4, priority: 'High' }),
        issue({ number: 5, priority: 'Urgent' }),
      ),
    ).toEqual([5, 4, 3, 2, 1]);
  });
  test('of one priority the smallest comes first, and an effort nobody set last', () => {
    expect(
      order(
        issue({ number: 1, priority: 'High' }),
        issue({ number: 2, priority: 'High', effort: 'High' }),
        issue({ number: 3, priority: 'High', effort: 'Medium' }),
        issue({ number: 4, priority: 'High', effort: 'Low' }),
      ),
    ).toEqual([4, 3, 2, 1]);
  });
  test('a small issue does not pass a more urgent one', () => {
    expect(
      order(
        issue({ number: 1, priority: 'Low', effort: 'Low' }),
        issue({ number: 2, priority: 'Urgent', effort: 'High' }),
      ),
    ).toEqual([2, 1]);
  });
  test('issues of one priority and one effort keep the order they were opened in', () => {
    expect(
      order(
        issue({ number: 12, priority: 'High' }),
        issue({ number: 7, priority: 'High' }),
        issue({ number: 3 }),
        issue({ number: 2 }),
      ),
    ).toEqual([7, 12, 2, 3]);
  });
  test('a value the organization adds later sorts after the known ones, not before', () => {
    expect(
      order(issue({ number: 1, priority: 'Someday' }), issue({ number: 2, priority: 'Low' })),
    ).toEqual([2, 1]);
  });
});

describe('claimRefusal', () => {
  test('a free issue may be claimed', () => {
    const i = weighedIssue({ number: 1, labels: ['api'] });
    expect(claimRefusal(i, world(i), 'me')).toBeNull();
  });
  test.each([
    [{ priority: null }, 'a priority (Urgent, High, Medium or Low)'],
    [{ effort: null }, 'an effort (Low, Medium or High)'],
    [
      { priority: null, effort: null },
      'a priority (Urgent, High, Medium or Low) and an effort (Low, Medium or High)',
    ],
    [{ effort: 'Huge' }, 'an effort (Low, Medium or High)'],
  ])(
    'an issue nobody weighed is refused, and what it lacks and where that is set are named: %o',
    (over, lacks) => {
      const i = weighedIssue({ number: 1, ...over });
      expect(claimRefusal(i, world(i), 'me')?.reason).toBe(
        `#1 still needs ${lacks}, set in the right-hand column of the issue's page`,
      );
    },
  );
  test('an issue already held by me is accepted again', () => {
    const i = issue({ number: 1, assignees: ['me'] });
    expect(claimRefusal(i, world(i), 'me')).toBeNull();
  });
  test('a closed issue is refused', () => {
    const i = issue({ number: 1, state: 'CLOSED' });
    expect(claimRefusal(i, world(i), 'me')?.reason).toContain('closed');
  });
  test('an epic is refused', () => {
    const i = issue({ number: 1, type: 'Epic' });
    expect(claimRefusal(i, world(i), 'me')?.reason).toContain('epic');
  });
  test('an issue held by someone else is refused and names them', () => {
    const i = issue({ number: 1, assignees: ['gorke'] });
    expect(claimRefusal(i, world(i), 'me')?.reason).toContain('gorke');
  });
  test('an issue an open pull request already closes is refused and names the pull request', () => {
    const i = issue({ number: 1, closingPullRequests: [77] });
    expect(claimRefusal(i, world(i), 'me')?.reason).toContain('#77');
  });
  test('an issue that waits on open issues is refused and names them', () => {
    const i = issue({ number: 1, waitsOn: ['#9', 'purlay/purlay-apple#12'] });
    expect(claimRefusal(i, world(i), 'me')?.reason).toContain('#9, purlay/purlay-apple#12');
  });
  test('a second database issue is refused while one is in progress', () => {
    const running = issue({ number: 2, labels: ['database'], assignees: ['gorke'] });
    const i = weighedIssue({ number: 1, labels: ['database', 'api'] });
    expect(claimRefusal(i, world(i, running), 'me')?.reason).toContain('#2');
  });
  test('a database issue is free while another database issue is only Ready', () => {
    const waiting = issue({ number: 2, labels: ['database'] });
    const i = weighedIssue({ number: 1, labels: ['database'] });
    expect(claimRefusal(i, world(i, waiting), 'me')).toBeNull();
  });
  test('work under way in the same area stops nobody unless it is the database', () => {
    const running = issue({ number: 2, labels: ['web'], assignees: ['gorke'] });
    const i = weighedIssue({ number: 1, labels: ['web'] });
    expect(claimRefusal(i, world(i, running), 'me')).toBeNull();
  });
});

describe('sameAreaInProgress', () => {
  test('lists only in-progress issues that share an area label, not itself', () => {
    const self = issue({ number: 1, labels: ['api'], assignees: ['me'] });
    const same = issue({ number: 2, labels: ['api', 'testing'], assignees: ['gorke'] });
    const other = issue({ number: 3, labels: ['web'], assignees: ['gorke'] });
    const idle = issue({ number: 4, labels: ['api'] });
    expect(sameAreaInProgress(self, world(self, same, other, idle)).map((i) => i.number)).toEqual([
      2,
    ]);
  });
  test.each(['chat', 'testing'])(
    '%s is not an area and makes no two issues neighbours',
    (label) => {
      const self = issue({ number: 1, labels: [label] });
      const other = issue({ number: 2, labels: [label, 'web'], assignees: ['gorke'] });
      expect(sameAreaInProgress(self, world(self, other))).toEqual([]);
    },
  );
});

describe('idleDays', () => {
  test('counts whole days since the last update', () => {
    const i = issue({ number: 1, updatedAt: '2026-11-01T12:00:00Z' });
    expect(idleDays(i, new Date('2026-11-18T11:59:00Z'))).toBe(16);
  });
});
