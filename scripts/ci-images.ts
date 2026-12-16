/**
 * CI's database images, pulled from this repository's registry and copied there by digest (D-430, after D-411).
 *
 * A job that starts PostgreSQL or Redis used to have compose pull them from Docker Hub, anonymously, from runner
 * addresses thousands of other jobs share: on 2026-12-16 Docker Hub answered 429 for over 25 minutes and 23 jobs of one
 * run failed before a test ran (#1863). The pins stay where they are written, `docker-compose.yml`, and nothing local
 * changes: `bun run db:up` still pulls them from Docker Hub.
 *
 *   bun run ci:images -- pull postgres redis    before `db:up:*` in a job: this repository's copy, signed in with the job's
 *                                               token, then Docker Hub (signed in when a token is given) with waits between
 *                                               tries. Points compose at the copies through `COMPOSE_FILE` for the rest of
 *                                               the job, so `docker compose up` finds every image already there.
 *   bun run ci:images -- mirror                 in `browser-image.yml`: copies the pins to `ghcr.io/<repository>-<service>`,
 *                                               by digest, and refuses a copy whose digest is not the pinned one.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The services CI starts, each pinned by digest in `docker-compose.yml` and copied to this repository's registry. */
const SERVICES = ['postgres', 'redis'] as const;
type Service = (typeof SERVICES)[number];

/** A pinned image: `name` is the repository and tag (`postgres:18-alpine`), `digest` what the pin holds it to. */
export interface Pin {
  readonly service: Service;
  readonly reference: string;
  readonly name: string;
  readonly digest: string;
}

export type Docker = (
  args: readonly string[],
  options?: { readonly input?: string | undefined; readonly timeoutMs?: number | undefined },
) => Promise<{ readonly exitCode: number; readonly output: string }>;

interface Dependencies {
  readonly docker: Docker;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
}

/**
 * Who may sign in where. A fork's run has a read-only job token too: it signs in, is denied the copy, and pulls from Docker
 * Hub. It has no Docker Hub secret.
 */
interface Context {
  readonly repository?: string | undefined;
  readonly registryToken?: string | undefined;
  readonly hubUsername?: string | undefined;
  readonly hubToken?: string | undefined;
}

/** This repository's registry sits on GitHub's network and was never seen to stall twice; a third try would only wait. */
const MIRROR_TRIES = 2;
/**
 * The waits before each new try of Docker Hub. Its rate limit is counted per address over hours, so waiting cannot
 * outlast it (the copy is the fix); the waits only ride out a short refusal, two and a half minutes at most.
 */
export const HUB_BACKOFF_MS = [15_000, 45_000, 90_000] as const;
/** A pull of either image took 6 to 10 seconds in CI; one that has not finished in a minute has stalled (as D-411's). */
const PULL_TIMEOUT_MS = 60_000;
/** A sign-in is one request to the registry: one that has not answered in half a minute will not. */
const LOGIN_TIMEOUT_MS = 30_000;
/** What a registry says when it does not have the image, or will not let this job read it: trying again changes nothing. */
const ABSENT = /manifest unknown|not found|denied/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;

/** The pins of `SERVICES`, read from `docker-compose.yml`'s text, where they are written once. */
export const pinsOf = (composeText: string): Readonly<Record<Service, Pin>> => {
  const services = (
    Bun.YAML.parse(composeText) as { services?: Record<string, { image?: unknown }> }
  ).services;
  const pinOf = (service: Service): Pin => {
    const reference = services?.[service]?.image;
    const [name, digest] = typeof reference === 'string' ? reference.split('@') : [];
    if (typeof reference !== 'string' || !name || !digest || !DIGEST.test(digest)) {
      throw new Error(
        `${service} is not pinned by digest in docker-compose.yml: ${String(reference)}`,
      );
    }
    return { service, reference, name, digest };
  };
  return { postgres: pinOf('postgres'), redis: pinOf('redis') };
};

const mirrorRepository = (pin: Pin, repository: string): string =>
  `ghcr.io/${repository.toLowerCase()}-${pin.service}`;

/** Where this repository's registry keeps the pinned digest. */
export const mirrorReference = (pin: Pin, repository: string): string =>
  `${mirrorRepository(pin, repository)}@${pin.digest}`;

/**
 * Signs in with the token on standard input, so it is never in an argument or the log; a failure is said with Docker's
 * answer and what happens instead.
 */
