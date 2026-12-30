# Runbook: the migrations of v0.10.2

What upgrading a server from v0.10.1 to v0.10.2 does to its database, what to do before it, how to see that it worked,
and how to go back. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and
rolling back") and, for a Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page
adds what is particular to this release, with the numbers of a rehearsal (2026-12-11).

## What runs

Two new migrations. Both create a new table, empty, with no backfill (D-391). No existing table is altered.

| File | Creates | Locks on existing tables |
|---|---|---|
| `chat/0023_message_record_references` | `message_record_references` (derived from message bodies) | `SHARE ROW EXCLUSIVE` on `messages` |
| `projects/0027_projects_item_references` | `work_item_references` (derived from descriptions and comments) | `SHARE ROW EXCLUSIVE` on `work_items`, `work_item_comments`, `users`, `workspaces` |

`projects/0026_projects_my_work_placements` already ran with v0.10.1 and is not run again.

`SHARE ROW EXCLUSIVE` (for the foreign keys) lets reads go on and makes writes to those tables wait until the file
commits. Each file is one transaction (D-86) with a 10 s `lock_timeout`. The API applies them as it starts
(`MIGRATE_ON_START=true` in the Dockhand stack): the core, then chat, then projects. The two files do not depend on each
other, so their order does not matter.

## Measured

Rehearsed on the PostgreSQL the stacks run. The database was migrated to v0.10.1 by v0.10.1's own migrator, then filled with 50,000 work
items, 100,000 links, 30,000 comments, 20,000 messages (none holding the new `purlay:item/` address) and the demo
workspace (240 MB). It was then upgraded by starting the v0.10.2 API with `MIGRATE_ON_START=true`.

| | Result |
|---|---|
| Both files, as applied at start | 8 ms between their two `kysely_migration` timestamps; 2.5–3.4 ms of SQL each in `psql` |
| `/health/ready` 503 → 200, process start included | 1.5 s |
| Second start | `applied: []` |
| Empty database, `db:migrate` twice | 189 applied, then "nothing to apply" |
| `MODULES=chat`, `projects`, `none` | each applies only its own file, or neither |
| An open write transaction on `work_items` during the start | `chat/0023` commits; `projects/0027` waits 10 s, fails with `could not get a lock it needs in time`, nothing recorded; the API exits 1, restarts, and finishes once the transaction ends. A writer to `work_items` meanwhile waited 7.4 s. |
| `kill -9` of the API while `projects/0027` waits | `chat/0023` recorded with its table, `projects/0027` neither. The orphaned backend keeps the migration lock until its own `lock_timeout` (about 10 s). The next start applies `projects/0027` alone. |
| v0.10.2 on a database not yet migrated, without `MIGRATE_ON_START` | readiness 503 `migrations not applied: chat/0023_…, projects/0027_…`; `schedule` exits 1 `worker migrations not applied: …`; nothing written |
| v0.10.1's code on a schema that has both new tables | its projects and chat suites: 1,644 tests, 0 failures (the tables are additive; v0.10.1 never reads them) |
| v0.10.1 on the migrated database | refused, as for every release (ARCHITECTURE §11 step 5): `corrupted migrations: previously applied migration chat/0023_message_record_references is missing`; exit 1 with `MIGRATE_ON_START`, readiness 503 without it |

## Before the release is published

`:release` moves when the release is published, and Dockhand pulls it within 15 minutes. So do this before publishing,
or turn the stack's auto-update off for `api` and `scheduler` until it is done.

1. **Take a dump that rotation will not delete.** The backup service deletes only `purlay-*.dump` beyond `BACKUP_KEEP`, so
   name this one differently:

   ```bash
   docker exec <stack>-backup-1 sh -c 'n=pre-v0.10.2-$(date -u +%Y%m%dT%H%M%SZ).dump;
     pg_dump --format=custom --no-owner --no-acl --file=/backups/.$n.partial &&
     pg_restore --list /backups/.$n.partial >/dev/null && mv /backups/.$n.partial /backups/$n && ls -l /backups/$n'
   ```

   On a `docker-compose.production.yml` server, use `scripts/backup.sh` as in ARCHITECTURE §11 step 1.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions.** A write transaction older than 10 s on `messages`, `work_items`, `work_item_comments`,
   `users` or `workspaces` makes the start fail and retry (see above):

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '10 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.

