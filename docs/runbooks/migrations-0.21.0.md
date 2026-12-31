# Runbook: the migrations of v0.21.0 (the trash of work items, item templates, items that repeat, reminders)

What upgrading a server to the release that first carries `projects/0033_projects_trash`, `projects/0034_projects_trash_indexes`,
`projects/0035_projects_item_templates`, `projects/0036_projects_item_repeats` and `projects/0037_projects_item_reminders` does to its database, what to do before it, how to see that it worked, and how to go back. The general procedure stays in
[ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back") and, for a Dockhand server, in
[DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page adds what is particular to these migrations, with the
numbers of a rehearsal (2026-12-28). The file name carries the release it was planned for: if it ships in another, rename the
page and the version in the commands below. A later pull request that adds a migration to this release adds its row here.

**Order: the migration first, then the image.** The image reads the new columns in every read of a work item, so it must not serve
before they exist. It does not: with `MIGRATE_ON_START=true`, as in both compose files of this repository, the new API applies them
itself and is not ready until it has. Updating the image is then the whole step ("The order of the update", below).

## What runs

Two new migrations of the trash, both outside the migrator's transaction, both safe to run again, and three that make new tables, of
item templates, of items that repeat and of reminders, in the migrator's transaction. No row is changed.

The release carries `0141_channel_name_key` (D-509) as well, which runs before them, in the migrator's transaction: it holds
`channels` under one lock, for well under a second on 100,000 of them ("Measured", below).
`0142_password_link_notice` (D-503) runs next, outside that transaction: two nullable columns with no default on `users`, under one
`ACCESS EXCLUSIVE` lock with a 10 s `lock_timeout`; nothing is rewritten.

| File | Changes | Locks on existing tables |
|---|---|---|
| `projects/0033_projects_trash` (D-508) | adds `deleted_at`, `deleted_by`, `deletion_id` and `deleted_from_parent_id` to `work_items`, nullable and with no default, so nothing is rewritten; a key to `users` and a check, added `NOT VALID` and then validated | `ACCESS EXCLUSIVE` on `work_items` for the milliseconds of each addition (reads and writes wait), `SHARE ROW EXCLUSIVE` on `users` for the key's; then `SHARE UPDATE EXCLUSIVE` on `work_items` while the validations read it: reads and writes go on |
| `projects/0034_projects_trash_indexes` (D-508) | `CREATE INDEX CONCURRENTLY` of `idx_work_items_trash` and `idx_work_items_deleted_by`, partial, empty when built | `SHARE UPDATE EXCLUSIVE` on `work_items`: reads and writes go on |
| `projects/0035_projects_item_templates` (D-516) | makes `project_item_templates`, empty, with its keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `projects` and `users`, for the keys that point at them: reads go on, writes wait for milliseconds |
| `projects/0036_projects_item_repeats` (D-521) | makes `project_item_repeats` and `project_item_repeat_runs`, empty, with their keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `projects`, `users` and `work_items`, for the keys that point at them: reads go on, writes wait for milliseconds |
| `projects/0037_projects_item_reminders` (D-522) | makes `work_item_reminders`, empty, with its keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `users` and `work_items`, for the keys that point at them: reads go on, writes wait for milliseconds |

`0033` sets a 10 s `lock_timeout`; while it waits for its lock, every later read and write of `work_items` waits behind it, ten
seconds at most. `0035`, `0036` and `0037` set the same, and what waits behind them are writes of `users`, of `projects` behind the first two, and of `work_items` behind the last two. `0034` sets none, as `chat/0024` did: each build waits for every transaction that began before it, readers too, and
waiting blocks nobody. The API applies the files as it starts (`MIGRATE_ON_START=true` in the Dockhand stack).

## Measured

Rehearsed on a private PostgreSQL a laptop runs (not the stacks' server), on a copy of a database migrated to the file before,
filled with 200 workspaces, 2,000 accounts and 100,000 work items (73 MB with their indexes); each file's SQL in `psql`.

| | Result |
|---|---|
| `0033`, its additions (`ACCESS EXCLUSIVE`) | 6 ms |
| `0033`, its two validations | 37 ms |
| `0033` run a second time | 7 ms, nothing changed |
| `0034`, its two builds | 88 ms |
| `0036`, its two tables and their indexes | 7 ms |
| `0037`, its table and its indexes | 5 ms |
| `0141` on 100,000 channels: its update, its index, its commit | 220 ms, 118 ms, 8 ms |

The whole upgrade was rehearsed on 2026-12-31 on data that v0.20.2 itself had written through its API (4 workspaces, 4,764
messages, 6,225 items, 2,079 comments, 45 files, a guest, a suspended and an erased account): all seven files in 60 to 70 ms, and
every row of the 33 tables that held any the same before and after, compared column by column.

The apply step below was run with this tree's `migrate.ts` on a database at the schema of `main`, not from the image. Not
rehearsed: the stacks' server, a database of production size, and a long transaction holding
`work_items` or `users` while it runs (expected: the start waits 10 s, fails on its lock timeout, and the next start goes on from
where it stopped).

## Before the update

1. **Take a dump that rotation will not delete.** It is the way back: see below for what the previous release would make of the
   trash. In the Dockhand stack, whose backup service deletes only `purlay-*.dump`:

   ```bash
   docker exec <stack>-backup-1 sh -c 'n=pre-v0.21.0-$(date -u +%Y%m%dT%H%M%SZ).dump;
     pg_dump --format=custom --no-owner --no-acl --file=/backups/.$n.partial &&
     pg_restore --list /backups/.$n.partial >/dev/null && mv /backups/.$n.partial /backups/$n && ls -l /backups/$n'
   ```

   It has worked when the last line shows the file and its size. On a `docker-compose.production.yml` server, which has no backup
   service, use `scripts/backup.sh` as in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) step 1, and note the directory it
   writes.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions**, as in [the v0.19.0 runbook](migrations-0.19.0.md#before-the-update) step 3: one older than 10 s that
   has read or written `work_items` makes `0033` fail and retry, and one of any kind makes `0034` wait. While a build waits, do not
   restart a container: the migrator holds its lock.

## The order of the update

**Once a file of this release is recorded, the previous release is not ready.** It goes on answering requests, but its
`/health/ready` answers 503, and a container of it that restarts does not start. So the time between the first file and the new
container is kept short, or there is none.

**Let the new API apply the files (the short way: the two releases never run together).** Pull the image first, so that the
download is not part of the time the site is down, then change the image and start it:

- `docker-compose.production.yml`: set `PURLAY_IMAGE`, then `up -d --wait`. Compose stops the old API before it starts the new one.
  `scripts/deploy.sh` does the same, after its backup.
- Dockhand: set `PURLAY_IMAGE` in the stack's environment and redeploy the stack. An automatic per-container update also replaces
  the API, which then applies the files; when it does so is Dockhand's schedule, not yours.
- `scripts/stage-dockhand-release.sh`, by hand or on its timer: run it as usual, and apply nothing beforehand (below).

A file that fails then leaves no previous release beside it: the new API exits and tries again, and the site is down until it
succeeds. "Going back" is the way out.

**Applying the files by hand first** shows that they are applied while the old release still answers. Have the image pulled and
`PURLAY_IMAGE` already changed, and give the two commands in one line, the second as soon as the first has ended:

```bash
docker run --rm --network <stack>_default --env-file production.env …-api:<release> packages/db/src/cli/migrate.ts \
  && docker compose -f docker-compose.production.yml --env-file production.env up -d --wait
```

In Dockhand, redeploy the stack as soon as the first command has ended. **Never apply by hand before
`stage-dockhand-release.sh`**: it updates only an API and a scheduler that are `healthy`, and refuses with `the existing API and
scheduler must both be healthy before an update` once the old API has failed its health check.

What the first command prints (`…-api` is the release's image):

```bash
docker run --rm --network <stack>_default --env-file production.env \
  …-api:<release> packages/db/src/cli/migrate.ts
# … applied 0141_channel_name_key
# … applied 0142_password_link_notice
# … applied projects/0033_projects_trash
# … applied projects/0034_projects_trash_indexes
# … applied projects/0035_projects_item_templates
# … applied projects/0036_projects_item_repeats
# … applied projects/0037_projects_item_reminders
```

**Migrate before anything else of the new image runs.** Its `export:workspace` reads the new columns, and fails on a
database that has not reached `0033`.

**While both releases serve, the previous one reads an item in the trash as an item in use, and deletes for good**; do not leave
the two side by side.

### What an operator sees between the two commands

| Where | From the first file recorded until the old container is replaced |
|---|---|
| The old API, `GET /health/ready` | 503 `{"status":"not ready"}`, about a second after `migrate.ts` began; the log says `not ready` with `corrupted migrations: previously applied migration 0141_channel_name_key is missing` |
| The old API, `GET /health` and the other requests | still answered |
| The old container's state | `unhealthy` after three checks ten seconds apart (the image's `HEALTHCHECK`), so about 30 s. Docker does not restart a container for being unhealthy |
| The production stack's proxy | Caddy asks `/health/ready` every 5 s, so **within seconds it sends the old API nothing**: a request waits up to 30 s for a ready one and then fails |
| Nginx Proxy Manager (the Dockhand stack) | asks no health check, so requests still reach the old API |
| The old container, restarted for any reason | with `MIGRATE_ON_START=true` it exits 1 (`migrating on start failed`) and is restarted over and over; without it, it runs, stays not ready and refuses every API request with 503 `DATABASE_UNAVAILABLE` |

A monitor or a tool that restarts unhealthy containers therefore takes the old release down for good.

### What each release answers on the other's database

| | `/health/ready` | `/health` |
|---|---|---|
| v0.20.2 on this release's database | 503, as above | 200 |
| This release on v0.20.2's database, `MIGRATE_ON_START` unset | 503, `migrations not applied: 0141_channel_name_key, …`; 200 by itself once they are applied | 200 |
| This release on v0.20.2's database, `MIGRATE_ON_START=true` | 503 while it applies them, then 200 | 200 |

The API's two tables and the old API's restart were run on 2026-12-30 with the code of the v0.20.2 tag and of `main` at
`199f8bfd3` on a private, empty PostgreSQL, not with the images and not on a server. The container's state, the proxies and the
staged script's refusal are read from the `Dockerfile`, `docker/Caddyfile` and the script, not run.

## After the update

```bash
docker exec <stack>-postgres-1 psql -U purlay -Atc "select count(*) from work_items where deleted_at is not null;
  select conname, convalidated from pg_constraint where conname in ('work_items_deleted_by_fkey', 'work_items_trash_shape') order by 1;
  select indexrelid::regclass, indisvalid from pg_index
    where indexrelid in ('idx_work_items_trash'::regclass, 'idx_work_items_deleted_by'::regclass) order by 1;
  select count(*) from project_item_templates;
  select count(*) from project_item_repeats;
  select count(*) from work_item_reminders;"
# 0
# work_items_deleted_by_fkey|t
# work_items_trash_shape|t
# idx_work_items_trash|t
# idx_work_items_deleted_by|t
# 0
# 0
# 0
```

The three last numbers count the item templates, the repeats and the reminders that people have made since. The items of a repeat are made on its days by the release's
own worker: `DEPLOY.md`, "Items that repeat are late", says how to look at those that were not.

An index that says `f` was cut off in its build: `0034` was not recorded then, and the next start drops it and builds it again.

## Going back

v0.20.2 does not start on the migrated database: `corrupted migrations: previously applied migration 0141_channel_name_key is
missing` (ARCHITECTURE §11 step 5). It names the first file it does not have; the later six are missing to it as well. There
are two ways back, and the first is the one to take.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6). Everything written after the dump is lost.** Stop `api` and
`scheduler`. In the Dockhand stack, empty the schema and restore the dump of "Before the update" into it, in one transaction:

```bash
docker exec <stack>-postgres-1 psql -U purlay -d purlay -v ON_ERROR_STOP=1 -c 'drop schema public cascade' -c 'create schema public'
docker exec <stack>-backup-1 pg_restore --no-owner --no-acl --single-transaction --exit-on-error -d purlay /backups/pre-v0.21.0-<time>.dump
```

Do not use `pg_restore --clean` instead: it leaves the new tables where they are. On a `docker-compose.production.yml` server,
`scripts/restore.sh <dir> --database purlay --replace --no-bucket` does the same with the directory of `scripts/backup.sh`. Then pin
`PURLAY_IMAGE` to the previous release and start the stack.

Rehearsed on 2026-12-31 with the two commands' own steps on a private PostgreSQL, not in the containers: every row the same as before the upgrade; the code of v0.20.2
was then ready, read and wrote; and this release migrated the same database again.

**B. Take the change back (only with the owner's agreement: an exception to D-86).** For going back to v0.20.2, whose migrations end
before these seven; if the release carries another one by then, this block is not enough. **The previous release has no trash, so
every item in it is an item in use again: open, in the lists and counts, at the top of its project.** Two channels whose names differ
only in the case of a letter outside ASCII (`Özet`, `özet`) can be made again. Every item
template, every repeat and every reminder is deleted; the items stay. Look first at what is there:

```bash
docker exec <stack>-postgres-1 psql -U purlay -c "select w.slug, p.name as project, count(*) as items, min(i.deleted_at) as oldest
  from work_items i join workspaces w on w.id = i.workspace_id left join projects p on p.id = i.project_id
  where i.deleted_at is not null group by 1, 2 order by 1, 2;"
docker exec <stack>-postgres-1 psql -U purlay -c "select workspace_id, lower(name), array_agg(id) from channels
  where type <> 'direct_message' and deleted_at is null group by 1, 2 having count(*) > 1;"
# (0 rows)
```

The second answers no row: two channels the previous release's index would refuse. If it answers one, rename one of the two first.

What people want back, they put back while the release still runs. The rest is either left to come back, or deleted for good by the
`delete from work_items` below, **which cannot be undone but from the dump**; leave it out to keep the items. Stop `api` and `scheduler`, run it,
pin `PURLAY_IMAGE` to the previous release, and start the stack:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  delete from work_items where deleted_at is not null;
  set constraints all immediate;
  alter table work_items drop column if exists deleted_from_parent_id, drop column if exists deletion_id,
    drop column if exists deleted_by, drop column if exists deleted_at;
  drop index idx_channels_unique_name;
  create unique index idx_channels_unique_name on channels (workspace_id, lower(name))
    where type <> 'direct_message' and deleted_at is null;
  alter table channels drop column kept_name;
  drop function purlay_channel_name_key(text);
  drop table if exists work_item_reminders;
  drop table if exists project_item_repeat_runs;
  drop table if exists project_item_repeats;
  drop table if exists project_item_templates;
  alter table users drop column if exists password_link_used_at, drop column if exists password_link_seen_at;
  delete from kysely_migration where name in ('projects/0037_projects_item_reminders', 'projects/0036_projects_item_repeats',
    'projects/0035_projects_item_templates', 'projects/0034_projects_trash_indexes',
    'projects/0033_projects_trash',
    '0142_password_link_notice', '0141_channel_name_key');
  commit;"
```

It is one transaction: if a statement is refused, nothing has changed. Dropping the columns drops the key, the check and both
indexes with them. `set constraints` is there because the delete leaves a deferred check behind, and the table cannot be altered
before it has run.

`0035`'s and `0036`'s tables lean on the projects' key that `0029` made, as `0031`'s do: undoing `0029` needs `0036`, `0035` and
`0031` undone first.

On the data of 2026-12-31 ("Measured") the block ran in under 0.1 s with items in the trash, a template and 3,609 repeats; the code of
v0.20.2 then started with `MIGRATE_ON_START=true`, applied nothing, read and wrote; and this release migrated and served the same
database again.

The block with `0037` in it was rehearsed whole on a private PostgreSQL filled at this release's own migrations with 200 workspaces, 2,000
accounts and 100,000 items (2026-12-30): back, with 100,000 reminders set, in under 0.1 s; and forward again with `migrate.ts`. Every
row of the accounts and items and the whole schema were then as before. That time v0.20.2 was not started on it; a later run the
same day started its code, not its image, on an empty database taken back with the block: `/health/ready` answered 200. With `0036` and without
`0037` it was rehearsed on one filled at the migrations of v0.20.2 with 2,000 projects and
100,000 items (2026-12-29): forward; back, with 10,000 repeats made on 110,000 days, in under 0.1 s; and forward again. Every row of the
accounts, projects and items and the whole schema were then as before the upgrade, and v0.20.2's migrator found nothing to apply. With
`0035` and without `0036` it was rehearsed with 160,001 projects. Before `0035` it was rehearsed on a private PostgreSQL with the code of v0.20.2, not its image and not on a server, both with the delete and without it:
channels that shared a name before the upgrade, one of them renamed after it to a Turkish name, and items in the trash, a subtree
among them. v0.20.2 then started, read and wrote channels, messages and items; and this release migrated and served the same
database again, the pairs made in between included.

## Kept in this release

- No migration of an earlier release was edited.
- An item in the trash is deleted for good after thirty days by the scheduler's `purge:trash`, every hour, in every workspace (D-508);
  it also runs once when the scheduler of this release first starts.
- The workspace's export leaves the trash out, and its manifest and the command say how many items that is; a person's own holds their items there, with `deleted_at`.
- The account's erasure takes a person off the items in the trash as off the others; the workspace purge empties the table by name.
