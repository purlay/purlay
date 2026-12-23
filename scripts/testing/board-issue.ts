import type { BoardIssue } from '../board-rules';

type Case = Partial<BoardIssue> & { number: number };

/** An open, untouched issue for the board's tests; a case names only what it is about. */
export const boardIssue = (over: Case): BoardIssue => ({
  title: `issue ${String(over.number)}`,
  state: 'OPEN',
  type: null,
  priority: null,
  effort: null,
  milestone: null,
  milestoneClosed: false,
  labels: [],
  assignees: [],
  waitsOn: [],
  parent: null,
  closingPullRequests: [],
  createdAt: '2026-11-18T00:00:00Z',
  openedAt: over.createdAt ?? '2026-11-18T00:00:00Z',
  updatedAt: '2026-11-18T00:00:00Z',
  ...over,
});

/** The same with a priority and an effort, without which nobody may claim it. */
export const weighedIssue = (over: Case): BoardIssue =>
  boardIssue({ priority: 'Medium', effort: 'Medium', ...over });
