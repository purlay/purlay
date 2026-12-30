/**
 * The size ceilings are seen to hold (D-475): the lint rule on a file under, at and over a limit, listed and not, and the
 * two commands beside it, in a repository they may change.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { ESLint, Linter } from 'eslint';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { type Git, spawnGit } from './decisions';
import {
  ceilingOf,
  LIST,
  type Measure,
  MEASURE_NAMES,
  readList,
  sizeCeiling,
  type SizeList,
} from './size-ceilings.mjs';
import { lowered, main, raised, sizesIn } from './size-ratchet';

// The configuration takes a second to load, more on a busy machine: before the tests, so that it counts against none of them.
const eslint = new ESLint();
await eslint.calculateConfigForFile('eslint.config.mjs');

const COUNTS = { roles: 0, transactions: 0, publishes: 0, queries: 0, uncontracted: 0 } as const;
const LIMITS = {
  ...{ lines: 12, functions: 5, complexity: 3, depth: 1, waits: 0, bounds: 0 },
  ...COUNTS,
} as const;
const list = (
  ceilings: SizeList['ceilings'] = {},
  exemptFromLines: SizeList['exemptFromLines'] = {},
): SizeList => ({ limits: LIMITS, exemptFromLines, ceilings });

/** `count` lines of code, with a blank line and comments that are not counted. */
const lines = (count: number): string =>
  `// a comment\n\n/* and\n * another */\n${'x();\n'.repeat(count)}`;
/** A named function of `count` lines, its first and last among them. */
const fn = (name: string, count: number): string =>
  `function ${name}() {\n\n  // why\n${'  x();\n'.repeat(count - 2)}}\n`;

const FILE = 'apps/web/src/a.ts';
const ROOT = resolve('/repository');
/** What the rule says of a source, as if it were `FILE`. */
const said = (source: string, given: SizeList, path = FILE): readonly string[] =>
  new Linter({ cwd: ROOT })
    .verify(
      source,
      [
        {
          files: ['**/*.ts'],
          plugins: { purlay: { rules: { 'size-ceiling': sizeCeiling(given, ROOT) } } },
          rules: { 'purlay/size-ceiling': 'error' },
        },
      ],
      { filename: join(ROOT, path) },
    )
    .map((message) => message.message);

describe('a file the list does not name', () => {
  test('may reach every limit, blank lines and comments not counted', () => {
    expect(said(lines(12), list())).toEqual([]);
    expect(said(fn('a', 5), list())).toEqual([]);
    expect(said('function a(b) { return b && b && b; }', list())).toEqual([]);
    expect(said('if (a) { b(); }', list())).toEqual([]);
  });

  test('is refused one past each, with the limit and what to do', () => {
    const [long = ''] = said(lines(13), list());
    expect(long).toContain('This file has 13 lines of code; the limit is 12');
    expect(long).toContain('a file of its own');
    expect(long).toContain(`${LIST} takes no new entry`);
    expect(said(fn('a', 6), list())[0]).toContain("Function 'a' has 6 lines of code in a function");
    expect(said('function a(b) { return b && b && b && b; }', list())[0]).toContain(
      "Function 'a' has 4 branches",
    );
    expect(said('if (a) { if (b) { c(); } }', list())[0]).toContain('has 2 levels of nesting');
  });

  test('has every function over the limit named, one called where it is written included', () => {
    expect(said(fn('a', 6) + fn('b', 6), list())).toHaveLength(2);
    expect(said(`(${fn('a', 6).trim()})();`, list())).toHaveLength(1);
  });

  test('is not covered by another file’s ceiling, so a move without its entry is refused', () => {
    expect(said(lines(20), list({ 'apps/web/src/old.ts': { lines: [20] } }))).toHaveLength(1);
  });
});

