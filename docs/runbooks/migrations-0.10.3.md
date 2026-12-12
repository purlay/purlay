# Runbook: the migrations of v0.10.3

What upgrading a server from v0.10.2 to v0.10.3 does to its database, what to do before it, how to see that it worked,
and how to go back. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and
rolling back") and, for a Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page
adds what is particular to this release, with the numbers of a rehearsal (2026-12-12). A later pull request that adds a
migration to this release adds its row here.

## What runs

One new migration. It alters an existing table, expand only: no row is rewritten and nothing is backfilled (D-396).

| File | Changes | Locks on existing tables |
|---|---|---|
| `projects/0028_projects_status_wip` | `project_statuses`: adds `wip_limit` (`SMALLINT`, NULL) and `wip_mode` (`TEXT NOT NULL DEFAULT 'soft'`) with their checks, and widens `project_statuses_tone_known` with `teal` and `pink` | `ACCESS EXCLUSIVE` on `project_statuses` |

`ACCESS EXCLUSIVE` blocks reads as well as writes of `project_statuses` for as long as the file runs: every read of a
project and every write that places an item reads that table. The file is one `ALTER TABLE` in the migrator's transaction
(D-86) with a 10 s `lock_timeout`: adding a column with a constant default and a nullable one rewrites nothing, and the new
and widened checks scan the table once (a project has at most twelve statuses). The API applies it as it starts
(`MIGRATE_ON_START=true` in the Dockhand stack).

## Measured

Rehearsed on the PostgreSQL the stacks run, on a database migrated to v0.10.2 by v0.10.2's own migrator and filled with
200 workspaces, 5,000 projects, 30,000 statuses and 100,000 work items (132 MB), then upgraded by v0.10.3's migrator.

| | Result |
|---|---|
| The file's SQL in `psql` (in a transaction, rolled back) | 6.9 ms for the `ALTER TABLE`; the lock held is `AccessExclusiveLock` on `project_statuses` |
| Applied by the migrator | `applied projects/0028_projects_status_wip`; every status `wip_limit` NULL and `wip_mode` `soft`, every tone as it was |
| Second run | `nothing to apply — already up to date` |
| An open transaction holding a status row (`FOR KEY SHARE`, as a write that places an item does) for 14 s | the migrator waits 10 s, fails on its lock timeout, nothing recorded, the columns not added; the next run applies it |
| A reader of `project_statuses` while the migrator waits behind a 4 s transaction | the reader waits until the file has run (2.5 s here), then reads |

## Before the release is published

`:release` moves when the release is published, and Dockhand pulls it within 15 minutes. So do this before publishing,
or turn the stack's auto-update off for `api` and `scheduler` until it is done.

1. **Take a dump that rotation will not delete**, as in [the v0.10.2 runbook](migrations-0.10.2.md#before-the-release-is-published)
   step 1, named `pre-v0.10.3-<time>.dump`.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions.** One older than 10 s that has read or written `project_statuses` makes the start fail and
   retry, and holds every reader of a project behind it until then:

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '10 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.

## After the update

```bash
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
# … "applied":["projects/0028_projects_status_wip"] …
docker exec <stack>-postgres-1 psql -U purlay -Atc "select wip_mode, count(*) from project_statuses group by 1;"
# soft|<every status>
```

If the API restarts in a loop with `migrating on start failed at projects/0028_projects_status_wip` and `could not get a
lock it needs in time`, step 3 above is the cause. Nothing is half-applied; end the long transaction and it finishes on the
next restart.

## Going back to v0.10.2

v0.10.2 does not start on the migrated database (`corrupted migrations: previously applied migration
projects/0028_projects_status_wip is missing`, as for every release, ARCHITECTURE §11 step 5). There are two ways back.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6)**, exactly as in
[the v0.10.2 runbook](migrations-0.10.2.md#going-back-to-v0101), with the `pre-v0.10.3` dump and `…-api:v0.10.2` pinned.
**Everything written after the dump is lost.**

**B. Take the change back (only with the owner's agreement: an exception to D-86 for this release).** Possible because the
file only adds. A status made teal or pink since the upgrade is given the nearest older tone first (teal to blue, pink to
red), or the narrower check would refuse it; the limits go with their columns. Rehearsed on the database above after 5,000
statuses were made teal with a hard limit and 5,000 pink: 170 ms; v0.10.2's migrator then found nothing to apply, and v0.10.3's
applied the file anew.

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  update project_statuses set tone = 'blue' where tone = 'teal';
  update project_statuses set tone = 'red' where tone = 'pink';
  alter table project_statuses
    drop constraint if exists project_statuses_tone_known,
    add constraint project_statuses_tone_known
      check (tone in ('neutral', 'blue', 'violet', 'green', 'amber', 'red')),
    drop column if exists wip_limit,
    drop column if exists wip_mode;
  delete from kysely_migration where name = 'projects/0028_projects_status_wip';
  commit;"
```

Stop `api` and `scheduler` first, run the statement, pin `PURLAY_IMAGE` to `…-api:v0.10.2`, and start the stack. What is
lost: every status's limit and mode, and the teal and pink colours (those statuses read blue and red). No item, name or
order changes.

## Kept in this release

- No migration of an earlier release was edited.
- The two columns are in the workspace export with the rest of a status (`export.ts`), and go with their project.
