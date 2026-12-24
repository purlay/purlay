/** The cohort's command leaves no database behind, however it is ended (D-505): the real command, real signals. */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  dropDatabases,
  DROP_HOOK_MS,
  integrationDatabase,
  onDatabase,
  sql,
} from '@purlay/db';
import { cohortRunOf, cohortStem, withCohortDatabases } from './workspace-delivery-databases';

const REPOSITORY = resolve(import.meta.dir, '../../../..');
/** A name no other file's run has, so what is found under it is this file's. No such database is needed. */
const BASE = `purlay_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
const SOURCE = onDatabase(process.env['DATABASE_URL'] ?? 'postgres://127.0.0.1/none', BASE);
const STEM = cohortStem(BASE);

const databases = async (): Promise<string[]> => {
  const { rows } = await sql<{
    name: string;
  }>`select datname as name from pg_database where starts_with(datname, ${STEM}) order by 1`.execute(
    integrationDatabase(),
  );
  return rows.map(({ name }) => name);
};

/** Starts the command in a process group of its own, as a terminal or a job does, and waits for a test's own clone. */
const measuring = async (): Promise<{
  readonly group: number;
  readonly ended: Promise<unknown>;
}> => {
  const child: ChildProcess = spawn('bun', ['--no-env-file', 'run', 'budget:workspace-cohort'], {
    cwd: REPOSITORY,
    env: { ...process.env, DATABASE_URL: SOURCE },
    detached: true,
    stdio: 'ignore',
  });
  const ended = once(child, 'exit');
  const group = child.pid ?? NaN;
  const until = performance.now() + 40_000;
  while (!(await databases()).some((name) => /_[0-9a-f]{12}_[0-9a-f]{12}$/.test(name))) {
    if (performance.now() > until || child.exitCode !== null)
      throw new Error('the command made no clone to be stopped at');
    await Bun.sleep(20);
  }
  return { group, ended };
};
const alive = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return true;
  } catch {
    return false;
  }
};
const settledGroup = async (group: number): Promise<void> => {
  const until = performance.now() + 20_000;
  while (alive(group)) {
    if (performance.now() > until) throw new Error('the command did not end');
    await Bun.sleep(20);
  }
};

const started: number[] = [];
afterAll(async () => {
  for (const group of started) if (alive(group)) process.kill(-group, 'SIGKILL');
  await dropDatabases(await databases());
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

describe('integration: the databases of a cohort run that is ended', () => {
  test.each([
    ['Ctrl-C, which every process of the group hears', ['SIGINT']],
    ['a job cancelled: told, and told again while it cleans', ['SIGTERM', 'SIGTERM']],
    ['a job cancelled by one signal and then another', ['SIGINT', 'SIGTERM', 'SIGINT']],
  ] as const)(
    'are dropped by %s',
    async (_how, signals) => {
      const { group, ended } = await measuring();
      started.push(group);
      for (const signal of signals) {
        if (alive(group)) process.kill(-group, signal);
        await Bun.sleep(30);
      }
      await ended;
      await settledGroup(group);
      expect(await databases()).toEqual([]);
    },
    90_000,
  );

  test('are dropped by the next run when it was killed outright, and a living run keeps its own', async () => {
    const { group, ended } = await measuring();
    started.push(group);
    process.kill(-group, 'SIGKILL');
    await ended;
    const left = await databases();
    expect(left.length).toBeGreaterThanOrEqual(2);
    const beside = `${BASE}_other`;
    await sql`create database ${sql.id(beside)}`.execute(integrationDatabase());
    try {
      await withCohortDatabases(SOURCE, async (living) => {
        expect(await databases()).toEqual([]);
        await living.fresh(async (connectionString) => {
          const own = new URL(connectionString).pathname.slice(1);
          await withCohortDatabases(SOURCE, async (second) => {
            expect(await databases()).toEqual([own]);
            await second.fresh(async () => {
              expect(await databases()).toHaveLength(2);
            });
          });
          expect(await databases()).toEqual([own]);
        });
        expect(await databases()).toEqual([]);
      });
      const { rows } = await sql`select 1 from pg_database where datname = ${beside}`.execute(
        integrationDatabase(),
      );
      expect(rows).toHaveLength(1);
    } finally {
      await dropDatabases([beside]);
    }
  }, 90_000);

  test('are dropped when the work on them fails, and the failure is what is told', async () => {
    const failing = withCohortDatabases(SOURCE, async ({ fresh }) => {
      await fresh(() => Promise.reject(new Error('the case failed')));
    });
    expect(await failing.catch(String)).toContain('the case failed');
    expect(await databases()).toEqual([]);
  });
});

describe('integration: a name of the cohort’s', () => {
  const RUN = '0123456789ab';
  test('is known by its whole shape, and gives the run that made it', () => {
    for (const end of ['', '_template', '_ba9876543210'])
      expect(cohortRunOf('purlay_cohort', `purlay_cohort_${RUN}${end}`)).toBe(
        `purlay_cohort_${RUN}`,
      );
    for (const other of [
      'purlay',
      'purlay_template',
      'purlay_cohort',
      'purlay_cohort_study',
      `purlay_cohort_${RUN}_backup`,
      `purlay_cohort_${RUN}cd`,
      `purlay_other_cohort_${RUN}`,
      `my_purlay_cohort_${RUN}`,
    ])
      expect(cohortRunOf('purlay_cohort', other), other).toBeUndefined();
  });

  test('is never cut short by PostgreSQL, whatever the database is called', () => {
    for (const database of [
      'purlay',
      'purlay_a_long_name_of_a_worktree_verify',
      'Ölçüm',
      'x'.repeat(63),
    ])
      expect(`${cohortStem(database)}_${RUN}_${RUN}`).toMatch(/^[a-z0-9_]{1,63}$/);
    expect(cohortStem('purlay')).toBe('purlay_cohort');
  });
});
