/**
 * Preparing a release (`scripts/release.ts`, D-185).
 *
 * The changelog and the version are text, so they are judged as text: what moves, what stays,
 * what is refused. The git and GitHub half is run with a recording stand-in for both, so "a
 * tag that exists is never released again" and "a half-made release branch is cleaned up" are
 * behaviour this file watches happen, with no repository and no network.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardIssue } from './board-rules';
import { linkedIssues, unansweredFailureModes } from './check-pull-request';
import {
  type Exec,
  type ExecResult,
  cli,
  nextVersion,
  type PrepareOptions,
  prepare,
  notesFrom,
  readVersion,
  setVersion,
  spawnIn,
} from './release-prepare';
import { boardIssue } from './testing/board-issue';
import { fieldsAnswer } from './testing/issue-fields';

const PACKAGE = '{\n  "name": "purlay",\n  "version": "0.0.0",\n  "private": true\n}\n';

const WAITING = 'docs/changelog/unreleased';

/** The entries waiting on origin/main, one file each (D-424). */
const FRAGMENTS = {
  [`${WAITING}/feat-midnight.md`]:
    '### Added\n\n- **Appearance** — Dark is black now, and Midnight is a theme of its own (D-184)\n',
  [`${WAITING}/fix-check-boxes.md`]:
    '### Fixed\n\n- **Appearance** — One check box and one radio, drawn the same on every screen (D-182)\n',
} as const;

const fragmentsOf = (files: Record<string, string>): { name: string; text: string }[] =>
  Object.entries(files).map(([path, text]) => ({ name: path.slice(WAITING.length + 1), text }));

describe('versions', () => {
  test('reads the one the root package.json holds', () => {
    expect(readVersion(PACKAGE)).toBe('0.0.0');
  });

  test('a bump is a word or a version, and goes up', () => {
    expect(nextVersion('0.0.0', 'patch')).toBe('0.0.1');
    expect(nextVersion('0.4.2', 'minor')).toBe('0.5.0');
    expect(nextVersion('0.4.2', 'major')).toBe('1.0.0');
    expect(nextVersion('0.4.2', '0.9.0')).toBe('0.9.0');
  });

  test.each(['v0.9.0', '1.2', '1.2.3-rc.1', 'latest', '', '01.2.3'])(
    'refuses %p, which is not a plain x.y.z',
    (request) => {
      expect(() => nextVersion('0.4.2', request)).toThrow(/x\.y\.z|patch, minor or major/);
    },
  );

  test('refuses a version that is not newer than the one released', () => {
    expect(() => nextVersion('0.4.2', '0.4.2')).toThrow('is not newer than 0.4.2');
    expect(() => nextVersion('0.4.2', '0.3.9')).toThrow('is not newer than 0.4.2');
  });

  test('writes the version where it was, and nowhere else', () => {
    const written = setVersion(PACKAGE, '0.1.0');
    expect(written).toBe(PACKAGE.replace('0.0.0', '0.1.0'));
  });

  test('refuses a package.json that holds no version to replace', () => {
    expect(() => setVersion('{ "name": "purlay" }\n', '0.1.0')).toThrow('no "version"');
    expect(() => readVersion('{ "name": "purlay" }\n')).toThrow('no "version"');
  });
});

// Built from pieces, so this file is not itself a source citing a decision that does not exist.
const MISSING = ['D', '99999'].join('-');

/** The decisions the record on origin/main holds. */
const RECORDED: ReadonlySet<number> = new Set([1, 182, 184]);

