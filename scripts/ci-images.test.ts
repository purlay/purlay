/** CI's database images, pulled from this repository's registry first and copied there by digest (D-430). */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  composeOverride,
  copyToMirror,
  dockerAt,
  HUB_BACKOFF_MS,
  type Docker,
  main,
  mirrorReference,
  pinsOf,
  pullImages,
} from './ci-images';
import { ALWAYS } from './ci-proof';

const compose = readFileSync('docker-compose.yml', 'utf8');
const pins = pinsOf(compose);
const postgres = pins.postgres;
const redis = pins.redis;
const REPOSITORY = 'purlay/purlay';
const MIRROR = `ghcr.io/purlay/purlay-postgres@${postgres.digest}`;
const TOO_MANY =
  'failed to authorize: failed to fetch oauth token: unexpected status from POST request to https://auth.docker.io/token: 429 Too Many Requests';

interface Call {
  readonly args: readonly string[];
  readonly input?: string | undefined;
  readonly timeoutMs?: number | undefined;
}
/** An exit code, or the error text of a failed command. */
type Answer = number | string;
interface FakeDocker {
  readonly docker: Docker;
  readonly calls: readonly Call[];
  readonly lines: () => readonly string[];
}

/**
 * A Docker that answers each command by the first rule whose pattern the command matches (succeeding when none does),
 * giving a rule's answers in turn and repeating its last, and records every call.
 */
const fakeDocker = (rules: readonly (readonly [RegExp, readonly Answer[]])[] = []): FakeDocker => {
  const calls: Call[] = [];
  const answers = rules.map(([pattern, results]) => ({ pattern, results: [...results] }));
  const docker: Docker = (args, options) => {
    calls.push({ args, input: options?.input, timeoutMs: options?.timeoutMs });
    const rule = answers.find(({ pattern }) => pattern.test(args.join(' ')));
    const answer =
      rule === undefined ? 0 : rule.results.length > 1 ? rule.results.shift() : rule.results[0];
    return Promise.resolve(
      typeof answer === 'string'
        ? { exitCode: 1, output: answer }
        : { exitCode: answer ?? 0, output: '' },
    );
  };
  return { docker, calls, lines: () => calls.map((call) => call.args.join(' ')) };
};

const noWait = (): Promise<void> => Promise.resolve();
const ignore = (): undefined => undefined;
const waitsInto =
  (slept: number[]) =>
  (ms: number): Promise<void> => {
    slept.push(ms);
    return Promise.resolve();
  };
const quiet = { sleep: noWait, log: ignore };
/** What a promise failed with, or `resolved`. */
const failureOf = (promise: Promise<unknown>): Promise<string> =>
  promise.then(
    () => 'resolved',
    (error: unknown) => String(error),
  );

