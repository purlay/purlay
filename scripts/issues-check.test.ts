/** Which open issues lack a type, a milestone or their labels, and the one comment that says so. */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ISSUE_TYPES, type BoardIssue } from './board-rules';
import { EXCLUSIVE_LABEL, ISSUE_LABELS } from './issue-labels';
import { keepNote, missingFrom, NOTE_MARK, type Note, type NotePorts } from './issues-check-run';
import { boardIssue } from './testing/board-issue';

const complete = (over: Partial<BoardIssue> = {}): BoardIssue =>
  boardIssue({ number: 1, type: 'Task', milestone: 'v0.20.0', labels: ['web', 'ui'], ...over });

describe('missingFrom', () => {
  test('an issue with a type, a milestone and one to three labels lacks nothing', () => {
    expect(missingFrom(complete())).toEqual([]);
    expect(missingFrom(complete({ labels: ['ci'] }))).toEqual([]);
    expect(missingFrom(complete({ labels: ['web', 'ui', 'chat'] }))).toEqual([]);
  });
  test.each([...ISSUE_TYPES])('%s is a type', (type) => {
    expect(missingFrom(complete({ type }))).toEqual([]);
  });
  test('each thing that is not there is named', () => {
    expect(missingFrom(complete({ type: null }))).toEqual(['a type (Epic, Feature, Task or Bug)']);
    expect(missingFrom(complete({ milestone: null }))).toEqual(['a milestone']);
    expect(missingFrom(complete({ labels: [] }))).toEqual(['a label (one to three)']);
    expect(missingFrom(boardIssue({ number: 1 }))).toHaveLength(3);
  });
  test('a type that is none of the four is as good as none', () => {
    expect(missingFrom(complete({ type: 'Spike' }))).toEqual([
      'a type (Epic, Feature, Task or Bug)',
    ]);
  });
  test('a milestone that is not a version is a milestone', () => {
    expect(missingFrom(complete({ milestone: 'v0.x later' }))).toEqual([]);
  });
  test('a fourth label is one too many', () => {
    expect(missingFrom(complete({ labels: ['web', 'ui', 'chat', 'ux'] }))).toEqual([
      'at most three labels (it has 4)',
    ]);
  });
  test('a label outside the set is named, and does not count as one of the three', () => {
    expect(missingFrom(complete({ labels: ['enhancement', 'priority: low'] }))).toEqual([
      'a label (one to three)',
      'no label outside the set (`enhancement`, `priority: low`)',
    ]);
  });
  test("claim's own label is allowed and is not one of the three", () => {
    expect(missingFrom(complete({ labels: ['web', 'ui', 'chat', EXCLUSIVE_LABEL] }))).toEqual([]);
    expect(missingFrom(complete({ labels: [EXCLUSIVE_LABEL] }))).toEqual([
      'a label (one to three)',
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

describe('keepNote', () => {
  test('an issue that lacks nothing and was never commented on is left alone', () => {
    const p = fake({ id: 'x', body: 'a comment of somebody' });
    keepNote(complete(), p);
    expect(p.calls).toEqual([]);
  });

  test('what is missing is said once, to a maintainer and not to who opened it', () => {
    const p = fake();
    keepNote(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
    const body = p.notes[0]?.body ?? '';
    expect(body.startsWith(NOTE_MARK)).toBe(true);
    expect(body).toContain('- a milestone');
    expect(body).toContain('maintainer');
    expect(body).toContain('nothing to do');
    expect(body).not.toContain('@');
  });

  test('looking again while the same is missing writes nothing', () => {
    const p = fake();
    keepNote(complete({ milestone: null }), p);
    keepNote(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
  });

  test('the same comment follows what is missing, to the end and back', () => {
    const p = fake();
    keepNote(complete({ milestone: null, type: null }), p);
    keepNote(complete({ milestone: null }), p);
    expect(p.notes[0]?.body).not.toContain('a type');
    keepNote(complete(), p);
    expect(p.notes[0]?.body).toContain('Nothing is missing');
    keepNote(complete(), p);
    keepNote(complete({ labels: [] }), p);
    expect(p.notes[0]?.body).toContain('- a label');
    expect(p.calls).toEqual(['add 1', 'rewrite c0', 'rewrite c0', 'rewrite c0']);
    expect(p.notes).toHaveLength(1);
  });

  test("a comment that only quotes the note's mark is not the note", () => {
    const p = fake({ id: 'q', body: `> ${NOTE_MARK}\nwhy does this keep coming back?` });
    keepNote(complete({ milestone: null }), p);
    expect(p.calls).toEqual(['add 1']);
  });

  test('a closed issue is not asked for anything', () => {
    const p = fake();
    keepNote(complete({ state: 'CLOSED', milestone: null }), p);
    expect(p.calls).toEqual([]);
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