describe('the notes the entries make', () => {
  const notes = notesFrom(fragmentsOf(FRAGMENTS), '0.1.0', '2026-10-26', RECORDED);

  test('are the entries gathered by category under a heading', () => {
    expect(notes).toBe(
      [
        '# Purlay v0.1.0 — 2026-10-26',
        '',
        '### Added',
        '',
        '- **Appearance** — Dark is black now, and Midnight is a theme of its own (D-184)',
        '',
        '### Fixed',
        '',
        '- **Appearance** — One check box and one radio, drawn the same on every screen (D-182)',
        '',
      ].join('\n'),
    );
  });

  test('refuses to release nothing', () => {
    expect(() => notesFrom([], '0.2.0', '2026-10-27', RECORDED)).toThrow('nothing is unreleased');
  });

  test('refuses an entry that is not in the standard shape, and says which and what is wrong', () => {
    const prose = fragmentsOf({
      ...FRAGMENTS,
      [`${WAITING}/feat-midnight.md`]: '### Change — 2026-10-24: a black dark theme\n\n- x\n',
    });
    expect(() => notesFrom(prose, '0.1.0', '2026-10-26', RECORDED)).toThrow(
      /not in the standard shape[\s\S]*feat-midnight\.md[\s\S]*is not a category/,
    );
  });

  test('refuses an entry that names a decision the record does not hold', () => {
    const unknown = fragmentsOf({
      ...FRAGMENTS,
      [`${WAITING}/feat-midnight.md`]: `### Added\n\n- **Appearance** — Midnight (${MISSING})\n`,
    });
    expect(() => notesFrom(unknown, '0.1.0', '2026-10-26', RECORDED)).toThrow(
      new RegExp(
        `not in the standard shape[\\s\\S]*names ${MISSING}, which the decision record does not hold`,
      ),
    );
  });

  test('refuses a fourth Featured, which no single entry shows', () => {
    const featured = Array.from({ length: 4 }, (_, at) => ({
      name: `feat-big-${String(at)}.md`,
      text: `### Featured\n\n- **Big ${String(at)}** — a thing (D-1)\n  <!-- tr: **Büyük ${String(at)}** — Bir şey -->\n`,
    }));
    expect(() => notesFrom(featured.slice(0, 3), '0.1.0', '2026-10-26', RECORDED)).not.toThrow();
    expect(() => notesFrom(featured, '0.1.0', '2026-10-26', RECORDED)).toThrow(/holds 4 bullets/);
  });
});

const sandboxes: string[] = [];
afterAll(() => {
  for (const sandbox of sandboxes) rmSync(sandbox, { recursive: true, force: true });
});

interface Recorder {
  readonly root: string;
  readonly calls: string[];
  readonly exec: Exec;
}

const STALE = PACKAGE.replace('0.0.0', '0.7.0');

const LIST = `git ls-tree --name-only origin/main ${WAITING}/`;
const RECORD = 'git ls-tree -r --name-only origin/main docs/decisions';

/** What `git show origin/main:<file>` and the listing of the entries say; the files on disk are stale on purpose. */
const SHOWN: Record<string, Partial<ExecResult>> = {
  'git show origin/main:package.json': { stdout: PACKAGE },
  [LIST]: { stdout: `${Object.keys(FRAGMENTS).join('\n')}\n` },
  [RECORD]: {
    stdout:
      'docs/decisions/README.md\ndocs/decisions/web-ui/D-182-one-check-box.md\ndocs/decisions/web-ui/D-184-midnight.md\n',
  },
  ...Object.fromEntries(
    Object.entries(FRAGMENTS).map(([path, text]) => [
      `git show origin/main:${path}$`,
      { stdout: text },
    ]),
  ),
};

/** An entry merged to main after the release read it: on disk in the checkout, and not in the listing. */
const LATER = `${WAITING}/fix-later.md`;

const TYPE = 'gh api -X PATCH repos/{owner}/{repo}/issues/12 -f type=Task';
const FIELDS = 'gh api graphql -F owner={owner} -F name={repo} -F number=12 ';
const WEIGH = 'gh api graphql -f query=mutation{setIssueFieldValue';

/** What `gh issue create` says: every release gets an issue of its own, for the pull request to close. */
const ISSUE: Record<string, Partial<ExecResult>> = {
  'gh issue create': { stdout: 'https://github.com/acme/purlay/issues/12\n' },
  [TYPE]: { stdout: 'Task\n' },
  [FIELDS]: { stdout: fieldsAnswer() },
};

