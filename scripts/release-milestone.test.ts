/** A released version hands its open issues to the next one, and its milestone is closed (D-474). */
import { describe, expect, test } from 'bun:test';
import {
  finishedBy,
  handOver,
  HANDOVER_MARK,
  type HandoverPorts,
  type MilestoneIssue,
  type Milestone,
} from './release-milestone-run';
import type { Note } from './issues-check-run';

const milestone = (title: string, openIssues = 0, closed = false): Milestone => ({
  number: title.length,
  title,
  openIssues,
  closed,
});

describe('finishedBy', () => {
  test("a released version's milestone with nothing open in it is closed", () => {
    const done = milestone('v0.20.0');
    expect(finishedBy(['v0.20.0', 'v0.19.0'], [done])).toEqual({ close: [done], unfinished: [] });
  });

  test('one with an open issue is not closed over it', () => {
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

  test('an issue put in a closed milestone, or opened again there, is found; an empty one is not closed twice', () => {
    const reopened = milestone('v0.19.0', 1, true);
    const done = milestone('v0.18.0', 0, true);
    expect(finishedBy(['v0.19.0', 'v0.18.0'], [reopened, done])).toEqual({
      close: [],
      unfinished: [reopened],
    });
  });
});

describe('handOver', () => {
  const OUT: Milestone = { number: 6, title: 'v0.20.0', openIssues: 2, closed: false };
  const NEXT: Milestone = { number: 7, title: 'v0.21.0', openIssues: 0, closed: false };
  const RELEASE: MilestoneIssue = { number: 90, title: 'Release v0.20.0', open: false };
  const open = (number: number): MilestoneIssue => ({ number, title: 'a title', open: true });

  /** A small GitHub: which milestone each open issue is in, and the comments on the release's issue. */
  const github = (
    listed: readonly MilestoneIssue[],
    over: Partial<HandoverPorts> = {},
  ): HandoverPorts & { readonly calls: string[]; readonly notes: Note[] } => {
    const calls: string[] = [];
    const notes: Note[] = [];
    const planned = new Map(listed.filter((issue) => issue.open).map(({ number }) => [number, 6]));
    return {
      calls,
      notes,
      issuesIn: () =>
        listed.filter(({ number, open: isOpen }) => !isOpen || planned.get(number) === 6),
      milestoneOf: (issue) => planned.get(issue) ?? null,
      move: (issue, to): void => {
        calls.push(`move ${String(issue)} to ${String(to)}`);
        planned.set(issue, to);
      },
      comments: () => notes,
      add: (issue, body): void => {
        calls.push(`comment on ${String(issue)}`);
        notes.push({ id: 'c', body });
      },
      rewrite: (id, body): void => {
        calls.push(`rewrite ${id}`);
        notes.splice(0, 1, { id, body });
      },
      ...over,
    };
  };

  /** Where the issues left in `title` go when these other versions are planned. */
  const nextOf = (title: string, ...others: readonly string[]): string | undefined => {
    const from = { ...OUT, title };
    const ports = github([open(3), open(5), { ...RELEASE, title: `Release ${title}` }]);
    const planned = others.map((other, index) => ({ ...NEXT, title: other, number: 20 + index }));
    return handOver(from, [from, ...planned], ports).to;
  };

  test("the open issues go to the next version, said first and in one comment on the release's issue", () => {
    const ports = github([open(3), RELEASE, open(5)]);
    expect(handOver(OUT, [OUT, NEXT], ports)).toEqual({ to: 'v0.21.0', moved: [3, 5] });
    expect(ports.calls).toEqual(['comment on 90', 'move 3 to 7', 'move 5 to 7']);
    expect(ports.notes[0]?.body).toStartWith(HANDOVER_MARK);
    expect(ports.notes[0]?.body).toContain('- #3 → v0.21.0\n- #5 → v0.21.0');
    expect(ports.notes[0]?.body).not.toContain('a title');
  });

  test('of a release prepared twice, the comment goes on the later issue: that is the one that came out', () => {
    const again = { ...RELEASE, number: 91 };
    for (const releases of [
      [RELEASE, again],
      [again, RELEASE],
    ]) {
      const ports = github([...releases, open(3), open(5)]);
      handOver(OUT, [OUT, NEXT], ports);
      expect(ports.calls[0]).toBe('comment on 91');
    }
  });

  test('stopped half way, the next run moves only the rest and the comment still names every one', () => {
    let refused = false;
    const ports = github([open(3), open(5), RELEASE]);
    const stopping: HandoverPorts = {
      ...ports,
      move: (issue, to) => {
        if (issue === 5 && !refused) {
          refused = true;
          throw new Error('no more for now');
        }
        ports.move(issue, to);
      },
    };
    expect(() => handOver(OUT, [OUT, NEXT], stopping)).toThrow('no more for now');
    expect(ports.calls).toEqual(['comment on 90', 'move 3 to 7']);
    expect(handOver({ ...OUT, openIssues: 1 }, [OUT, NEXT], stopping).moved).toEqual([5]);
    expect(ports.calls).toEqual(['comment on 90', 'move 3 to 7', 'move 5 to 7']);
    expect(ports.notes).toHaveLength(1);
    expect(ports.notes[0]?.body).toContain('- #3 → v0.21.0\n- #5 → v0.21.0');
  });

  test('an issue planned for the released version later on joins the same comment', () => {
    const ports = github([open(8), RELEASE]);
    ports.notes.push({ id: 'c', body: `${HANDOVER_MARK}\nBefore:\n\n- #3 → v0.21.0` });
    handOver({ ...OUT, openIssues: 1 }, [OUT, NEXT], ports);
    expect(ports.calls).toEqual(['rewrite c', 'move 8 to 7']);
    expect(ports.notes[0]?.body).toContain('- #3 → v0.21.0\n- #8 → v0.21.0');
  });

  test('an issue somebody moved after the list was read stays there, and the comment does not say it went', () => {
    const ports = github([open(3), open(5), RELEASE], {
      milestoneOf: (issue) => (issue === 3 ? 9 : 6),
    });
    expect(handOver(OUT, [OUT, NEXT], ports).moved).toEqual([5]);
    expect(ports.calls).toEqual(['comment on 90', 'move 5 to 7', 'rewrite c']);
    expect(ports.notes[0]?.body).toContain('- #5 → v0.21.0');
    expect(ports.notes[0]?.body).not.toContain('#3');
  });

  test('when all of them were moved or closed meanwhile, the comment says that none went', () => {
    const ports = github([open(3), open(5), RELEASE], {
      milestoneOf: (issue) => (issue === 3 ? 9 : null),
    });
    expect(handOver(OUT, [OUT, NEXT], ports).moved).toEqual([]);
    expect(ports.calls).toEqual(['comment on 90', 'rewrite c']);
    expect(ports.notes[0]?.body).toStartWith(HANDOVER_MARK);
    expect(ports.notes[0]?.body).toContain('none of them went');
    expect(ports.notes[0]?.body).not.toContain('→');
  });

  test('what an earlier run moved stays in the comment when this one leaves an issue alone', () => {
    const ports = github([open(8), RELEASE], { milestoneOf: () => null });
    ports.notes.push({ id: 'c', body: `${HANDOVER_MARK}\nBefore:\n\n- #3 → v0.21.0` });
    handOver({ ...OUT, openIssues: 1 }, [NEXT], ports);
    expect(ports.notes[0]?.body).toContain('- #3 → v0.21.0');
    expect(ports.notes[0]?.body).not.toContain('#8');
  });

  test('a list that is not what GitHub counts moves nothing and says nothing', () => {
    const ports = github([open(3), RELEASE]);
    expect(() => handOver(OUT, [OUT, NEXT], ports)).toThrow(
      'v0.20.0 has 2 open issue(s) and 1 could be read: nothing is moved',
    );
    expect(ports.calls).toEqual([]);
  });

  test('the next version is the lowest one after it, by number and not by letter', () => {
    expect(nextOf('v0.9.0', 'v0.11.0', 'v0.10.0', 'v0.8.0')).toBe('v0.10.0');
    expect(nextOf('v0.25.0', 'v1.1.0', 'v1.0.0', 'v0.x later')).toBe('v1.0.0');
  });

  test('a patch is handed nothing, and hands on what is left in it like any version', () => {
    expect(nextOf('v0.20.0', 'v0.20.1', 'v0.21.0')).toBe('v0.21.0');
    expect(nextOf('v0.20.1', 'v0.20.2', 'v0.21.0')).toBe('v0.21.0');
    expect(nextOf('v0.20.0', 'v0.20.1', 'v0.21.3')).toBeUndefined();
  });

  test('with no later version, or no issue of the release to say it on, nothing is moved', () => {
    const last = github([open(3), open(5), RELEASE]);
    expect(handOver(OUT, [OUT], last)).toEqual({ to: undefined, moved: [] });
    const silent = github([open(3), open(5), { ...RELEASE, open: true, number: 91 }]);
    expect(handOver({ ...OUT, openIssues: 3 }, [OUT, NEXT], silent)).toEqual({
      to: undefined,
      moved: [],
    });
    expect([...last.calls, ...silent.calls]).toEqual([]);
  });
});
