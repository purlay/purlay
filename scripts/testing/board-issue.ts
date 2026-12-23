import type { BoardIssue } from '../board-rules';

/** An open, untouched issue for the board's tests; a case names only what it is about. */
export const boardIssue = (over: Partial<BoardIssue> & { number: number }): BoardIssue => ({
  title: `issue ${String(over.number)}`,
  state: 'OPEN',
  type: null,
  priority: null,
  milestone: null,
  labels: [],
  assignees: [],
  waitsOn: [],
  closingPullRequests: [],
  updatedAt: '2026-11-18T00:00:00Z',
  ...over,
});