describe('the pins', () => {
  test('are docker-compose.yml’s own, by digest, and the mirror serves that very digest', () => {
    for (const pin of [postgres, redis]) {
      expect(compose).toContain(`image: ${pin.reference}\n`);
      expect(pin.reference).toBe(`${pin.name}@${pin.digest}`);
      expect(pin.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    }
    expect(mirrorReference(postgres, 'Purlay/Purlay')).toBe(MIRROR);
    expect(mirrorReference(redis, REPOSITORY)).toBe(`ghcr.io/purlay/purlay-redis@${redis.digest}`);
  });

  test('refuses a service whose image is not pinned by digest', () => {
    expect(() =>
      pinsOf(
        'services:\n  postgres:\n    image: postgres:18-alpine\n  redis:\n    image: redis:8\n',
      ),
    ).toThrow('postgres');
  });
});

describe('pulling the images', () => {
  const signedIn = { repository: REPOSITORY, registryToken: 'token' };

  test('pulls this repository’s copy, signed in with the job’s token on standard input, and nothing from Docker Hub', async () => {
    const fake = fakeDocker();
    const pulled = await pullImages([postgres], signedIn, { docker: fake.docker, ...quiet });
    expect(pulled).toEqual({ postgres: MIRROR });
    expect(fake.calls[0]).toEqual({
      args: ['login', 'ghcr.io', '--username', 'ci', '--password-stdin'],
      input: 'token',
      timeoutMs: 30_000,
    });
    expect(fake.lines().slice(1)).toEqual([`pull --quiet ${MIRROR}`]);
    expect(fake.calls[1]?.timeoutMs).toBe(60_000);
  });

  test('takes Docker Hub’s image when this repository’s copy answers 429 twice', async () => {
    const fake = fakeDocker([[/pull --quiet ghcr\.io/, [TOO_MANY]]]);
    const slept: number[] = [];
    const pulled = await pullImages([postgres], signedIn, {
      docker: fake.docker,
      sleep: waitsInto(slept),
      log: ignore,
    });
    expect(pulled).toEqual({ postgres: postgres.reference });
    expect(fake.lines().filter((line) => line.startsWith('pull'))).toEqual([
      `pull --quiet ${MIRROR}`,
      `pull --quiet ${MIRROR}`,
      `pull --quiet ${postgres.reference}`,
    ]);
    expect(slept).toEqual([]);
  });

  test('goes to Docker Hub at once when this repository has no copy of the digest yet', async () => {
    const fake = fakeDocker([[/pull --quiet ghcr\.io/, ['manifest unknown']]]);
    await pullImages([postgres], signedIn, { docker: fake.docker, ...quiet });
    expect(fake.lines().filter((line) => line.startsWith('pull'))).toEqual([
      `pull --quiet ${MIRROR}`,
      `pull --quiet ${postgres.reference}`,
    ]);
  });

  test('a run with no token never pulls the copy', async () => {
    const fake = fakeDocker();
    const pulled = await pullImages(
      [postgres],
      { repository: REPOSITORY },
      { docker: fake.docker, ...quiet },
    );
    expect(pulled).toEqual({ postgres: postgres.reference });
    expect(fake.lines()).toEqual([`pull --quiet ${postgres.reference}`]);
  });

  test('a sign-in that fails is said, with Docker’s answer and never the token, and the copy is not pulled', async () => {
    const fake = fakeDocker([
      [/^login ghcr/, ['Error response from daemon: Get "https://ghcr.io/v2/": denied']],
    ]);
    const said: string[] = [];
    const pulled = await pullImages([postgres], signedIn, {
      docker: fake.docker,
      sleep: noWait,
      log: (line) => {
        said.push(line);
      },
    });
    expect(pulled).toEqual({ postgres: postgres.reference });
    expect(fake.lines().filter((line) => line.startsWith('pull'))).toEqual([
      `pull --quiet ${postgres.reference}`,
    ]);
    expect(said.join('\n')).toContain('signing in to ghcr.io failed');
    expect(said.join('\n')).toContain('Get "https://ghcr.io/v2/": denied');
    expect(said.join('\n')).not.toContain('token');
  });

  test('a fork’s run signs in with its read-only token, is denied the copy once, and takes Docker Hub’s image', async () => {
    const fake = fakeDocker([[/pull --quiet ghcr\.io/, ['Error response from daemon: denied']]]);
    const pulled = await pullImages([postgres], signedIn, { docker: fake.docker, ...quiet });
    expect(pulled).toEqual({ postgres: postgres.reference });
    expect(fake.lines().filter((line) => line.startsWith('pull'))).toEqual([
      `pull --quiet ${MIRROR}`,
      `pull --quiet ${postgres.reference}`,
    ]);
  });

  test('Docker Hub’s “authentication required” is tried again, and its “denied” is not', async () => {
    const required =
      'Error response from daemon: authentication required - incorrect username or password';
    const flaky = fakeDocker([[/pull --quiet postgres/, [required, 0]]]);
    expect(await pullImages([postgres], {}, { docker: flaky.docker, ...quiet })).toEqual({
      postgres: postgres.reference,
    });
    expect(flaky.lines()).toHaveLength(2);

    const denied = fakeDocker([
      [/pull --quiet postgres/, ['Error response from daemon: pull access denied for postgres']],
    ]);
    const failure = await failureOf(
      pullImages([postgres], {}, { docker: denied.docker, ...quiet }),
    );
    expect(failure).toContain('could not be pulled');
    expect(denied.lines()).toHaveLength(1);
  });

  test('waits longer before each new try of Docker Hub, and fails after the last', async () => {
    const fake = fakeDocker([[/pull --quiet postgres/, [TOO_MANY, TOO_MANY, TOO_MANY, 0]]]);
    const slept: number[] = [];
    const deps = { docker: fake.docker, sleep: waitsInto(slept), log: ignore };
    expect(await pullImages([postgres], {}, deps)).toEqual({ postgres: postgres.reference });
    expect(slept).toEqual([...HUB_BACKOFF_MS]);

    const never = fakeDocker([[/pull --quiet postgres/, [TOO_MANY]]]);
    const failed = pullImages([postgres], {}, { ...deps, docker: never.docker });
    expect(await failureOf(failed)).toContain(`${postgres.reference} could not be pulled`);
  });

  test('signs in to Docker Hub when its token is given, and pulls anonymously if that sign-in fails', async () => {
    const hub = { hubUsername: 'purlay', hubToken: 'read-only' };
    const fake = fakeDocker();
    await pullImages([postgres], hub, { docker: fake.docker, ...quiet });
    expect(fake.calls[0]).toEqual({
      args: ['login', 'docker.io', '--username', 'purlay', '--password-stdin'],
      input: 'read-only',
      timeoutMs: 30_000,
    });

    const refused = fakeDocker([[/^login docker\.io/, [1]]]);
    const warnings: string[] = [];
    const pulled = await pullImages([postgres], hub, {
      docker: refused.docker,
      sleep: noWait,
      log: (line) => {
        warnings.push(line);
      },
    });
    expect(pulled).toEqual({ postgres: postgres.reference });
    expect(warnings.join('\n')).toContain('anonymously');

    const anonymous = fakeDocker();
    await pullImages([postgres], {}, { docker: anonymous.docker, ...quiet });
    expect(anonymous.lines().some((line) => line.startsWith('login'))).toBe(false);
  });

  test('the override names only the images that came from this repository’s copy', () => {
    const pulled = { postgres: MIRROR, redis: redis.reference };
    expect(Bun.YAML.parse(composeOverride(pulled) ?? '')).toEqual({
      services: { postgres: { image: MIRROR } },
    });
    expect(composeOverride({ postgres: postgres.reference })).toBeUndefined();
  });
});

describe('copying the images to this repository’s registry', () => {
  const context = { repository: REPOSITORY };

  test('copies each pin by digest under its tag, and leaves a copy that is there already', async () => {
    const fake = fakeDocker([
      [/imagetools inspect ghcr\.io\/purlay\/purlay-redis@/, [0]],
      [/imagetools inspect ghcr\.io\/purlay\/purlay-postgres@/, [1]],
      [/--format/, [0]],
    ]);
    const answered: Docker = async (args, options) => {
      const result = await fake.docker(args, options);
      return args.includes('--format') ? { exitCode: 0, output: `${postgres.digest}\n` } : result;
    };
    await copyToMirror([postgres, redis], context, { docker: answered, ...quiet });
    const creates = fake.lines().filter((line) => line.includes('imagetools create'));
    expect(creates).toEqual([
      `buildx imagetools create --tag ghcr.io/purlay/purlay-postgres:18-alpine ${postgres.reference}`,
    ]);
  });

  test('reads Docker Hub signed in when its token is given', async () => {
    const fake = fakeDocker([[/imagetools inspect/, [0]]]);
    await copyToMirror(
      [postgres],
      { ...context, hubUsername: 'purlay', hubToken: 'read-only' },
      {
        docker: fake.docker,
        ...quiet,
      },
    );
    expect(fake.calls[0]).toEqual({
      args: ['login', 'docker.io', '--username', 'purlay', '--password-stdin'],
      input: 'read-only',
      timeoutMs: 30_000,
    });
  });

  test('refuses a copy whose digest is not the pinned one', async () => {
    const other = `sha256:${'0'.repeat(64)}`;
    const docker: Docker = (args) =>
      Promise.resolve(
        args.includes('--format')
          ? { exitCode: 0, output: other }
          : { exitCode: args.includes('inspect') ? 1 : 0, output: '' },
      );
    expect(await failureOf(copyToMirror([postgres], context, { docker, ...quiet }))).toContain(
      'not the pinned',
    );
  });

  test('tries a copy Docker Hub refuses again, after a wait, and fails after the last', async () => {
    const slept: number[] = [];
    const fake = fakeDocker([
      [/imagetools inspect .*@sha256/, [1]],
      [/imagetools create/, [TOO_MANY]],
    ]);
    const failed = copyToMirror([postgres], context, {
      docker: fake.docker,
      sleep: waitsInto(slept),
      log: ignore,
    });
    expect(await failureOf(failed)).toContain('could not be copied');
    expect(slept).toEqual([...HUB_BACKOFF_MS]);
  });
});

describe('the command', () => {
  const directories: string[] = [];
  afterEach(() => {
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });
  const scratch = (): string => {
    const directory = mkdtempSync(join(tmpdir(), 'purlay-ci-images-'));
    directories.push(directory);
    return directory;
  };

  /** Runs the command in-process with a fake Docker, in a job whose environment file and temporary directory are fresh. */
  const command = async (
    argv: readonly string[],
    fake: FakeDocker,
    over: Record<string, string> = {},
  ): Promise<{ exitCode: number; said: string; environment: string; directory: string }> => {
    const directory = scratch();
    const environmentFile = join(directory, 'env');
    writeFileSync(environmentFile, '');
    const said: string[] = [];
    const exitCode = await main(
      argv,
      {
        GITHUB_REPOSITORY: REPOSITORY,
        REGISTRY_TOKEN: 'token',
        DOCKERHUB_USERNAME: '',
        DOCKERHUB_TOKEN: '',
        GITHUB_ENV: environmentFile,
        RUNNER_TEMP: directory,
        ...over,
      },
      {
        docker: fake.docker,
        sleep: noWait,
        log: (line) => {
          said.push(line);
        },
      },
    );
    return {
      exitCode,
      said: said.join('\n'),
      environment: readFileSync(environmentFile, 'utf8'),
      directory,
    };
  };

  test('pulls both copies, says so, and points compose at them for the rest of the job', async () => {
    const done = await command(['pull', 'postgres', 'redis'], fakeDocker());
    expect(done.exitCode).toBe(0);
    expect(done.said).toContain(`postgres: ${MIRROR}`);
    const override = join(done.directory, 'ci-images.compose.yml');
    expect(done.environment).toBe(`COMPOSE_FILE=${resolve('docker-compose.yml')}:${override}\n`);
    expect(Bun.YAML.parse(readFileSync(override, 'utf8'))).toEqual({
      services: {
        postgres: { image: MIRROR },
        redis: { image: mirrorReference(redis, REPOSITORY) },
      },
    });
  });

  test('CI_DB_MIRROR=off goes straight to Docker Hub’s pins, says so, and leaves compose as it is', async () => {
    const fake = fakeDocker();
    const done = await command(['pull', 'postgres', 'redis'], fake, { CI_DB_MIRROR: 'off' });
    expect(done.exitCode).toBe(0);
    expect(fake.lines()).toEqual([
      `pull --quiet ${postgres.reference}`,
      `pull --quiet ${redis.reference}`,
    ]);
    expect(done.said).toContain('CI_DB_MIRROR=off');
    expect(done.environment).toBe('');
  });

  test('an empty secret is no secret: nothing signs in to Docker Hub', async () => {
    const fake = fakeDocker([[/pull --quiet ghcr\.io/, ['manifest unknown']]]);
    const done = await command(['pull', 'postgres'], fake);
    expect(done.exitCode).toBe(0);
    expect(fake.lines().some((line) => line.startsWith('login docker.io'))).toBe(false);
    expect(done.environment).toBe('');
  });

  test('copies the pins, and refuses to without the repository', async () => {
    const fake = fakeDocker([[/imagetools inspect/, [0]]]);
    expect((await command(['mirror'], fake)).exitCode).toBe(0);
    expect(fake.lines().filter((line) => line.includes('imagetools inspect'))).toHaveLength(2);
    const unnamed = await command(['mirror'], fakeDocker(), { GITHUB_REPOSITORY: '' });
    expect(unnamed.exitCode).toBe(2);
    expect(unnamed.said).toContain('GITHUB_REPOSITORY');
  });

  test('refuses an unknown command, no service, or a service CI does not start', async () => {
    for (const argv of [['start'], ['pull'], ['pull', 'garage']]) {
      const fake = fakeDocker();
      const done = await command(argv, fake);
      expect(done.exitCode, argv.join(' ')).toBe(2);
      expect(done.said).toContain('usage');
      expect(fake.calls).toHaveLength(0);
    }
  });

  /** A `docker` on disk that records its arguments and standard input, and answers 429 for this repository's copy. */
  const dockerOnDisk = (directory: string): { binary: string; calls: string } => {
    mkdirSync(join(directory, 'bin'));
    const calls = join(directory, 'calls');
    writeFileSync(calls, '');
    const binary = join(directory, 'bin/docker');
    writeFileSync(
      binary,
      `#!/bin/sh
printf '%s\\n' "$*" >> "${calls}"
case "$*" in
  login*) cat >> "${calls}"; printf '\\n' >> "${calls}" ;;
  "pull --quiet ghcr.io/"*) echo '${TOO_MANY}' >&2; exit 1 ;;
esac
`,
      { mode: 0o755 },
    );
    return { binary, calls };
  };

  test('runs a real Docker binary, the token on its standard input', async () => {
    const { binary, calls } = dockerOnDisk(scratch());
    const docker = dockerAt(binary);
    expect(await docker(['login', 'ghcr.io'], { input: 'token' })).toEqual({
      exitCode: 0,
      output: '',
    });
    const refused = await docker(['pull', '--quiet', MIRROR], { timeoutMs: 10_000 });
    expect(refused.exitCode).toBe(1);
    expect(refused.output).toContain('429 Too Many Requests');
    expect(readFileSync(calls, 'utf8')).toBe(`login ghcr.io\ntoken\npull --quiet ${MIRROR}\n`);
  });

  test('as CI runs it, with a Docker on the path that answers 429 for the copy, falls back to Docker Hub and leaves compose as it is', () => {
    const directory = scratch();
    const { calls } = dockerOnDisk(directory);
    const environmentFile = join(directory, 'env');
    writeFileSync(environmentFile, '');
    const done = Bun.spawnSync(
      ['bun', '--no-env-file', 'scripts/ci-images.ts', 'pull', 'postgres', 'redis'],
      {
        env: {
          PATH: `${join(directory, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin`,
          GITHUB_REPOSITORY: REPOSITORY,
          REGISTRY_TOKEN: 'token',
          GITHUB_ENV: environmentFile,
          RUNNER_TEMP: directory,
        },
      },
    );
    const output = done.stdout.toString() + done.stderr.toString();
    expect(done.exitCode, output).toBe(0);
    expect(output).toContain('429 Too Many Requests');
    expect(output).toContain(`postgres: ${postgres.reference}`);
    const made = readFileSync(calls, 'utf8');
    expect(made).toContain(`pull --quiet ${MIRROR}\n`);
    expect(made).toContain(`pull --quiet ${postgres.reference}\n`);
    expect(made).toContain(`pull --quiet ${redis.reference}\n`);
    expect(readFileSync(environmentFile, 'utf8')).toBe('');
  });
});

interface WorkflowStep {
  name?: string;
  'timeout-minutes'?: number;
  if?: string;
  run?: string;
  env?: Record<string, string>;
}
interface WorkflowJob {
  permissions?: Record<string, string>;
  steps: WorkflowStep[];
}
interface Workflow {
  on: { push?: { paths?: string[] } };
  jobs: Record<string, WorkflowJob>;
}
const workflowAt = (path: string): Workflow =>
  Bun.YAML.parse(readFileSync(path, 'utf8')) as Workflow;

describe('the workflows', () => {
  const scripts = (
    JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  ).scripts;

  test('every job that starts the database pulls its images first, with the same condition, able to read the copies', () => {
    let starts = 0;
    for (const path of ['.github/workflows/ci.yml', '.github/workflows/mutations.yml']) {
      for (const [name, job] of Object.entries(workflowAt(path).jobs)) {
        job.steps.forEach((step, index) => {
          const script = /^bun run (db:up:\S+)$/.exec(step.run ?? '')?.[1];
          if (script === undefined) return;
          starts += 1;
          const where = `${path} ${name}`;
          const pull = job.steps[index - 1];
          const services = /--wait (.+)$/.exec(scripts[script] ?? '')?.[1] ?? '';
          expect(pull?.run, where).toBe(`bun run ci:images -- pull ${services}`);
          expect(pull?.if, where).toBe(step.if);
          expect(pull?.env?.['REGISTRY_TOKEN'], where).toBe('${{ github.token }}');
          expect(pull?.env?.['DOCKERHUB_TOKEN'], where).toBe('${{ secrets.DOCKERHUB_TOKEN }}');
          expect(pull?.env?.['CI_DB_MIRROR'], where).toBe('${{ vars.CI_DB_MIRROR }}');
          expect(pull?.['timeout-minutes'], where).toBe(6);
          expect(job.permissions?.['packages'], where).toBe('read');
        });
      }
    }
    expect(starts).toBeGreaterThanOrEqual(9);
  });

  test('the copies are made on a change of the pins or of the copy, and by hand, by a job that may write only packages', () => {
    const workflow = workflowAt('.github/workflows/browser-image.yml');
    expect(workflow.on.push?.paths).toContain('docker-compose.yml');
    expect(workflow.on.push?.paths).toContain('scripts/ci-images.ts');
    const job = workflow.jobs['databases']!;
    expect(job.permissions).toEqual({ contents: 'read', packages: 'write' });
    expect(job.steps.map((step) => step.run)).toContain('bun run ci:images -- mirror');
    expect(scripts['ci:images']).toBe('bun run scripts/ci-images.ts');
  });

  test('a change of the pull is a change of every proven job’s inputs', () => {
    expect(ALWAYS).toContain('scripts/ci-images.ts');
  });
});

describe('BuildKit, which Docker Hub also serves', () => {
  /** The jobs that need a BuildKit of their own, for the layer cache and the attestations; still from Docker Hub (#1867). */
  const NEED_BUILDKIT = ['image.yml build', 'image.yml publish'];

  test('is pulled by no other job: the builder that comes with the runner serves the rest', () => {
    const pulling = readdirSync('.github/workflows').flatMap((file) =>
      Object.entries(
        (
          Bun.YAML.parse(readFileSync(join('.github/workflows', file), 'utf8')) as {
            jobs: Record<string, { steps?: { uses?: string; with?: { driver?: string } }[] }>;
          }
        ).jobs,
      )
        .filter(([, job]) =>
          job.steps?.some(
            (step) =>
              step.uses?.startsWith('docker/setup-buildx-action@') &&
              step.with?.driver !== 'docker',
          ),
        )
        .map(([name]) => `${file} ${name}`),
    );
    expect(pulling.sort()).toEqual(NEED_BUILDKIT);
  });
});
