/**
 * The debt list is seen to refuse growth against its base, and to let a shrink and a move toward the scale through
 * (D-387, D-401).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grown, type Lists } from './ratchet';

const debt = (tokens: object): string => JSON.stringify({ note: 'x', tokens });

const lists = (base: string | undefined, head: string): Lists => ({
  debt: { path: 'packages/tokens/scale-debt.json', base, head },
});

const before = debt({
  'space-2-5': '10px',
  'space-1-25': '5px',
  'text-heading': '15px / 22.05px / -0.008em',
});

describe('the scale ratchet', () => {
  test('passes a list that held, and one that shrank', () => {
    expect(grown(lists(before, before))).toEqual([]);
    expect(grown(lists(before, debt({ 'space-2-5': '10px' })))).toEqual([]);
  });

  test('refuses a new debt, and a debt moved away from the scale or no nearer it', () => {
    const head = debt({
      'space-2-5': '14px',
      'space-1-25': '6px',
      'text-heading': '15px / 22.05px / -0.008em',
      'space-1-5': '6px',
    });
    expect(grown(lists(before, head))).toEqual([
      'packages/tokens/scale-debt.json: space-2-5 moved from 10px to 14px, no nearer the scale',
      'packages/tokens/scale-debt.json: space-1-25 moved from 5px to 6px, no nearer the scale',
      'packages/tokens/scale-debt.json: a new debt, space-1-5 (6px)',
    ]);
  });

  // Wrong refusal 2 (polish round 2 §10): a debt whose value moves toward the scale was refused as a move.
  test('lets a debt move toward the scale: a space nearer its step, a style’s line nearer the grid', () => {
    const head = debt({
      'space-2-5': '9px',
      'space-1-25': '5px',
      'text-heading': '15px / 21px / -0.008em',
    });
    expect(grown(lists(before, head))).toEqual([]);
  });

  test('refuses a style moved nearer in one part and further in another', () => {
    const head = debt({ 'text-heading': '15px / 21px / -0.05em' });
    expect(grown(lists(before, head))).toEqual([
      'packages/tokens/scale-debt.json: text-heading moved from 15px / 22.05px / -0.008em to 15px / 21px / -0.05em, no nearer the scale',
    ]);
  });

  // A far value measures its own distance: one pixel further from every ladder is no nearer, one pixel closer is.
  test.each(['radius', 'size', 'stroke', 'duration'])(
    'judges a %s debt by its own ladder: further is refused, nearer passes',
    (family) => {
      const name = `${family}-odd`;
      const far = debt({ [name]: '977px' });
      expect(grown(lists(far, debt({ [name]: '978px' })))).toEqual([
        `packages/tokens/scale-debt.json: ${name} moved from 977px to 978px, no nearer the scale`,
      ]);
      expect(grown(lists(far, debt({ [name]: '976px' })))).toEqual([]);
    },
  );

  test('refuses a move of a debt whose family has no ladder', () => {
    expect(grown(lists(debt({ 'colour-odd': '977px' }), debt({ 'colour-odd': '976px' })))).toEqual([
      'packages/tokens/scale-debt.json: colour-odd moved from 977px to 976px, no nearer the scale',
    ]);
  });

  test('lets the change that introduces the list through: its base has none', () => {
    expect(grown(lists(undefined, before))).toEqual([]);
  });
});

describe('bun run scale:ratchet, run for real in a repository it may change', () => {
  const cli = new URL('./ratchet-cli.ts', import.meta.url).pathname;
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made) rmSync(directory, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: readonly string[]): string => {
    const done = Bun.spawnSync(
      ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd, stdout: 'pipe', stderr: 'pipe' },
    );
    if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    return done.stdout.toString().trim();
  };
  const write = (root: string, owed: string): void => {
    mkdirSync(join(root, 'lists'), { recursive: true });
    writeFileSync(join(root, 'lists/debt.json'), owed);
  };
  /** A repository whose first commit holds the lists `before` has, or none. */
  const repository = (withLists: boolean): string => {
    const root = mkdtempSync(join(tmpdir(), 'scale-ratchet-'));
    made.push(root);
    git(root, 'init', '-q', '-b', 'main');
    writeFileSync(join(root, 'README'), 'x');
    if (withLists) write(root, before);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'base');
    return root;
  };
  const run = (cwd: string, ...args: readonly string[]): { status: number; out: string } => {
    const done = Bun.spawnSync(['bun', '--no-env-file', cli, 'lists/debt.json', ...args], {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    return { status: done.exitCode ?? -1, out: done.stdout.toString() + done.stderr.toString() };
  };

  test('passes lists that held against the base', () => {
    const root = repository(true);
    expect(run(root, 'main')).toEqual({
      status: 0,
      out: 'scale: the debt list held, shrank or moved toward the scale against main\n',
    });
  });

  test('refuses a list that grew, naming the entry', () => {
    const root = repository(true);
    write(root, debt({ 'space-2-5': '10px', 'space-1-5': '6px' }));
    const { status, out } = run(root, 'main');
    expect(status).toBe(1);
    expect(out).toContain('lists/debt.json: a new debt, space-1-5 (6px)');
  });

  test('lets the change that introduces the lists through', () => {
    const root = repository(false);
    write(root, before);
    expect(run(root, 'main').out).toBe(
      'scale: main has no debt list yet; this change introduces it\n',
    );
  });

  /** CI's checkout of a pull request: the merge GitHub made of it on main, one commit deep. Main moves on afterwards. */
  const mergedCheckout = (owed: string): { root: string; upstream: string } => {
    const upstream = repository(true);
    git(upstream, 'switch', '-q', '-c', 'topic');
    writeFileSync(join(upstream, 'README'), 'y');
    write(upstream, owed);
    git(upstream, 'commit', '-q', '-a', '-m', 'the change');
    git(upstream, 'switch', '-q', '--detach', 'main');
    git(upstream, 'merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    git(upstream, 'branch', 'merged');
    git(upstream, 'switch', '-q', 'main');
    write(upstream, debt({}));
    git(upstream, 'commit', '-q', '-a', '-m', 'main drops its debt');
    const root = mkdtempSync(join(tmpdir(), 'scale-ratchet-'));
    made.push(root);
    git(root, 'clone', '-q', '--depth=1', '--branch', 'merged', `file://${upstream}`, '.');
    return { root, upstream };
  };
  const JUDGED = /^scale: the debt list held, .* against [0-9a-f]{9}, which this was built on,\n$/;

  test('named no base, judges by the main it was merged into: what main dropped since is no new debt', () => {
    const { root } = mergedCheckout(before);
    expect(run(root)).toEqual({ status: 0, out: expect.stringMatching(JUDGED) as string });
  });

  test('and so where the branch it was to merge into is gone, as a stacked one is', () => {
    const { root, upstream } = mergedCheckout(before);
    git(upstream, 'switch', '-q', 'merged');
    git(upstream, 'branch', '-q', '-D', 'main');
    expect(run(root).status).toBe(0);
  });

  test('and still refuses what the change itself adds', () => {
    const { root } = mergedCheckout(debt({ 'space-2-5': '10px', 'space-1-5': '6px' }));
    const { status, out } = run(root);
    expect(status).toBe(1);
    expect(out).toContain('lists/debt.json: a new debt, space-1-5 (6px)');
  });

  test('a branch named is read as this one left it, not as it is now', () => {
    const root = repository(true);
    git(root, 'switch', '-q', '-c', 'topic');
    git(root, 'switch', '-q', 'main');
    write(root, debt({}));
    git(root, 'commit', '-q', '-a', '-m', 'main drops its debt');
    git(root, 'switch', '-q', 'topic');
    expect(run(root, 'main').status).toBe(0);
  });

  test('fails on a base that is no commit, on a first commit, which has none, and on an empty name', () => {
    const root = repository(true);
    expect(run(root, 'no-such-branch').status).toBe(1);
    expect(run(root).out).toContain('HEAD has no parent to judge it against');
    expect(run(root).status).toBe(1);
    expect(run(root, '')).toEqual({
      status: 2,
      out: 'usage: bun run scale:ratchet [<base commit>]\n',
    });
  });
});
