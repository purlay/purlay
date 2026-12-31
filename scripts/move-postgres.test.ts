/**
 * Moving a stack from PostgreSQL 18 to 19 (`scripts/move-postgres.sh`, #2309, D-510): what it refuses, what it cleans up
 * and what it never touches.
 *
 * The real move, there and back, is `scripts/move-postgres-rehearsal.sh`, which needs Docker and has a workflow of its
 * own. Here `docker` is a stub that writes down what it was asked and answers as the case says, for what a rehearsal
 * cannot arrange: a full disk, a write in the middle of the copy, a Docker that stops answering.
 */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Each case starts a shell and some sixty stubs: a second alone, and more under the load of the whole suite. */
setDefaultTimeout(60_000);

const repo = join(import.meta.dir, '..');
const read = (file: string): string => readFileSync(join(repo, file), 'utf8');
const PASSWORD = 'a-password-nobody-may-see';
const TARGET = 'site_postgres-19-data';
const REHEARSAL = 'site_postgres-19-rehearsal';
const SERVER = 'c0ffee';
/** How `pg_control` of 18 reads when the move has stopped it, in the stub. */
const STOOD = 'a'.repeat(64);
const OLD_VOLUME = 'site_postgres-data';

const STUB = String.raw`#!/usr/bin/env bash
printf 'docker %s\n' "$(printf '%s ' "$@" | tr '\n' ' ')" >>"$STUB_LOG"
all="$*"
case "$1 $2" in
  'info ') exit "__D__{STUB_INFO_EXIT:-0}" ;;
  'ps --no-trunc')
    [ -z "__D__{STUB_PS_FAILS:-}" ] || { [ "$(grep -c 'docker ps' "$STUB_LOG")" -lt "$STUB_PS_FAILS" ] || exit 1; }
    for service in $STUB_RUNNING; do
      case "$all" in *"compose.service=$service "*) echo "$([ "$service" = postgres ] && echo c0ffee || echo "id-$service")" ;; esac
    done ;;
  'ps --all') echo "__D__{STUB_LEFTOVER:-}" ;;
  'volume ls') [ -z "__D__{STUB_VOLUMES_FAIL:-}" ] || exit 1; printf '%s\n%s\n' "__D__{STUB_OLD_VOLUME-site_postgres-data}" "__D__{STUB_VOLUMES:-}" ;;
  'volume inspect') echo "__D__{STUB_LABEL-19}" ;;
  'inspect --format')
    case "$3" in
      *Config.Env*) printf 'POSTGRES_USER=purlay\nPOSTGRES_DB=purlay\nPOSTGRES_PASSWORD=__PASSWORD__\nPOSTGRES_INITDB_ARGS=--locale=C --encoding=UTF8\n' ;;
      *Networks*) echo site_default ;;
      *Memory*) echo 1610612736 ;;
      *State.Running*) [ -z "__D__{STUB_19_EXITS:-}" ] && echo true || echo false ;;
      *ExitCode*) case "$all" in *c0ffee*) echo "__D__{STUB_OLD_STOP_CODE:-0}" ;; *) echo "__D__{STUB_STOP_CODE:-0}" ;; esac ;;
      *Mounts*) [ "__D__{STUB_MAJOR:-18}" = 18 ] && echo "__D__{STUB_MOUNTED-site_postgres-data}" || echo "__D__{STUB_MOUNTED-site_postgres-19-data}" ;;
      *Health*) echo "__D__{STUB_HEALTH:-healthy}" ;;
      *Name*) echo /site-postgres-1 ;;
    esac ;;
  'create --name') exit "__D__{STUB_CREATE_EXIT:-0}" ;;
  'logs --tail') echo 'FATAL: the log of 19' ;;
  'run --rm')
    case "$all" in
      *pg_control*) printf '%064d  pg_control\n' 0 | tr 0 "__D__{STUB_STANDS:-a}" ;;
      *' mv '*) exit "__D__{STUB_RENAME_EXIT:-0}" ;;
      *'echo finished'*) echo "__D__{STUB_STATE:-unfinished}" ;;
      *' df '*) printf 'Filesystem 1M-blocks Used Available Capacity Mounted\n/dev/x 9 9 %s 9%% /volume\n' "__D__{STUB_FREE_MB:-9000}" ;;
      *' judge '*) exit "__D__{STUB_BACKUP_EXIT:-0}" ;;
    esac ;;
  'exec '*)
    case "$all" in
      *pg_isready*) [ -z "__D__{STUB_19_EXITS:-}" ] ;;
      *'pg_dump --version'*) echo "pg_dump (PostgreSQL) __D__{STUB_CLIENT:-19.0}" ;;
      *server_version_num*) case "$all" in *"exec c0ffee"*) echo "__D__{STUB_MAJOR:-18}0007" ;; *) echo 190000 ;; esac ;;
      *'show server_version'*) echo 19.0 ;;
      *archive_mode*) echo "__D__{STUB_ARCHIVE:-off}" ;;
      *last_failed_wal*) echo "__D__{STUB_ARCHIVE_FAILS:-}" ;;
      *pg_stat_activity*) echo "__D__{STUB_CONNECTED:-}" ;;
      *n_tup_ins*) [ -z "__D__{STUB_WRITES:-}" ] && echo 5 || grep -c n_tup_ins "$STUB_LOG" ;;
      *pg_database_size*) echo 1073741824 ;;
      *pg_db_role_setting*) printf '%b' "__D__{STUB_LEFT:-}" ;;
      *'not indisvalid'*) echo "__D__{STUB_BROKEN_INDEX:-}" ;;
      *pg_encoding_to_char*) echo 'UTF8 C C' ;;
      *'from kysely_migration'*) [ -z "__D__{STUB_EMPTY:-}" ] || { echo 'relation "kysely_migration" does not exist' >&2; exit 1; }; echo 199 ;;
      *' cat '*moved*) [ "__D__{STUB_MARK-yes}" = yes ] || exit 1; printf 'site_postgres-data %064d\n' 0 | tr 0 a ;;
      *pg_file_settings*) case "$all" in *"exec c0ffee"*) printf 'the server setting port = 5432\n%b' "__D__{STUB_SETTINGS:-}" ;; *) echo 'the server setting port = 5432' ;; esac ;;
      *'stat -c'*) echo 104857600 ;;
      *nproc*) echo 2 ;;
      *pg_restore*) [ -z "__D__{STUB_RESTORE_FAILS:-}" ] || { echo "$STUB_RESTORE_FAILS" >&2; exit 1; } ;;
      *'sort old'*) [ -z "__D__{STUB_DIFFERENT:-}" ] || { echo "$STUB_DIFFERENT"; exit 1; } ;;
      *' awk '*) echo '151 tables, 41817 rows, 199 migrations' ;;
      *'--interactive'*) cat >"$STUB_LOG.sql"; exit "__D__{STUB_DUMP_EXIT:-0}" ;;
    esac ;;
esac
`;

