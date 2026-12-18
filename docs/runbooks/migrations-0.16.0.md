# Runbook: the migrations of v0.16.0

What upgrading a server from v0.15.0 to v0.16.0 does to its database, what to do before it, how to see that it worked,
and how to go back. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and
rolling back") and, for a Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page
adds what is particular to this release, with the numbers of a rehearsal (2026-12-18). A later pull request that adds a
migration to this release adds its row here.

**Order: the migration first, then the image.** v0.16.0 is released alone, so its one migration can be applied and seen to
have worked before the image that reads the new tables runs. The owner applies it.

## What runs

One new migration. It creates two new tables, empty, with no backfill, and one unique index on `projects` (D-439).

| File | Changes | Locks on existing tables |
|---|---|---|
| `projects/0029_projects_labels` | creates `project_labels` and `work_item_labels`; adds `uq_projects_workspace_project`, unique `(workspace_id, id)` on `projects`, which a label's key refers to | `SHARE` and `SHARE ROW EXCLUSIVE` on `projects`; `SHARE ROW EXCLUSIVE` on `work_items` and `users` |

Both lock modes let reads go on and make writes to those tables wait until the file commits: a make, change or delete of a
project, an item or an account waits for it. The file is one transaction (D-86) with a 10 s `lock_timeout`. The index is
built without `CONCURRENTLY` (the migration's `large-table-ok` marker): `projects` holds a few hundred rows a workspace
(`PROJECTS_PER_WORKSPACE_MAX` is 500), so it is built in milliseconds. The API applies it as it starts
(`MIGRATE_ON_START=true` in the Dockhand stack).

## Measured

Rehearsed on the development PostgreSQL (a laptop, not the stacks' server), on a copy of a database migrated to the file
before it and filled with 200 workspaces, 5,000 projects and 100,000 work items; the file's SQL in `psql`, in a
transaction, rolled back.

| | Result |
|---|---|
| `CREATE UNIQUE INDEX uq_projects_workspace_project` | 7.0 ms |
| The whole file | 27 ms |
| Locks held until the commit | `projects`: `ShareLock`, `ShareRowExclusiveLock`; `work_items`, `users`: `ShareRowExclusiveLock` (and `AccessShareLock` on each) |

Not rehearsed: this apply step as written, the stacks' server, a database of production size, and a long transaction holding a write lock on
`projects` while it runs (expected, as for v0.10.3: the start waits 10 s, fails on its lock timeout, records nothing, and the
next start applies it).

## Before the update

1. **Take a dump that rotation will not delete**, as in [the v0.10.2 runbook](migrations-0.10.2.md#before-the-release-is-published)
   step 1, named `pre-v0.16.0-<time>.dump`.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions.** One older than 10 s that has written `projects`, `work_items` or `users` makes the start
   fail and retry:

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '10 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.

## Applying the migration first

With the dump taken and no long transaction, run v0.16.0's migrator once, against the running database, while v0.15.0
still serves (the image's entrypoint is `bun`, and it carries the migrator):

```bash
docker run --rm --network <stack>_default --env-file production.env \
  …-api:v0.16.0 packages/db/src/cli/migrate.ts
# … applied projects/0029_projects_labels
```

The image is the release's (`…-api:v0.16.0`, as `PURLAY_IMAGE` names it), the `--network` the stack's (`docker network
ls`), and `production.env` holds the `DATABASE_URL` the API uses. v0.15.0
keeps serving while it runs: it reads neither new table, and its writes to `projects`, `work_items` and `users` wait the
milliseconds the file takes. **Once 0029 is recorded, a v0.15.0 container that restarts does not start** (`previously
applied migration projects/0029_projects_labels is missing`, below): move to the v0.16.0 image now, by changing
`PURLAY_IMAGE` and `up -d --wait`, which finds nothing to apply. Without this step, `MIGRATE_ON_START=true` applies the
file as the v0.16.0 API starts, which is the same SQL under the same lock timeout.

## After the update

```bash
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
# … "applied":["projects/0029_projects_labels"] …
docker exec <stack>-postgres-1 psql -U purlay -Atc "select count(*) from project_labels; select count(*) from work_item_labels;"
# 0
# 0
```

If the API restarts in a loop with `migrating on start failed at projects/0029_projects_labels` and `could not get a lock
it needs in time`, step 3 above is the cause. Nothing is half-applied; end the long transaction and it finishes on the next
restart.

## Going back to v0.15.0

v0.15.0 does not start on the migrated database (`corrupted migrations: previously applied migration
projects/0029_projects_labels is missing`, as for every release, ARCHITECTURE §11 step 5). There are two ways back.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6)**, exactly as in
[the v0.10.2 runbook](migrations-0.10.2.md#going-back-to-v0101), with the `pre-v0.16.0` dump and `…-api:v0.15.0` pinned.
**Everything written after the dump is lost.**

**B. Take the change back (only with the owner's agreement: an exception to D-86 for this release).** Possible because the
file only adds. **It deletes every label and every item's labels**, and saved views that filter or group by label keep those
clauses, which v0.15.0 refuses to save over but still opens. The reversing SQL is the one in the file's header:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop table if exists work_item_labels;
  drop table if exists project_labels;
  drop index if exists uq_projects_workspace_project;
  delete from kysely_migration where name = 'projects/0029_projects_labels';
  commit;"
```

Stop `api` and `scheduler` first, run the statement, pin `PURLAY_IMAGE` to `…-api:v0.15.0`, and start the stack. What is
lost: every label and every item's labels. No item, project or view is otherwise changed. Not rehearsed on a server; the
reversing SQL is run by the migration's test (`projects-migration.integration.test.ts`), which then applies the file anew.

## Kept in this release

- No migration of an earlier release was edited.
- Both tables are in the workspace export (`export.ts`) and go with their project; neither is in a person's own export (a
  label is the project's words), and the account's erasure leaves a label under the anonymised account (`TABLE_LIFECYCLE`).