## After the update

Expect a second or two of 503 from `/health/ready`, then:

```bash
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
# … "applied":["chat/0023_message_record_references","projects/0027_projects_item_references"] …
docker exec <stack>-postgres-1 psql -U purlay -Atc "select name from kysely_migration
  where name in ('chat/0023_message_record_references', 'projects/0027_projects_item_references');"
# both names
docker exec <stack>-postgres-1 psql -U purlay -Atc "select to_regclass('message_record_references'), to_regclass('work_item_references');"
```

If the API restarts in a loop with `migrating on start failed at projects/0027_projects_item_references` and `could not get
a lock it needs in time`, step 3 above is the cause. Nothing is half-applied; end the long transaction and it finishes
on the next restart. The scheduler exits with `worker migrations not applied` until the API has migrated; it has
`restart: unless-stopped`, so it comes back on its own once the API has.

## Going back to v0.10.1

v0.10.1 does not start on the migrated database (above). There are two ways back.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6).** Stop `api` and `scheduler`, empty the schema, and
restore the dump from step 1 into it in one transaction:

```bash
docker exec <stack>-postgres-1 psql -U purlay -d purlay -v ON_ERROR_STOP=1 -c 'drop schema public cascade' -c 'create schema public'
docker exec <stack>-backup-1 pg_restore --no-owner --no-acl --single-transaction --exit-on-error -d purlay /backups/pre-v0.10.2-<time>.dump
```

Then pin `PURLAY_IMAGE` to `…-api:v0.10.1` (`:release` never moves back) and start the stack. **Everything written after
the dump is lost.** Rehearsed after v0.10.2 had written to both tables: 3.6 s for the 240 MB database, and every table,
row checksum, index, constraint and extension the same as before the upgrade; v0.10.1 then served reads and writes, and
v0.10.2 started again applied both files anew.

Do **not** use `pg_restore --clean --if-exists` straight onto the database here (the command DEPLOY.md gives for a
Dockhand server). `--clean` drops only what the dump holds. The two new tables are not in it, so they stay, and their keys
make the drops of `messages`, `work_items`, `work_item_comments`, `users` and `workspaces` fail. Rehearsed: 35 errors, exit
1, the migration history back at v0.10.1 but both tables and the rows written since the upgrade still there. v0.10.1 would
start on that mixed database, and v0.10.2 would later fail on `relation already exists`.

**B. Take the two tables away (only with the owner's agreement: an exception to D-86 for this release).** This is possible
because v0.10.2 changes the schema only by adding these two tables, and both are derived. Rehearsed after v0.10.2 had
written a description, a comment and messages that refer to an item (3 and 2 rows): 11 ms; v0.10.1 then served reads and
writes and read those item, comment and messages back with their text whole, its scheduler ran with no error or warning,
and starting v0.10.2 again applied both files anew, with both tables empty.

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop table if exists work_item_references;
  drop table if exists message_record_references;
  delete from kysely_migration where name in ('chat/0023_message_record_references', 'projects/0027_projects_item_references');
  commit;"
```

Stop `api` and `scheduler` first, run the statement, pin `PURLAY_IMAGE` to `…-api:v0.10.1`, and start the stack. Only the
backlinks ("Mentioned in") written since the upgrade are lost. The messages, descriptions and comments keep the
`purlay:item/<id>` address in their text and read as their keys. No routine rebuilds the backlinks from the bodies: after going
forward again, references written before the drop stay missing from "Mentioned in" until their body is edited.

`my_work_placements` (`projects/0026`) belongs to v0.10.1 and holds people's own plans. Never drop it.

## Kept in this release

- No migration of an earlier release was edited (`git diff --name-status v0.10.1 v0.10.2 -- packages/db/migrations`
  lists two added files).
- The derived tables are left out of the exports with their reason, gone with their message, item, comment or workspace,
  and an erased writer stays as the anonymised account (`table-lifecycle.ts`, D-391). The export, erasure, purge and
  references suites pass.
