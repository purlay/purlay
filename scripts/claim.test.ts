import { describe, expect, test } from 'bun:test';
import type { BoardIssue } from './board-rules';
import { branchHint, claim, release, type ClaimPorts, type ClaimResult } from './claim-run';
import { weighedIssue as issue } from './testing/board-issue';

const reasonOf = (result: ClaimResult): string => (result.ok ? '' : result.reason);
const noticesOf = (result: ClaimResult): string[] => (result.ok ? result.notices : []);

type FakePorts = ClaimPorts & { readonly calls: string[] };

/**
 * Fake ports over a list of issues. `meanwhile` runs right after my assignment lands and may
 * change the assignees: it plays what another person's claim did in between.
 */
const fake = (
  issues: BoardIssue[],
  meanwhile?: (current: readonly string[]) => string[],
): FakePorts => {
  const calls: string[] = [];
  const read = (n: number): BoardIssue => {
    const found = issues.find((i) => i.number === n);
    if (found === undefined) throw new Error(`no issue ${String(n)}`);
    return found;
  };
  const write = (n: number, assignees: readonly string[]): void => {
    issues.splice(issues.indexOf(read(n)), 1, { ...read(n), assignees });
  };
  return {
    calls,
    me: 'me',
    all: () => new Map(issues.map((i) => [i.number, i])),
    one: read,
    assign: (n, user): void => {
      calls.push(`assign ${String(n)} ${user}`);
      write(n, [...read(n).assignees, user]);
      if (meanwhile) write(n, meanwhile(read(n).assignees));
    },
    unassign: (n, user): void => {
      calls.push(`unassign ${String(n)} ${user}`);
      write(
        n,
        read(n).assignees.filter((a) => a !== user),
      );
    },
  };
};

describe('claim', () => {
  test('assigns a free issue to me and names the work already under way beside it', () => {
    const p = fake([
      issue({ number: 1, labels: ['api'] }),
      issue({ number: 2, labels: ['api'], assignees: ['gorke'] }),
    ]);
    const result = claim(1, p);
    expect(result.ok).toBe(true);
    expect(p.calls).toEqual(['assign 1 me']);
    expect(noticesOf(result).join('\n')).toContain('#2');
  });

  test('a refusal assigns nothing', () => {
    const p = fake([issue({ number: 1, assignees: ['gorke'] })]);
    const result = claim(1, p);
    expect(result.ok).toBe(false);
    expect(reasonOf(result)).toContain('@gorke');
    expect(p.calls).toEqual([]);
  });

  test('an issue nobody weighed is refused, and assigned to nobody', () => {
    const p = fake([issue({ number: 1, effort: null })]);
    expect(reasonOf(claim(1, p))).toContain('an effort');
    expect(p.calls).toEqual([]);
  });

  test('claiming what I already hold changes nothing', () => {
    const p = fake([issue({ number: 1, assignees: ['me'] })]);
    expect(claim(1, p).ok).toBe(true);
    expect(p.calls).toEqual([]);
  });

  test('a blocker closed since the list was read no longer refuses', () => {
    const p = fake([issue({ number: 1 })]);
    // The list the script holds is stale: it still shows #1 waiting. `one` is the fresh read.
    const stale: ClaimPorts = {
      ...p,
      all: () => new Map([[1, issue({ number: 1, waitsOn: ['#9'] })]]),
    };
    expect(claim(1, stale).ok).toBe(true);
  });

  test('a blocker added since the list was read refuses, and assigns nothing', () => {
    const p = fake([issue({ number: 1, waitsOn: ['#9'] })]);
    const stale: ClaimPorts = { ...p, all: () => new Map([[1, issue({ number: 1 })]]) };
    expect(reasonOf(claim(1, stale))).toContain('#9');
    expect(p.calls).toEqual([]);
  });

  test('when somebody else was assigned first, I back off and leave nothing of mine', () => {
    const p = fake([issue({ number: 1 })], () => ['gorke', 'me']);
    const result = claim(1, p);
    expect(result.ok).toBe(false);
    expect(reasonOf(result)).toContain('@gorke');
    expect(p.calls).toEqual(['assign 1 me', 'unassign 1 me']);
    expect(p.one(1).assignees).toEqual(['gorke']);
  });

  test('when somebody else is assigned beside me, I back off even if I am listed first', () => {
    // GitHub's listing order is not the order of assignment, so "first" proves nothing.
    const p = fake([issue({ number: 1 })], () => ['me', 'gorke']);
    const result = claim(1, p);
    expect(result.ok).toBe(false);
    expect(reasonOf(result)).toContain('@gorke');
    expect(p.calls).toEqual(['assign 1 me', 'unassign 1 me']);
  });

  test('when the assignment did not take, the claim is not reported as mine', () => {
    const p = fake([issue({ number: 1 })], () => []);
    const result = claim(1, p);
    expect(result.ok).toBe(false);
    expect(reasonOf(result)).toContain('did not take');
  });
});

describe('release', () => {
  test('unassigns my own claim', () => {
    const p = fake([issue({ number: 1, assignees: ['me'] })]);
    expect(release(1, p).ok).toBe(true);
    expect(p.calls).toEqual(['unassign 1 me']);
  });
  test("refuses to release somebody else's claim", () => {
    const p = fake([issue({ number: 1, assignees: ['gorke'] })]);
    const result = release(1, p);
    expect(result.ok).toBe(false);
    expect(reasonOf(result)).toContain('@gorke');
    expect(p.calls).toEqual([]);
  });
  test('refuses an issue nobody holds', () => {
    const p = fake([issue({ number: 1 })]);
    expect(release(1, p).ok).toBe(false);
  });
});

describe('branchHint', () => {
  const hint = (title: string, labels: string[], type: string | null = 'Task'): string =>
    branchHint(issue({ number: 1, title, labels, type }));

  test("a bug is fix/, by the issue's type", () => {
    expect(hint('Fix the crash', ['api'], 'Bug')).toBe('fix/fix-the-crash');
    expect(hint('Fix the pipeline', ['ci'], 'Bug')).toBe('fix/fix-the-pipeline');
  });
  test('a label called bug says nothing', () => {
    expect(hint('Count the bugs', ['bug', 'api'])).toBe('feat/count-the-bugs');
  });
  test('documentation alone is docs/', () => {
    expect(hint('Document native Postgres', ['docs'])).toBe('docs/document-native-postgres');
  });
  test.each(['infra', 'ci'])('%s alone is chore/', (label) => {
    expect(hint('Add tracing', [label])).toBe('chore/add-tracing');
  });
  test('a feature is feat/, whatever its labels', () => {
    expect(hint('Say it in the docs', ['docs'], 'Feature')).toBe('feat/say-it-in-the-docs');
  });
  test('anything else is feat/', () => {
    expect(hint('Add the CLI twin', ['infra', 'api'])).toBe('feat/add-the-cli-twin');
    expect(hint('Add the CLI twin', [], null)).toBe('feat/add-the-cli-twin');
  });
  test('the slug is lowercase ASCII of at most 40 characters and carries no issue number', () => {
    const result = hint(
      'Çok uzun bir başlık: "Cap each search source\'s hits" (#1301) and more',
      [],
    );
    expect(result).toMatch(/^feat\/[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(result.slice('feat/'.length).length).toBeLessThanOrEqual(40);
    expect(result).not.toContain('1301');
    expect(result.startsWith('feat/cok-uzun-bir-baslik')).toBe(true);
  });
});
