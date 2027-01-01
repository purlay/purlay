# Purlay — Contributor Rules (`CONTRIBUTING.md`)

Rules for anyone working in this repository, human or AI.

**Read before writing code.** `docs/OVERVIEW.md` orients you; the decision record, `docs/decisions/`, is the
authority on *why*; `docs/PRD.md` fixes scope; `docs/ARCHITECTURE.md` and `docs/SCHEMA.md` fix
structure and data. What is next lives in GitHub Issues and the project board, not in a file
(D-32).

**Conflict rule:** if two documents disagree, the decision record wins and the other is a bug. Fix
it in the same change. Never work around a documentation contradiction silently — that is how
the first four drafts of this project ended up contradicting each other at the schema level.

---

## 1. Non-negotiable

1. **Scope is the current phase.** `PRD.md` §4 fixes what ships when. A feature belonging to a
   later phase is not built early because it "would only take a minute". A feature on the
   permanent non-goals list (`PRD.md` §6) is not built at all.
2. **Tenant isolation, on both axes.** Every workspace-scoped query goes through
   `WorkspaceContext` (`ARCHITECTURE.md` §7.3) and every channel-scoped query through
   `ChannelContext` (§7.5). Never hand-write `where workspace_id = …` at a call site — obtain
   the context from the guard. A cross-tenant leak is a critical-severity bug.
   Cross-tenant access returns **404, never 403**: a 403 confirms the resource exists.
3. **No `any`.** `strict: true` is the floor, not the ceiling — `noUncheckedIndexedAccess` and
   `exactOptionalPropertyTypes` are on, and the lint rules are type-aware (D-47). Use `unknown`
   with TypeBox narrowing at every boundary. Every function has an explicit return type.
4. **Contracts live in `@purlay/types`.** No ad-hoc DTOs, event shapes or response types inside
   an app. A shape defined twice will diverge.
5. **Database access lives in `@purlay/db`.** Kysely is the only query builder. No ORM, no
   runtime reflection.
6. **Migrations are append-only.** Never edit an applied migration. New file, ordered, and then
   **regenerate** `packages/db/src/schema.ts` — it is derived from the migrations, never hand-
   edited, and CI fails on any diff between the committed file and a fresh generation. (D-45)
7. **Soft deletion never cascades.** `deleted_at` plus a tombstone; deleting a parent keeps what hangs on it.
   What is erased for good is retention's and erasure's to say. (D-9, D-27, D-139)
8. **`messages.id` is an application-generated UUIDv7.** Never `gen_random_uuid()`, never a
   database default. Pagination is keyset on `id`; `OFFSET` is prohibited on `messages`. (D-8)
9. **Optimistic first.** Every user action paints before the network round-trip and reconciles
   after. A send that fails surfaces as `failed` with a retry — never silently dropped.
10. **Quiet by default.** `@here` and `@channel` are rejected by the parser. A notification is for what
    is addressed to the person, a mention, a direct message, a thread they take part in or follow, or work of
    their own, and never a broadcast. (D-12, D-29, D-161)
11. **No new infrastructure without a measurement.** No broker, no queue, no cache layer, no
    client-side database. Redis serves a deployment of several nodes, behind the seams of
    `ARCHITECTURE.md` §6, chosen by `REDIS_URL` alone; a self-hosted instance needs none. (D-7, D-201)
12. **No new runtime dependency without justification in the PR.** Prefer web standards and Bun
    built-ins. Lodash, Moment and Axios are specifically not wanted. `check:pr` refuses a new name in a
    `package.json`'s `dependencies` whose reason the pull request does not give (D-525). The same justification is
    owed for a **new UI primitive**: interfaces decay by fifty reasonable additions, not by one
    bad one. (D-52)
13. **Exceptions are expensive and visible, never invisible.** Every `eslint-disable` names its
    rule, explains itself, and links an issue; a blanket or file-level disable is refused, and an
    unused one fails the build. `@ts-expect-error` follows the same rule in source and
    `@ts-ignore` stays banned; in a test it is an assertion — *this must not compile* — and needs
    only to say what it asserts. A `TODO` without an issue number is unowned debt and fails lint;
    write it `TODO(#123)`. Each of these is a lint rule, demonstrated by `verify:enforcement`.
    Dead code is debt: an export nothing imports is wired up or deleted, and `bun run knip` fails the
    build when one is left. What it cannot see is named in `knip.jsonc`, each entry with its reason
    and issue. **The target is not zero
    exceptions — it is zero exceptions nobody can count.** (D-48)
14. **A file or function over its size limit may shrink and never grow.** A source file has at most 500 lines of
    code, a function 150, a complexity of 20 and 3 levels of nesting. What was over a limit when the rule came is
    frozen in `scripts/size-ceilings.json`, its lines rounded up by less than 5% so that a small fix fits: a change that
    would pass a ceiling moves out at least as much as it adds, and lowers the ceiling when the file ends a step smaller
    (`bun run size:lower`). A file that moves takes its entry along under the new path. Nothing raises a ceiling or
    adds one, except a revert to exactly what `main` had: lint and `bun run size:ratchet` refuse it, and a disable of
    the rule too. (D-475)
15. **A test waits for an event or moves a fake clock, never for the machine's.** A fixed wait in the browser suite, a
    sleep of 50 ms or more, one whose length lint cannot read, and an `expect` on the time something took are refused.
    What waited so when the rule came is counted for each file in the same list, and the count only goes down. The files
    that measure the browser (`apps/web/e2e/measuring-files.json`) are left out. (D-498)
16. **The API does a thing in the place that owns it.** What a role may do is asked of a permission or a function of the policy,
    never by comparing the role's name. A door (`ingress/`, `realtime/`, a module's `http/`) calls one service, which opens the
    transaction, runs the queries and publishes. A new route has its entry in `ENDPOINTS`, so that its answer is checked against
    a contract. What did otherwise when the rules came is counted for each file in the same list, and each count only goes
    down. (D-538)

---

## 2. Stack

Start the local environment with `bun run db:up` (PostgreSQL and object storage, waits for both to
be healthy). `bun run db:up:postgres` starts the database alone — all the integration tests need,
because nothing the integration tests reach reads object storage yet. `bun run db:up:tests` starts the
database and Redis together, each waited on until healthy, which is what CI's test job runs.

**Two environment files, and a process reads one of them.** `.env` is the development servers' (`bun run
dev`, `dev:api`, `dev:web`, the database tools): what you would give a running Purlay. **`.env.test` is
the tests' — the address of the database *server* they may create and drop scratch databases on** — and
the demo's, the browser suite's and the budgets'. Copy `.env.test.example` to `.env.test`: one line,
`DATABASE_URL`, pointing at the compose database (its user, password, database and port are the ones in
`docker-compose.yml`, and the same URL the pipeline sets in `.github/workflows/ci.yml`). Those commands are
started `bun --no-env-file --env-file=.env.test`, so nothing in `.env` reaches them — not the key, not the
bucket, not a database that is yours — and every `bun` they start in turn says `--no-env-file` too:
`scripts/hermetic.test.ts` refuses a place that forgot. Without `.env.test` or a `DATABASE_URL` in the
environment `verify` still passes, on the unit tests alone, behind the banner below. The database a run
points at is brought up to its latest migration by the run itself, so one last migrated a week ago is not a
failure of the tests that use it.

**Without Docker.** `bun run db:up` is a convenience, not a requirement: the application needs a
PostgreSQL, of the major version the compose file pins, that is reachable and made the way the compose file makes it, and these steps make
one by hand (the commands are those of a Homebrew or distribution install: `initdb`, `pg_ctl`,
`createdb` on the path). They have been run end to end: migrations, the demo behind `bun run dev`, and an
integration test file.

```bash
# 1. A free port, and a data directory in the repository (`pgdata/` is git-ignored).
#    Refuse to initialise over a directory that already holds a cluster.
PORT=$(bun -e "const s=Bun.listen({hostname:'127.0.0.1',port:0,socket:{data(){}}});console.log(s.port);s.stop()")
test ! -e pgdata || { echo "pgdata exists: start it (step 2) instead"; exit 1; }
initdb -D pgdata -U purlay --pwfile=<(echo purlay) --auth=scram-sha-256 --locale=C --encoding=UTF8

# 2. Start it on the loopback address only; the password is for development, as compose's is.
pg_ctl -D pgdata -o "-p $PORT -c listen_addresses=127.0.0.1" -l pgdata/server.log -w start
PGPASSWORD=purlay createdb -h 127.0.0.1 -p "$PORT" -U purlay purlay

# 3. The two environment files, with the port you got (§2 above: what each is for).
cp .env.example .env
cp .env.test.example .env.test
sed -i.bak "s#^DATABASE_URL=.*#DATABASE_URL=postgres://purlay:purlay@127.0.0.1:$PORT/purlay#" .env .env.test
sed -i.bak "s#^ENCRYPTION_KEY=.*#ENCRYPTION_KEY=$(openssl rand -base64 32)#" .env
rm .env.bak .env.test.bak

