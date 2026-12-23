/** An issue that an open pull request closes and nobody holds goes to the pull request's author (D-474, #2368). */
import { describe, expect, test } from 'bun:test';
import { authorRepairs, type ClosingPull, type Unassigned } from './board-authors-run';

const OWN = 'purlay/purlay';

const closes = (number: number, over = {}): ClosingPull['closes'][number] => ({
  number,
  repository: OWN,
  open: true,
  held: false,
  ...over,
});
const pull = (over: Partial<ClosingPull> = {}): ClosingPull => ({
  number: 50,
  author: 'ada',
  isBot: false,
  fromFork: false,
  createdAt: '2026-12-23T08:00:00Z',
  closes: [closes(5)],
  ...over,
});

const given = (pulls: readonly ClosingPull[], taken: readonly Unassigned[] = []): string[] => {
  const calls: string[] = [];
  const repairs = authorRepairs(pulls, OWN, {
    unassignedFrom: () => taken,
    assign: (issue, login) => calls.push(`${String(issue)} ${login}`),
  });
  for (const { run } of repairs) run();
  return calls;
};

describe('authorRepairs', () => {
  test('an issue nobody holds goes to the author, one somebody holds stays', () => {
    expect(given([pull({ closes: [closes(5), closes(6, { held: true })] })])).toEqual(['5 ada']);
  });
  test("another repository's issue of the same number, and a closed one, are left alone", () => {
    const elsewhere = closes(5, { repository: 'purlay/purlay-apple' });
    expect(given([pull({ closes: [elsewhere, closes(6, { open: false })] })])).toEqual([]);
  });
  test('a bot and a fork are given nothing', () => {
    expect(
      given([pull({ isBot: true }), pull({ fromFork: true }), pull({ author: null })]),
    ).toEqual([]);
  });
  test('of two pull requests that close it, the older one has it', () => {
    expect(given([pull({ number: 60, author: 'bo' }), pull({ number: 50 })])).toEqual(['5 ada']);
  });
  test('an author somebody took off since the pull request was opened is not put back', () => {
    const at = (login: string, when: string): Unassigned => ({ login, at: when });
    expect(given([pull()], [at('ada', '2026-12-23T09:00:00Z')])).toEqual([]);
    expect(given([pull()], [at('ada', '2026-12-23T07:00:00Z')])).toEqual(['5 ada']);
    expect(given([pull()], [at('bo', '2026-12-23T09:00:00Z')])).toEqual(['5 ada']);
  });
});
