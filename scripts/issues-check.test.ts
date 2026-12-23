/** Which open issues lack one of the fields every issue has, or their labels, and the one comment that says so. */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ISSUE_TYPES, missingFrom, type BoardIssue } from './board-rules';
import { ISSUE_LABELS } from './issue-labels';
import { inWords, type Field } from './issue-defaults';
import {
  defaultRepairs,
  NOTE_MARK,
  noteRepairs,
  type DefaultPorts,
  type Note,
  type NotePorts,
} from './issues-check-run';
import { boardIssue, weighedIssue } from './testing/board-issue';

const complete = (over: Partial<BoardIssue> = {}): BoardIssue =>
  weighedIssue({ number: 1, type: 'Task', milestone: 'v0.20.0', labels: ['web', 'ui'], ...over });

const A_VERSION = 'a milestone that is a version (`v1.2.3`)';

describe('missingFrom', () => {
  test('an issue with every field and one to three labels lacks nothing', () => {
    expect(missingFrom(complete())).toEqual([]);
    expect(missingFrom(complete({ labels: ['ci'] }))).toEqual([]);
    expect(missingFrom(complete({ labels: ['web', 'ui', 'chat'] }))).toEqual([]);
  });
  test.each([...ISSUE_TYPES])('%s is a type', (type) => {
    expect(missingFrom(complete({ type }))).toEqual([]);
  });
  test('each thing that is not there is named', () => {
    expect(missingFrom(complete({ type: null }))).toEqual(['a type (Epic, Feature, Task or Bug)']);
    expect(missingFrom(complete({ priority: null }))).toEqual([
      'a priority (Urgent, High, Medium or Low)',
    ]);
    expect(missingFrom(complete({ effort: null }))).toEqual(['an effort (Low, Medium or High)']);
    expect(missingFrom(complete({ milestone: null }))).toEqual([A_VERSION]);
    expect(missingFrom(complete({ labels: [] }))).toEqual(['a label (one to three)']);
    expect(missingFrom(boardIssue({ number: 1 }))).toHaveLength(5);
  });
  test('an epic is weighed like any other issue', () => {
    expect(missingFrom(complete({ type: 'Epic', priority: null, effort: null }))).toHaveLength(2);
  });
  test('a type that is none of the four is as good as none', () => {
    expect(missingFrom(complete({ type: 'Spike' }))).toEqual([
      'a type (Epic, Feature, Task or Bug)',
    ]);
  });
  test.each(['v0.x later', 'v0.4', 'v0.4.0 leftovers', 'Someday'])(
    'a milestone that is not a version (%s) is as good as none',
    (milestone) => {
      expect(missingFrom(complete({ milestone }))).toEqual([A_VERSION]);
    },
  );
  test('a version whose milestone is closed can hold no open issue', () => {
    expect(missingFrom(complete({ milestoneClosed: true }))).toEqual([
      'a version still to come (v0.20.0 is closed)',
    ]);
  });
  test('a fourth label is one too many', () => {
    expect(missingFrom(complete({ labels: ['web', 'ui', 'chat', 'ux'] }))).toEqual([
      'at most three labels (it has 4)',
    ]);
  });
  test('a label outside the set is named, and does not count as one of the three', () => {
    expect(missingFrom(complete({ labels: ['enhancement', 'large-change'] }))).toEqual([
      'a label (one to three)',
      'no label outside the set (`enhancement`, `large-change`)',
    ]);
  });
  test.each(['priority: low', 'high-priority', 'Effort/High', 'urgent', 'High', 'medium', 'low'])(
    'a label that says how urgent or how big it is (%s) is sent to the fields',
    (label) => {
      expect(missingFrom(complete({ labels: ['ci', label] }))).toEqual([
        `no label for its priority or its effort, which are fields (\`${label}\`)`,
      ]);
    },
  );
  test('a label that only holds such a word is an unknown label like any other', () => {
    expect(missingFrom(complete({ labels: ['ci', 'follow-up'] }))).toEqual([
      'no label outside the set (`follow-up`)',
    ]);
  });
});

type FakeNotes = NotePorts & { readonly calls: string[]; readonly notes: Note[] };

const fake = (...notes: Note[]): FakeNotes => {
  const calls: string[] = [];
  return {
    calls,
    notes,
    comments: () => notes,
    add: (number, body): void => {
      calls.push(`add ${String(number)}`);
      notes.push({ id: `c${String(notes.length)}`, body });
    },
    rewrite: (id, body): void => {
      calls.push(`rewrite ${id}`);
      const at = notes.findIndex((note) => note.id === id);
      notes.splice(at, 1, { id, body });
    },
  };
};

const keep = (issue: BoardIssue, ports: NotePorts): void => {
  for (const { run } of noteRepairs([issue], { ...ports, needs: missingFrom })) run();
};