/** A checkout holding the two files, and an `exec` that records and answers as the case says. */
const checkout = (answers: Record<string, Partial<ExecResult>> = {}): Recorder => {
  const root = mkdtempSync(join(tmpdir(), 'release-prepare-'));
  sandboxes.push(root);
  mkdirSync(join(root, WAITING), { recursive: true });
  writeFileSync(join(root, 'package.json'), STALE);
  writeFileSync(join(root, 'docs/changelog/changes.md'), '# the rules\n');
  for (const path of Object.keys(FRAGMENTS))
    writeFileSync(join(root, path), '# a local copy that is not main\n');
  writeFileSync(join(root, LATER), '### Fixed\n\n- **Feed** — later (D-2)\n');
  const calls: string[] = [];
  const exec: Exec = (command, args) => {
    const line = [command, ...args].join(' ');
    calls.push(line);
    // A key ending in `$` is the whole command; any other is how it begins.
    const answer = Object.entries({ ...SHOWN, ...ISSUE, ...answers }).find(([key]) =>
      key.endsWith('$') ? line === key.slice(0, -1) : line.startsWith(key),
    )?.[1];
    return { code: 0, stdout: '', stderr: '', ...answer };
  };
  return { root, calls, exec };
};

const NOW = new Date('2026-10-26T12:00:00Z');
const none = (): readonly BoardIssue[] => [];

const options = (place: Recorder, request = 'minor', dryRun = false): PrepareOptions => ({
  root: place.root,
  request,
  now: NOW,
  openIssues: none,
  exec: place.exec,
  dryRun,
});

const BRANCH = 'chore/release-v0.1.0';
const PR = { 'gh pr create': { stdout: 'https://github.com/acme/purlay/pull/9\n' } };
const at = (place: Recorder, prefix: string): number =>
  place.calls.findIndex((call) => call.startsWith(prefix));