const signIn = async (
  registry: string,
  username: string,
  token: string,
  instead: string,
  { docker, log }: Dependencies,
): Promise<boolean> => {
  const done = await docker(['login', registry, '--username', username, '--password-stdin'], {
    input: token,
    timeoutMs: LOGIN_TIMEOUT_MS,
  });
  if (done.exitCode !== 0)
    log(`signing in to ${registry} failed (${done.output.trim()}): ${instead}`);
  return done.exitCode === 0;
};

/** Signs in to Docker Hub when its read-only token is given; a sign-in that fails leaves the reads anonymous. */
const signInToHub = async (context: Context, dependencies: Dependencies): Promise<void> => {
  const { hubUsername, hubToken } = context;
  if (hubUsername === undefined || hubToken === undefined) return;
  await signIn('docker.io', hubUsername, hubToken, 'reading Docker Hub anonymously', dependencies);
};

/** Pulls `reference`, up to `tries` times with `waits` before the second and later; true when it is there. */
const pullTrying = async (
  reference: string,
  waits: readonly number[],
  tries: number,
  dependencies: Dependencies,
): Promise<boolean> => {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    if (attempt > 1 && waits[attempt - 2] !== undefined)
      await dependencies.sleep(waits[attempt - 2]!);
    const done = await dependencies.docker(['pull', '--quiet', reference], {
      timeoutMs: PULL_TIMEOUT_MS,
    });
    if (done.exitCode === 0) return true;
    dependencies.log(
      `pulling ${reference}: try ${String(attempt)} of ${String(tries)} failed: ${done.output.trim()}`,
    );
    if (ABSENT.test(done.output)) return false;
  }
  return false;
};

/**
 * Pulls each pin, from this repository's copy when the job may read it, else from Docker Hub, and says which reference
 * each came from. Throws when an image could not be pulled from either.
 */
export const pullImages = async (
  pins: readonly Pin[],
  context: Context,
  dependencies: Dependencies,
): Promise<Partial<Record<Service, string>>> => {
  const { repository, registryToken } = context;
  const mirrorOf =
    repository !== undefined &&
    registryToken !== undefined &&
    (await signIn('ghcr.io', 'ci', registryToken, 'pulling from Docker Hub', dependencies))
      ? (pin: Pin): string | undefined => mirrorReference(pin, repository)
      : (): string | undefined => undefined;
  let hubSignedIn = false;
  const pulled: Partial<Record<Service, string>> = {};
  for (const pin of pins) {
    const mirror = mirrorOf(pin);
    if (mirror !== undefined && (await pullTrying(mirror, [], MIRROR_TRIES, dependencies))) {
      pulled[pin.service] = mirror;
      continue;
    }
    if (!hubSignedIn) {
      hubSignedIn = true;
      await signInToHub(context, dependencies);
    }
    if (
      !(await pullTrying(pin.reference, HUB_BACKOFF_MS, HUB_BACKOFF_MS.length + 1, dependencies))
    ) {
      throw new Error(
        `${pin.reference} could not be pulled from this repository's registry or Docker Hub`,
      );
    }
    pulled[pin.service] = pin.reference;
  }
  return pulled;
};

/** A compose file that names the copies pulled from this repository's registry; none when every image is Docker Hub's. */
export const composeOverride = (pulled: Partial<Record<Service, string>>): string | undefined => {
  const mirrored = Object.entries(pulled).filter(([, reference]) =>
    reference.startsWith('ghcr.io/'),
  );
  if (mirrored.length === 0) return undefined;
  const services = Object.fromEntries(mirrored.map(([service, image]) => [service, { image }]));
  return `${JSON.stringify({ services }, null, 2)}\n`;
};