describe('a file the list names', () => {
  test('passes at exactly its ceilings', () => {
    expect(said(lines(20), list({ [FILE]: { lines: [20] } }))).toEqual([]);
    const two = fn('a', 9) + fn('b', 7);
    expect(said(two, list({ [FILE]: { lines: [16], functions: [9, 7] } }))).toEqual([]);
  });

  test('is refused when it grows, and told how much to move out', () => {
    const [message = ''] = said(lines(21), list({ [FILE]: { lines: [20] } }));
    expect(message).toContain('has 21 lines of code, and this file is at its ceiling');
    expect(message).toContain('at least as much as this change adds');
  });

  test('is refused when any of its functions grows, not only its largest, and a new one goes over', () => {
    const at = { [FILE]: { lines: [16], functions: [9, 7] } };
    expect(said(fn('a', 9) + fn('b', 8), list(at)).join()).toContain(
      "Function 'b' has 8 lines of code in a function, and this file is at its ceiling: over the limit of 5 it may have 9, 7 and has 9, 8",
    );
    expect(said(fn('a', 9) + fn('b', 7) + fn('c', 6), list(at)).join()).toContain("Function 'c'");
  });

  test('may not trade one function’s shrink for another’s growth', () => {
    const at = { [FILE]: { lines: [16], functions: [9, 7] } };
    expect(said(fn('a', 8) + fn('b', 8), list(at)).join()).toContain('is at its ceiling');
  });

  test('passes under its ceiling: whose shrink that was, lint cannot know, and `size:ratchet` does', () => {
    expect(said(lines(19), list({ [FILE]: { lines: [20] } }))).toEqual([]);
    expect(said(lines(3), list({ [FILE]: { lines: [20] } }))).toEqual([]);
  });
});

describe('a ceiling is a step above the size, so a small fix fits', () => {
  test('of a count of lines, at most a twentieth of it; of a complexity and a nesting, none', () => {
    for (const [size, ceiling] of [
      [150, 150],
      [151, 155],
      [200, 200],
      [201, 210],
      [501, 525],
      [1000, 1000],
      [1001, 1050],
      [2466, 2500],
    ] as const)
      for (const name of ['lines', 'functions'] as const)
        expect(ceilingOf(name, size)).toBe(ceiling);
    for (let size = 100; size <= 6000; size++) {
      const ceiling = ceilingOf('lines', size);
      expect((ceiling - size) / size).toBeLessThan(0.05);
      // The step under a ceiling is the ceiling's own, or a file would be told to lower what it was just given.
      expect(ceilingOf('lines', ceiling)).toBe(ceiling);
      expect(ceilingOf('lines', size + 1)).toBeGreaterThanOrEqual(ceiling);
    }
    expect(ceilingOf('complexity', 121)).toBe(121);
    expect(ceilingOf('depth', 100)).toBe(100);
  });

  const at = list({ [FILE]: { lines: [210] } });
  test('takes a file up to it, and refuses one line past it', () => {
    for (const count of [201, 205, 210]) expect(said(lines(count), at)).toEqual([]);
    expect(said(lines(211), at).join()).toContain('it may have 210 and has 211');
  });

  test('is lowered once the file is a whole step under it, and not before', () => {
    const writes = (count: number): SizeList['ceilings'] =>
      lowered(at, () => ({ lines: [count] })).ceilings;
    expect(writes(201)).toEqual(at.ceilings);
    expect(writes(200)).toEqual({ [FILE]: { lines: [200] } });
    expect(writes(211)).toEqual(at.ceilings);
  });
});

describe('a file exempt from the limit on lines', () => {
  const exempt = list({}, { [FILE]: 'a catalogue' });
  test('may have any number, but its functions are held', () => {
    expect(said(lines(400), exempt)).toEqual([]);
    expect(said(lines(400) + fn('a', 6), exempt)).toHaveLength(1);
  });
  test('loses the exemption once it is within the limit', () => {
    expect(lowered(exempt, () => ({}))).toEqual(list());
    expect(lowered(exempt, () => ({ lines: [13] }))).toEqual(exempt);
  });
});