describe('preparing a release', () => {
  test('branches from origin/main, writes the three files, commits, pushes and opens the pull request', () => {
    const place = checkout(PR);
    const result = prepare(options(place));
    expect(result.version).toBe('0.1.0');
    expect(result.pullRequest).toBe('https://github.com/acme/purlay/pull/9');
    const order = [
      'git status --porcelain',
      'git fetch origin main',
      'git show origin/main:package.json',
      LIST,
      `git show origin/main:${WAITING}/feat-midnight.md`,
      `git show origin/main:${WAITING}/fix-check-boxes.md`,
      RECORD,
      'git ls-remote --tags origin refs/tags/v0.1.0',
      `git switch -c ${BRANCH} origin/main`,
      'bun run manifests:snapshot',
      'git add package.json docs/changelog apps/api/src/released-manifests.json',
      'git commit -m chore(release): v0.1.0',
      `git push -u origin ${BRANCH}`,
      'gh issue create',
      'gh pr create',
    ];
    const positions = order.map((prefix) => at(place, prefix));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(readFileSync(join(place.root, 'package.json'), 'utf8')).toContain('"version": "0.1.0"');
    expect(readFileSync(join(place.root, 'docs/changelog/v0.1.0.md'), 'utf8')).toContain(
      '# Purlay v0.1.0 — 2026-10-26',
    );
  });

  test('refuses while a part of suspending a workspace is owed, or cannot be read, on a dry run too', () => {
    const OWED = 'git show origin/main:apps/api/src/testing/suspension-doors.ts';
    const owing = checkout({
      ...PR,
      [OWED]: {
        stdout: "{ owed: 'piece 4', what: '' }\n{ owed: 'piece 3' }\n{ owed: 'piece 3' }\n",
      },
    });
    for (const dryRun of [false, true])
      expect(() => prepare(options(owing, 'minor', dryRun))).toThrow('piece 3, piece 4 of #2518');
    expect(at(owing, `git switch -c ${BRANCH}`)).toBe(-1);
    // A file that was moved is not one that owes nothing.
    const moved = checkout({ ...PR, [OWED]: { code: 128, stderr: 'fatal: path does not exist' } });
    expect(() => prepare(options(moved))).toThrow('could not be read: fatal: path does not exist');
    const none = checkout({ ...PR, [OWED]: { stdout: "{ goesOn: 'a cache' }\n" } });
    expect(prepare(options(none)).version).toBe('0.1.0');
  });

  test('deletes the entries it gathered, and only those: one merged since stays for the next release', () => {
    const place = checkout(PR);
    prepare(options(place));
    for (const path of Object.keys(FRAGMENTS))
      expect(existsSync(join(place.root, path))).toBe(false);
    expect(existsSync(join(place.root, LATER))).toBe(true);
    // The deletions are staged with the rest: `git add` of the directory takes what is gone too.
    expect(place.calls).toContain(
      'git add package.json docs/changelog apps/api/src/released-manifests.json',
    );
  });

  test('leaves changes.md alone, so a release and a pull request never edit one file', () => {
    const place = checkout(PR);
    prepare(options(place));
    expect(readFileSync(join(place.root, 'docs/changelog/changes.md'), 'utf8')).toBe(
      '# the rules\n',
    );
  });

  test('refuses an entry naming a decision main does not hold, before it makes a branch', () => {
    const place = checkout({
      [RECORD]: { stdout: 'docs/decisions/web-ui/D-182-one-check-box.md\n' },
    });
    expect(() => prepare(options(place))).toThrow(
      'names D-184, which the decision record does not hold',
    );
    expect(place.calls.some((call) => call.startsWith('git switch'))).toBe(false);
  });

  test('refuses when nothing waits, before it makes a branch', () => {
    const place = checkout({ [LIST]: { stdout: '' } });
    expect(() => prepare(options(place))).toThrow('nothing is unreleased');
    expect(place.calls.some((call) => call.startsWith('git switch'))).toBe(false);
  });

  test('says in the pull request what merging it does', () => {
    const place = checkout(PR);
    prepare(options(place));
    const create = place.calls.find((call) => call.startsWith('gh pr create')) ?? '';
    expect(create).toContain('--base main');
    expect(create).toContain(`--head ${BRANCH}`);
    expect(create).toContain('v0.1.0');
    expect(create).toContain('publishes');
    expect(create).toContain('release-image');
    expect(create).toContain('Dockhand');
    expect(create).toContain('not a deployment receipt');
  });

  // D-262: Actions publishes and promotes the tested image; Dockhand applies it and no workflow restores anything.
  test('promises neither a server deploy, nor an automatic restore, nor publication after a live deploy', () => {
    const place = checkout(PR);
    prepare(options(place));
    const create = place.calls.find((call) => call.startsWith('gh pr create')) ?? '';
    for (const retired of [
      /deploys? the commit to the server/i,
      /smoke or revision check/i,
      /restores? the database/i,
      /previous release/i,
      /after a successful deploy/i,
      /a manual deploy/i,
    ]) {
      expect(create).not.toMatch(retired);
    }
    expect(create).toContain('No workflow rolls anything back');
  });

  test('answers every failure mode, so check:pr passes on the pull request it opens', () => {
    const place = checkout(PR);
    prepare(options(place));
    const create = place.calls.find((call) => call.startsWith('gh pr create')) ?? '';
    const body = create.slice(create.indexOf('--body ') + '--body '.length);
    expect(body).toContain('## Failure modes');
    expect(unansweredFailureModes(body)).toEqual([]);
  });

  test('gives the release an issue of its own, and the pull request closes it', () => {
    const place = checkout(PR);
    prepare(options(place));
    const issue = place.calls.find((call) => call.startsWith('gh issue create')) ?? '';
    expect(issue).toContain('--title Release v0.1.0');
    expect(issue).toContain('--label infra');
    const create = place.calls.find((call) => call.startsWith('gh pr create')) ?? '';
    expect(create).toContain('Closes #12');
  });

  const MILESTONES = 'gh api repos/{owner}/{repo}/milestones?state=open&per_page=100 --paginate';
  const NEW_MILESTONE = 'gh api repos/{owner}/{repo}/milestones -f title=v0.1.0';

  test("the release's issue is complete: a task, in the version's own milestone (D-474)", () => {
    const place = checkout({ ...PR, [MILESTONES]: { stdout: 'v0.2.0\nv0.1.0\n' } });
    prepare(options(place));
    const issue = place.calls.find((call) => call.startsWith('gh issue create')) ?? '';
    expect(issue).toContain('--milestone v0.1.0');
    expect(at(place, TYPE)).toBeGreaterThan(at(place, 'gh issue create'));
    expect(at(place, TYPE)).toBeLessThan(at(place, 'gh pr create'));
    expect(at(place, NEW_MILESTONE)).toBe(-1);
  });

  test("the release's issue gets its priority and its effort before the pull request (D-474)", () => {
    const place = checkout(PR);
    prepare(options(place));
    const weigh = place.calls.find((call) => call.startsWith(WEIGH)) ?? '';
    expect(weigh).toContain('{fieldId:"Priority",singleSelectOptionId:"Priority High"}');
    expect(weigh).toContain('{fieldId:"Effort",singleSelectOptionId:"Effort Low"}');
    expect(at(place, WEIGH)).toBeGreaterThan(at(place, 'gh issue create'));
    expect(at(place, WEIGH)).toBeLessThan(at(place, 'gh pr create'));
  });

  test.each([
    ['a type', TYPE],
    ['fields', WEIGH],
  ])('%s that cannot be set stops the release, and its issue is closed', (_, step) => {
    const place = checkout({ ...PR, [step]: { code: 1, stderr: 'forbidden' } });
    expect(() => prepare(options(place))).toThrow('forbidden');
    expect(at(place, 'gh pr create')).toBe(-1);
    expect(at(place, 'gh issue close 12')).toBeGreaterThan(-1);
  });

  test('a version nobody planned, as a patch is, gets its milestone first', () => {
    const place = checkout({ ...PR, [MILESTONES]: { stdout: 'v0.10.0\nv0.1.0 later\n' } });
    prepare(options(place));
    expect(at(place, NEW_MILESTONE)).toBeGreaterThan(at(place, 'git push -u'));
    expect(at(place, NEW_MILESTONE)).toBeLessThan(at(place, 'gh issue create'));
  });

  test('a commit message with no assistant in it and no project-management word', () => {
    const place = checkout({ 'gh pr create': { stdout: 'x\n' } });
    prepare(options(place));
    const commit = place.calls.find((call) => call.startsWith('git commit')) ?? '';
    expect(commit).not.toMatch(/claude|co-authored|task|sprint|ticket|issue|story|epic|adr/i);
  });

  test('a dry run reads and judges, and changes nothing', () => {
    const place = checkout();
    const result = prepare(options(place, 'minor', true));
    expect(result.version).toBe('0.1.0');
    expect(result.pullRequest).toBeUndefined();
    expect(place.calls.filter((call) => /^(git (switch|add|commit|push)|gh)/.test(call))).toEqual(
      [],
    );
    expect(readFileSync(join(place.root, 'package.json'), 'utf8')).toBe(STALE);
    for (const path of Object.keys(FRAGMENTS))
      expect(existsSync(join(place.root, path))).toBe(true);
  });

  test('a dry run says the notes it would write', () => {
    const place = checkout();
    const said: string[] = [];
    expect(
      cli(['minor', '--dry-run'], {
        root: place.root,
        exec: place.exec,
        now: NOW,
        openIssues: none,
        out: (line) => said.push(line),
        err: () => undefined,
      }),
    ).toBe(0);
    expect(said.join('\n')).toContain(
      '# Purlay v0.1.0 — 2026-10-26\n\n### Added\n\n- **Appearance** — Dark is black now',
    );
  });

  test('refuses a working tree with changes in it, before touching anything', () => {
    const place = checkout({ 'git status': { stdout: ' M scripts/deploy.sh\n' } });
    expect(() => prepare(options(place))).toThrow('working tree is not clean');
    expect(place.calls).toEqual(['git status --porcelain']);
  });

  test('refuses a version whose tag already exists on the remote', () => {
    const place = checkout({ 'git ls-remote': { stdout: 'abc\trefs/tags/v0.1.0\n' } });
    expect(() => prepare(options(place))).toThrow('v0.1.0 already exists');
    expect(place.calls.some((call) => call.startsWith('git switch'))).toBe(false);
  });

  test('judges origin/main, not a stale local copy: the version and the entries come from it', () => {
    const place = checkout({ 'gh pr create': { stdout: 'x\n' } });
    const result = prepare(options(place));
    // The stale package.json on disk says 0.7.0; a bump of that would be 0.8.0.
    expect(result.version).toBe('0.1.0');
    const notes = readFileSync(join(place.root, 'docs/changelog/v0.1.0.md'), 'utf8');
    expect(notes).toContain('Dark is black now');
    expect(readFileSync(join(place.root, 'package.json'), 'utf8')).toBe(
      PACKAGE.replace('0.0.0', '0.1.0'),
    );
  });

  test('refuses an entry that is not in the standard shape before it makes a branch', () => {
    const place = checkout({
      [`git show origin/main:${WAITING}/feat-midnight.md$`]: {
        stdout: '### Change — 2026-10-24: prose\n\n- x\n',
      },
    });
    expect(() => prepare(options(place))).toThrow('not in the standard shape');
    expect(place.calls.some((call) => call.startsWith('git switch'))).toBe(false);
  });

  test('a failing command says what it was and what it said', () => {
    const place = checkout({ 'git fetch': { code: 128, stderr: 'no route to host' } });
    expect(() => prepare(options(place))).toThrow(/git fetch origin main.*no route to host/s);
  });
});

