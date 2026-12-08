# D-383. The suite's throwaway database in CI does not wait on the disk

**Decided (the maintainer fixing the CI flake, for the owner's review in its pull request, 2026-12-08).** The harness cost test (`packages/db/src/harness.integration.test.ts`) holds a
template built from nothing to 2.5 s, and the owner keeps that number. On main at `acea7092f` it measured 3.6 s, the
lowest of three trials (11.5 s for the test), and turned `schema` and `verify` red for every pull request.

- *The headroom went first.* The budget was set when there were 10 migrations (#290, 2026-10-09); there are 185 now
  (139 core, 22 chat, 24 projects), each one transaction. Six passing `schema-area (api)` runs of 2026-12-08 took
  1.7–2.6 s for the whole test, so a quiet build already used 70–100 % of the budget.
- *The trigger is the other worker.* The suite runs two files at a time (D-228). In the failing run the file ran while
  `company-volume.integration.test.ts` (28 s of inserts) was running in the other worker; in the passing runs that
  file had finished before the harness file started. A test that does no disk work (`admin:reset-password`) was only
  1.3x slower in the failing run, while the template build was 1.6–2.4x slower and the one other test that migrates
  from nothing (`the database the rollback harness uses directly`) was 1.8–2.5x slower. The slowdown was in the
  disk-bound work only.
- *Durable, every commit waits for a disk flush.* On a throwaway cluster on a busy machine, five builds each, the
  template took 2.6–9.4 s durable and 1.2–1.4 s with `fsync`, `synchronous_commit` and `full_page_writes` off, and
  1.5–1.8 s off while `pgbench` wrote in the same cluster.

**What changed.** `schema-area` turns `fsync`, `synchronous_commit` and `full_page_writes` off on its own cluster with
`ALTER SYSTEM` and a reload, after the database starts and before the tests, and the log shows the values the server
then runs with. The cluster exists for that job alone and goes with the runner: losing it in a crash loses nothing.
No other job does this (`scripts/ci-test-gate.test.ts`): `api-measurements` and the cohort jobs measure latency
against a production server's durability, and `docker-compose.yml` also serves developers' own data.

**Rejected.**

- *A larger budget.* The owner's number, and the test's claim is that a hook's five seconds are safe.
- *Running the harness file alone, outside the two workers.* Its coverage and the file count an area checks
  (D-341) would need a second process to be merged, which D-341 found Bun cannot do.
- *Turning durability off in `docker-compose.yml` or `db:up:tests`.* A crash of a developer's Docker would then corrupt
  their data, and the latency budgets would stop measuring a durable server.

**Cost of reversing.** Delete the step in `schema-area` and its test. The harness cost test then goes back to failing
whenever a write-heavy file runs beside it.