describe('what a change may do to the list', () => {
  const here = (): boolean => true;
  const without =
    (...gone: readonly string[]) =>
    (path: string): boolean =>
      !gone.includes(path);
  const base = list({ 'a.ts': { lines: [20], functions: [9, 7] }, 'b.ts': { lines: [15] } });

  test('keep it, lower a ceiling, and drop an entry', () => {
    expect(raised(base, base, here)).toEqual([]);
    expect(raised(base, list({ 'a.ts': { lines: [19], functions: [7] } }), here)).toEqual([]);
  });

  test('not raise a ceiling, add one to a file, or lift a limit', () => {
    const more = (sizes: SizeList['ceilings'][string]): readonly string[] =>
      raised(base, list({ ...base.ceilings, 'b.ts': sizes }), here);
    expect(more({ lines: [16] })).toEqual(['b.ts: its lines may not grow']);
    expect(more({ lines: [15], depth: [2] })).toEqual(['b.ts: its depth may not grow']);
    expect(raised(base, { ...base, limits: { ...LIMITS, lines: 13 } }, here)).toEqual([
      'the limit on lines went from 12 to 13',
    ]);
  });

  describe('introduce a measure', () => {
    // As the list was before it counted waits (D-498).
    const { lines: file, functions, complexity, depth } = LIMITS;
    const before = { ...base, limits: { lines: file, functions, complexity, depth } };
    const frozen = (more: SizeList['ceilings']): SizeList => list({ ...base.ceilings, ...more });
    const waits = { 'a.test.ts': { waits: [3] } } as const;

    test('and freeze what there is of it, once', () => {
      expect(raised(before, frozen(waits), here)).toEqual([]);
      expect(raised(base, frozen(waits), here)[0]).toStartWith('a.test.ts: a new entry');
      expect(raised(frozen(waits), frozen({ 'a.test.ts': { waits: [4] } }), here)).toEqual([
        'a.test.ts: its waits may not grow',
      ]);
    });

    test('and bring no size in with it: not a new entry, not a higher ceiling, not a file that is gone', () => {
      expect(raised(before, frozen({ ...waits, 'n.ts': { lines: [13] } }), here)).toHaveLength(1);
      expect(raised(before, frozen({ 'n.ts': { lines: [13], waits: [1] } }), here)[0]).toStartWith(
        'n.ts: a new entry',
      );
      expect(raised(before, frozen({ 'b.ts': { lines: [16], waits: [1] } }), here)).toEqual([
        'b.ts: its lines may not grow',
      ]);
      expect(raised(before, frozen(waits), without('a.test.ts'))[0]).toContain('no such file');
    });

    test('not take one away, or the next change could bring it back with more in it', () => {
      const left = Object.entries(LIMITS).filter(([name]) => name !== 'waits');
      const head: SizeList = { ...base, limits: Object.fromEntries(left) as SizeList['limits'] };
      expect(raised(base, head, here)).toEqual(['the limit on waits went from 0 to undefined']);
    });
  });

  test('not name a new file, even as another shrinks out of the list', () => {
    const head = list({ 'a.ts': base.ceilings['a.ts']!, 'new.ts': { lines: [13] } });
    expect(raised(base, head, here)[0]).toStartWith('new.ts: a new entry');
  });

  test('carry an entry to where its file moved, and not let it grow on the way', () => {
    const moved = (count: number): SizeList =>
      list({ 'a.ts': base.ceilings['a.ts']!, 'c/b.ts': { lines: [count] } });
    expect(raised(base, moved(15), without('b.ts'))).toEqual([]);
    expect(raised(base, moved(16), without('b.ts'))[0]).toStartWith('c/b.ts: a new entry');
  });

  test('carry several at once, whichever order they are read in, each taking one place', () => {
    const both = without('a.ts', 'b.ts');
    // `c` fits either place and `d` only the larger one, which `c` was given first.
    const head = list({ 'c.ts': { lines: [14] }, 'd.ts': { lines: [20], functions: [9] } });
    expect(raised(base, head, both)).toEqual([]);
    const three = list({ ...head.ceilings, 'e.ts': { lines: [13] } });
    expect(raised(base, three, both)).toHaveLength(1);
  });

  test('not exempt a file, but end an exemption by freezing the file where it is', () => {
    const exempt = list({}, { 'a.ts': 'a table' });
    expect(raised(list({ 'a.ts': { lines: [20] } }), exempt, here)).toEqual([
      'a.ts: its lines may not grow',
    ]);
    expect(raised(list(), exempt, here)[0]).toStartWith('a.ts: a new entry');
    expect(raised(exempt, list({ 'a.ts': { lines: [900] } }), here)).toEqual([]);
  });

  test('not leave an entry for a file that is gone', () => {
    expect(raised(base, base, without('b.ts'))).toEqual([
      'b.ts: no such file; rename its entry if it moved, delete it if not',
    ]);
  });
});