describe('when it fails half way', () => {
  test('puts the half-made branch away, in the order git needs: the files, the branch you are on, then the branch', () => {
    const place = checkout({ 'git push': { code: 1, stderr: 'rejected' } });
    expect(() => prepare(options(place))).toThrow('git push');
    const reset = at(place, 'git reset --hard');
    const clean = at(place, 'git clean -f -- docs/changelog/v0.1.0.md');
    const back = place.calls.indexOf('git switch -');
    const drop = at(place, `git branch -D ${BRANCH}`);
    expect([reset, clean, back, drop].every((index) => index >= 0)).toBe(true);
    expect([reset, clean, back, drop]).toEqual([reset, clean, back, drop].sort((a, b) => a - b));
    // Nothing reached the remote, so nothing is deleted there.
    expect(place.calls.some((call) => call.startsWith('git push origin --delete'))).toBe(false);
  });

  test('a pull request that GitHub refuses after the push leaves no branch on the remote either', () => {
    const place = checkout({ 'gh pr create': { code: 1, stderr: 'rate limited' } });
    expect(() => prepare(options(place))).toThrow('rate limited');
    expect(place.calls).toContain(`git push origin --delete ${BRANCH}`);
    expect(at(place, `git push origin --delete ${BRANCH}`)).toBeGreaterThan(
      at(place, `git push -u origin ${BRANCH}`),
    );
  });

  test('a pull request that GitHub refuses closes the issue it opened, so none is left behind', () => {
    const place = checkout({ 'gh pr create': { code: 1, stderr: 'rate limited' } });
    expect(() => prepare(options(place))).toThrow('rate limited');
    expect(place.calls.some((call) => call.startsWith('gh issue close 12'))).toBe(true);
  });

  test('an issue that cannot be made stops the release, with no issue to close', () => {
    const place = checkout({ 'gh issue create': { stdout: 'created\n' } });
    expect(() => prepare(options(place))).toThrow('did not say which issue');
    expect(place.calls.some((call) => call.startsWith('gh pr create'))).toBe(false);
    expect(place.calls.some((call) => call.startsWith('gh issue close'))).toBe(false);
    expect(place.calls).toContain(`git branch -D ${BRANCH}`);
  });

  test('says so when the clean-up could not run, instead of leaving the person on the branch unaware', () => {
    const place = checkout({
      'git push': { code: 1, stderr: 'rejected' },
      'git switch -$': { code: 1, stderr: 'conflict' },
    });
    expect(() => prepare(options(place))).toThrow(
      /rejected[\s\S]*clean-up could not run: git switch -/,
    );
  });
});

