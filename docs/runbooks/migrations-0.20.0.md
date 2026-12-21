# Runbook: the migration of project fields (planned for v0.20.0)

What upgrading a server to the release that first carries `projects/0031_projects_fields` (D-457) does to its database, what
to do before it, how to see that it worked, and how to go back. The general procedure stays in
[ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back") and, for a Dockhand server, in
[DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page adds what is particular to this migration, with the
numbers of a rehearsal (2026-12-20). The file ships with the web's screens for fields, in v0.20, not in v0.19.0 (the owner,
2026-12-21). The file name carries the release it was planned for: if it ships in another, rename the page and the version in
the commands below. A later pull request that adds a migration to this release adds its row here.

**Order: the migration first, then the image.** The image that reads the new tables must not run before they exist, so the
migration is applied and seen to have worked, then the image is moved. The owner applies it.

## What runs

One new migration. It creates four new tables, empty, with no backfill, and changes no existing table.

| File | Changes | Locks on existing tables |
|---|---|---|
| `projects/0031_projects_fields` | creates `project_fields`, `project_field_options`, `work_item_field_values` and `work_item_field_choices`, with their keys and indexes | `SHARE ROW EXCLUSIVE` on `projects`, `users` and `work_items`, for the keys that point at them |

`SHARE ROW EXCLUSIVE` lets reads go on and makes writes to those tables wait until the file commits: a make, change or delete
of a project, an account or a work item waits for it. The file is one transaction (D-86) with a 10 s `lock_timeout`. Every
table is new, so no index on an existing table is built and no row is checked. The API applies it as it starts
(`MIGRATE_ON_START=true` in the Dockhand stack).

## Measured

Rehearsed on a private PostgreSQL a laptop runs (not the stacks' server), on a copy of a database migrated to the file before
it and filled with 200 workspaces, 5,000 projects and 100,000 work items; the file's SQL in `psql`, in a transaction, rolled
back.

| | Result |
|---|---|
| The whole file | 12 ms |
| Locks held until the commit | `projects`, `users`, `work_items`: `ShareRowExclusiveLock` (and `AccessShareLock` on each) |

Not rehearsed: this apply step as written, the stacks' server, a database of production size, and a long transaction holding a
write lock on `projects`, `users` or `work_items` while it runs (expected, as for v0.10.3: the start waits 10 s, fails on its
lock timeout, records nothing, and the next start applies it).

## Before the update

1. **Take a dump that rotation will not delete**, as in [the v0.10.2 runbook](migrations-0.10.2.md#before-the-release-is-published)
   step 1, named `pre-<release>-<time>.dump`.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions.** One older than 10 s that has written `projects`, `users` or `work_items` makes the start
   fail and retry:

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '10 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.

## Applying the migration first

With the dump taken and no long transaction, run the release's migrator once, against the running database, while the
previous release still serves (the image's entrypoint is `bun`, and it carries the migrator):

```bash
docker run --rm --network <stack>_default --env-file production.env \
  …-api:<release> packages/db/src/cli/migrate.ts
# … applied projects/0031_projects_fields
```

The image is the release's (`PURLAY_IMAGE` names it), the `--network` the stack's (`docker network ls`), and `production.env`
holds the `DATABASE_URL` the API uses. The previous release keeps serving while it runs: it reads none of the new tables, and
its writes to `projects`, `users` and `work_items` wait the milliseconds the file takes. **Once 0031 is recorded, a container
of the previous release that restarts does not start** (`previously applied migration projects/0031_projects_fields is
missing`, below): move to the release's image now, by changing `PURLAY_IMAGE` and `up -d --wait`, which finds nothing to apply.
Without this step, `MIGRATE_ON_START=true` applies the file as the new API starts, which is the same SQL under the same lock
timeout.

## After the update

```bash
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
# … "applied":["projects/0031_projects_fields"] …
docker exec <stack>-postgres-1 psql -U purlay -Atc "select count(*) from project_fields; select count(*) from work_item_field_values;"
# 0
# 0
```

If the API restarts in a loop with `migrating on start failed at projects/0031_projects_fields` and `could not get a lock it
needs in time`, step 3 above is the cause. Nothing is half-applied; end the long transaction and it finishes on the next
restart.

## Going back

The previous release does not start on the migrated database (`corrupted migrations: previously applied migration
projects/0031_projects_fields is missing`, as for every release, ARCHITECTURE §11 step 5). There are two ways back.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6)**, exactly as in
[the v0.10.2 runbook](migrations-0.10.2.md#going-back-to-v0101), with the dump taken before and the previous image pinned.
**Everything written after the dump is lost.**

**B. Take the change back (only with the owner's agreement: an exception to D-86).** Possible because the file only adds.
**It deletes every project field, option and value**, which exist nowhere else; the items that held values stay. Take the
workspace's export first if they are to be kept: it holds the four tables. The reversing SQL is the one in the file's header:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop table if exists work_item_field_choices;
  drop table if exists work_item_field_values;
  drop table if exists project_field_options;
  drop table if exists project_fields;
  delete from kysely_migration where name = 'projects/0031_projects_fields';
  commit;"
```

Stop `api` and `scheduler` first, run the statement, pin `PURLAY_IMAGE` to the previous release, and start the stack. What is
lost: every field and its options and values. No item, project or view is otherwise changed; a saved view that names a field
reads without it. Not rehearsed on a server; the reversing SQL is run by the migration's test
(`projects-migration.integration.test.ts`), which then applies the file anew. `0031`'s keys lean on the projects' key `0029`
made: undoing `0029` needs `0031` undone first.

## Kept in this release

- No migration of an earlier release was edited.
- The four tables of project fields are in the workspace's export, and in no person's own (D-457: a value is the project's).
  The account's erasure leaves a field's maker and a person value under the anonymised account; the workspace purge empties
  every table by name.
