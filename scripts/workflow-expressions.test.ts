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

/** A repository with one commit, and one more on top that changes `changed`. */
const aGroup = (changed: string): { root: string; base: string; head: string } => {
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
  git('add', '.');
  git('commit', '--quiet', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  write(changed, 'changed\n');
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
          PATTERN: job.env!['PATTERN']!,
          GITHUB_OUTPUT: output,
          ...environment,
        },
      },
    );
    return {
      status: done.exitCode,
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

  test('checks a queue entry out with its history, and everything else one commit deep', () => {
    const checkout = job.steps!.find((candidate) => candidate.uses?.startsWith('actions/checkout'));
    expect(checkout?.with?.['fetch-depth']).toBe(
      "${{ github.event_name != 'merge_group' && 1 || 0 }}",
    );
  });

  test('skips a queue entry that touches only the web client', () => {
    expect(queueEntry('apps/web/src/screen.tsx')).toMatchObject({
      status: 0,
      output: 'relevant=false',
    });
  });

  test('runs for a queue entry that touches the Dockerfile', () => {
    expect(queueEntry('Dockerfile')).toMatchObject({ status: 0, output: 'relevant=true' });
  });

  test('runs, and warns, when the base commit is not in the checkout', () => {
    const done = queueEntry('apps/web/src/screen.tsx', '0'.repeat(40));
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
