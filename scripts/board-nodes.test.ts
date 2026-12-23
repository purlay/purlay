/** Issue numbers repeat between the organization's repositories; only this repository's are ours to act on. */
import { describe, expect, test } from 'bun:test';
import {
  cardChanges,
  closersOf,
  everSetIn,
  issueOf,
  UNREADABLE_BLOCKER,
  waitsOnOf,
  type Card,
  type IssueRow,
  type PlanEvent,
} from './board-nodes';

const OWN = 'purlay/purlay';
const APPLE = 'purlay/purlay-apple';

describe('waitsOnOf', () => {
  test('names the open blockers, one of another repository in full, and drops the closed ones', () => {
    expect(
      waitsOnOf(
        [
          { number: 5, state: 'OPEN', repository: { nameWithOwner: OWN } },
          { number: 5, state: 'OPEN', repository: { nameWithOwner: APPLE } },
          { number: 6, state: 'CLOSED', repository: { nameWithOwner: OWN } },
          { number: 7, state: 'CLOSED', repository: { nameWithOwner: APPLE } },
        ],
        OWN,
      ),
    ).toEqual(['#5', `${APPLE}#5`]);
  });

  test('a blocker GitHub does not show keeps the issue waiting, and stops nothing', () => {
    expect(
      waitsOnOf([null, { number: 5, state: 'OPEN', repository: { nameWithOwner: OWN } }], OWN),
    ).toEqual(['a blocker that cannot be read', '#5']);
  });
});

describe('issueOf', () => {
  const row: IssueRow = {
    number: 5,
    title: 'A title',
    state: 'open',
    stateReason: null,
    createdAt: '2026-12-20T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
    type: 'Task',
    milestone: 'v0.20.0',
    milestoneState: 'open',
    labels: ['ci'],
    assignees: ['a'],
    fields: [
      { name: 'Start date', value: null },
      { name: 'Effort', value: 'High' },
      { name: 'Priority', value: 'Low' },
    ],
    openBlockers: 0,
    parentUrl: `https://api.github.com/repos/${OWN}/issues/7`,
  };

  test('takes each field by its name: Priority and Effort share the names of their values', () => {
    expect(issueOf(row, [], [50], OWN)).toEqual({
      number: 5,
      title: 'A title',
      state: 'OPEN',
      type: 'Task',
      priority: 'Low',
      effort: 'High',
      milestone: 'v0.20.0',
      milestoneClosed: false,
      labels: ['ci'],
      assignees: ['a'],
      waitsOn: [],
      parent: 7,
      closingPullRequests: [50],
      createdAt: '2026-12-20T00:00:00Z',
      openedAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-23T00:00:00Z',
    });
  });

  test('one opened again was opened then, and is as old as before', () => {
    const { createdAt, openedAt } = issueOf(row, [], [], OWN, '2026-12-22T00:00:00Z');
    expect([createdAt, openedAt]).toEqual(['2026-12-20T00:00:00Z', '2026-12-22T00:00:00Z']);
  });

  test('a field nobody set is none, and a closed issue is closed', () => {
    const issue = issueOf({ ...row, state: 'closed', fields: [] }, [], [], OWN);
    expect([issue.priority, issue.effort, issue.state]).toEqual([null, null, 'CLOSED']);
  });

  test('a closed milestone is told from an open one, and from none', () => {
    const closed = (milestoneState: IssueRow['milestoneState']): boolean =>
      issueOf({ ...row, milestoneState }, [], [], OWN).milestoneClosed;
    expect([closed('closed'), closed('open'), closed(null)]).toEqual([true, false, false]);
  });

  test('an issue GitHub counts an open blocker of waits, even if the blocker is not named', () => {
    const blocked = { ...row, openBlockers: 1 };
    expect(issueOf(blocked, [], [], OWN).waitsOn).toEqual([UNREADABLE_BLOCKER]);
    expect(issueOf(blocked, ['#9'], [], OWN).waitsOn).toEqual(['#9']);
  });

  test("another repository's parent of the same number is not ours", () => {
    const parentUrl = `https://api.github.com/repos/${APPLE}/issues/7`;
    expect(issueOf({ ...row, parentUrl }, [], [], OWN).parent).toBeNull();
    expect(issueOf({ ...row, parentUrl: null }, [], [], OWN).parent).toBeNull();
  });
});

