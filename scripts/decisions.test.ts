/**
 * The decision record's index and numbering (`scripts/decisions.ts`, D-345, D-423).
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Run } from './ci-changes';
import {
  type Git,
  CATEGORIES,
  draft,
  fileName,
  isCategory,
  main,
  baseNumbers,
  builtOn,
  numbersOf,
  nextNumber,
  numberClashes,
  numbersAddedBy,
  openClaims,
  parseDecision,
  placeHere,
  readRecord,
  RECORD,
  renderIndex,
  renderList,
  slugOf,
  withIndex,
} from './decisions';

/** Spelled in two parts so this file does not cite decisions that do not exist (`check-docs.py`). */
const D = 'D-';

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const aRecord = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'decisions-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

describe('a decision file', () => {
  test('is named by its number and a few words of its title', () => {
    expect(
      slugOf('The account door reads as a menu, and "you are here" has one tone — amends D-124'),
    ).toBe('account-door-reads-as-menu-you-here');
    expect(slugOf('Türkçe başlık: Çalışma alanı')).toBe('turkce-baslik-calisma-alani');
    expect(fileName(7, 'two-ways')).toBe(`${D}7-two-ways.md`);
  });

  test('is read for its number, title, day and what it amends', () => {
    const decision = parseDecision(
      'web-ui',
      `${D}12-a-door.md`,
      `# ${D}12. A door — amends ${D}3, ${D}4\n\n**Decided (the owner, 2026-11-26).** Text.\n`,
    );
    expect(decision).toEqual({
      number: 12,
      title: `A door — amends ${D}3, ${D}4`,
      category: 'web-ui',
      path: `web-ui/${D}12-a-door.md`,
      decided: '2026-11-26',
      amends: [3, 4],
    });
  });

  test('amends each decision its title changes once, however it says so, and not one it only builds on', () => {
    const amends = (title: string): readonly number[] =>
      parseDecision('data', `${D}9-x.md`, `# ${D}9. ${title}\n`)?.amends ?? [];
    expect(amends(`A — supersedes S-1, amends ${D}1, ${D}4, ${D}1 §2`)).toEqual([1, 4]);
    expect(amends(`B — revises ${D}12`)).toEqual([12]);
    expect(amends(`C — builds on ${D}3; amends ${D}5`)).toEqual([5]);
    expect(amends(`D — extends ${D}6, answers ${D}7`)).toEqual([]);
    expect(amends('What changes when nothing is cited')).toEqual([]);
  });

  test('that builds on another does not count as amending it, and a file that is no decision is skipped', () => {
    expect(
      parseDecision('data', `${D}2-x.md`, `# ${D}2. X — builds on ${D}1\n\nNo date.`)?.amends,
    ).toEqual([]);
    expect(parseDecision('data', `${D}2-x.md`, `# ${D}2. X\n\nNo date.`)?.decided).toBeUndefined();
    expect(parseDecision('data', 'README.md', `# ${D}2. X`)).toBeUndefined();
    expect(parseDecision('data', `${D}2-x.md`, '# Something else')).toBeUndefined();
  });
});

