/** A branch judged as the pull request it would open, on a repository of its own. */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { judge } from './check-pull-request';
import type { Git } from './decisions';
import { filesIn, pullRequestHere } from './pull-request-here';

const made: string[] = [];
afterAll(() => {
  for (const root of made) rmSync(root, { recursive: true, force: true });
});

/** A repository whose main holds a manifest and one file, with a branch on it to commit to. */
const aBranch = (): {
  git: Git;
  commit: (subject: string, files: Record<string, string>) => void;
} => {
  const root = mkdtempSync(join(tmpdir(), 'pull-request-here-'));
  made.push(root);
  const git: Git = (args) => {
    const done = Bun.spawnSync(
      ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd: root },
    );
    return done.exitCode === 0 ? done.stdout.toString() : undefined;
  };
  const commit = (subject: string, files: Record<string, string>): void => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    git(['add', '-A']);
    git(['commit', '-q', '-m', subject]);
  };
  git(['init', '-q', '-b', 'main']);
  commit('chore: begin', {
    'package.json': '{"dependencies":{"known":"1.0.0"}}',
    'apps/web/src/a.ts': 'one\ntwo\nthree\nfour\nfive\n',
  });
  git(['switch', '-q', '-c', 'fix/topic']);
  return { git, commit };
};

describe('the pull request a branch would open', () => {
  test('holds its files, its subjects, the dependencies and the decision numbers it adds', () => {
    const { git, commit } = aBranch();
    commit('fix(web): the first', { 'apps/web/src/ığ b.ts': 'x\ny\n' });
    commit('Second thing', {
      'package.json': '{"dependencies":{"known":"1.0.0","new-one":"2.0.0"}}',
      'docs/decisions/ci/D-9-a-rule.md': '# D-9. A rule\n',
    });
    const { pull, numbers } = pullRequestHere('Closes #1', 'main', git);
    expect(pull.files).toEqual([
      { path: 'apps/web/src/ığ b.ts', additions: 2, deletions: 0 },
      { path: 'docs/decisions/ci/D-9-a-rule.md', additions: 1, deletions: 0 },
      { path: 'package.json', additions: 1, deletions: 1 },
    ]);
    expect(pull.subjects).toEqual(['Second thing', 'fix(web): the first']);
    expect(pull.addedDependencies).toEqual(['new-one']);
    expect(numbers).toEqual([9]);
  });

  test('is refused for what CI would refuse, before anybody opens it', () => {
    const { git, commit } = aBranch();
    commit('a subject of no type', { 'apps/web/src/a.ts': 'one\n' });
    const problems = judge(pullRequestHere('Refs #1', 'main', git).pull, new Map());
    expect(problems.map((problem) => problem.split(/[.:]/)[0])).toEqual([
      'It names no issue',
      'It does not say how it fails',
      'Not a Conventional Commit',
    ]);
  });

  test('leaves out what main got since, and what is not committed', () => {
    const { git, commit } = aBranch();
    commit('fix(web): the change', { 'apps/web/src/a.ts': 'one\n' });
    git(['switch', '-q', 'main']);
    commit('feat: somebody else’s', { 'apps/api/src/b.ts': 'b\n' });
    git(['switch', '-q', 'fix/topic']);
    const { pull } = pullRequestHere('', 'main', git);
    expect(pull.files.map(({ path }) => path)).toEqual(['apps/web/src/a.ts']);
    expect(pull.subjects).toEqual(['fix(web): the change']);
  });

  test('says so where there is nothing to open, or no such base', () => {
    const { git } = aBranch();
    expect(() => pullRequestHere('', 'main', git)).toThrow(
      'nothing is committed here that main has not got',
    );
    expect(() => pullRequestHere('', 'no-such-branch', git)).toThrow(
      'git merge-base no-such-branch HEAD failed',
    );
  });
});

describe('the files of a diff', () => {
  test('a renamed one is named as it is now, a binary one has no lines, a deleted one is there', () => {
    expect(filesIn('3\t1\t\0old.ts\0new.ts\0-\t-\tlogo.png\0' + '0\t7\tgone.ts\0')).toEqual([
      { path: 'new.ts', additions: 3, deletions: 1 },
      { path: 'logo.png', additions: 0, deletions: 0 },
      { path: 'gone.ts', additions: 0, deletions: 7 },
    ]);
    expect(filesIn('')).toEqual([]);
  });
});
