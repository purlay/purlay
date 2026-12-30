/**
 * The pull request this branch would open, read from the checkout: its files, its commits' subjects and the runtime
 * dependencies it adds, beside a text not yet sent. `check:pr --text <file>` judges it by the rules CI applies to an
 * opened one.
 *
 * Only commits count: what is not committed is in no pull request.
 */
import { addedRuntimeDependencies, type ChangedFile, type PullRequest } from './check-pull-request';
import { type Git, numbersOf, RECORD, spawnGit } from './decisions';

export interface PullRequestHere {
  readonly pull: PullRequest;
  /** The decision numbers it brings. */
  readonly numbers: readonly number[];
}

/** `git diff --numstat -z`: a renamed file has no path in its own field, and the old and the new one after it. */
export const filesIn = (numstat: string): ChangedFile[] => {
  const fields = numstat.split('\0');
  const files: ChangedFile[] = [];
  for (let at = 0; at < fields.length; at += 1) {
    const [additions, deletions, own] = (fields[at] ?? '').split('\t');
    if (additions === undefined || deletions === undefined || own === undefined) continue;
    const path = own === '' ? fields[at + 2] : own;
    if (own === '') at += 2;
    // A binary file's lines are "-".
    files.push({
      path: path ?? '',
      additions: Number(additions) || 0,
      deletions: Number(deletions) || 0,
    });
  }
  return files;
};

export const pullRequestHere = (
  body: string,
  onto = 'origin/main',
  git: Git = spawnGit,
): PullRequestHere => {
  const read = (...args: readonly string[]): string => {
    const said = git(args);
    if (said === undefined) throw new Error(`git ${args.join(' ')} failed`);
    return said;
  };
  const base = read('merge-base', onto, 'HEAD').trim();
  const files = filesIn(read('diff', '--numstat', '-M', '-z', base, 'HEAD'));
  if (files.length === 0) throw new Error(`nothing is committed here that ${onto} has not got`);
  const manifests = files.filter(({ path }) => /(^|\/)package\.json$/.test(path));
  const addedDependencies = manifests.flatMap(({ path }) => {
    const after = git(['show', `HEAD:${path}`]);
    return after === undefined
      ? []
      : addedRuntimeDependencies(git(['show', `${base}:${path}`]), after);
  });
  const added = read('diff', '--name-only', '-M', '--diff-filter=AR', base, 'HEAD', '--', RECORD);
  return {
    pull: {
      body,
      author: '',
      labels: [],
      files,
      subjects: read('log', '--format=%s', `${base}..HEAD`)
        .split('\n')
        .filter((subject) => subject !== ''),
      addedDependencies: [...new Set(addedDependencies)],
    },
    numbers: numbersOf(added.split('\n')),
  };
};
