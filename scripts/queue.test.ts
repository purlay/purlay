import { describe, expect, test } from 'bun:test';
import { render, stagesFor } from './queue-render';
import { boardIssue as issue } from './testing/board-issue';

const NOW = new Date('2026-11-18T12:00:00Z');

describe('stagesFor', () => {
  test('stages every open issue, an epic with none, and leaves out closed ones', () => {
    const stages = stagesFor([
      issue({ number: 1 }),
      issue({ number: 2, assignees: ['a'] }),
      issue({ number: 3, closingPullRequests: [9] }),
      issue({ number: 4, waitsOn: ['#1'] }),
      issue({ number: 5, type: 'Epic' }),
      issue({ number: 6, state: 'CLOSED' }),
    ]);
    expect([...stages]).toEqual([
      [1, 'Ready'],
      [2, 'In progress'],
      [3, 'In review'],
      [4, 'Backlog'],
      [5, null],
    ]);
  });
});

describe('render', () => {
  test('lists an issue in progress with who, where and how long it has been idle', () => {
    const text = render(
      [
        issue({
          number: 7,
          assignees: ['doancan'],
          labels: ['api', 'database'],
          updatedAt: '2026-11-15T12:00:00Z',
        }),
      ],
      NOW,
    );
    expect(text).toContain('IN PROGRESS (1)');
    expect(text).toContain('#7');
    expect(text).toContain('@doancan');
    expect(text).toContain('api database');
    expect(text).toContain('3d');
    expect(text).not.toContain('idle');
  });

  test('flags an issue in progress that has been quiet for 14 days', () => {
    const text = render(
      [issue({ number: 7, assignees: ['a'], updatedAt: '2026-11-04T12:00:00Z' })],
      NOW,
    );
    expect(text).toContain('14d idle');
  });

  test('names the pull request of an issue in review', () => {
    const text = render([issue({ number: 8, closingPullRequests: [41] })], NOW);
    expect(text).toContain('IN REVIEW (1)');
    expect(text).toContain('PR #41');
  });

  test('shows open issues with no milestone as unscheduled, ready and blocked apart', () => {
    const text = render(
      [issue({ number: 1 }), issue({ number: 2, waitsOn: ['#1', 'purlay/purlay-apple#5'] })],
      NOW,
    );
    expect(text).toContain('UNSCHEDULED READY (1)');
    expect(text).toContain('UNSCHEDULED BLOCKED (1)');
    expect(text).toContain('waiting on #1, purlay/purlay-apple#5');
  });

  test('puts the lowest open version first and calls it current', () => {
    const text = render(
      [issue({ number: 1, milestone: 'v0.10.0' }), issue({ number: 2, milestone: 'v0.4.0' })],
      NOW,
    );
    expect(text).toContain('Milestone v0.4.0');
    expect(text).toContain('READY IN v0.4.0 (1)');
    expect(text).not.toContain('#1 ');
  });

  test.each(['v0.x later', 'v0.4', 'v0.4.0 leftovers', 'Someday'])(
    'a milestone that is not a version (%s) is never the current one',
    (milestone) => {
      const later = issue({ number: 1, milestone });
      expect(render([later, issue({ number: 2, milestone: 'v0.20.0' })], NOW)).toContain(
        'Milestone v0.20.0 ',
      );
      expect(render([later], NOW)).toContain('Milestone (none)');
    },
  );

  test('a version whose milestone is closed is not the current one, and what is open in it is unscheduled', () => {
    const left = { milestone: 'v0.19.0', milestoneClosed: true };
    const text = render(
      [
        issue({ number: 1, ...left }),
        issue({ number: 2, ...left, waitsOn: ['#1'] }),
        issue({ number: 3, milestone: 'v0.20.0' }),
      ],
      NOW,
    );
    expect(text).toContain('Milestone v0.20.0 ');
    expect(text).toContain('UNSCHEDULED READY (1)\n  #1 ');
    expect(text).toContain('UNSCHEDULED BLOCKED (1)\n  #2 ');
  });

  test('lists what is ready with the most urgent first, and says the priority', () => {
    const text = render(
      [
        issue({ number: 1, milestone: 'v0.4.0', labels: ['web'] }),
        issue({ number: 2, milestone: 'v0.4.0', priority: 'Low' }),
        issue({ number: 3, milestone: 'v0.4.0', priority: 'Urgent', labels: ['api', 'ci'] }),
      ],
      NOW,
    );
    const rows = [...text.matchAll(/^ {2}#(\d+)/gm)].map((match) => Number(match[1]));
    expect(rows).toEqual([3, 2, 1]);
    expect(text).toContain('Urgent · api ci');
    expect(text).toMatch(/^ {8}web$/m);
  });

  test('says the effort beside the priority, the smallest first among equals', () => {
    const text = render(
      [
        issue({ number: 1, priority: 'High', effort: 'High', labels: ['web'] }),
        issue({ number: 2, priority: 'High', effort: 'Low', labels: ['api', 'ci'] }),
        issue({ number: 3, effort: 'Medium' }),
      ],
      NOW,
    );
    const rows = [...text.matchAll(/^ {8}(.*)$/gm)].map((match) => match[1]);
    expect(rows).toEqual([
      'High · Low effort · api ci',
      'High · High effort · web',
      'Medium effort',
    ]);
  });

  test('leaves out epics and closed issues', () => {
    const text = render(
      [issue({ number: 5, type: 'Epic' }), issue({ number: 6, state: 'CLOSED' })],
      NOW,
    );
    expect(text).not.toContain('#5');
    expect(text).not.toContain('#6');
  });
});