/** Copies each pin to this repository's registry by digest, unless it is there; refuses a copy of another digest. */
export const copyToMirror = async (
  pins: readonly Pin[],
  context: Context & { readonly repository: string },
  dependencies: Dependencies,
): Promise<void> => {
  const { docker, sleep, log } = dependencies;
  await signInToHub(context, dependencies);
  for (const pin of pins) {
    const target = mirrorRepository(pin, context.repository);
    if (
      (await docker(['buildx', 'imagetools', 'inspect', `${target}@${pin.digest}`])).exitCode === 0
    ) {
      log(`${target}@${pin.digest} is there already`);
      continue;
    }
    const tagged = `${target}:${pin.name.slice(pin.name.lastIndexOf(':') + 1)}`;
    let copied = false;
    for (let attempt = 0; attempt <= HUB_BACKOFF_MS.length && !copied; attempt += 1) {
      if (attempt > 0) await sleep(HUB_BACKOFF_MS[attempt - 1]!);
      const done = await docker(
        ['buildx', 'imagetools', 'create', '--tag', tagged, pin.reference],
        {
          timeoutMs: 5 * 60_000,
        },
      );
      copied = done.exitCode === 0;
      if (!copied)
        log(`copying ${pin.reference}: try ${String(attempt + 1)} failed: ${done.output.trim()}`);
    }
    if (!copied) throw new Error(`${pin.reference} could not be copied to ${tagged}`);
    const inspected = await docker([
      'buildx',
      'imagetools',
      'inspect',
      tagged,
      '--format',
      '{{.Manifest.Digest}}',
    ]);
    if (inspected.output.trim() !== pin.digest) {
      throw new Error(
        `the copy ${tagged} is ${inspected.output.trim()}, not the pinned ${pin.digest}`,
      );
    }
    log(`copied ${pin.reference} to ${tagged}`);
  }
};

/** Runs the Docker at `binary`, giving `input` on standard input and stopping it after `timeoutMs`. */
export const dockerAt =
  (binary: string): Docker =>
  async (args, options) => {
    const child = Bun.spawn([binary, ...args], {
      stdin: options?.input === undefined ? 'ignore' : new TextEncoder().encode(options.input),
      stdout: 'pipe',
      stderr: 'pipe',
      ...(options?.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { exitCode, output: stdout + stderr };
  };

/** An unset secret reaches a step as an empty string. */
const nonEmpty = (value: string | undefined): string | undefined =>
  value === '' ? undefined : value;

const USAGE = `usage: ci-images pull <${SERVICES.join('|')}>... | ci-images mirror`;

/** The command: `env` is the step's environment, read from `docker-compose.yml` in the working directory. */
export const main = async (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  dependencies: Dependencies,
): Promise<number> => {
  const { log } = dependencies;
  const pins = pinsOf(readFileSync('docker-compose.yml', 'utf8'));
  const [command, ...names] = argv;
  const {
    GITHUB_REPOSITORY,
    REGISTRY_TOKEN,
    DOCKERHUB_USERNAME,
    DOCKERHUB_TOKEN,
    GITHUB_ENV,
    RUNNER_TEMP,
    CI_DB_MIRROR,
  } = env;
  const hub = { hubUsername: nonEmpty(DOCKERHUB_USERNAME), hubToken: nonEmpty(DOCKERHUB_TOKEN) };
  if (command === 'mirror') {
    if (!GITHUB_REPOSITORY) {
      log('ci-images mirror copies to this repository’s registry: GITHUB_REPOSITORY is not set');
      return 2;
    }
    await copyToMirror(
      Object.values(pins),
      { ...hub, repository: GITHUB_REPOSITORY },
      dependencies,
    );
    return 0;
  }
  const unknown = names.filter((name) => !(SERVICES as readonly string[]).includes(name));
  if (command !== 'pull' || names.length === 0 || unknown.length > 0) {
    log(USAGE);
    return 2;
  }
  // The repository variable that switches the copy off when this repository's registry is broken (docs/runbooks/ci-images.md).
  const mirrorOff = CI_DB_MIRROR === 'off';
  if (mirrorOff)
    log('CI_DB_MIRROR=off: pulling the pins from Docker Hub, not this repository’s copy');
  const pulled = await pullImages(
    names.map((name) => pins[name as Service]),
    {
      repository: nonEmpty(GITHUB_REPOSITORY),
      registryToken: mirrorOff ? undefined : nonEmpty(REGISTRY_TOKEN),
      ...hub,
    },
    dependencies,
  );
  for (const [service, reference] of Object.entries(pulled)) log(`${service}: ${reference}`);
  const override = composeOverride(pulled);
  if (override !== undefined && GITHUB_ENV && RUNNER_TEMP) {
    const file = join(RUNNER_TEMP, 'ci-images.compose.yml');
    writeFileSync(file, override);
    appendFileSync(GITHUB_ENV, `COMPOSE_FILE=${resolve('docker-compose.yml')}:${file}\n`);
  }
  return 0;
};

if (import.meta.main) {
  const dependencies = { docker: dockerAt('docker'), sleep: Bun.sleep, log: console.error };
  process.exit(await main(process.argv.slice(2), process.env, dependencies));
}