describe('lowering', () => {
  test('writes what shrank, keeps what grew for lint to refuse, and drops what is within the limits', () => {
    const before = list(
      {
        'a.ts': { lines: [20], functions: [9, 7] },
        'b.ts': { lines: [15] },
        'c.ts': { depth: [2] },
      },
      { 'table.ts': 'a table', 'small.ts': 'was a table' },
    );
    const now: Record<string, SizeList['ceilings'][string]> = {
      'a.ts': { lines: [18], functions: [9, 8] },
      'b.ts': { lines: [15], complexity: [9] },
      'table.ts': { lines: [900] },
    };
    expect(lowered(before, (path) => now[path] ?? {})).toEqual(
      list(
        { 'a.ts': { lines: [18], functions: [9, 7] }, 'b.ts': { lines: [15] } },
        { 'table.ts': 'a table' },
      ),
    );
  });

  test('counts TypeScript and JSX as lint does, and says so when a file cannot be read', () => {
    const view = `export const View = (): React.JSX.Element => (\n${'  <a />\n'.repeat(1)});\n`;
    expect(sizesIn(view, 'a.tsx', LIMITS)).toEqual({});
    expect(sizesIn(fn('a', 14), 'a.ts', LIMITS)).toEqual({ lines: [14], functions: [14] });
    expect(() => sizesIn('const = ;', 'a.ts', LIMITS)).toThrow('a.ts could not be measured');
  });
});