describe('the record', () => {
  const root = aRecord({
    [`data/${D}2-second.md`]: `# ${D}2. Second — amends ${D}1\n\n**Decided (the owner, 2026-01-02).** On 2026-01-02.`,
    [`product/${D}1-first.md`]: `# ${D}1. First | with a bar\n\n*Amended by ${D}2: x.* Amended 2026-05-05.`,
    'product/notes.txt': 'not a decision',
    'README.md': 'x',
  });

  test('is read in number order across categories, and only from the categories', () => {
    expect(readRecord(root).map((decision) => decision.number)).toEqual([1, 2]);
    expect(nextNumber(readRecord(root).map((decision) => decision.number))).toBe(3);
    expect(nextNumber([])).toBe(1);
  });

  test('is listed by category, linking each file and naming what amended it', () => {
    const index = renderList(readRecord(root));
    expect(index).toContain(
      `| [${D}1](product/${D}1-first.md) | First \\| with a bar |  | ${D}2 |`,
    );
    expect(index).toContain(`| [${D}2](data/${D}2-second.md) | Second | 2026-01-02 |  |`);
    expect(index).toContain('### product (1)');
    expect(index).toContain('### mobile (0)');
    expect(index).toContain('2 decisions.');
  });

  test('has a committed index of its categories alone, which no new decision changes', () => {
    const index = renderIndex();
    expect(index).toContain(`| [product](product/) | ${CATEGORIES[0][1]} |`);
    expect(index).toContain('| [integrations](integrations/) |');
    expect(index).not.toMatch(/D-\d|\d+ decisions|\(\d+\)/);
  });

  test('replaces only what is between the markers, and refuses a README that lost them', () => {
    const index = renderIndex();
    const [start, end] = [index.split('\n')[0]!, index.split('\n').at(-1)!];
    const readme = `# Before\n\n${start}\nold\n${end}\n\nAfter\n`;
    expect(withIndex(readme, index)).toBe(`# Before\n\n${index}\n\nAfter\n`);
    expect(() => withIndex('# No markers', index)).toThrow('lost its index markers');
  });

  test('escapes literal backslashes and pipes when writing a title to the table', () => {
    const path = `product/${D}1-first.md`;
    const title = String.raw`Path\| group | next`;
    const escapedTitle = String.raw`Path\\\| group \| next`;
    const record = aRecord({ [path]: `# ${D}1. ${title}` });
    expect(renderList(readRecord(record))).toContain(
      `| [${D}1](${path}) | ${escapedTitle} |  |  |`,
    );
  });
});

describe('a new decision', () => {
  test('is drafted from the template with its number, title and day', () => {
    const text = draft(500, 'A new thing', '2026-11-26');
    expect(text.startsWith(`# ${D}500. A new thing\n`)).toBe(true);
    expect(text).toContain('**Decided (the owner, 2026-11-26).**');
    expect(text).toContain('**Cost of reversing.**');
  });

  test('is numbered past the highest a branch holds, read from its list of files', () => {
    expect(
      numbersOf([
        `docs/decisions/product/${D}2-x.md`,
        `docs/decisions/web-ui/${D}10-y.md`,
        'docs/decisions/README.md',
        'docs/decisions/_template.md',
        `docs/decisions/data/${D}9-z.md`,
      ]),
    ).toEqual([2, 9, 10]);
    expect(numbersOf(['docs/decisions/README.md'])).toEqual([]);
  });

  test('goes in a known category', () => {
    expect(isCategory('web-ui')).toBe(true);
    expect(isCategory('misc')).toBe(false);
    expect(CATEGORIES.length).toBe(9);
  });
});