const sandboxes: string[] = [];
afterAll(() => {
  for (const sandbox of sandboxes) rmSync(sandbox, { recursive: true, force: true });
});

interface Outcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly calls: readonly string[];
}

const run = (args: readonly string[], env: Record<string, string> = {}): Outcome => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'move-postgres-')));
  sandboxes.push(root);
  mkdirSync(join(root, 'bin'));
  writeFileSync(
    join(root, 'bin/docker'),
    STUB.replaceAll('__D__{', '${').replaceAll('__PASSWORD__', PASSWORD),
    { mode: 0o755 },
  );
  const log = join(root, 'log');
  const result = Bun.spawnSync(['bash', join(repo, 'scripts/move-postgres.sh'), ...args], {
    cwd: root,
    env: {
      PATH: `${join(root, 'bin')}:/usr/bin:/bin`,
      HOME: root,
      STUB_LOG: log,
      STUB_RUNNING: 'postgres backup',
      ...env,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: result.exitCode ?? -1,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    calls: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [],
  };
};
const move = (env: Record<string, string> = {}): Outcome => run(['move', 'site'], env);
const at = ({ calls }: Outcome, fragment: string): number =>
  calls.findIndex((call) => call.includes(fragment));
const removals = ({ calls }: Outcome): readonly string[] =>
  calls.filter((call) => call.includes('volume rm')).map((call) => call.trim());

/** What it changes on the server at all. */
const CHANGES = /^docker (create|start|stop|rm|volume rm|run --rm --volume \S+:\/var)/;
const changes = ({ calls }: Outcome): readonly string[] =>
  calls.filter((call) => CHANGES.test(call));

describe('a move that goes well', () => {
  const outcome = move();

  test('ends with the finished volume, and says what to do next', () => {
    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain('equal: 151 tables, 41817 rows, 199 migrations');
    expect(outcome.stdout).toMatch(/^MOVED in \d+ s: 1024 MB on 18, a dump of 100 MB/m);
    expect(outcome.stdout).toContain('scripts/move-postgres.sh check site');
    expect(removals(outcome)).toEqual([]);
  });

  test('prints the two lines the stack needs, and what becomes of the copy if 18 is started again', () => {
    expect(outcome.stdout).toMatch(
      /^ {2}POSTGRES_IMAGE=postgres:19-alpine@sha256:[0-9a-f]{64}\n {2}POSTGRES_VOLUME=postgres-19-data$/m,
    );
    expect(outcome.stdout).toContain('out of date');
    expect(outcome.stdout).toContain(`docker volume rm ${TARGET}`);
  });

  test('stops 18 once 19 is whole, writes down where it stood, and only then gives the data its place', () => {
    const order = [
      'pg_restore --username',
      'sort old',
      'stop -t 600 site-move-postgres',
      `stop -t 600 ${SERVER}`,
      'mv /var/lib/postgresql/partial',
      'docker rm site-move-postgres',
    ].map((step) => at(outcome, step));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(outcome.calls[at(outcome, 'mv /var/lib/postgresql/partial')]).toContain(
      `${OLD_VOLUME} ${STOOD}`,
    );
  });

  test('mounts the volume of 18 read-only or not at all, and only runs queries in its container', () => {
    const mounts = outcome.calls.filter((call) => call.includes(`${OLD_VOLUME}:`));
    expect(mounts.length).toBeGreaterThan(0);
    for (const call of mounts) expect(call).toContain(`--volume ${OLD_VOLUME}:/old:ro `);
    const inside = outcome.calls.filter((call) => call.startsWith(`docker exec ${SERVER} `));
    expect(inside.length).toBeGreaterThan(0);
    for (const call of inside) {
      expect(call).toMatch(/ psql .* -Atqc (show|select) /);
    }
    expect(
      outcome.calls.filter((call) => /^docker (rm|restart|start) .*c0ffee/.test(call)),
    ).toEqual([]);
  });

  test('puts the password in no command line and no output', () => {
    expect(outcome.calls.join('\n') + outcome.stdout).not.toContain(PASSWORD);
  });
});

describe('a move is refused before anything is made', () => {
  test.each([
    [{ STUB_RUNNING: 'postgres backup api' }, 'api runs'],
    [{ STUB_RUNNING: 'postgres backup scheduler' }, 'scheduler runs'],
    [{ STUB_RUNNING: 'backup' }, 'no running postgres container'],
    [{ STUB_RUNNING: 'postgres' }, 'take a backup with scripts/backup.sh'],
    [{ STUB_BACKUP_EXIT: '1' }, 'the backup will not do'],
    [{ STUB_CONNECTED: 'psql from 10.0.0.9' }, 'still connected to the database: psql from'],
    [{ STUB_MAJOR: '19' }, 'the stack runs PostgreSQL 19'],
    [{ STUB_INFO_EXIT: '1' }, 'Docker does not answer'],
    // Whatever state it is in: a run that has only just made its container, or is about to finish, has one too.
    [{ STUB_LEFTOVER: 'running' }, 'docker rm --force site-move-postgres'],
    [{ STUB_LEFTOVER: 'created' }, 'docker rm --force site-move-postgres'],
    [{ STUB_LEFTOVER: 'exited' }, 'docker rm --force site-move-postgres'],
    [{ STUB_MOUNTED: '' }, 'not on a volume of Docker'],
    // The third listing is the one that asks whether the api runs: no answer must not read as "no".
    [{ STUB_PS_FAILS: '3' }, 'Docker did not list the containers'],
    [{ STUB_VOLUMES_FAIL: '1' }, 'Docker did not list its volumes'],
  ])('%p', (env, says) => {
    const outcome = move(env);
    expect(outcome.stderr).toContain(says);
    expect(outcome.code).toBe(1);
    expect(changes(outcome)).toEqual([]);
  });

  test('a finished move is never removed: the command is printed, with what it costs', () => {
    const outcome = move({ STUB_VOLUMES: TARGET, STUB_STATE: 'finished' });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(`docker volume rm ${TARGET}`);
    // 18 runs, so it was started after the copy was made: nobody may be sent to deploy it.
    expect(outcome.stderr).toContain('out of date');
    expect(outcome.stderr).toContain('what people wrote there');
    expect(outcome.stderr).not.toContain('Switch');
    expect(changes(outcome)).toEqual([]);
  });

  test('a volume of the same name that somebody else made is left alone', () => {
    const outcome = move({ STUB_VOLUMES: TARGET, STUB_LABEL: '' });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain('did not make');
    expect(changes(outcome)).toEqual([]);
  });

  test('a second run at the same moment removes nothing of the first', () => {
    const outcome = move({ STUB_CREATE_EXIT: '1' });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain('NOT MOVED');
    expect(removals(outcome)).toEqual([]);
  });

  test.each([
    [[], 'usage'],
    [['upgrade', 'site'], 'usage'],
    [['move', 'My Site'], 'name the Compose project'],
    [['move', 'site', '--backup', '/not/there'], '--backup needs the directory'],
    [['move', 'site', '--force'], 'usage'],
    [['rehearse', 'site', 'more'], 'usage'],
    [['check', 'site', 'more'], 'usage'],
  ])('the arguments %p', (args, says) => {
    const outcome = run(args);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(says);
    expect(outcome.calls).toEqual([]);
  });

  test.each(['0', '2h', '-5'])('a backup age of %p', (minutes) => {
    const outcome = move({ BACKUP_MAX_AGE_MINUTES: minutes });
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain('BACKUP_MAX_AGE_MINUTES');
  });
});

describe('a move that fails half way removes what it made, and only that', () => {
  test.each([
    [{ STUB_FREE_MB: '3071' }, 'has 3071 MB free and the move needs 3072 MB'],
    [{ STUB_19_EXITS: '1' }, 'FATAL: the log of 19'],
    [{ STUB_DUMP_EXIT: '3' }, 'could not be dumped'],
    [{ STUB_RESTORE_FAILS: 'could not create unique index' }, 'rename one of the two'],
    [{ STUB_DIFFERENT: '-table public.users|60|1' }, '-table public.users|60|1'],
    [{ STUB_BROKEN_INDEX: 'idx_users' }, 'an index is not usable on 19: idx_users'],
    [{ STUB_WRITES: '1' }, 'something wrote to 18 while it was copied'],
    [{ STUB_STOP_CODE: '137' }, 'did not stop cleanly'],
  ])('%p', (env, says) => {
    const outcome = move(env);
    expect(outcome.stderr).toContain(says);
    expect(outcome.stderr).toContain('NOT MOVED. PostgreSQL 18 and its data are as they were');
    expect(outcome.code).toBe(1);
    expect(at(outcome, 'mv /var/lib/postgresql/partial')).toBe(-1);
    expect(at(outcome, 'rm --force site-move-postgres')).toBeGreaterThan(-1);
    expect(removals(outcome)).toEqual([`docker volume rm ${TARGET}`]);
  });

  test('what a killed run left is cleared, and the move goes on', () => {
    const outcome = move({ STUB_VOLUMES: TARGET });
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain('which an earlier run left unfinished');
    expect(at(outcome, 'volume rm')).toBeLessThan(at(outcome, 'docker create'));
    expect(removals(outcome)).toEqual([`docker volume rm ${TARGET}`]);
  });

  test.each([{ STUB_OLD_STOP_CODE: '137' }, { STUB_RENAME_EXIT: '1' }])(
    'after it has stopped 18 it starts it again: %p',
    (env) => {
      const outcome = move(env);
      expect(outcome.code).not.toBe(0);
      expect(outcome.stderr).toContain('NOT MOVED');
      expect(at(outcome, `docker start ${SERVER}`)).toBeGreaterThan(
        at(outcome, `stop -t 600 ${SERVER}`),
      );
    },
  );
});

describe('a rehearsal', () => {
  test('goes on while the site is up, keeps nothing, and does not go near a finished move', () => {
    const outcome = run(['rehearse', 'site'], {
      STUB_RUNNING: 'postgres api scheduler',
      STUB_VOLUMES: TARGET,
      STUB_STATE: 'finished',
      STUB_WRITES: '1',
    });
    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toMatch(/^REHEARSED in \d+ s/m);
    expect(outcome.calls.filter((call) => call.includes(TARGET))).toEqual([]);
    expect(removals(outcome)).toEqual([`docker volume rm ${REHEARSAL}`]);
  });

  test('names what a dump of one database leaves behind, and a WAL archive', () => {
    const outcome = run(['rehearse', 'site'], {
      STUB_LEFT: 'the database purlay_restore\\nthe role report, and what it may do\\n',
      STUB_SETTINGS: 'the server setting work_mem = 64MB\\n',
      STUB_ARCHIVE: 'on',
    });
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain('  - the server setting work_mem = 64MB\n');
    expect(outcome.stdout).not.toContain('port = 5432');
    expect(outcome.stdout).toContain('  - the database purlay_restore\n  - the role report');
    expect(outcome.stdout).toContain('needs an empty archive directory');
  });
});

describe('the check after the switch', () => {
  const RUNNING = 'postgres api scheduler backup';
  const check = (env: Record<string, string>): Outcome =>
    run(['check', 'site'], { STUB_RUNNING: RUNNING, STUB_MAJOR: '19', ...env });

  test('says that all is well, and changes nothing', () => {
    const outcome = check({ STUB_ARCHIVE: 'on' });
    expect(outcome.stderr).toBe('');
    expect(outcome.stdout).toContain('all is well');
    expect(outcome.code).toBe(0);
    expect(changes(outcome)).toEqual([]);
  });

  test('of the database alone says that it is good, not that the site is', () => {
    const outcome = check({ STUB_RUNNING: 'postgres' });
    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain('the database is good');
    expect(outcome.stdout).not.toContain('all is well');
  });

  test('goes on without the volume of 18, and does not make one by asking for it', () => {
    const outcome = check({ STUB_OLD_VOLUME: '' });
    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(0);
    expect(at(outcome, OLD_VOLUME)).toBe(-1);
  });

  test.each([
    [{ STUB_MAJOR: '18', STUB_VOLUMES: TARGET }, 'stop the api and the scheduler NOW'],
    [{ STUB_MAJOR: '18', STUB_VOLUMES: TARGET }, 'out of date'],
    // Moved, 18 started again and written to, and 19 deployed the next day on the copy of the day before.
    [{ STUB_STANDS: 'b' }, 'PostgreSQL 18 has been started since the copy was made'],
    [{ STUB_MARK: '' }, 'no finished move'],
    [{ STUB_EMPTY: '1' }, 'records no migration'],
    [{ STUB_MAJOR: '18' }, 'there is no move to check'],
    [{ STUB_MOUNTED: 'site_postgres-data' }, "on the volume 'site_postgres-data'"],
    [{ STUB_BROKEN_INDEX: 'idx_users' }, 'an index is not usable: idx_users'],
    [{ STUB_ARCHIVE: 'on', STUB_ARCHIVE_FAILS: '0001' }, 'WAL archiving fails at 0001'],
    [{ STUB_RUNNING: 'postgres scheduler' }, 'api does not run'],
    [{ STUB_HEALTH: 'starting' }, "api is 'starting'"],
    [{ STUB_HEALTH: 'unhealthy' }, "scheduler is 'unhealthy'"],
    [{ STUB_CLIENT: '18.7' }, 'cannot dump 19'],
  ])('%p', (env, says) => {
    const outcome = check(env);
    expect(outcome.stderr).toContain(says);
    expect(outcome.stdout).not.toContain('all is well');
    expect(outcome.code).toBe(1);
  });
});

describe('the stack files on 19', () => {
  interface Stack {
    readonly services: Record<
      string,
      {
        readonly image?: string;
        readonly environment?: Record<string, string>;
        readonly volumes?: readonly string[];
      }
    >;
    readonly volumes: Record<
      string,
      { readonly external?: boolean; readonly name?: string } | null
    >;
  }
  const RUNBOOK = read('docs/runbooks/postgres-19.md');

  /** Compose's own forms, for the two variables a move sets: the resolved file is the integration tests' affair. */
  describe.each(['production', 'dockhand'])('%s', (name) => {
    const stack = Bun.YAML.parse(read(`docker-compose.${name}.yml`)) as Stack;
    const postgres = stack.services['postgres'];

    test('runs 18 unless the environment says otherwise: moving everybody is a release’s decision (#2311)', () => {
      expect(postgres?.image).toMatch(
        /^\$\{POSTGRES_IMAGE:-postgres:18-alpine@sha256:[0-9a-f]{64}\}$/,
      );
      expect(postgres?.volumes?.[0]).toMatch(
        /^\$\{POSTGRES_VOLUME:-.*postgres-data\}:\/var\/lib\/postgresql$/,
      );
    });

    test('never starts 19 on a volume that is not there, nor on one no move has filled', () => {
      expect(stack.volumes['postgres-19-data']).toEqual({
        external: true,
        name: '${COMPOSE_PROJECT_NAME}_postgres-19-data',
      });
      // No option of initdb: a server that finds no database stops instead of making an empty one.
      expect(postgres?.environment?.['POSTGRES_INITDB_ARGS']).toBe(
        '--locale=C --encoding=UTF8${POSTGRES_VOLUME:+ --this-volume-holds-no-moved-database}',
      );
    });
  });

  test('the runbook names every command there is, and the parts the script sends people to', () => {
    for (const command of ['rehearse', 'move', 'check']) {
      expect(RUNBOOK).toContain(`scripts/move-postgres.sh ${command} `);
    }
    const named = [...read('scripts/move-postgres.sh').matchAll(/\$RUNBOOK, \\"([^"\\]+)\\"/g)];
    expect(named.length).toBeGreaterThan(0);
    for (const [, title] of named) {
      expect(RUNBOOK).toMatch(new RegExp(`^## (\\d+\\. )?${title ?? ''}$`, 'm'));
    }
  });
});