describe('the command', () => {
  const io = (
    place: Recorder,
    openIssues: () => readonly BoardIssue[] = none,
  ): { readonly io: Parameters<typeof cli>[1]; readonly out: string[]; readonly err: string[] } => {
    const out: string[] = [];
    const err: string[] = [];
    return {
      io: {
        root: place.root,
        exec: place.exec,
        now: NOW,
        openIssues,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      },
      out,
      err,
    };
  };

  test('says how it is used, and fails with 2, when it is given something it does not know', () => {
    for (const argv of [
      ['minor', '--bogus'],
      ['--bogus'],
      ['patch', 'minor'],
      ['--dry-run', '--dry-run'],
    ]) {
      const place = checkout();
      const said = io(place);
      expect(cli(argv, said.io)).toBe(2);
      expect(said.err.join('\n')).toContain('usage: bun run release');
      expect(place.calls).toEqual([]);
    }
  });

  test('given no kind, it is a patch: every release moves the last number unless asked for more (D-263)', () => {
    const place = checkout();
    const said = io(place);
    expect(cli(['--dry-run'], said.io)).toBe(0);
    expect(said.out[0]).toBe('would release v0.0.1: nothing was changed');
    const plain = io(checkout(PR));
    expect(cli([], plain.io)).toBe(0);
    expect(plain.out).toEqual([
      'release v0.0.1 is prepared: https://github.com/acme/purlay/pull/9',
    ]);
  });

  test('the dry run may come first or last', () => {
    const said = io(checkout());
    expect(cli(['--dry-run', 'minor'], said.io)).toBe(0);
    expect(said.out[0]).toBe('would release v0.1.0: nothing was changed');
  });

  test('a dry run says what it would do and exits 0', () => {
    const place = checkout();
    const said = io(place);
    expect(cli(['minor', '--dry-run'], said.io)).toBe(0);
    expect(said.out[0]).toBe('would release v0.1.0: nothing was changed');
  });

  test('a release says where the pull request is and exits 0', () => {
    const place = checkout(PR);
    const said = io(place);
    expect(cli(['minor'], said.io)).toBe(0);
    expect(said.out).toEqual(['release v0.1.0 is prepared: https://github.com/acme/purlay/pull/9']);
  });

  test('a refusal is said as FAIL, with what was wrong, and exits 1', () => {
    const place = checkout({ 'git status': { stdout: ' M x\n' } });
    const said = io(place);
    expect(cli(['minor'], said.io)).toBe(1);
    expect(said.err.join('\n')).toMatch(/^FAIL: the working tree is not clean/);
  });

  const flaky = (number: number, createdAt: string): BoardIssue =>
    boardIssue({ number, type: 'Bug', parent: 2313, assignees: ['a'], createdAt });
  const WEEK_AGO = '2026-10-19T12:00:00Z';
  const OLD = '2026-10-19T11:59:59Z';

  test('a flaky test open for more than seven days stops it before a branch is made, whoever holds it (D-46)', () => {
    for (const argv of [['minor'], ['minor', '--dry-run']]) {
      const place = checkout(PR);
      const said = io(place, () => [flaky(8, OLD), flaky(7, WEEK_AGO), flaky(5, OLD)]);
      expect(cli(argv, said.io)).toBe(1);
      expect(said.err.join('\n')).toContain('for more than seven days: #5, #8. ');
      expect(place.calls.filter((call) => /^(git switch|gh)/.test(call))).toEqual([]);
    }
  });

  test('issues that cannot be read stop it too, with a reason or without', () => {
    for (const argv of [['minor'], ['minor', '--despite-flaky', 'why']]) {
      const place = checkout(PR);
      const said = io(place, () => {
        throw new Error('GitHub does not answer');
      });
      expect(cli(argv, said.io)).toBe(1);
      expect(said.err).toEqual(['FAIL: GitHub does not answer']);
      expect(at(place, 'git switch')).toBe(-1);
    }
  });

  test('a reason lets it out, and is in the pull request and in the issue of the release', () => {
    const place = checkout(PR);
    const said = io(place, () => [flaky(5, OLD)]);
    expect(cli(['--despite-flaky', ' the next stall\n is recorded ', 'minor'], said.io)).toBe(0);
    const line = 'more than seven days (#5): the next stall is recorded';
    const pull = place.calls[at(place, 'gh pr create')] ?? '';
    expect(place.calls[at(place, 'gh issue create')]).toContain(line);
    expect(pull).toContain(line);
    const body = pull.slice(pull.indexOf('--body ') + '--body '.length);
    expect(linkedIssues(body)).toEqual([12]);
    expect(unansweredFailureModes(body)).toEqual([]);
  });

  test('a reason with nothing to excuse is refused, so it does not become a habit', () => {
    const said = io(checkout(PR), () => [flaky(7, WEEK_AGO)]);
    expect(cli(['minor', '--despite-flaky', 'why'], said.io)).toBe(1);
    expect(said.err.join('\n')).toContain('leave --despite-flaky out');
  });

  test.each([
    [['--despite-flaky'], 'usage: bun run release'],
    [['--despite-flaky', ''], 'usage: bun run release'],
    [['--despite-flaky', '  '], 'usage: bun run release'],
    [['--despite-flaky', '--dry-run'], 'usage: bun run release'],
    [['--despite-flaky', 'one', '--despite-flaky', 'two'], 'usage: bun run release'],
    [['--despite-flaky', 'the next version fixes #5'], 'in other words'],
    [['--despite-flaky', 'Fixes: #5'], 'in other words'],
    [['--despite-flaky', 'it closes purlay/purlay#5'], 'in other words'],
    [['--despite-flaky', 'it closes purlay/purlay-apple#5'], 'in other words'],
    [['--despite-flaky', 'RESOLVED https://github.com/purlay/purlay/issues/5'], 'in other words'],
  ])('no reason, or one that would close the issue, is refused: %p', (argv, why) => {
    const place = checkout(PR);
    const said = io(place, () => [flaky(5, OLD)]);
    expect(cli(['minor', ...argv], said.io)).toBe(2);
    expect(said.err.join('\n')).toContain(why);
    expect(place.calls).toEqual([]);
  });

  test.each([
    [['--despite-flaky', 'minor']],
    [['--despite-flaky', 'Major', '--dry-run']],
    [['patch', '--despite-flaky', 'patch']],
    [['--despite-flaky', '1.2.3']],
  ])('a kind of version taken for the reason is refused, not released as a patch: %p', (argv) => {
    const place = checkout(PR);
    const said = io(place, () => [flaky(5, OLD)]);
    expect(cli(argv, said.io)).toBe(2);
    expect(said.err.join('\n')).toContain('usage: bun run release');
    expect(place.calls).toEqual([]);
  });

  test('runs real commands where it is told to, and says what they said', () => {
    const exec = spawnIn(import.meta.dir);
    expect(exec('git', ['--version']).stdout).toContain('git version');
    const failed = exec('git', ['no-such-subcommand']);
    expect(failed.code).not.toBe(0);
    expect(failed.stderr).not.toBe('');
  });

  test('is what `bun run release` runs: an unknown flag is a usage error', () => {
    const result = Bun.spawnSync(['bun', '--no-env-file', 'scripts/release.ts', '--bogus'], {
      cwd: join(import.meta.dir, '..'),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain('usage: bun run release');
  });
});