bun run db:migrate
bun run dev
```

`--locale=C --encoding=UTF8` matter: identifier columns are `COLLATE "C"` and `/health/ready`
refuses a server whose schema disagrees (`docs/CONFIG.md`, D-40). The server's role may create and
drop the scratch databases the tests use, because it owns the cluster. Pick the port once: a later
session starts the same cluster with the same `pg_ctl … start` line and the port in `.env`.
`pg_ctl -D pgdata -m fast stop` stops it; deleting `pgdata/` after that is the twin of `db:reset`.

The demo behind `bun run dev` keeps its attachments in a directory of its own, so nothing more is
needed to try the application. Running the API against your own sign-in has no object store until
you give it one: set `STORAGE_DIRECTORY` for a directory, or the `S3_*` variables for a bucket
(`docs/CONFIG.md`); without either, uploads answer `503 STORAGE_UNAVAILABLE` and nothing else is
affected. `bun run test:storage` needs the compose Garage and is not part of this path.

**Two verification commands, and the difference matters:**

| Command | Needs | Runs |
|---|---|---|
| `bun run verify` | a database, to be complete | Typecheck (both compilers), lint, format, **every test** through `test:all`, the enforcement demonstration, the document consistency check, and that `.env.example` still matches the loader. Without a reachable database the integration tests are not run, and it says so in a banner: that is a unit-only result, not the gate CI runs |
| `bun run test:all` | a database, to be complete | Unit and integration tests together, held to the coverage floor in `bunfig.toml`. In CI a missing database is a failure, never a skip (#202). With `PURLAY_TEST_AREA=web`, `scripts`, `api` or `projects` it runs the tests of one area in one process (what each of CI's `schema-area` jobs does, D-341): `web` needs no database, the others refuse to run without one, and the floor is left to `coverage:floor` |
| `bun run coverage:changed [test file…]` | `DATABASE_URL`, when a test it runs needs a database | Before a push: whether the source files this branch changes are over the floor in `bunfig.toml`, measured on the tests the changes reach through imports, or only on the test files named. It reads no `.env` file and stops when a test needs a database and none is given. It runs only some of the tests, so it can show less than CI does: `coverage:floor` has the last word (#2450) |
| `bun run coverage:floor` | the areas' `coverage/area-*` | Holds every file to the floor in `bunfig.toml` in the process of the area that owns it, and checks that the areas ran every test file between them, each its own, and that no file was loaded only by another area's tests (D-341). What CI's `schema` job runs after downloading the areas, handing it in `AREAS_RESULT` how the `schema-area` jobs ended (anything but `success` is a refusal; unset, it says nothing) |
| `bun run test` | nothing | The unit tests alone — the fast loop |
| `bun run db:check` | a database | The committed database types are exactly what the migrations produce (D-45) |
| `bun run db:nondurable` | a server that exists for nothing else | Turns `fsync`, `synchronous_commit` and `full_page_writes` off for the whole server, as CI's test suites (`schema-area`, `module-suites`, the browser suites) do to their own, and lets its log say statements and lock waits of a second and more, without a statement's parameters. No test then waits on a disk flush: a runner's disk stood still for 8.6 s under a browser test's message (#2628), and the harness cost test's template is every migration, one transaction each. Its lowest trial beside a volume test was 3.6 s durable and 2.5 s non-durable, against its 2.5 s budget; the test also runs alone, before the pool (`*.solo.integration.test.ts`, `SOLO_SUITE` in `scripts/test-area.ts`). Refuses unless `PURLAY_ALLOW_NONDURABLE_ON` names the database in `DATABASE_URL`: a crash of a server left so can corrupt every database on it |
| `bun run test:storage` | `bun run db:up` | The attachment store's S3 adapter against Garage, as the deployment runs it. Not in CI, which runs PostgreSQL alone; it refuses without `S3_ENDPOINT` (D-109) |
| `bun run test:integration` | a database | The tests that exercise real SQL, each inside a transaction that is rolled back (D-46). **They refuse rather than skip** when there is no database — a suite that quietly runs nothing looks exactly like one where everything passed |

**One file at a time:** `bun test --isolate apps/web/src/path/to.test.tsx`, run **from the repository root**. `bunfig.toml` is read from the directory `bun test` runs in, and it holds the Radix preload and the DOM preload that the web's DOM tests need: run from `apps/web`, menus and dialogs never open and most web tests fail for no reason of the code's. `--isolate` is what gives each file that calls `installDom()` its DOM before its imports, so React takes a browser's path for a text field (D-414).

**The rest of the commands**, so they are discoverable rather than folklore:

| Command | Does |
|---|---|
| `bun run queue` | What is startable now, what is under way and by whom, and what each blocked issue waits on; `--apply` writes the stages to the board |
| `bun run claim <number>` | Take an issue (or `--release` it); refuses one that is held, blocked, without a priority or an effort, or would collide, and suggests the branch name (D-313) |
| `bun run issues:check [<number>]` | The open issues that lack a type, a priority, an effort, a version still to come or one to three known labels, or whose version cannot be kept (it waits on an issue of a later one, or its parent is in an earlier one), and what each needs; fails when there is one. The board workflow runs it with `--comment`, which gives a priority, an effort or a version that never had a value a default a day after the issue was opened, keeps one note on the issue, and is refused anywhere else; `--dry-run` says which would be given (D-474) |
| `bun run board:authors` | Gives an issue nobody holds to the author of the open pull request that closes it. The board workflow runs it at every event; `--dry-run` only says so (D-474) |
| `bun run labels:sync` | Makes the labels on GitHub those of `scripts/issue-labels.ts`; one outside the set goes only when it is certain that nothing carries it. The board workflow runs it daily; `--dry-run` only says so (D-474) |
| `bun run flaky:check` | The known flaky tests (open bugs under #2313) past their working day that nobody holds. The board workflow runs it daily with `--comment`, which warns and says it once on the issue; `queue` lists them first (D-46) |
| `bun run release:milestone` | Moves what is still open in a released version, its milestone closed or not, to the next one that is no patch, says so on the release's issue, and closes the milestone. The board workflow runs it daily; by hand only `--dry-run`, which says what it would do (D-474) |
| `bun run check:pr <number>` | What CI checks of a pull request: it names its task, touches only what its issues are about (D-74; its size is no rule), answers each failure mode of §6.9 (D-178), and its commit subjects and new dependencies are as §8 and §1.12 say (D-525). Before it is opened, `bun run check:pr --text <file>` judges the branch checked out with the text in that file |
| `bun run db:up` · `db:down` · `db:logs` | Start, stop and follow the local environment |
| `bun run db:slow` | What the local PostgreSQL logged of standing still: slow statements and long lock waits, once `db:nondurable` has asked for them, and its checkpoints. CI's test suites print it when they fail |
| `bun run db:up:tests` | Start PostgreSQL and Redis together and wait until both are healthy: every service the whole suite reads, as CI's `schema-area` jobs that need them start them |
| `bun run db:up:redis` | Start Redis alone, for the tests of the cloud's shared bus, limiters and presence (D-201): put `REDIS_URL=redis://localhost:6379` in `.env.test`. Those files, `*.redis.integration.test.ts`, are the only tests that read it; without it `test:all` leaves them out behind a banner, and in CI it refuses. Nothing the application does without `REDIS_URL` reaches it |
| `bun run db:reset` | Throw the data away and start again |
| `bun run budget:api` | The API's idle memory: starts it against the database, waits until it is ready and settled, five times over, prints every reading, and fails when the middle one is at 128 MiB or more (`PRD.md` §5, D-49, D-381). Runs in `verify` and in CI's database job |
| `bun run budget:browser -- --project <name>` | Cold load, keystroke to paint and the channel switch as the browser tests measured them for one project, each as its run's median (`PRD.md` §5, D-49), judged as `budget:latency` judges, with the machine's speed, read from the run's own numbers, taken out of them and of main's (D-473), all but the wait for the frame a number ends at (D-512): `-- --keep <file>` fails on a jump past the file's numbers or on a number it has that this run did not measure, and keeps only a run that passed. A run that measured nothing is refused. Numbers that jumped are judged against main on the same runner (D-497): `-- --needs-main` only says so (`main=true` in `GITHUB_OUTPUT`) and passes, and `-- --main-source <checkout>` runs the tests that took them, and no others, in that checkout of main and in this one in turn, against a server of each that stays up, up to four times each, and fails a number when the middle of the change's trials is more than 1.25 times the middle of main's and its quickest more than 1.15 times main's quickest, each 5 ms above it and past 10 (D-505); a trial that fails or measured nothing is a failure, the trials are kept in `.budget/browser-trials.json`, and a run cleared this way is not kept. `--until <seconds since 1970>` beside it ends the trials then: the rounds there are may clear a number, only all four call it slower, and what is neither is not judged, which fails (D-537, D-564). `--judged-later`, a pull request’s, passes it and says so (`unjudged=true` in `GITHUB_OUTPUT`), as the merge queue measures it again and has to judge it. `-- --promote` takes the queue's numbers of the same commit into main's history (D-472): kept if they hold, left out without failing if not, and `kept=…` in `GITHUB_OUTPUT` says which. `-- --server-only`, beside either of the first two, is for a change to the server alone: it judges what waits for the server, the cold load, against main without a first look, and passes a shard that has no such number (D-505). `-- --shard <1|2|3>` judges only the measures of one of the three sets of files CI measures on runners of their own (`PURLAY_E2E_MEASURING_SHARD`, `playwright.config.ts`): the projects' 5 000-item world's List, saved views and Board are the second, its Timeline, Calendar, full Board column and New item split the third, every other file the first (#1713). Runs in CI's browser jobs, after the measurements; on a developer's machine the tests hold the lines themselves |
| `bun run ci:changes` | Whether a pull request can move what the browser tests see — the client, the API, a package, the dependencies, `ci.yml` or the browser container action — and so whether CI runs its four browser jobs; whether the API, a package, the dependencies or `ci.yml` changed decides the `modules` and `module-suites` jobs. On main they always run. CI only |
| `bun run ci:latency-reference` | Which commit `api-measurements`, a browser measuring leg and `cohort-measurements` measure as main on the same runner as the change (D-49, #1439): the main GitHub merged a pull request into, a queue entry's group base, and on a push the last commit whose push passed (kept in the Actions cache, apart for each of the three), or the commit main was before it while none is kept. `-- --passed` keeps the commit after a passing push. CI only |
| `bun run ci:scope` | What a run has to prove (D-332): whether a pull request is *light* — only documents, or `package.json` with its version line the only line that moved — and, on main, whether the commit's content was already verified by the pull request that brought it (the same tree, with `static`, `schema`, the browser and the suites per cell run and green; or a light change on a verified base, as a release is). In the merge queue, whether the entry is its pull request's very tree, proved by that pull request's one run (D-469). On main, whether the queue measured this very commit, so its numbers are promoted in place of new ones (D-472). In CI it writes `light=…`, `reuse=…` and `measured=…`, and on main `settled=…`, `promote=…` and `legs=…`; it refuses to guess when GitHub cannot be read |
| `bun run ci:proof` | Whether a run GitHub vouches for already passed this job leg on exactly these inputs this week (D-399): the leg's fingerprint (every tracked file its family can read, by path, mode and blob, with the runner's image) and a proof kept as an Actions cache entry, believed from main and the merge queue by every run and from a pull request's own earlier runs by that pull request alone, and checked against the run's event, workflow and the job's conclusion. Writes `key=…`, `reused=…` and `run=…`; `-- --reused` says which run stood for the leg, `-- --artifact` downloads the artifact the proving run kept, `-- --unchanged` says whether a measurement's base has exactly these inputs. The repository variable `CI_PROOF_REUSE=off` turns the lookup off. CI only |
| `bun run ci:browser-processes watch <file>` · `report` | What became of the browser's processes in a WebKit leg (#2162): `watch` writes the memory and the largest processes into the file every ten seconds, `report` prints the signal, time and stack of each process that died and what the kernel ended for want of memory. CI only |
| `bun run ci:cost <from> <to>` | The runner-minutes of a pull request merged in a period, by event and workflow (D-486): the jobs of its last commit and of the commit it became on main. Days or moments in UTC. Refuses a sum GitHub gave only a part of. A week takes a few minutes to read |
| `bun run ci:images -- pull <services>` · `-- mirror` | The database images a CI job starts (D-430): `pull` takes this repository's copy of each pinned digest, signed in with the job's token, then Docker Hub with waits between tries, and points compose at what it pulled (`COMPOSE_FILE`) for the rest of the job; `mirror` copies the pins of `docker-compose.yml` to the registry by digest (`browser-image.yml`). Locally `bun run db:up` pulls from Docker Hub as before. CI only |
| `bun run decisions:base [-- <branch>\|<commit>]` | Every decision number of the commit HEAD was built on (its first parent, read from HEAD itself: the base GitHub merged a pull request into, or what a queue entry was built on), or of a branch or commit named on `origin`; one commit fetched, written as `numbers=…`: what `check:docs` on a pull request and in the queue holds a change to, so that no decision the base has is renumbered or deleted (D-423). Fails when the branch cannot be read. CI only |
| `bun run test:light` | Every test of every root that needs no database — which is every test that can read a document or the version — with no coverage run. What `light-suite` runs for a light change in place of `schema` (D-332), dealt in CI to three runners with `--shard`; a shard takes about five minutes |
| `bun run module:new <id> [--requires a,b] [--optional c,d] [--dry-run]` | Makes a module: its folder, migration set, types, registry lines, the documents' rows, a decision skeleton and its starter mutations, from the templates in `apps/api/src/testing/module-new/`; a second run changes nothing, and a file it cannot edit stops it before anything is written. `docs/MODULE-GUIDE.md` says what to write next (D-294) |
| `bun run modules:cells` | The legs of CI's `module-suites`, a `MODULES` value and the part of its cell (`chat 1/2`), as JSON, made from the modules the build carries, so the workflow lists no module |
| `bun run modules:smoke` | A module's removal on a real process, for each cell of the module matrix (D-250): a database of its own migrated with `db:migrate` under the cell's `MODULES`, the API started with it, and every path every manifest claims asked for with every method, signed out. A module left out answers as an unknown path does, byte for byte; one that runs answers something else; the core is up. Needs `DATABASE_URL` (it makes and drops databases beside it). Runs in CI's `modules` job, beside the database job |
| `bun run modules:suites` | The integration suites that need no module, once per cell of the module matrix but the one with every module (D-250, `docs/MODULES.md` §8): a database of its own migrated with only the sets the cell's `MODULES` names, `MODULES` set for the run, and the suites that need a module the cell lacks left out, each kind counted (`@needs-modules chat` in a suite or helper, `testNeeding('chat')(…)` for one test, or an import of the module's files). `-- none` (or `chat`, `chat,issues`) runs one cell, `-- chat 1/2` the first of two parts of it. Needs `DATABASE_URL`, and `REDIS_URL` for the shared adapters' suites. About ten minutes for every cell. Runs in CI's `module-suites` job, a leg for the core alone and two for each cell with a module |
| `bun run modules:upgrade` | Every cell of the module matrix migrated from the database the last release left (D-250): `packages/db` of the latest `vX.Y.Z` tag is extracted with `git archive`, its own migrator makes a database under each `MODULES` an operator could have kept, and a copy of each is migrated to head under every cell; each must exit `0` and record the core's and the cell's files. Needs `DATABASE_URL` and the tags (`git fetch --tags`). Runs in CI's `modules` job after the smoke |
| `bun run budget:latency` | The lowest of three independent API processes' ACK and fan-out p95 measurements, sixty messages each on two real sockets (`PRD.md` §5, D-49); all three trials reported with how far apart they ran. A stall only adds to a trial, so the lowest is the run's own floor: it fails when that is past 1.5 times the recorded one, more than 10 ms above it and past 20 ms, the 10 ms being how far one runner's floor lies from another's on identical code (D-267). `-- --record <file>` keeps the summary and raw trials even on regression; `-- --baseline <file>` compares; `-- --keep <file>` compares and replaces the baseline only on success. The modules whose numbers regressed are measured again, three more trials, once, and only a number over on both looks fails; `--record` keeps each number as judged last (D-227, D-477). CI judges such a number once more, main and the change measured afresh and in turn on the same runner: `-- --needs-main` asks for it (`main=true` in `GITHUB_OUTPUT`) and passes, and `-- --main-source <checkout> --record <file>`, with `MAIN_DATABASE_URL`, takes six rounds of one trial a side (`-- --trial <modules>`), or four at the least where six would not end inside six minutes, and fails if the middle of the change's is past the limit of the middle of main's, or was not measured on both sides (D-491, D-552). Every bundled module's hot path is also timed while the others are busy (`HOT_PATHS`, D-250 rule 6): issues' list through its route while chat's senders hold chat's share, three trials, judged by the same rule against its own number in the baseline file, with 20 ms as the floor's spread instead of 10 (D-333); chat's sends with issues busy are judged against the quiet trials of the run (`MODULES.md` §7). CI retains the current trials as a seven-day artifact. Legacy single-run baselines remain comparable. Runs in `verify` and in CI's database job |
| `bun run budget:workspace-cohort` | The exact 12/120 native workspace delivery fixture for each independent/company case in every eligible module cell, in fresh sequential processes without coverage or SQL timing traces. `-- --main-source <checkout>` measures that checkout of main and this one in turn, case by case, up to four times each, and refuses a case when the middle of its trials is more than 1.25 times the middle of main's and its quickest more than 1.15 times main's quickest, or when all four are at or above the unchanged 200 ms and all of main's under it (D-505). Without it, as in `verify`, and where main has another fixture or lacks a module of the cell, a case at or above 200 ms is measured once more and must pass (D-227). Process errors and missing, stale, incomplete or invalid receipts, main's too, fail immediately. Every receipt and judgment is retained for seven days, and the job's summary gives each case beside main's and as a multiple of its level on 2026-12-24, which refuses nothing. CI measures nothing when main has exactly the inputs of this measurement. The general suites retain all functional and query-bound assertions; this required job owns their clock. Without a database it says it measured nothing locally and refuses in CI. Runs in `verify` and CI's dedicated `cohort-measurements` job |
| `bun run measure:frames` | The synthetic measurement that closed O-4 (D-198): what a page sends — typing, sending, a paste, switching channels, a resubscription, a full outbox — through the limiter the server runs, as the peak frames a second, the burst, and what was refused |
| `bun run report:frames <log>…` | The check on that decision in use: over a stretch of the API's log (files, or standard input), each socket's peak frames in a second as the p99 and the maximum, beside the budget, and every refusal — frames, sends, HTTP `429` — which for legitimate use must be none (#61) |
| `bun run push:keys` | A Web Push key pair for `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (`docs/CONFIG.md`, D-126) |
| `bun run audit:gate` | The dependency audit, blocking at high severity; a finding with no fix is allowed only by an expiring entry in `scripts/audit-allowlist.json` (#247) |
| `bun run db:migrate` | Apply pending migrations. Idempotent |
| `bun run erase:content <who> --workspace <slug>` | An operator empties every message a person wrote in one workspace, and removes their files, on a request the controller has accepted (D-139 §7); `--all` instead of `--workspace` for a self-hoster who controls every workspace. Prints counts per workspace, never words; exits 2 on a person or workspace it cannot find, and 1 when words or files remain — a message another transaction held, or a file storage refused — so the run is repeated |
| `bun run export:workspace <slug> <directory>` | An operator exports a workspace: every channel, one NDJSON file per table and a manifest, into a new owner-only directory it will not write over (D-140). Mount a volume for it in a container |
| `bun run entitlements:apply --file <editions.json> [--dry-run] [--cluster-ready]` | An operator applies an edition file (D-292): each workspace it lists is given the modules of its edition and none of the others, in one transaction, through the writer the console uses, labelled `file:<name>`. `--dry-run` says what would change and changes nothing; run again it changes nothing. Exits 2 on a file (an address written twice included), an edition, a module or a workspace it cannot use (none of it applied); a dry run also says which workspace each address resolved to, and `--cluster-ready` is warned of and recorded on the trail, 1 when the file takes grants away on a clustered server (`REDIS_URL`) and `--cluster-ready` does not say that every node reads them: the command cannot see the cluster |
| `bun run module:suspend <id> --reason "<why>" [--force] [--cluster-ready]` · `bun run module:resume <id>` | An operator stops a module for every workspace and every node, and lets it run again (D-296): the twin of the console's route, through the same writer, with the reason on the server's trail. Nodes believe it within two seconds; nothing is restarted and nothing is deleted. Chat, or a stop that takes it down, needs `--force`; on a clustered server (`REDIS_URL`) a stop needs `--cluster-ready`, said once every node reads the stops (exit `1` otherwise). Exits `2` on a module, a reason or a confirmation it cannot use, and writes nothing. A second run changes nothing |
| `bun run outbox:requeue <id>… --reason "<why>"` · `bun run outbox:discard <id>… --reason "<why>"` | An operator sends dead deliveries of the outbox back, or gives up on them, without signing in (D-288 §12): the twin of the console's `POST /api/server/outbox/requeue` and `/discard`, through the same writer, with the same limits (up to fifty ids, a reason of 1 to 200 characters) and each change on the server's trail with the reason. Prints what became of each id, never a payload. Exits `2` on arguments it cannot use and writes nothing, `1` when an id was not found or its delivery is over (the rest are changed), and a second run changes nothing |
| `bun run job <name>` | A scheduled job (D-30), which owns the list; an unknown name prints every job. `jobs:status` says what each last did and exits non-zero when one is overdue or never ran; `jobs:first` runs, once, each that never succeeded (what the scheduler does as it starts). Reads the same configuration as the API |
| `bun run db:generate` | Regenerate the database types from the applied migrations |
| `bun run config:example` | Regenerate `.env.example` from the configuration loader |
| `bun run lint` · `bun run lint:fix` | The same whole-repository ESLint rules, in parts, each in a process of its own so its TypeScript heap is released with it, as many at once as the cores and the memory allow (D-332); every part runs to its end, and any that fails or is killed fails the command; `lint:fix` fixes what the linter can fix on its own. The wrapper accepts only `--fix`; custom report options use ESLint directly |
| `bun run size:lower` · `bun run size:ratchet [<branch>]` | The size ceilings (§1.14, D-475) and the counts of what waits on the clock (§1.15, D-498) and of what the API does out of its place (§1.16, D-538). `size:lower` writes into `scripts/size-ceilings.json` the ceilings of the files that shrank past a step or wait less often; it never raises a ceiling or adds a file. `size:ratchet` refuses a list that grew, but for a plain revert, and a file this change touched and left a step or more under its ceiling (in the merge queue that is a warning), against its base: the commit HEAD was built on, as CI reads it, or where this branch left the one named (`verify` names `origin/main`) |
| `python3 scripts/check-docs.py -v` | Every cross-document reference, with the title of the section it lands on |
| `python3 scripts/check-docs.py --write-sections` | Re-lock the section numbering after deliberately renumbering a document |

`verify` runs what CI runs. With a database it is the whole gate; without one it still runs and
says plainly what it skipped, because the fast loop must not depend on Docker — and a banner
reading *integration tests not run* is the opposite of a quiet skip. `db:check` needs a database
and is a CI job of its own.

`bun` for everything (`bun add`, `bun run`, `bun test`) · Bun + ElysiaJS · Kysely +
PostgreSQL · TypeBox validation · React + Vite + Tailwind · TanStack Query + Zustand ·
S3-compatible storage.

Trade-offs we knowingly accepted: `ARCHITECTURE.md` §2.

---

## 3. Backend (`apps/api`)

- **Layering** is `ARCHITECTURE.md` §4's dependency rule, enforced by lint; HTTP and WebSocket types never cross
  into a module.
- **Thin ingress:** validate → call one service → serialize. No business logic in a route
  handler or a frame handler.
- **No N+1.** List endpoints join or batch. Counters that appear in list views are denormalized
  columns (`unread_count`, `thread_reply_count`) — never a `COUNT(*)` per row. (D-13)
- **Pagination is mandatory** on every list endpoint, and keyset on `messages`.
- **Errors:** one `AppError` with a stable machine-readable `code`. A caught error is handled
  or re-thrown. Logging it and continuing is prohibited — that is how silent failures are born.
- **Never logged:** the list is `ARCHITECTURE.md` §10's, and lives there. Repeating it here is how one copy loses an entry.
- **A new feature that is a product unit is a module, not a folder.** A module has a manifest, a migration set of its own,
  data hooks, a lazy web chunk and cells in the module tests. Run `bun run module:new <id>` and follow `docs/MODULE-GUIDE.md`;
  a reviewer holds the result to the checklist in `docs/MODULES.md` §9
  (the next D-number; the manifest; the set, its owner and its hooks; the routes and their cross-tenant
  classification; `bundledModules` and the §11 row; the web gating; the cells and mutations; the release).
- **Services publish to the `EventBus`; they never touch a socket.** The socket hub subscribes;
  it never touches the database.

## 4. Frontend (`apps/web`)

- **TanStack Query owns server state** (hydration, history, search). `fetch` inside `useEffect`
  is prohibited. **Zustand owns realtime and optimistic state** (socket, pending sends,
  presence). The boundary is in D-18 — if it arrived over HTTP it is Query's; if it arrived
  over the socket or has not been sent yet it is Zustand's.
- Every screen handles **loading, error and empty** states, and a test asserts all three render.
  An empty channel is a designed state, not a blank div. **No screen merges with a state
  unhandled** — that is missing specified behaviour, not missing polish. (D-53)
- **No raw visual values anywhere** — colour, spacing, type size, radius, shadow, motion duration
  and easing come from the tokens, and a literal is a lint error. `mt-[13px]` is the obvious case;
  the rule covers the whole vocabulary. Consistency comes from having no way to be inconsistent,
  not from remembering. (D-52, D-97)
  - **The vocabulary is `packages/tokens/tokens.json`.** To add or change a value, edit that file
    and run `bun run tokens:generate`; never edit `src/generated/`. The generator refuses an
    unsound file, and refuses a colour pair that is not readable in both themes, so a change that
    would ship an illegible interface fails before it is committed.
  - **A class that is not a token does not exist.** Tailwind's default theme is not imported, so
    `bg-red-500` and `p-7` build to nothing; the design gate (`bun run design:check`,
    `packages/tokens/src/application.test.ts`) fails on them, on a typo, on the classes Tailwind builds from
    a bare number (`z-50`, `duration-300`), and on a place it cannot read, unless a named exception
    in `packages/tokens/exceptions.json` covers the site (D-401). Taste is measured, not refused:
    `bun run design:report` prints it per screen before a release.
  - **Icons through `Icon`.** `<Icon name="channel" />`; never `lucide-react` directly, never a
    pixel size or a stroke width. A missing glyph is a line in `glyphs` in `components/icon.tsx`.
- **Headless primitives for dialog, menu, tooltip and popover** (Radix). Focus management and
  ARIA are where hand-written components fail silently. Everything else is written here, the
  combobox too, which Radix does not publish. (D-52, D-98)
- Forms are plain controlled fields. What a field may hold is the contract's TypeBox schema, checked
  by the server, and a refusal is said on the field it names (`VALIDATION_FAILED`'s `fields`). There
  is no client-side copy of a schema: it would be a second copy of each shape (§1.4). (D-142)
- **Accessibility is not optional:** keyboard navigation, visible focus, WCAG AA contrast,
  labels on interactive controls. This product is keyboard-driven; there is no excuse.
- **The supported browsers are named once**, as `browserslist` in `apps/web/package.json`. A web
  API one of them lacks fails lint, an ES2024 built-in fails to compile, and the build targets the
  same list — with what none of these sees written down in D-113.
- **Do not move work to a Web Worker by default.** Move it only when a measurement shows a
  dropped frame. For a clamped 12-line code block, the `postMessage` round-trip costs more than
  the highlight.
- Components stay focused and composable. How large a file or a function may be is §1.14's.

---

## 5. Testing

Mandatory. `typecheck` + `lint` + `test` gate every merge, and **CI is the only authority on
whether they pass** — a claim in a pull request description is not evidence (D-47).

`main` is protected: no direct pushes, required status checks, linear history.

**Which tests must exist is owned by `ARCHITECTURE.md` §10**, and is not repeated here. It was
repeated here until a sweep found the two copies had already drifted by six rows — which is the
whole argument against a copy, made by the copy itself.

What belongs here is the discipline around them:

- **Write the test first.** For a bug, the regression test is written before the fix and fails
  first.
- **Verify by running it.** Never claim something passes without the output in front of you, and
  CI is the only authority on whether it does.
- **A test that fails once is a defect, not weather.** Nothing is retried, in CI or on a machine:
  Playwright's `retries` is 0, and a run that passes the second time is not a pass that was earned.
  When a test fails and nothing changed that explains it, the work stops until the cause is known. The
  cause is reproduced on purpose (a route that slows an answer, a transaction held open, a fake clock for
  the time the page waits on) and the fix is shown to fix that reproduction. A longer timeout, a second
  run and a sleep are not fixes. The first failure keeps its trace (`retain-on-failure`), so the
  evidence is in the report.
- **Time is an argument, and a test costs the same every run.** A test that needs time to pass moves a
  fake clock (`fixedClock`, `aMovableClock`, Playwright's `page.clock`) and does not wait for it; a
  real wait remains only where the thing under test is real time. A test that needs seconds alone is a
  test of too much, and it is the first to time out when the machine is busy: the bound it exercises is
  taken as a dependency (`queueMax` of the push sender), so three devices prove what a thousand
  encryptions would. So is a process: a rule is asked in the test's own, over the smallest tree that
  shows it (`scripts/testing/docs-tree.ts`), and one case starts the real command (#2119).
- **Coverage says a line ran, not that a test would notice if it were wrong.** `bun run mutate`
  applies the hand-written mutations in `scripts/mutations/` (a guard removed, a limit raised, a
  call moved) to a copy of the repository and reports which the named tests catch; it exits
  non-zero on a survivor, on an entry that no longer applies, or on one whose run was stopped at its time limit
  (180 s): that is `timed-out`, not caught, since no test was seen failing. An entry's run stops at its first failed test,
  unless it names an integration test, whose database only its `afterAll` drops. The fix is a faster, focused test file
  for the entry, or, when the mutation hangs its tests, a test that bounds its own wait (D-428). One stopped for its memory
  (8 GB) is `out-of-memory`, and one whose test file falls without the mutation is `untried`; both fail the run, and the
  other entries go on. An assertion that prints an element by value is what fills the memory: lint refuses it
  (`purlay/element-by-value`), and `expectElements` compares elements. Add an entry for a guard whose
  removal no existing test would fail on, and run it before touching the code it names. It needs
  `DATABASE_URL` for the integration tests (D-47, amended). A new entry goes in the area file
  `areaOf` names for the file it mutates (`scripts/mutations/areas.ts`), at the place its id sorts,
  never at the end of a file: that is what keeps two pull requests from editing the same lines, and
  `scripts/mutations.test.ts` refuses an entry in the wrong file, out of order, or in a file
  `scripts/mutations/index.ts` does not import.
  **What runs when.** Every pull request that adds or changes an entry runs exactly those entries, in CI's
  `mutations-changed` job (part of `verify`: the ids are what differs in `scripts/mutations/` from the merge-base,
  divided over four isolated shards, with every changed entry run exactly once and every shard required),
  and each must be caught, so an equivalent or broken mutant fails the change that adds it; a pull request that
  touches no mutation file skips the job, and the gate accepts only that skip. The whole list is applied weekly by
  `mutations.yml`, sharded by area file (`bun run mutate --shard=2/12`), which is not a required check: a survivor, a
  timed-out, a stale or an untried entry turns the run red and opens one tracking issue, which says how many entries of how
  many were tried, which parts broke off and what was not tried.
  `gh workflow run mutations.yml -f areas=repo,web-core` tries those area files alone, and leaves the issue as it is.
  In between, a test weakened by a change that touches no entry is seen at the next weekly run. `bun run mutate --changed=origin/main` runs the pull request's job
  locally. Declared equivalents already in the list remain accepted by a full or weekly run, with their recorded
  reason; a new or edited equivalent cannot satisfy the changed-entry job.
- **A violation is fixed, never waived.** An accessibility failure, an isolation failure or a
  budget regression is a defect, not a threshold to adjust.
- **See it, and test it, the way it is deployed.** `bun run demo` builds the client, recreates a
  scratch database named `purlay_demo`, seeds a believable workspace *through the real API*
  (`apps/api/src/cli/demo-seed.ts`: four people, six channels, two days of conversation, threads,
  reactions, a read position) and serves it all on one origin at `http://localhost:4173`, keeping
  attachments in a directory of the run's own when no bucket is configured (D-117); the
  startup banner prints `/__demo/login?as=dogancan`, which hands the browser the genuine session
  cookie GitHub would have (use Chromium or Firefox: the cookie is `Secure`, which they accept on
  `localhost`). That login is a route of the demo's front server only — the API has none and never
  will. `bun run preview` is the same harness with a richer world in a scratch database of its own (port 4300,
  `apps/api/src/testing/preview/`): every role, a member who left, an erased account, ~300 work items of every shape, a
  workspace at its limit, one without projects; it prints where to sign in and what each workspace shows.
  `bun run test:e2e:install` fetches Chromium once (CI runs it too); `bun run test:e2e` runs Playwright against the same harness in a database named
  `purlay_e2e`, in both themes and at two widths. A test that looks at the screen (a screenshot, axe, a computed style, a
  colour scheme) ends its title with `@look` and runs in all four projects; any other runs in two, which hold both themes and
  both widths (`apps/web/browser-projects.ts`, D-495), and `scripts/browser-look.test.ts` refuses a wrong tag. A run that has its result and does not exit is ended, says what
  held it, and keeps that result (`apps/web/scripts/e2e-run.ts`, D-499). `bun run test:e2e:update` rewrites the
  screenshots, which you then look at before committing (they depend on the machine's fonts).
  CI's Linux baselines come from a failed run's `playwright-report-*` artifact: each `*-actual.png` over its baseline.
  Every picture is compared at a colour distance that sees a token step, and one in which nothing moves with the day to
  the pixel (`apps/web/screenshot-tolerance.ts`, D-425, D-426).
  `bun run test:modules-none` serves the same seeded world with `MODULES=none` and drives one spec in a real browser (no chat
  route asked for, no chat screen drawn, no console error); CI runs it beside the suite in each project (D-250).
  `bun run test:modules-projects` does the same with `MODULES=projects`: one product door, the Overview as the front door,
  Updates and the find from the core, and no route of chat asked for; CI runs it beside the other.
  `PURLAY_E2E_ENGINES=webkit` (or `firefox`, or both) adds Safari's or Firefox's engine to a run, and
  `PURLAY_E2E_PROJECT=webkit` runs WebKit alone, as CI's `webkit` job does after `bun run test:e2e:install:webkit`
  (Firefox is opt in only); screenshots are ignored and each engine's known limits are skipped in the test,
  by engine, with why (`docs/spikes/cross-browser.md`). On a Mac a run with WebKit keeps the display awake, and is refused
  or ended where it sleeps: WindowServer has crashed under one (`apps/web/scripts/webkit-display.ts`, #2585). `PURLAY_E2E_PERFORMANCE=skip` runs every file but the two that write
  a measurement (`performance.e2e.ts`, `feed-scale.e2e.ts`), and `only` runs those alone, as CI does (D-227); with `PURLAY_E2E_MEASURING_SHARD=1`, `2` or `3` it runs one of the three sets CI measures on runners of their own: the projects' 5 000-item world is the second (`projects-performance.e2e.ts`) and the third (`projects-performance-plan.e2e.ts`, `projects-performance-groups.e2e.ts`), the rest the first (#1713).
  `bun run budget:web` reports the build's sizes — the first page's JavaScript chunk by chunk, and every module's chunks — and never fails on a size (D-370): what is held is speed, by the runtime budgets. It fails when the first page's shape breaks: a module's code in the shell's chunk, a grammar or a second locale catalogue in it; it needs the build's source map to say so: `bun run build:web:mapped` first (D-250).

---

## 6. How to work

These are not style preferences. Each one closes a way that a repository with good documents
becomes a repository whose documents are fiction.

### 6.1. One fact, one home

**Before writing a fact down, find where it already lives.** `docs/OVERVIEW.md` carries the
ownership map for both the documents and the code. A version, a credential, a limit, a list of
rules — if it exists somewhere, point at it instead of repeating it.

**Prefer deriving to maintaining.** A value that can be generated from its source is never wrong;
a value transcribed from its source is wrong the first time somebody edits one of them. Generate
the types, generate the example file, compute the queue.

**Where a second copy genuinely earns its place, bind the two with a test.** Some duplication is
useful — one place *does* the thing and another *explains* it. That is fine when a check fails if
they disagree. A comment asking the reader to keep them in sync is not a mechanism.

**How to add a number to a document.** The code owns it; the document shows it. In this order:

1. **A table of values the code holds** (a module's deadlines, the outbox's limits, the metrics, the defaults): write it
   between `<!-- generated:name -->` markers with `bun run docs:sync` (`apps/api/src/testing/docs-sync.ts`, a new block is a
   function that reads the constant); `docs-sync.test.ts` fails the document that is not what the code makes of it.
2. **A sentence that states a number**: add a claim to `apps/api/src/stated-numbers.test.ts` (the sentence as a pattern, the
   constant as the expected value). The test fails when the sentence says another number and when it no longer matches,
   so a reworded sentence takes its claim along. Export the constant rather than copying it into the test.
3. **A figure of seven digits or more** (bytes, milliseconds) lives in one document; `check-docs.py` fails a second.
4. **A name or a path in prose** is checked as it is written: a path in backticks must exist, a `purlay_…` metric must be
   in the catalogue, a variable in `CONFIG.md` must have its row and say what the loader says.

Do not write a number whose home is none of these; make it one of these first.

**A conflict rule is not single ownership.** "If these two disagree, that one wins" is an
admission that drift is expected. Remove the copy or bind it.

### 6.2. A rule without a mechanism is a wish

**If a rule matters, make the build refuse to break it.** Prose is advisory. A rule nobody can
violate accidentally is worth more than three rules everybody agrees with.

**After writing a check, make it fail on purpose.** A check that has never failed is a check you
have not tested — and the most expensive kind is one that passes for the wrong reason.

**Never put a machine-checked thing on a human checklist.** The pipeline already blocks the merge;
a box to tick beside it teaches people to tick boxes without reading. A checklist earns attention
only if every item on it needs a person.

**Name what watches a trigger.** A written condition — *revisit when X* — with nothing watching for
X is a sentence, not a plan.

### 6.3. Verify behaviour, not descriptions

**A declared constraint is not an observed one.** Version ranges, capability matrices, tool
documentation and metadata describe what something claims. Run it.

**A mechanical edit asserts that it matched.** An automated change that silently does nothing is
worse than one that fails: the failure is loud, the no-op is discovered later by somebody else.

**When waiting for something, assert the positive condition.** *Nothing is pending* is trivially
true before anything starts. Wait for *the thing I expect exists, and it has finished.*

**A browser test does not choose a path by asking the page a question about this instant.** `isVisible()` and
`isHidden()` answer for the moment they are asked, so a page that is merely not done yet takes the other branch.
Choose by what is known without looking (the window's width: `openNavigation`), and wait for a state with
`expect(…).toBeVisible()`. `scripts/e2e-probes.test.ts` refuses the call in any spec or helper.

**Test files are isolated (D-220).** The standard suite and mutation commands use Bun's native
`--isolate`, keeping browser globals and leftover timers from affecting another file. Keep the
flag when running a multi-file diagnostic. The whole suite also runs two files at a time,
`--parallel=2` (D-228): a test that waits on time must wait for what it needs, not for a turn that
happens to be enough on an idle machine.

**Green in one state is not green.** A pass from another working state than the one committed is an opinion.

### 6.4. Suspect silence, and suspect success

The expensive failures are the quiet ones. A thing that breaks loudly costs an hour; a thing that
stops working without saying so costs whatever was built on top of it in the meantime.

**Prefer loud failure to a quiet one.** An error over a no-op, a refusal over a silent default, a
crash over a fallback that hides the cause. Anything that can fail without saying so eventually
will, at the worst time.

**Interrogate a pass.** *Could this have passed for a reason other than the one intended?* A check
that matched a comment instead of code, a filter that matched nothing, a validator that accepted
everything, a wait that returned before there was anything to wait for — each reports success and
means nothing.

**Absence is not evidence.** An empty result, a zero count, a clean search: equally consistent with
*nothing is wrong* and *nothing was measured*. Before believing one, establish that the measurement
could have produced the other answer.

**A green check is a claim, not a proof, until you have seen it go red.** This applies hardest to
checks you wrote yourself and to the ones that guard the most.

**When something works first time, be more careful rather than less.** It usually means you have
not yet run the case that fails.

### 6.5. Make a place, not an exception

When a rule does not fit a legitimate case, the fix is a **location** where that case belongs —
not a waiver for one file. A per-file exception is invisible and multiplies; a named place is
discoverable and stays small.

The same applies to an exception that is genuinely unavoidable: it carries its reason and a linked
issue, so it can be counted and eventually removed. **The target is not zero exceptions — it is
zero exceptions nobody can find.**

### 6.6. Finish the whole thing

**A task is done when the code, its tests, the documents and the board have all moved.** Not when
it runs. Anything less leaves work that looks finished, which is more expensive than work that
looks unfinished.

**Prove it, then say it.** Run the thing and paste the output. Evidence, then assertion — never the
other way round, and never assertion alone.

**Leaving part of the scope is a decision to state, not to make quietly.** Say what is left and
why, in the pull request, so somebody can disagree.

**Never destroy uncommitted work to get out of a mess.** Look at what is there first. A minute of
reading beats an hour of reconstruction.

### 6.7. A choice that has not been run is not a choice

**Reasoning about a tool is not evidence about a tool.** A version range, a compatibility matrix, a
changelog, an answer you are confident about — these describe what something claims. §6.3 says run
it; this says *when*, and the answer is **before it is written down as decided**.

**A tool enters `ARCHITECTURE.md` §2 on a spike record, not on an argument.** `docs/spikes/` holds
one file per tool: the date, the versions actually resolved, the commands and their real output,
and — the part that matters — **what had to be loosened to make it work**. A spike that reports
only "it works" has not been written down.

**"Nothing was loosened" has to be said out loud.** Silence there is indistinguishable from not
having looked, which is exactly the reading §6.4 forbids.

**Rejecting an alternative is also a claim.** "We rejected X because Y" is a guess unless Y was
observed. If the rejection is load-bearing — a fallback the project would actually reach for — it
is worth the same spike as the thing chosen.

**A compatibility answer expires.** It is true of the versions that were resolved on the day it was
run, which is why the record carries both.

### 6.8. Plan before you build

**Anything larger than a one-file change starts as a written plan**, in the issue or the pull
request — not in a new file. It names the contract (`@purlay/types`), the data (migration and the
rows already there), the failure modes (§6.9), the tests that will prove it, how it is rolled back,
and what is deliberately left out. A plan you cannot write down is a plan you do not have yet.

**Run a pre-mortem.** *It is three months from now and this broke in production — why?* Every
answer becomes a test, a guard, or an accepted risk written in the plan. An answer that becomes
none of the three has been forgotten, not accepted.

**Name the dimension that grows.** Rows, members, sockets, message size, files, jobs — say which
one this work depends on and where it breaks at ten times today's figure. That is a question for a
measurement, not for a new layer: §1.11 still holds.

**Reversibility sets the pace.** A change behind a seam can be undone by the next pull request and
may move fast. A one-way door — a migration that discards data, a public contract, a wire frame, a
stored format — gets a decision in `docs/decisions/` before it gets code. A schema or contract change
an old row, an old client or yesterday's bundle in an open tab cannot survive is split: expand,
migrate, contract — never all three in one deploy.

**The hard way is the whole way, not the clever way.** The easy way handles the path the demo
walks. The right way handles the path the demo walks and every one in §6.9 — with the fewest
moving parts that do it. An abstraction with one implementation and no test seam is a cost, not
a standard; speculative generality is scope from a later phase (§1.1) wearing a disguise.

### 6.9. Build for the bad day

A test of the happy path proves the demo. **A feature is not done until each category below has a
test, or a sentence in the pull request saying why it cannot apply** — silence about one is the
absence §6.4 warns about. The template's *Failure modes* section asks for one line per row, and
`check:pr` refuses a change to `apps/` or `packages/` that leaves one empty (D-178). Which tests the project *requires* is `ARCHITECTURE.md` §10's; this is how
to find the ones a feature needs.

| Category | Ask |
|---|---|
| Refused input | Missing, malformed, wrong type, empty, oversized; the boundaries 0, 1, the limit and one past it; Unicode, right-to-left and emoji; text shaped like markup or SQL |
| Authority | Signed out; the wrong role; another workspace or a channel they are not in (`404`, §1.2); a session revoked or a member removed while the action is in flight; a target already soft-deleted |
| Concurrency | Two people, two tabs or a double click on the same row; a write racing a delete; a retry of something that already succeeded (idempotent, D-33); events arriving in another order |
| Partial failure | The database failing mid-transaction leaves nothing half-written; storage, GitHub, the mail relay or push timing out or answering `5xx` ends in a bounded wait and a stable error `code`, never a hang; the process restarting mid-job resumes or reruns safely |
| Network and time | Offline and back (replay); a slow or dropped socket mid-send ends as `failed` with a retry (§1.9); a duplicated frame; a skewed clock; a server restart under open tabs; yesterday's client against today's server |
| Volume | Zero, one, exactly a page, a page and one, and enough to reach the budgets (`PRD.md` §5) |

**Inject the fault at a seam, not by mocking the thing under test.** Executors are arguments, the
`EventBus` is an interface and each external service sits behind an adapter: make the real one
fail there. A mock of the code being tested proves only the mock.

**Prove it from two sides.** An endpoint is proved by its integration test *and* by the screen that
uses it, end to end (§5). When two layers disagree, one of them is lying — find which before
choosing.

**Test against the specification, not the implementation.** Write the cases from `UX.md`,
`API.md` and the plan, before reading the code you just wrote. A test derived from the
implementation re-asserts its bugs.

**Every new guard gets a mutation** (§5). If deleting the guard leaves the suite green, the guard is
not tested, whatever the coverage says.

**Someone who did not write it tries to break it.** Hand a reviewer — a person, or a separate agent
— the specification and the diff, not the author's account of it, and ask for the failing case.
Review that only confirms is not review.

### 6.10. Keep the project worth working in

**Ship vertical slices.** Each pull request is one thin path from contract to database to service to
ingress to screen to test, working on its own — not a layer that works only once three more land.
Small enough to review is the line budget's job (D-74); this is about shape.

**Stop the line.** A red `main`, a flaky test (§5) or a broken gate is the first task for whoever sees
it. Report a flaky test as a Bug under #2313: it has one working day to find an owner, and seven days to be fixed or deleted
before it stops the next release (D-46). Of an integration test that ended at its five seconds, read the
`stall-watch:` lines above it in the log first: they say, a second before the limit, what the process and the database waited for.
A connection that is `starting`, `not waiting`, there again half a second later, waits for no lock: the first one to a fresh clone
makes a file, and stands with the server's disk. The `disk:` line says whether the runner's own took a new entry then (#2937).

**Out of scope is not out of mind.** A defect found outside the task is an issue with a
reproduction, opened now. Fixing it inside the task breaks §7.3; ignoring it breaks §6.4.

**Operable is part of done.** If a feature fails in production, its log line (`ARCHITECTURE.md`
§10) must say what failed and where, by `code` and request id, without a debugger. A failure an
operator cannot see is one they cannot fix.

**Threat-model new surface.** A new endpoint, frame, permission, external call or stored secret
answers, in the plan: who can reach it, what it can reach in turn, what it costs at a thousand
times the expected rate, and what must never be logged (`ARCHITECTURE.md` §10).

**An escaped bug owes two fixes.** The regression test (§5), and the answer to *why did the gate
not catch it?* — a mechanism that now catches the whole class (§6.2). Blameless: the question is
what let it through, not who.

## 7. Working on a task

1. **Read the contract first.** Check `@purlay/types`. If the shape does not exist, define it
   there before writing any implementation.
2. **Check the phase.** Is this issue on the current milestone? If not, stop. A milestone is a
   version: `v0.1.0` is the walking skeleton, `v1.0.0` is the product finished as specified.

   **What to pick is a command, not a conversation:**

   ```
   bun run queue            # what is startable now, and what each blocked issue waits on
   bun run queue --apply    # also writes Status back to the board
   ```

   `Ready` means startable *now*: nobody holds it, no open pull request closes it, and every issue it is
   "blocked by" is closed. `queue` lists the current milestone's, the most urgent first and of those the smallest, then those nobody
   planned yet. The [board](https://github.com/orgs/purlay/projects/1)'s Status is
   **derived** rather than maintained by hand — the same argument D-45 makes about the
   database types, one layer up. Setting it by hand meant it was wrong the moment something merged.

   **Each fact about an issue has one place, a field of GitHub's and never its text** (D-474, whose table names each place).
   Every issue has a type, a Priority, an Effort, a milestone that is a version (`v0.20.0`: there is no "later") and one to
   three labels. `scripts/board-rules.ts` holds the values and the rules, `scripts/issue-labels.ts` the labels, and every
   command reads them there. An open issue that lacks one gets one comment that says so to a maintainer;
   `bun run issues:check` lists them all.

   **Effort is how long the work takes:** Low is under a day, Medium one to three days, High longer, and an epic is always
   High. Priority and Effort are fields only: never make a label for how urgent or how big an issue is.

   **Take the issue before you start it:** `bun run claim <number>` assigns it to you, and refuses when
   somebody holds it, it is blocked, it has no priority or no effort, or it is a second `database` issue, saying what is in the way.
   `bun run claim <number> --release` gives it back. The board then shows five stages, all derived: **Ready**, **Backlog** (blocked),
   **In progress** (it has an assignee), **In review** (an open pull request closes it, so write
   `Closes #N` in the pull request body) and **Done** (D-313).

   A decision is a file of its own (`docs/decisions/<category>/D-<n>-….md`, D-345), and the committed index names
   only the categories, so two pull requests that each add a decision merge in either order without a rebase for
   the record (D-423); `bun run decisions:list` prints every decision from the files. Two that amend the same
   decision still both edit its `*Amended by*` lines, and the second rebases. They can still take one number:
   `decision:new` goes past what your branch, `main` and every open pull request hold, but sees no branch without a pull
   request, and only warns when GitHub cannot be read. `check:pr` refuses the later of two open pull requests with one
   number and names a free one: rename your file, its heading and what cites it. A gap that leaves is
   not an error: the number is the other pull request's, or one that never landed. Two files of one number are, and
   the merge queue refuses whichever lands second. A migration number is still taken in order, which is why only one
   `database` issue is under way at a time.
3. **Minimal delta.** Only the code the task requires. Do not refactor unrelated files.
4. **Update the documents in the same change.** Schema change → `SCHEMA.md`. Protocol change →
   `ARCHITECTURE.md`. Scope change → `PRD.md`. A non-obvious choice → a new decision,
   `bun run decision:new <category> <title>` (`docs/decisions/README.md`), with what you rejected and why.
5. **Verify.** Run what your change touches: format, lint, type-check, the tests beside it, `bun run check:docs`
   and `bun run coverage:changed`. CI runs the whole and is the authority (§5); `bun run verify` runs it at home (§2).
   Say in the pull request what you ran and what it answered.
6. **Log it.** A notable change adds its entry as a file of its own, `docs/changelog/unreleased/<branch>.md` (the
   branch's name with `/` written as `-`), in the shape `docs/changelog/changes.md` describes: one category, one
   bullet, ending with the decision that explains it; a fix with no decision of its own names the one that governs
   its area, or takes one with `bun run decision:new`. Two pull requests add two files, so their entries merge in
   either order (D-424). `bun run check:docs` says what is wrong with an entry before you push. A change nobody
   would notice adds none.

**Running it.** `bun run dev` starts both processes; `bun run dev:api` and `bun run dev:web` start
one. They read the root `.env` (each passes it with `--env-file`, since each runs from its own
directory), which `bun run config:example` generates the template for, and the API **refuses to
start** if a variable is missing rather than failing later on the request that needed it. Without
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` nobody could sign in, so `bun run dev` says so and
starts the demo on the same port instead (`scripts/dev.ts`): the real API and database, seeded, with
people to sign in as. Set both and the same command signs in through GitHub.

**When is it done?** A task is done when it is typed, tested, and its documentation is accurate
— not when it runs. A milestone is done when its exit criterion is *demonstrated*, not when the
issue list is empty. (Inherited from the retired `ROADMAP.md`, which GitHub Issues replaced.)
7. **When the spec is silent, stop and ask.** Do not invent behaviour and do not guess at an
   undefined edge case. The open questions are listed in `docs/decisions/open-questions.md` — if your task
   hits one, that is a decision to be made, not a gap to be filled quietly.

---

## 8. Git

- **Outside contributions are under the contributor licence agreement** ([`CLA.md`](CLA.md),
  D-24, D-145): sign it by adding yourself to `.github/cla-signatures.json` in your first pull
  request, under your own account. `bun run check:cla <number>` runs in the pipeline, and a pull
  request whose author has not signed, or that signs for somebody else, cannot be merged.

- **Branches:** `feat/`, `fix/`, `chore/`, `refactor/`, `docs/` — the same words as the
  commit types they share with the list below, so a branch and its commits use one vocabulary.
  Checked by `bun run check:branch`, which runs in `verify` and in the pipeline. There is no
  other prefix: no bot opens pull requests here (D-219).
- **Commits:** Conventional Commits — `feat(messages): add keyset pagination`; the types are `build`, `chore`, `ci`,
  `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`. `check:pr` refuses another subject (D-525).
- **No AI attribution in commit messages.** No assistant name, no tool name, no
  `Co-Authored-By` trailer for one. A commit records what changed, not what typed it.
- **A pull request is a piece of work, not a step of it.** Related fixes travel together: one task, one branch,
  one pull request. Work too large to review at once may be **stacked**, a pull request on another's branch. They are
  queued one at a time, the lowest first; the queue lands commits anew (rebase), so after each merge the next is moved
  onto `main` without them: `git rebase --onto origin/main <old tip of the one below> <branch>`. (D-525)
- **The pipeline is not where a change is first tried.** Push what §7.5 has passed; a push to see what CI says spends
  minutes a local run spends nothing on. Once pushed, push again only to fix what the run found — a pull request's
  superseded run is cancelled (`concurrency` in `ci.yml`).
- **Releasing and deploying** are D-185, not this section: a merge to `main` publishes a tested release (a new version only when the
  version changed); Dockhand pulls it onto the server on its own schedule, and no workflow reaches the server.
  `bun run release` opens the pull request whose merge is a release — a patch (`0.3.0` → `0.3.1`) unless `minor`, `major` or an `x.y.z` is asked for (D-263); it gathers the entries waiting in `docs/changelog/unreleased/` into the release's notes and deletes them (D-424, `--dry-run` prints the notes); it is refused while a known flaky test is older than seven days, unless `--despite-flaky "<why>"` says why (D-46); an entry merged after it read main fails `bun run release:leftovers` in `documents` on the release pull request and in the queue, and the release is cut again. It also rewrites `apps/api/src/released-manifests.json`, the module manifests the next release is held to (`module-compat.test.ts`), and clears that file's exceptions. A deliberate break of a manifest is a dated entry under `exceptions` there, which a reviewer sees. There is no
  `develop` branch.
- **The browser jobs run when a screen can have moved.** Eight jobs of the suite and four that measure (and WebKit's, below) are most of a run; on a pull
  request they run only when it touches the client, the API, a package, the dependencies or
  `ci.yml` (`bun run ci:changes`), and on main always. A project's suite runs without the
  measuring tests. Those run in the dark theme's two projects, beside the suite, alone on one worker on runners of their own.
  A number that jumped is measured again there, main's code and the change in turn, and fails only when it is slower than
  main on that runner (D-443, D-497, D-505, and D-477 for the API's latency). It ends with a verdict before the job's limit,
  however slow the runner (D-537). A change to the server's code alone, none of it deciding what is drawn, has its
  cold load measured, beside main's, and nothing else.
- **WebKit is a job of its own, reported and not yet required.** `webkit` runs the suite on Safari's engine, light and
  1440 wide, without the measuring files, whenever the browser jobs run, except for a merge queue entry: there it
  could stop nothing and would only repeat the pull request's run. On `main` it runs only when the push does not
  reuse an earlier run's proof (D-332, D-399), so the pull request's run and the weekly scheduled run are what it is
  read from. It is not in `verify`'s `needs`, so a red run shows on the pull request and blocks nothing. To make it required once it has been green for a while
  (several runs on main and on pull requests, none retried into green): add `webkit` to `GATED` and `SKIPPABLE`
  in `scripts/ci-gate.ts` and to `verify`'s `needs`; give `changes` a `webkit` output equal to `browser`, which
  the gate reads to accept a skip; update `scripts/ci-gate.test.ts`; and only then add the check to branch
  protection, which a human changes.
- **The required `verify` check is a verdict, not a job of steps.** `static` runs the checks that need
  no service and `schema-area` runs every test once, as four areas side by side (`apps/web`; `scripts`;
  `apps/api` with `packages` in two, by the folders in `scripts/test-area.ts`), each on a runner of its own (D-341, D-493); `schema` holds every file to the coverage
  floor in the process of its own area. `verify` needs all of them and the browser jobs, runs whatever they did,
  and passes only when each succeeded — a failure, a cancellation, a skip or a
  missing result is a refusal (`bun run ci:gate`, D-203). The browser jobs may skip only where `changes`
  succeeded and said the change touches nothing they see (D-226). CI only: locally `bun run verify` is
  the same checks and tests in one run, and the browser suite is `bun run test:e2e`.
- **A run proves only what it has not already been proved** (D-332). `scope` says first whether the change is
  *light* (documents, or a version bump: `light-suite` runs every test that needs no database in place of
  `schema`'s coverage run, which no code change could have moved) and, on main, whether the commit's content was
  already verified (a pull request's `verify` succeeded on the same tree with every heavy job run: `static`,
  `schema` and its areas, the browser suites and the suites per cell are not run again; the measurements and the cheap checks
  are). A rebase that changed the tree, a skipped heavy job or an unreadable answer is "not verified", and gets the
  whole run, as before. `verify` accepts each skip only when `scope` succeeded and said so. With the merge queue, the
  usual proof is the queue's own run of the very commit main was moved to (D-399). Its measurements are main's too
  (D-472): a commit is measured once, and a small job a leg puts the queue's numbers in main's history. Main measures a commit
  the queue did not, one whose base had not passed on main itself, and whenever an answer is not certain.
  Nor does main repeat the queue's code scan (D-486): it publishes the queue's result as its own. Every job of the queue and of
  a push is listed in `scripts/ci-jobs.test.ts` with what keeps it from repeating, and one that is not fails.
  A queue entry whose tree is its pull request's own is not run again either (D-469): the heavy jobs and the measurements are
  left out when that pull request's one run, on its first attempt and this ISO week, ran and passed every one of them. Rebase
  onto `main` before the last push and the queue has nothing to repeat; whatever is not certain is the whole run.
  A light pull request also skips the browser suites, WebKit, the suites per cell and both measurements (D-409): the
  merge queue's run of the same commit runs them all but WebKit before main moves, unless it too only adds documents or a
  version line to a commit main has proved (D-410), as a release does. The risk this accepts: a WebKit failure that only the
  combination of a pull request with a newer `main` produces can reach `main`, and is first seen by a later pull request's
  run or the weekly one.
  The browsers of those suites run from a pinned image, pulled from this repository's registry (`ghcr.io/<repo>-browser`,
  copied by digest by `browser-image.yml`) and from the maker's only when that has not got it (D-411): the maker's registry
  stalled about one pull in twenty-five.
  The PostgreSQL and Redis images every job that needs them starts are pulled the same way, from this repository's copy
  (`ghcr.io/<repo>-postgres` and `-redis`) and from Docker Hub only when that has not got them (D-430, `bun run ci:images`):
  Docker Hub refuses anonymous pulls from the runners' shared addresses ([runbook](docs/runbooks/ci-images.md)).
- **A job leg is not run again on inputs a trusted run already passed** (D-399, `bun run ci:proof`). The browser
  suites, WebKit, the suites per cell and the `web` area fingerprint what they read and look for a proof of that exact
  fingerprint, this ISO week, kept by main or the merge queue — or, on a pull request, by its own earlier runs. A leg
  with one runs none of its work, succeeds, and names the run that stood for it in the step "an earlier run proved
  this job on the same inputs"; a leg without one runs and, if it succeeds, keeps a proof. `static`, the
  `api` and `scripts` areas and `mutations-changed` are never proven: they read pull request data or the whole
  repository. A measurement is never proven either, but is not taken when its base has exactly this tree's inputs for
  what it measures (`bun run ci:proof -- --unchanged`): the same code on both sides can differ only by noise. What a family never reads is listed in
  `scripts/ci-proof.ts`, each with why; a file not listed is an input. The API's latency leaves out the tokens, the
  module templates, the browser budget and the top-level documents too, and a test walks the imports of the processes
  it measures to hold that none of them loads a file left out (D-442). Of `scripts/` it reads only what its own steps run,
  worked out from the workflow, `package.json` and the imports each time (`scripts/job-scripts.ts`, D-488): nothing is listed, and a
  script that cannot be followed means it measures. The browser measurements are worked out the same way, through Playwright's
  configuration as well: of `scripts/`, `apps/web/e2e/` and `apps/api/src/testing/` they read what their own tests and server run,
  and both measurements read their own job of `ci.yml` and not its other jobs (D-496). Set the repository variable
  `CI_PROOF_REUSE=off` to make every leg run.