describe('noteRepairs', () => {
  test('an issue that lacks nothing and was never commented on is left alone', () => {
    const p = fake({ id: 'x', body: 'a comment of somebody' });
    keep(complete(), p);
    expect(p.calls).toEqual([]);
  });

  test('what is missing is said once, to a maintainer and not to who opened it', () => {
    const p = fake();
    keep(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
    const body = p.notes[0]?.body ?? '';
    expect(body.startsWith(NOTE_MARK)).toBe(true);
    expect(body).toContain(`- ${A_VERSION}`);
    expect(body).toContain('maintainer');
    expect(body).toContain('nothing to do');
    expect(body).not.toContain('@');
  });

  test('looking again while the same is missing writes nothing', () => {
    const p = fake();
    keep(complete({ milestone: null }), p);
    keep(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
  });

  test('the same comment follows what is missing, to the end and back', () => {
    const p = fake();
    keep(complete({ milestone: null, type: null }), p);
    keep(complete({ milestone: null }), p);
    expect(p.notes[0]?.body).not.toContain('a type');
    keep(complete(), p);
    expect(p.notes[0]?.body).toContain('Nothing is missing');
    keep(complete(), p);
    keep(complete({ labels: [] }), p);
    expect(p.notes[0]?.body).toContain('- a label');
    expect(p.calls).toEqual(['add 1', 'rewrite c0', 'rewrite c0', 'rewrite c0']);
    expect(p.notes).toHaveLength(1);
  });

  test("a comment that only quotes the note's mark is not the note", () => {
    const p = fake({ id: 'q', body: `> ${NOTE_MARK}\nwhy does this keep coming back?` });
    keep(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
  });

  test('a closed issue is not asked for anything', () => {
    const p = fake();
    keep(complete({ state: 'CLOSED', milestone: null }), p);
    expect(p.calls).toEqual([]);
  });
});

describe('defaultRepairs', () => {
  const plan = {
    all: new Map<number, BoardIssue>(),
    versions: ['v0.20.0', 'v0.21.0'],
    released: [],
    now: new Date('2026-12-23T04:41:00Z'),
  };
  const bare = complete({ priority: null, effort: null, milestone: null });

  /** The issue as GitHub has it when the repair is made, and everything written. */
  const world = (
    now: BoardIssue,
    ...notes: Note[]
  ): { ports: DefaultPorts; calls: string[]; notes: Note[]; history: Field[] } => {
    const history: Field[] = [];
    const p = fake(...notes);
    return {
      history,
      calls: p.calls,
      notes: p.notes,
      ports: {
        ...p,
        fresh: () => now,
        everSet: () => history,
        needs: missingFrom,
        give: (issue, defaults) => p.calls.push(`give ${String(issue)} ${inWords(defaults)}`),
      },
    };
  };
  const make = (issue: BoardIssue, ports: DefaultPorts): string[] =>
    defaultRepairs([issue], plan, ports).map(({ what, run }) => {
      run();
      return what;
    });

  test('are said in the note first, then given', () => {
    const { ports, calls, notes } = world(bare);
    expect(make(bare, ports)).toEqual([
      '#1 is given defaults: Priority Medium, Effort Medium, Version v0.21.0',
    ]);
    expect(calls).toEqual(['add 1', 'give 1 Priority Medium, Effort Medium, Version v0.21.0']);
    expect(notes[0]?.body).toContain('- Priority: Medium (a default)');
    expect(notes[0]?.body).toContain('Nothing is missing');
  });

  test('what somebody filled in after the list was read is left as they set it', () => {
    const { ports, calls, notes } = world({ ...bare, priority: 'Urgent', milestone: 'v0.20.0' });
    make(bare, ports);
    expect(calls).toEqual(['add 1', 'give 1 Effort Medium']);
    expect(notes[0]?.body).not.toContain('Priority: Medium');
    const done = world(complete());
    make(bare, done.ports);
    expect(done.calls).toEqual([]);
  });

  test('what somebody cleared is asked for and not given, whoever gave it and with no note left of it', () => {
    const { ports, calls, notes, history } = world(bare);
    history.push('priority', 'effort', 'milestone');
    expect(make(bare, ports)).toEqual([]);
    expect(calls).toEqual([]);
    keep(bare, ports);
    expect(notes[0]?.body).toContain('- a priority');
    expect(notes[0]?.body).toContain('- an effort');
    expect(notes[0]?.body).toContain(`- ${A_VERSION}`);
  });

  test('what somebody cleared after the list was read is left empty too', () => {
    const { ports, calls, history } = world(bare);
    const [repair] = defaultRepairs([bare], plan, ports);
    history.push('priority', 'effort', 'milestone');
    expect(repair?.run()).toBe(false);
    expect(calls).toEqual([]);
  });

  test('a history is asked for only when something would be given', () => {
    const { ports } = world(bare);
    const everSet = (): never => {
      throw new Error('asked');
    };
    expect(make(complete(), { ...ports, everSet })).toEqual([]);
    expect(() => make(bare, { ...ports, everSet })).toThrow('asked');
  });

  test('a missing type is asked for beside the defaults, never given', () => {
    const untyped = { ...bare, type: null };
    const { ports, notes } = world(untyped);
    make(untyped, ports);
    expect(notes[0]?.body).toContain('- a type (Epic, Feature, Task or Bug)');
  });
});

describe('the issue templates', () => {
  const folder = join(import.meta.dir, '../.github/ISSUE_TEMPLATE');
  const templates = readdirSync(folder).filter((name) => name !== 'config.yml');
  const read = (name: string): string => readFileSync(join(folder, name), 'utf8');

  test('there is one for each type, and each sets its own', () => {
    const types = templates.map((name) => /^type: (\w+)$/m.exec(read(name))?.[1]);
    expect(types.sort()).toEqual([...ISSUE_TYPES].sort());
  });

  test('a template puts no label of its own: which part it touches is not known before it is read', () => {
    // GitHub drops an unknown label without a word, so a wrong one here would go unseen.
    for (const name of templates) expect(read(name), name).not.toMatch(/^labels:/m);
  });

  test('a part of the product offered to choose is a label, by the same name', () => {
    const offered = templates.flatMap((name): string[][] => {
      const list = /id: area\n[\s\S]*?options:\s*\[([^\]]+)\]/.exec(read(name))?.[1];
      return list === undefined ? [] : [list.match(/[a-z]+/g) ?? []];
    });
    expect(offered).toHaveLength(3);
    for (const list of offered) expect(list.sort()).toEqual([...ISSUE_LABELS].sort());
  });

  test('an issue cannot be opened without one: a blank issue has no type', () => {
    expect(read('config.yml')).toContain('blank_issues_enabled: false');
  });
});