describe('closersOf', () => {
  test("lists each issue's pull requests, and none for another repository's issue of the same number", () => {
    const closes = (
      ...issues: [string, number][]
    ): { nodes: { number: number; repository: { nameWithOwner: string } }[] } => ({
      nodes: issues.map(([nameWithOwner, number]) => ({ number, repository: { nameWithOwner } })),
    });
    const closers = closersOf(
      [
        { number: 50, closingIssuesReferences: closes([OWN, 1], [APPLE, 2]) },
        { number: 51, closingIssuesReferences: closes([OWN, 1], [OWN, 3]) },
      ],
      OWN,
    );
    expect([...closers]).toEqual([
      [1, [50, 51]],
      [3, [51]],
    ]);
  });
});

describe('cardChanges', () => {
  const card = (over: Partial<Card>): Card => ({
    item: 'card',
    repository: OWN,
    number: 5,
    closed: false,
    status: null,
    ...over,
  });

  test("another repository's card of the same number is left alone, and ours is added", () => {
    const theirs = card({ item: 'theirs', repository: APPLE, status: 'Backlog' });
    expect(cardChanges([theirs], new Map([[5, 'Ready']]), OWN)).toEqual([
      { kind: 'add', number: 5, want: 'Ready' },
    ]);
  });
  test("another repository's closed card is not ours to call done", () => {
    expect(cardChanges([card({ repository: APPLE, closed: true })], new Map(), OWN)).toEqual([]);
  });
  test('a card that shows its stage is left alone, and one that does not is set', () => {
    const stages = new Map([[5, 'In progress' as const]]);
    expect(cardChanges([card({ status: 'In progress' })], stages, OWN)).toEqual([]);
    expect(cardChanges([card({ status: 'Ready' })], stages, OWN)).toEqual([
      { kind: 'set', item: 'card', want: 'In progress' },
    ]);
  });
  test('a closed issue is Done, whatever its card said', () => {
    expect(cardChanges([card({ closed: true, status: 'In review' })], new Map(), OWN)).toEqual([
      { kind: 'set', item: 'card', want: 'Done' },
    ]);
  });
  test('an issue made an epic loses the stage its card still shows', () => {
    const stages = new Map([[5, null]]);
    expect(cardChanges([card({ status: 'In progress' })], stages, OWN)).toEqual([
      { kind: 'clear', item: 'card' },
    ]);
    expect(cardChanges([card({ status: null })], stages, OWN)).toEqual([]);
  });
  test('an epic the board does not hold is added too, with no stage', () => {
    expect(cardChanges([], new Map([[5, null]]), OWN)).toEqual([
      { kind: 'add', number: 5, want: null },
    ]);
  });
  test('a card of an issue opened after the issues were read is left for the next run', () => {
    expect(cardChanges([card({ number: 9, status: 'Ready' })], new Map(), OWN)).toEqual([]);
  });
});

describe('everSetIn', () => {
  const field = (kind: string, name?: string): PlanEvent => ({
    __typename: `IssueField${kind}Event`,
    issueField: name === undefined ? null : { name },
  });

  test('a value given, changed or taken off each say that the field had one', () => {
    expect(everSetIn([])).toEqual([]);
    expect(everSetIn([field('Added', 'Priority'), field('Removed', 'Priority')])).toEqual([
      'priority',
    ]);
    expect(everSetIn([field('Changed', 'Effort')])).toEqual(['effort']);
    expect(everSetIn([{ __typename: 'DemilestonedEvent' }])).toEqual(['milestone']);
    expect(everSetIn([{ __typename: 'MilestonedEvent' }])).toEqual(['milestone']);
  });
  test('another field of the organization is neither', () => {
    expect(everSetIn([field('Added', 'Start date')])).toEqual([]);
  });
  test('an event that cannot be read may be of any field, so none it can be of is given a default', () => {
    expect(everSetIn([field('Added')])).toEqual(['priority', 'effort']);
    expect(everSetIn([null])).toEqual(['priority', 'effort', 'milestone']);
  });
});