describe("the repository's own record", () => {
  test('has an index that is what the categories say, and no line any decision pull request edits', () => {
    const readme = readFileSync(join(RECORD, 'README.md'), 'utf8');
    expect(withIndex(readme, renderIndex())).toBe(readme);
    // A row, a count or an "amended by" cell is a line two pull requests that each add a decision would both edit.
    expect(readme).not.toMatch(/^\| \[D-\d+\]|^\d+ decisions\.|^### \S+ \(\d+\)/m);
  });
});

/** GitHub with these files on main and on each open pull request; a path that is not given fails. */
const github =
  (main: readonly string[], pulls: Readonly<Record<number, readonly string[]>>): Run =>
  (command) => {
    const path = command[3] ?? '';
    const pull = /pulls\/(\d+)\/files/.exec(path)?.[1];
    const lines = path.includes('/git/trees/main')
      ? ['false', ...main]
      : pull === undefined
        ? Object.keys(pulls)
        : pulls[Number(pull)];
    return lines === undefined
      ? { exitCode: 1, stdout: '', stderr: 'HTTP 502' }
      : { exitCode: 0, stdout: lines.join('\n'), stderr: '' };
  };
const unreachable: Run = () => ({ exitCode: 1, stdout: '', stderr: 'HTTP 502\n' });

describe('a number another open pull request holds', () => {
  const claims = openClaims(
    github([], {
      7: [`${RECORD}/product/${D}5-one.md`, 'apps/api/src/x.ts'],
      9: [`${RECORD}/data/${D}5-other.md`, `${RECORD}/data/${D}6-more.md`],
      11: ['README.md', `elsewhere/${D}5-copy.md`],
    }),
  );

  test('is read from the files each adds to the record', () => {
    expect([...claims]).toEqual([
      [7, [5]],
      [9, [5, 6]],
      [11, []],
    ]);
  });

  test('turns down the later of the two, naming the other and a free number', () => {
    expect(numberClashes(9, [5, 6], claims)).toEqual([
      expect.stringMatching(/^D-5 is taken by #7, .+ to D-7 /) as string,
    ]);
    expect(numberClashes(7, [5], claims)).toEqual([]);
  });

  test('turns down no pull request for its own number, or one that brings no decision', () => {
    expect(numberClashes(9, [6], claims)).toEqual([]);
    expect(numberClashes(12, [], claims)).toEqual([]);
  });

  test('asks GitHub for files added or renamed, and for no fork', () => {
    const asked: string[] = [];
    const listening: Run = (command) => {
      asked.push(command.join(' '));
      return { exitCode: 0, stdout: '', stderr: '' };
    };
    numbersAddedBy(3, listening);
    openClaims(listening);
    expect(asked[0]).toContain('select(.status != "modified" and .status != "removed")');
    expect(asked[1]).toContain('select(.head.repo.full_name == .base.repo.full_name)');
  });

  test('is an error, not "none", when GitHub cannot be read', () => {
    expect(() => openClaims(unreachable)).toThrow('HTTP 502');
  });
});

describe('a branch judged before its text is sent', () => {
  const claims = openClaims(
    github([], {
      7: [`${RECORD}/product/${D}5-one.md`],
      9: [`${RECORD}/data/${D}6-mine.md`],
      11: [`${RECORD}/data/${D}6-later.md`],
    }),
  );
  const onBranch =
    (name: string): Git =>
    () =>
      name === '' ? undefined : `${name}\n`;
  /** GitHub asked for the open pull requests of one head: these answer. */
  const answering =
    (pulls: string, asked: string[] = []): Run =>
    (command) => {
      asked.push(command[3] ?? '');
      return { exitCode: 0, stdout: pulls, stderr: '' };
    };

  test('takes no number for its own open pull request’s', () => {
    const place = placeHere(onBranch('chore/mine'), answering('9\n'));
    expect(numberClashes(place, [6], claims)).toEqual([]);
    expect(numberClashes(place, [5], claims)).toEqual([
      expect.stringContaining('taken by #7') as string,
    ]);
  });

  test('comes after every open pull request while it has none of its own', () => {
    const place = placeHere(onBranch('chore/mine'), answering(''));
    expect(numberClashes(place, [6], claims)).toEqual([
      expect.stringContaining('taken by #9, #11') as string,
    ]);
  });

  test('asks for the pull request of the branch in this repository alone', () => {
    const asked: string[] = [];
    placeHere(onBranch('chore/a#b'), answering('', asked));
    expect(asked).toEqual(['repos/{owner}/{repo}/pulls?state=open&head={owner}:chore%2Fa%23b']);
  });

  test('asks nothing where no branch is checked out', () => {
    const asked: string[] = [];
    expect(placeHere(onBranch(''), answering('9', asked))).toBe(Number.POSITIVE_INFINITY);
    expect(asked).toEqual([]);
  });

  test('is an error, not "none", when GitHub cannot be read', () => {
    expect(() => placeHere(onBranch('chore/mine'), unreachable)).toThrow('HTTP 502');
  });
});

describe('the decision commands', () => {
  const repositoryReadme = '# Purlay\n\nWhy — every decision, one file each.\n';
  const document = (index: string): string => `# Decision record\n\n${index}\n\nKeep this prose.\n`;
  const [start, end] = [renderIndex().split('\n')[0]!, renderIndex().split('\n').at(-1)!];
  const stale = document(
    `${start}\n\n2 decisions.\n\n| [${D}1](product/${D}1-first.md) | First |  |  |\n${end}`,
  );
  const repository = (readme = document(renderIndex())): string =>
    aRecord({
      'README.md': repositoryReadme,
      [`${RECORD}/README.md`]: readme,
      [`${RECORD}/_template.md`]: readFileSync(join(RECORD, '_template.md'), 'utf8'),
      [`${RECORD}/product/${D}1-first.md`]: `# ${D}1. First\n`,
    });

  test('index check refuses a stale index without writing, and regenerating it keeps the surrounding prose', () => {
    const root = repository(stale);
    const readme = join(root, RECORD, 'README.md');
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      expect(main(['index', '--check'], root)).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('is out of date'));
      expect(readFileSync(readme, 'utf8')).toBe(stale);

      expect(main(['index'], root)).toBe(0);
      expect(out).toHaveBeenCalledWith('decisions index: wrote the categories');
      expect(readFileSync(readme, 'utf8')).toBe(document(renderIndex()));
      expect(main(['index', '--check'], root)).toBe(0);
      expect(out).toHaveBeenCalledWith('decisions index: up to date');
      expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(repositoryReadme);
    } finally {
      error.mockRestore();
      out.mockRestore();
    }
  });

  test('new writes the next decision from the repository template and edits no other file (D-423)', () => {
    const root = repository();
    const destination = join(RECORD, 'data', `${D}2-second-record.md`);
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      expect(
        main(['new', 'data', '  Second', 'record  '], root, () => undefined, github([], {})),
      ).toBe(0);
      expect(out).toHaveBeenCalledWith(destination);
      const made = readFileSync(join(root, destination), 'utf8');
      expect(made).toStartWith(`# ${D}2. Second record\n`);
      expect(made).toMatch(/\*\*Decided \(the owner, \d{4}-\d{2}-\d{2}\)\.\*\*/);
      // Two pull requests that each add a decision then do not both edit the README.
      expect(readFileSync(join(root, RECORD, 'README.md'), 'utf8')).toBe(document(renderIndex()));
      expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(repositoryReadme);
    } finally {
      out.mockRestore();
    }
  });

  test('new goes past what main and the open pull requests hold, and past the branch alone, with a warning, when GitHub is out', () => {
    const root = repository();
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    const made = (spawn: Run): unknown => {
      expect(main(['new', 'data', 'Third'], root, () => undefined, spawn)).toBe(0);
      return out.mock.lastCall?.[0];
    };
    const onMain = [`${RECORD}/data/${D}4-landed.md`];
    try {
      expect(made(github(onMain, {}))).toBe(join(RECORD, 'data', `${D}5-third.md`));
      expect(made(github(onMain, { 8: [`${RECORD}/product/${D}9-open.md`] }))).toBe(
        join(RECORD, 'data', `${D}10-third.md`),
      );
      expect(error).not.toHaveBeenCalled();
      expect(made(unreachable)).toBe(join(RECORD, 'data', `${D}11-third.md`));
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/^warning: .+HTTP 502$/));
      // A list GitHub cut short is no answer either.
      const cut: Run = () => ({ exitCode: 0, stdout: 'true\n', stderr: '' });
      expect(made(cut)).toBe(join(RECORD, 'data', `${D}12-third.md`));
      expect(error).toHaveBeenCalledTimes(2);
    } finally {
      out.mockRestore();
      error.mockRestore();
    }
  });

  test('list prints every decision by category, from the files as they are', () => {
    const root = repository();
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      expect(main(['list'], root)).toBe(0);
      expect(out).toHaveBeenCalledWith(renderList(readRecord(join(root, RECORD))));
      expect(out).toHaveBeenCalledWith(
        expect.stringContaining(`| [${D}1](product/${D}1-first.md) | First |`),
      );
    } finally {
      out.mockRestore();
    }
  });

  test('base says every decision number of a branch, fetched alone, and nothing when it cannot be read', () => {
    const asked: string[][] = [];
    // CI's checkout is one commit deep, so the base is fetched one commit deep too.
    const git = (args: readonly string[]): string | undefined => {
      asked.push([...args]);
      if (args[0] === 'rev-parse') return 'true\n';
      return args[0] === 'fetch'
        ? ''
        : `docs/decisions/web-ui/${D}12-y.md\ndocs/decisions/data/${D}7-x.md\n`;
    };
    expect(baseNumbers('main', git)).toBe('7,12');
    // The merge queue names its base as a ref.
    expect(baseNumbers('refs/heads/main', git)).toBe('7,12');
    expect(asked).toEqual([
      ['rev-parse', '--is-shallow-repository'],
      ['fetch', '--depth=1', '--no-tags', 'origin', 'refs/heads/main'],
      ['ls-tree', '-r', '--name-only', 'FETCH_HEAD', RECORD],
      ['rev-parse', '--is-shallow-repository'],
      ['fetch', '--depth=1', '--no-tags', 'origin', 'refs/heads/main'],
      ['ls-tree', '-r', '--name-only', 'FETCH_HEAD', RECORD],
    ]);
    expect(baseNumbers('main', () => undefined)).toBe('');
    expect(
      baseNumbers('main', (args) =>
        args[0] === 'rev-parse' ? 'true\n' : args[0] === 'fetch' ? '' : undefined,
      ),
    ).toBe('');
    expect(
      baseNumbers('main', (args) =>
        args[0] === 'rev-parse'
          ? 'true\n'
          : args[0] === 'fetch'
            ? ''
            : 'docs/decisions/README.md\n',
      ),
    ).toBe('');
    // A branch name is text a pull request chose: anything but a plain name is not even asked for.
    for (const branch of ['x;rm -rf', '../main', '', 'a b', 'refs/heads/']) {
      expect(baseNumbers(branch, git), branch).toBe('');
    }
  });

  test('base fetches with no depth in a full clone, and fetches nothing when it cannot tell which clone it is in', () => {
    const asked: string[][] = [];
    const full = (args: readonly string[]): string | undefined => {
      asked.push([...args]);
      if (args[0] === 'rev-parse') return 'false\n';
      return args[0] === 'fetch' ? '' : `docs/decisions/data/${D}7-x.md\n`;
    };
    expect(baseNumbers('main', full)).toBe('7');
    expect(asked[1]).toEqual(['fetch', '--no-tags', 'origin', 'refs/heads/main']);

    asked.length = 0;
    const unsure = (args: readonly string[]): string | undefined => {
      asked.push([...args]);
      return args[0] === 'rev-parse' ? undefined : '';
    };
    expect(baseNumbers('main', unsure)).toBe('');
    expect(asked).toEqual([['rev-parse', '--is-shallow-repository']]);
  });

  test('base reads a commit named by its hash, and with no name the commit HEAD was built on (its first parent)', () => {
    const [built, other] = ['a'.repeat(40), 'b'.repeat(40)];
    const asked: string[][] = [];
    const git = (args: readonly string[]): string | undefined => {
      asked.push([...args]);
      if (args[0] === 'cat-file')
        return `tree ${'c'.repeat(40)}\nparent ${built}\nparent ${other}\nauthor x\n`;
      if (args[0] === 'rev-parse') return 'true\n';
      return args[0] === 'fetch' ? '' : `docs/decisions/data/${D}7-x.md\n`;
    };
    expect(baseNumbers(other, git)).toBe('7');
    expect(builtOn(git)).toBe(built);
    expect(asked).toEqual([
      ['rev-parse', '--is-shallow-repository'],
      ['fetch', '--depth=1', '--no-tags', 'origin', other],
      ['ls-tree', '-r', '--name-only', 'FETCH_HEAD', RECORD],
      ['cat-file', '-p', 'HEAD'],
    ]);
    // A commit with no parent, or none to read, names no base: the command then refuses.
    expect(builtOn((args) => (args[0] === 'cat-file' ? `tree ${built}\nauthor x\n` : ''))).toBe('');
    expect(builtOn(() => undefined)).toBe('');

    // Named nothing, the command reads the commit HEAD was built on: what CI runs.
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      asked.length = 0;
      expect(main(['base'], aRecord({}), git)).toBe(0);
      expect(asked[2]).toEqual(['fetch', '--depth=1', '--no-tags', 'origin', built]);
    } finally {
      out.mockRestore();
    }
  });

  describe('base, in real clones', () => {
    /** Runs git in one directory, and answers its output, or undefined when it failed (the type `main` takes). */
    const gitIn =
      (directory: string) =>
      (args: readonly string[]): string | undefined => {
        const done = Bun.spawnSync(['git', '-C', directory, ...args], {
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'x',
            GIT_AUTHOR_EMAIL: 'x@x',
            GIT_COMMITTER_NAME: 'x',
            GIT_COMMITTER_EMAIL: 'x@x',
          },
        });
        return done.exitCode === 0 ? done.stdout.toString() : undefined;
      };
    const must = (answer: string | undefined): string => {
      if (answer === undefined) throw new Error('a git command of the setup failed');
      return answer;
    };
    const add = (
      git: (args: readonly string[]) => string | undefined,
      directory: string,
      path: string,
    ): void => {
      mkdirSync(join(directory, path, '..'), { recursive: true });
      writeFileSync(join(directory, path), `# ${/D-\d+/.exec(path)![0]}. x\n`);
      must(git(['add', '.']));
      must(git(['commit', '-qm', path]));
    };

    test('reads the base the tree was built on, not main as it is by then: a decision main got later is not "gone"', () => {
      const root = aRecord({});
      const [origin, work, ci] = ['origin', 'work', 'ci'].map((name) => join(root, name)) as [
        string,
        string,
        string,
      ];
      for (const directory of [origin, work, ci]) mkdirSync(directory);
      must(gitIn(origin)(['init', '-q', '--bare', '-b', 'main']));
      must(gitIn(origin)(['config', 'uploadpack.allowReachableSHA1InWant', 'true']));
      const git = gitIn(work);
      must(git(['init', '-q', '-b', 'main']));
      add(git, work, `${RECORD}/data/${D}1-first.md`);
      must(git(['push', '-q', origin, 'main']));
      // The pull request adds D-3; GitHub builds its merge commit on main as it is now.
      must(git(['checkout', '-q', '-b', 'pull']));
      add(git, work, `${RECORD}/data/${D}3-pulled.md`);
      must(git(['checkout', '-q', 'main']));
      must(git(['merge', '-q', '--no-ff', '--no-edit', 'pull']));
      must(git(['push', '-q', origin, 'HEAD:refs/pull/1/merge']));
      // Main then gets D-2 from another pull request, before this one's check runs (or before a rerun).
      must(git(['reset', '-q', '--hard', 'HEAD^1']));
      add(git, work, `${RECORD}/data/${D}2-landed-meanwhile.md`);
      must(git(['push', '-q', origin, 'main']));
      // CI's clone: the merge commit alone, one commit deep, as `actions/checkout` makes it.
      const clone = gitIn(ci);
      must(clone(['init', '-q']));
      must(clone(['remote', 'add', 'origin', origin]));
      must(clone(['fetch', '-q', '--depth=1', 'origin', 'refs/pull/1/merge']));
      must(clone(['checkout', '-q', 'FETCH_HEAD']));

      expect(baseNumbers('main', clone)).toBe('1,2');
      expect(baseNumbers(builtOn(clone), clone)).toBe('1');
      // CI's clone stays as it was made: shallow, and the base read one commit deep.
      expect(clone(['rev-parse', '--is-shallow-repository'])).toBe('true\n');
      expect(clone(['rev-list', '--count', 'FETCH_HEAD'])).toBe('1\n');
    });

    test("leaves a developer's full clone full: no `.git/shallow`, and the base's whole history (#1846)", () => {
      const root = aRecord({});
      const [origin, work, developer] = ['origin', 'work', 'developer'].map((name) =>
        join(root, name),
      ) as [string, string, string];
      for (const directory of [origin, work]) mkdirSync(directory);
      must(gitIn(origin)(['init', '-q', '--bare', '-b', 'main']));
      must(gitIn(origin)(['config', 'uploadpack.allowReachableSHA1InWant', 'true']));
      const git = gitIn(work);
      must(git(['init', '-q', '-b', 'main']));
      add(git, work, `${RECORD}/data/${D}1-first.md`);
      add(git, work, `${RECORD}/data/${D}2-second.md`);
      must(git(['push', '-q', origin, 'main']));
      must(gitIn(root)(['clone', '-q', origin, developer]));
      const clone = gitIn(developer);
      const stayedFull = (): void => {
        expect(existsSync(join(developer, '.git/shallow'))).toBe(false);
        expect(clone(['rev-parse', '--is-shallow-repository'])).toBe('false\n');
      };

      // Main moves on after the clone: the branch named, and a commit named by its hash, are both new to it.
      add(git, work, `${RECORD}/data/${D}3-third.md`);
      must(git(['push', '-q', origin, 'main']));
      expect(baseNumbers('main', clone)).toBe('1,2,3');
      stayedFull();
      expect(clone(['rev-list', '--count', 'FETCH_HEAD'])).toBe('3\n');

      add(git, work, `${RECORD}/data/${D}4-fourth.md`);
      must(git(['push', '-q', origin, 'main']));
      const fourth = must(git(['rev-parse', 'HEAD'])).trim();
      expect(baseNumbers(fourth, clone)).toBe('1,2,3,4');
      stayedFull();
      expect(clone(['rev-list', '--count', 'FETCH_HEAD'])).toBe('4\n');
    });
  });

  test('base writes what it found for CI to read, and fails when it found nothing, so the check is never told less', () => {
    const root = repository();
    const output = join(root, 'output');
    writeFileSync(output, '');
    const before = process.env['GITHUB_OUTPUT'];
    process.env['GITHUB_OUTPUT'] = output;
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(
        main(['base', 'main'], root, (args) =>
          args[0] === 'fetch' ? '' : `${RECORD}/data/${D}9-x.md\n${RECORD}/data/${D}3-y.md`,
        ),
      ).toBe(0);
      expect(readFileSync(output, 'utf8')).toBe('numbers=3,9\n');
      expect(out).toHaveBeenCalledWith(`the base branch’s decisions: 2, up to ${D}9`);
      expect(main(['base', 'main'], root, () => undefined)).toBe(1);
      expect(readFileSync(output, 'utf8')).toBe('numbers=3,9\n');
      expect(error).toHaveBeenLastCalledWith(expect.stringContaining('could not be read'));
    } finally {
      out.mockRestore();
      error.mockRestore();
      if (before === undefined) delete process.env['GITHUB_OUTPUT'];
      else process.env['GITHUB_OUTPUT'] = before;
    }
  });

  test('refuses an unknown command, category or missing title without touching the record', () => {
    const root = repository();
    const record = join(root, RECORD);
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(main(['publish'], root)).toBe(1);
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('usage: bun scripts/decisions.ts'),
      );
      for (const argv of [['new'], ['new', 'misc', 'Second'], ['new', 'data', '   ']]) {
        expect(main(argv, root)).toBe(1);
      }
      expect(error).toHaveBeenLastCalledWith(
        expect.stringContaining('usage: bun run decision:new'),
      );
      expect(readdirSync(record).sort()).toEqual(['README.md', '_template.md', 'product']);
      expect(readFileSync(join(record, 'README.md'), 'utf8')).toBe(document(renderIndex()));
      expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(repositoryReadme);
    } finally {
      error.mockRestore();
    }
  });
});
