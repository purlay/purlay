/**
 * What a workflow's expressions and its "what changed" steps really do (GATES-4).
 *
 * In a GitHub expression `0`, `false`, `''` and `null` are falsy, so `a && 0 || 1` is always `1`: both path-filtered
 * workflows checked a queue entry out one commit deep, `git diff` failed on the missing base, and the step read the
 * empty list as "relevant" — the image was built and the rehearsal run on every entry, whatever it touched.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Step {
  id?: string;
  run?: string;
  shell?: string;
  uses?: string;
  with?: Record<string, unknown>;
}
interface Job {
  env?: Record<string, string>;
  steps?: Step[];
}

const WORKFLOWS = '.github/workflows';
const files = readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file));
const jobsOf = (file: string): Job[] =>
  Object.values(
    (Bun.YAML.parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as { jobs: Record<string, Job> })
      .jobs,
  );

/** `x && <falsy> || y` is `y` for every `x`. */
const FALSY_MIDDLE = /&&\s*(?:0|false|null|'')\s*\|\|/;

describe('workflow expressions', () => {
  test.each(files)('%s has no conditional whose chosen value is falsy', (file) => {
    const offending = readFileSync(join(WORKFLOWS, file), 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#') && FALSY_MIDDLE.test(line));
    expect(offending).toEqual([]);
  });

  // Without `shell: bash` a step runs as `bash -e`, without pipefail: a listing that failed partway is read as whole.
  test.each(files)('%s runs every step that pipes into pr-touches.sh with pipefail', (file) => {
    for (const step of jobsOf(file).flatMap((job) => job.steps ?? [])) {
      if (step.run?.includes('scripts/pr-touches.sh') === true) expect(step.shell).toBe('bash');
    }
  });
});

const directories: string[] = [];
afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

const IDENTITY = {
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
};

/** A repository with one commit, and one more on top that changes `changed`, or moves `movedFrom` to it. */
const aGroup = (
  changed: string,
  movedFrom?: string,
): { root: string; base: string; head: string } => {
  const root = mkdtempSync(join(tmpdir(), 'queue-group-'));
  directories.push(root);
  const git = (...args: string[]): string => {
    const done = Bun.spawnSync(['git', ...args], {
      cwd: root,
      env: { ...process.env, ...IDENTITY },
    });
    if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    return done.stdout.toString().trim();
  };
  const write = (path: string, text: string): void => {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  git('init', '--quiet');
  write('README.md', 'base\n');
  mkdirSync(join(root, 'scripts'));
  copyFileSync('scripts/pr-touches.sh', join(root, 'scripts/pr-touches.sh'));
  chmodSync(join(root, 'scripts/pr-touches.sh'), 0o755);
  if (movedFrom !== undefined) write(movedFrom, 'moved\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  if (movedFrom === undefined) write(changed, 'changed\n');
  else {
    mkdirSync(join(root, dirname(changed)), { recursive: true });
    git('mv', movedFrom, changed);
  }
  git('add', '.');
  git('commit', '--quiet', '-m', 'change');
  return { root, base, head: git('rev-parse', 'HEAD') };
};

describe.each(['image.yml', 'restore-rehearsal.yml'])('%s deciding whether to run', (file) => {
  const job = jobsOf(file).find((candidate) =>
    candidate.steps?.some((step) => step.id === 'changes'),
  )!;
  const step = job.steps!.find((candidate) => candidate.id === 'changes')!;

  /** The step's own script, run the way `shell: bash` runs it. */
  const decide = (
    group: { root: string },
    environment: Record<string, string>,
  ): { status: number; log: string; output: string } => {
    const output = join(group.root, '.github-output');
    writeFileSync(output, '');
    const done = Bun.spawnSync(
      ['bash', '--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run!],
      {
        cwd: group.root,
        env: {
          ...process.env,
          // A runner's git has its own defaults (quoted non-ASCII paths, rename detection), not this machine's.
          GIT_CONFIG_GLOBAL: '/dev/null',
          PATTERN: job.env!['PATTERN']!,
          GITHUB_OUTPUT: output,
          ...environment,
        },
      },
    );
    return {
      status: done.exitCode ?? -1,
      log: done.stdout.toString(),
      output: readFileSync(output, 'utf8').trim(),
    };
  };

  const queueEntry = (changed: string, base?: string): ReturnType<typeof decide> => {
    const group = aGroup(changed);
    return decide(group, {
      EVENT: 'merge_group',
      GROUP_BASE: base ?? group.base,
      GROUP_HEAD: group.head,
    });
  };

  test('reads a queue entry’s files in a clone one commit deep, once the step before has fetched its base', () => {
    const { root, base, head } = aGroup('docs/OVERVIEW.md');
    const clone = mkdtempSync(join(tmpdir(), 'queue-clone-'));
    directories.push(clone);
    const run = (...command: string[]): void => {
      const done = Bun.spawnSync(command, {
        cwd: clone,
        env: { ...process.env, ...IDENTITY, GROUP_BASE: base },
      });
      if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    };
    run('git', '-C', root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    run('git', 'init', '--quiet');
    run('git', 'remote', 'add', 'origin', `file://${root}`);
    run('git', 'fetch', '--quiet', '--depth=1', 'origin', head);
    run('git', 'checkout', '--quiet', 'FETCH_HEAD');
    const entry = { EVENT: 'merge_group', GROUP_BASE: base, GROUP_HEAD: head };
    // Without the base the entry counts as touching everything.
    expect(decide({ root: clone }, entry)).toMatchObject({ status: 0, output: 'relevant=true' });

    const before = job.steps![job.steps!.indexOf(step) - 1]!;
    expect(before).toMatchObject({
      if: "github.event_name == 'merge_group'",
      'timeout-minutes': 3,
      'continue-on-error': true,
      env: { GROUP_BASE: '${{ github.event.merge_group.base_sha }}' },
    });
    run('bash', '-e', '-c', before.run!);
    expect(decide({ root: clone }, entry)).toMatchObject({ status: 0, output: 'relevant=false' });
  });

  test('skips a queue entry that touches only a document', () => {
    expect(queueEntry('docs/OVERVIEW.md')).toMatchObject({ status: 0, output: 'relevant=false' });
  });

  /** What the pull request's file listing answers, through the step's own `jq` filter. */
  const pullRequest = (listing: readonly object[]): ReturnType<typeof decide> => {
    const group = aGroup('README.md');
    mkdirSync(join(group.root, 'bin'));
    writeFileSync(join(group.root, 'listing.json'), JSON.stringify(listing));
    writeFileSync(
      join(group.root, 'bin/gh'),
      '#!/bin/sh\nwhile [ "$1" != --jq ]; do shift; done\nexec jq -r "$2" listing.json\n',
      { mode: 0o755 },
    );
    return decide(group, {
      EVENT: 'pull_request',
      REPOSITORY: 'o/r',
      PULL_REQUEST: '1',
      PATH: `${join(group.root, 'bin')}:${process.env['PATH'] ?? ''}`,
    });
  };

  test('runs for a queue entry that moves a covered file out of what is covered', () => {
    const group = aGroup('docs/moved.ts', 'apps/api/src/moved.ts');
    expect(
      decide(group, { EVENT: 'merge_group', GROUP_BASE: group.base, GROUP_HEAD: group.head }),
    ).toMatchObject({ status: 0, output: 'relevant=true' });
  });

  test('runs for a queue entry whose path is not ASCII', () => {
    expect(queueEntry('apps/api/src/çizelge.ts')).toMatchObject({ output: 'relevant=true' });
  });

  test('runs for a pull request that moves a covered file out of what is covered', () => {
    expect(
      pullRequest([{ filename: 'docs/moved.ts', previous_filename: 'apps/api/src/moved.ts' }]),
    ).toMatchObject({ status: 0, output: 'relevant=true' });
  });

  test('skips a pull request whose listing names nothing covered', () => {
    expect(pullRequest([{ filename: 'docs/OVERVIEW.md' }])).toMatchObject({
      status: 0,
      output: 'relevant=false',
    });
  });

  test('runs for a queue entry that touches the Dockerfile', () => {
    expect(queueEntry('Dockerfile')).toMatchObject({ status: 0, output: 'relevant=true' });
  });

  test('runs, and warns, when the base commit is not in the checkout', () => {
    const done = queueEntry('docs/OVERVIEW.md', '0'.repeat(40));
    expect(done).toMatchObject({ status: 0, output: 'relevant=true' });
    expect(done.log).toContain('::warning::');
  });

  test('runs, and warns, when a pull request’s file listing fails partway', () => {
    const group = aGroup('README.md');
    mkdirSync(join(group.root, 'bin'));
    writeFileSync(join(group.root, 'bin/gh'), '#!/bin/sh\necho apps/web/a.ts\nexit 1\n', {
      mode: 0o755,
    });
    const done = decide(group, {
      EVENT: 'pull_request',
      REPOSITORY: 'o/r',
      PULL_REQUEST: '1',
      PATH: `${join(group.root, 'bin')}:${process.env['PATH'] ?? ''}`,
    });
    expect(done).toMatchObject({ status: 0, output: 'relevant=true' });
    expect(done.log).toContain('::warning::');
  });
});