describe('the commands, run in a repository they may change', () => {
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made) rmSync(directory, { recursive: true, force: true });
  });
  const write = (root: string, path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const run = (root: string, ...args: readonly string[]): string => {
    const done = Bun.spawnSync(
      ['git', '-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    if (done.exitCode !== 0) throw new Error(done.stderr.toString() + done.stdout.toString());
    return done.stdout.toString();
  };
  /** The list as it is committed: each measure on a line of its own. */
  const text = (given: SizeList): string =>
    `${JSON.stringify(given, null, 2).replace(/\[\s+(\d+)\s+\]/g, '[$1]')}\n`;
  const numbered = (from: number, to: number): string =>
    Array.from({ length: to - from + 1 }, (_, at) => `x(${String(from + at)});\n`).join('');
  const frozen = list({
    'src/a.ts': { lines: [30] },
    'src/b.ts': { lines: [20] },
    'src/c.ts': { lines: [15] },
  });
  /** Three frozen files on `main`, and a branch to change them on. */
  const repository = (first: SizeList | null = frozen): string => {
    const root = mkdtempSync(join(tmpdir(), 'size-ratchet-'));
    made.push(root);
    run(root, 'init', '-q', '-b', 'main');
    write(root, 'src/a.ts', numbered(1, 30));
    write(root, 'src/b.ts', lines(20));
    write(root, 'src/c.ts', lines(15));
    if (first !== null) write(root, LIST, text(first));
    run(root, 'add', '-A');
    run(root, 'commit', '-q', '-m', 'base');
    run(root, 'switch', '-q', '-c', 'change');
    return root;
  };
  /** The repository's own git; `origin` is itself, so a commit fetched alone is one it has. */
  const gitOf =
    (root: string): Git =>
    (args) =>
      spawnGit(['-C', root, ...args.map((arg) => (arg === 'origin' ? root : arg))]);
  const ceilingsOf = (root: string): SizeList['ceilings'] =>
    (JSON.parse(readFileSync(join(root, LIST), 'utf8')) as SizeList).ceilings;
  const commit = (root: string): void => {
    run(root, 'commit', '-q', '-a', '-m', 'change');
  };

  test('lower writes the list as prettier would, and a second run changes nothing', async () => {
    const root = repository();
    write(root, 'src/a.ts', lines(28));
    write(root, 'src/c.ts', lines(5));
    expect(await main(['lower'], root)).toBe(0);
    expect(ceilingsOf(root)).toEqual({ 'src/a.ts': { lines: [28] }, 'src/b.ts': { lines: [20] } });
    const written = readFileSync(join(root, LIST), 'utf8');
    expect(written).toContain('"lines": [28]');
    expect(await main(['lower'], root)).toBe(0);
    expect(readFileSync(join(root, LIST), 'utf8')).toBe(written);
  });

  test('lower refuses, and writes nothing, while the list names a file that is gone', async () => {
    const root = repository();
    run(root, 'mv', 'src/a.ts', 'src/moved.ts');
    expect(await main(['lower'], root)).toBe(1);
    expect(ceilingsOf(root)).toEqual(frozen.ceilings);
  });

  test('check judges against the first parent, and against where a branch was left', async () => {
    const root = repository();
    write(root, LIST, text(list({ ...frozen.ceilings, 'src/a.ts': { lines: [31] } })));
    commit(root);
    expect(await main(['check'], root, gitOf(root))).toBe(1);
    expect(await main(['check', 'main'], root, gitOf(root))).toBe(1);
  });

  test('a ceiling lowered on main since is not one this branch raised', async () => {
    const root = repository();
    run(root, 'switch', '-q', 'main');
    write(root, LIST, text(list({ ...frozen.ceilings, 'src/a.ts': { lines: [25] } })));
    commit(root);
    run(root, 'switch', '-q', 'change');
    // As long as it was and not as `main` ever had it, so it does not pass for a revert either.
    write(root, 'src/a.ts', numbered(2, 31));
    commit(root);
    expect(await main(['check', 'main'], root, gitOf(root))).toBe(0);
  });

  describe('a file a step or more under its ceiling', () => {
    test('is refused in the change that shrank it, on its author’s machine and on the pull request', async () => {
      const root = repository();
      write(root, 'src/a.ts', numbered(1, 28));
      commit(root);
      expect(await main(['check', 'main'], root, gitOf(root))).toBe(1);
      expect(await main(['check'], root, gitOf(root), 'pull_request')).toBe(1);
      expect(await main(['lower'], root)).toBe(0);
      expect(await main(['check', 'main'], root, gitOf(root))).toBe(0);
    });

    test('is refused when it came within every limit, and when nothing is committed yet', async () => {
      const root = repository();
      write(root, 'src/a.ts', lines(3));
      expect(await main(['check', 'main'], root, gitOf(root))).toBe(1);
    });

    test('passes the merge queue with a warning, where a file over its ceiling is refused by lint', async () => {
      const root = repository();
      write(root, 'src/a.ts', numbered(1, 28));
      commit(root);
      expect(await main(['check'], root, gitOf(root), 'merge_group')).toBe(0);
      expect(said(numbered(1, 31), frozen, 'src/a.ts').join()).toContain('is at its ceiling');
    });

    test('does not stop a change that did not touch it', async () => {
      const root = repository();
      run(root, 'switch', '-q', 'main');
      write(root, 'src/a.ts', numbered(1, 28));
      commit(root);
      run(root, 'switch', '-q', '-C', 'change');
      write(root, 'src/b.ts', `// a word\n${lines(20)}`);
      commit(root);
      expect(await main(['check'], root, gitOf(root), 'pull_request')).toBe(0);
      write(root, 'src/a.ts', `// a word\n${numbered(1, 28)}`);
      commit(root);
      expect(await main(['check'], root, gitOf(root), 'pull_request')).toBe(1);
    });

    test('is a refusal when what the change touches cannot be read', async () => {
      const root = repository();
      const cut: Git = (args) => (args[0] === 'diff' ? undefined : gitOf(root)(args));
      expect(await main(['check', 'main'], root, cut)).toBe(1);
    });
  });

  test('the queue still refuses a raised ceiling', async () => {
    const root = repository();
    write(root, LIST, text(list({ ...frozen.ceilings, 'src/a.ts': { lines: [31] } })));
    commit(root);
    expect(await main(['check'], root, gitOf(root), 'merge_group')).toBe(1);
  });

  test('the change that brings the list passes; a base that cannot be read does not', async () => {
    const root = repository(null);
    run(root, 'rm', '-q', 'src/b.ts', 'src/c.ts');
    write(root, LIST, text(list({ 'src/a.ts': { lines: [30] } })));
    run(root, 'add', '-A');
    commit(root);
    expect(await main(['check'], root, gitOf(root))).toBe(0);
    expect(await main(['check', 'no-such-branch'], root, gitOf(root))).toBe(1);
    expect(await main(['check'], root, () => undefined)).toBe(1);
    expect(await main(['raise'], root)).toBe(1);
  });

  describe('a revert', () => {
    /** `main` divided `src/a.ts` and lowered its ceiling; the branch puts back what `put` writes. */
    const divided = (put: (root: string) => void): string => {
      const root = repository();
      run(root, 'switch', '-q', 'main');
      write(root, 'src/a.ts', numbered(1, 14));
      write(root, 'src/part.ts', numbered(15, 30));
      write(root, LIST, text(list({ ...frozen.ceilings, 'src/a.ts': { lines: [14] } })));
      run(root, 'add', '-A');
      commit(root);
      run(root, 'switch', '-q', '-C', 'change');
      put(root);
      run(root, 'add', '-A');
      commit(root);
      return root;
    };
    const back = (root: string): void => {
      run(root, 'revert', '-n', 'HEAD');
    };
    /** What CI checks out: one commit, its parent named and not there. */
    const shallow = (root: string): { readonly clone: string; readonly git: Git } => {
      run(root, 'config', 'uploadpack.allowFilter', 'true');
      run(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
      const clone = mkdtempSync(join(tmpdir(), 'size-ratchet-clone-'));
      made.push(clone);
      run(root, 'clone', '-q', '--depth=1', '--branch=change', `file://${root}`, clone);
      return { clone, git: (args) => spawnGit(['-C', clone, ...args]) };
    };

    test('may grow a file back to exactly what main had, its entry with it', async () => {
      const root = divided(back);
      expect(await main(['check'], root, gitOf(root))).toBe(0);
      expect(await main(['check', 'main'], root, gitOf(root))).toBe(0);
    });

    test('is seen in CI’s clone, which is one commit deep until the list is found to have grown', async () => {
      const { clone, git } = shallow(divided(back));
      expect(git(['rev-parse', '--is-shallow-repository'])?.trim()).toBe('true');
      expect(await main(['check'], clone, git)).toBe(0);
      expect(git(['rev-parse', '--is-shallow-repository'])?.trim()).toBe('false');
      const kept = shallow(
        divided((root) => {
          write(root, 'src/note.ts', lines(1));
        }),
      );
      expect(await main(['check'], kept.clone, kept.git)).toBe(0);
      expect(kept.git(['rev-parse', '--is-shallow-repository'])?.trim()).toBe('true');
    });

    test('is refused, and says why, when the history cannot be fetched', async () => {
      const { clone, git } = shallow(divided(back));
      const cut: Git = (args) => (args.includes('--unshallow') ? undefined : git(args));
      expect(await main(['check'], clone, cut)).toBe(1);
    });

    test('is no cover for growth: another line in the file, or a ceiling main never gave it', async () => {
      const more = divided((root) => {
        back(root);
        write(root, 'src/a.ts', numbered(2, 31));
      });
      expect(await main(['check'], more, gitOf(more))).toBe(1);
      const looser = divided((root) => {
        back(root);
        write(root, LIST, text(list({ ...frozen.ceilings, 'src/a.ts': { lines: [31] } })));
      });
      expect(await main(['check'], looser, gitOf(looser))).toBe(1);
      const other = divided((root) => {
        back(root);
        write(root, 'src/b.ts', lines(21));
        write(root, LIST, text(list({ ...frozen.ceilings, 'src/b.ts': { lines: [21] } })));
      });
      expect(await main(['check'], other, gitOf(other))).toBe(1);
    });

    test('is no cover for a ceiling the file had only with other content', async () => {
      const root = divided((at) => {
        write(at, LIST, text(frozen));
      });
      expect(await main(['check'], root, gitOf(root))).toBe(1);
    });

    test('of a move puts the file back in the place it came from, which no other file may then take', () => {
      const before = list({ 'new.ts': { lines: [20] } });
      const gone = (path: string): boolean => path !== 'new.ts';
      const grew = new Set(['old.ts']);
      const one = list({ 'old.ts': { lines: [25] } });
      expect(raised(before, one, gone, grew)).toEqual([]);
      const two = list({ 'extra.ts': { lines: [20] }, 'old.ts': { lines: [20] } });
      expect(raised(before, two, gone, grew)).toHaveLength(1);
    });
  });

  /** Two branches from one base, each lowering, and the second rebased on the first as the merge queue does it. */
  const queued = async (
    first: Readonly<Record<string, string>>,
    second: Readonly<Record<string, string>>,
  ): Promise<{ readonly root: string; readonly conflict: string }> => {
    const root = repository();
    const change = async (files: Readonly<Record<string, string>>): Promise<void> => {
      for (const [path, source] of Object.entries(files)) write(root, path, source);
      expect(await main(['lower'], root)).toBe(0);
      commit(root);
    };
    await change(first);
    run(root, 'switch', '-q', '-c', 'other', 'main');
    await change(second);
    try {
      run(root, 'rebase', '-q', 'change');
    } catch {
      return { root, conflict: run(root, 'diff', '--name-only', '--diff-filter=U').trim() };
    }
    return { root, conflict: '' };
  };

  test('two changes that lower neighbouring files merge without a conflict', async () => {
    const { root, conflict } = await queued(
      { 'src/a.ts': numbered(1, 28) },
      { 'src/b.ts': lines(18) },
    );
    expect(conflict).toBe('');
    expect(ceilingsOf(root)).toEqual({
      'src/a.ts': { lines: [28] },
      'src/b.ts': { lines: [18] },
      'src/c.ts': { lines: [15] },
    });
  });

  test('two that lower one file to different sizes conflict in the list, their code apart or not', async () => {
    const { conflict } = await queued(
      { 'src/a.ts': numbered(3, 30) },
      { 'src/a.ts': numbered(1, 25) },
    );
    expect(conflict).toBe(LIST);
  });

  test('two that lower one file by as much merge, and the queue lets the second through with room left over', async () => {
    const { root, conflict } = await queued(
      { 'src/a.ts': numbered(3, 30) },
      { 'src/a.ts': numbered(1, 28) },
    );
    expect(conflict).toBe('');
    expect(ceilingsOf(root)['src/a.ts']).toEqual({ lines: [28] });
    expect(await main(['check'], root, gitOf(root), 'merge_group')).toBe(0);
    expect(await main(['lower'], root)).toBe(0);
    expect(ceilingsOf(root)['src/a.ts']).toEqual({ lines: [26] });
  });
});

describe('the repository’s own list and wiring', () => {
  const ruleOn = async (path: string, name = 'size-ceiling'): Promise<unknown> => {
    const config = (await eslint.calculateConfigForFile(path)) as {
      rules: Record<string, unknown>;
    };
    return config.rules[`purlay/${name}`];
  };

  /** The rule that holds each measure. */
  const HELD_BY: Readonly<Record<Measure, string>> = {
    lines: 'size-ceiling',
    functions: 'size-ceiling',
    complexity: 'size-ceiling',
    depth: 'size-ceiling',
    waits: 'clock-wait',
    bounds: 'clock-wait',
    roles: 'api-roles',
    transactions: 'api-doors',
    publishes: 'api-doors',
    queries: 'api-doors',
    uncontracted: 'api-contracts',
  };

  test('holds every file it names to each measure it gives: sizes, waits, and what the API does out of place', async () => {
    const own = readList();
    const paths = [...Object.keys(own.ceilings), ...Object.keys(own.exemptFromLines)];
    for (const path of paths) {
      const measures = Object.keys(own.ceilings[path] ?? { lines: [] }) as Measure[];
      for (const name of new Set(measures.map((measure) => HELD_BY[measure])))
        expect({ path, name, rule: await ruleOn(path, name) }).toEqual({ path, name, rule: [2] });
    }
  });

  test('has every ceiling on its step', () => {
    for (const [path, sizes] of Object.entries(readList().ceilings))
      for (const name of MEASURE_NAMES)
        expect({ path, [name]: sizes[name]?.map((size) => ceilingOf(name, size)) }).toEqual({
          path,
          [name]: sizes[name]?.slice(),
        });
  });

  test('leaves out tests, what only tests use, and what is generated', async () => {
    for (const path of [
      'apps/web/src/a.test.tsx',
      'apps/api/src/testing/users.ts',
      'apps/api/src/features/projects/testing.ts',
      'apps/api/src/features/chat/degradation.testing.ts',
      'packages/tokens/src/generated/names.ts',
    ])
      expect({ path, rule: await ruleOn(path) }).toEqual({ path, rule: undefined });
  });

  test('has the limits CONTRIBUTING.md §1 states', () => {
    const { lines: file, functions, complexity, depth } = readList().limits;
    expect(readFileSync('CONTRIBUTING.md', 'utf8').replace(/\s+/g, ' ')).toContain(
      `at most ${String(file)} lines of code, a function ${String(functions)}, a complexity of ${String(complexity)} and ${String(depth)} levels of nesting`,
    );
  });

  test('gives every exemption a reason that names its issue or decision', () => {
    for (const reason of Object.values(readList().exemptFromLines))
      expect(reason).toMatch(/\((?:#|D-)\d+\)\.$/);
  });
});
