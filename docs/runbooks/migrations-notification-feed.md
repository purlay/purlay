# Runbook: the notification feed's index (`chat/0024`)

What the one migration `chat/0024_notification_feed_index` does to a server's database, what to do before it, how to see that
it worked, and how to go back (D-455). The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment)
("Upgrading and rolling back") and, for a Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand);
this page adds what is particular to this file. It ships in the first release after v0.18.0; the owner applies it.

**Order: the migration first, then the image.** Nothing in the old image depends on the index and the new image works without
it (the feed is only slower), so the order is for safety, not need: apply the file, see it valid, then move the image.

## What runs

One index on `notifications`, no new table, no backfill, no row changed.

| File | Changes | Locks on `notifications` |
|---|---|---|
| `chat/0024_notification_feed_index` | `CREATE INDEX CONCURRENTLY idx_notifications_feed ON notifications (user_id, workspace_id, created_at DESC, message_id DESC, id DESC)` | `SHARE UPDATE EXCLUSIVE` for the build: reads and writes of the table go on |

The file is outside the migrator's transaction (`-- purlay: no-transaction`, D-86), as `chat/0016` is, and sets **no
`lock_timeout`**. A `CONCURRENTLY` build does not block a writer, but it waits for every transaction that began before it to
end, readers included, so a transaction open for minutes makes the build take minutes. On the rehearsal a build with a 10 s
timeout was cancelled behind a read-only transaction that stayed open, leaving an invalid index; without the timeout it waited
28 s for the transaction and finished valid (D-455). The API applies the file as it starts (`MIGRATE_ON_START=true` in the
Dockhand stack), the start waiting for it.

## Measured

Rehearsed on the development PostgreSQL (a laptop, not the stacks' server), a scratch database migrated to the file
before it and filled with one workspace, ten people and 50 000 notifications each (500 000 rows, 67 MB of table); the file's
SQL in `psql`, with no other writer.

| | Result |
|---|---|
| `CREATE INDEX CONCURRENTLY idx_notifications_feed` | 267 ms |
| The index afterwards | 45 MB, valid; 91 bytes a notification |
| `idx_notifications_unread` beside it, one notification in ten unread | 2.9 MB |
| The feed's first page (the real statement), one person with 50 000 notifications | 6.8 ms before, 0.49 ms after |

Behind a read-only transaction that stayed open for 30 s the same build waited 28 s and finished valid. Build time grows with
the table and with the writes that run beside it. Not rehearsed: the stacks' server, a database of production size (the
server's count is not known to this page), and a build under write load. If the start is stopped while the build waits,
nothing is recorded and the next start builds the index again.

## Before the update

1. **Take a dump that rotation will not delete**, as in [the v0.10.2 runbook](../changelog/migrations-0.10.2.md#before-the-release-is-published)
   step 1, named `pre-notification-feed-<time>.dump`.
2. **Count the rows and look for long transactions**; the first sizes the build (about half a second a million rows on the
   laptop, idle), the second is what stretches it, since the build waits for every transaction older than itself:

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -Atc "select count(*) from notifications;"
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '30 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.
3. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.

## Applying the migration first

With the dump taken, run the release's migrator once against the running database while the old image still serves (the
image's entrypoint is `bun`, and it carries the migrator):

```bash
docker run --rm --network <stack>_default --env-file production.env \
  …-api:<release>  packages/db/src/cli/migrate.ts
# … applied chat/0024_notification_feed_index
```

The image is the release's (`…-api:<release>`, as `PURLAY_IMAGE` names it), the `--network` the stack's (`docker network ls`),
and `production.env` the file in the stack's directory on the server that holds the `DATABASE_URL` the API uses (run the
command from that directory, or give the file's full path).

The old image keeps serving while it runs. **Once `chat/0024` is recorded, an older container that restarts does not start**
(`previously applied migration chat/0024_notification_feed_index is missing`, as for every release): move to the new image
now, by changing `PURLAY_IMAGE` and `up -d --wait`, which finds nothing to apply.

Interrupted (the command killed, the connection lost): nothing is recorded and an invalid index may remain. Run the command
again; the file drops it and builds it anew.

## While the build waits

The migrator takes a lock of its own for the whole run (`migrator.ts`, a session advisory lock), and a build that waits behind
a long transaction holds it while it waits. **Any `api` or `scheduler` container that starts meanwhile** (a restart, a
Dockhand update, `up -d`) waits for that lock 120 s, then fails (`another process held the migration lock for 120 s`) and
restarts, and goes on failing until the build ends. So:

- Run the migrator by hand as above, **before** moving the image, and leave the old containers alone until it has finished;
  do not restart them while it waits. A container that is already running is not affected.
- Find and end the long transaction first (step 2 above), so the build does not wait at all.
- If the build is waiting, watch it and, if it waits too long, find what it waits for:

  ```bash
  docker exec <stack>-postgres-1 psql -U purlay -c "select phase, current_locker_pid, lockers_done, lockers_total
    from pg_stat_progress_create_index;"
  docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, wait_event_type, wait_event, now() - xact_start as age, left(query, 60)
    from pg_stat_activity where xact_start is not null and datname = current_database() order by xact_start;"
  docker exec <stack>-postgres-1 psql -U purlay -c "select l.pid, l.mode, l.granted, a.application_name, left(a.query, 60)
    from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' or not l.granted;"
  # the advisory row is the migrator holding its lock; a started container only polls it, so it shows no row
  ```

  `phase` reads `waiting for writers before build` (or `… old snapshots`) with `lockers_done` below `lockers_total` while it
  waits, then `building index: scanning table` with `blocks_done` rising. The oldest `xact_start` is what it waits for; end
  it with `select pg_terminate_backend(<pid>);` if it is yours to end.
- If containers are already looping on the lock, nothing is damaged: end the long transaction, the build finishes, the next
  restart finds it applied. If the migrator was killed, run it again (see above).

## After the update

```bash
docker exec <stack>-postgres-1 psql -U purlay -Atc "select indisvalid from pg_index where indexrelid = 'idx_notifications_feed'::regclass;"
# t
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
```

`t` is the proof; `f` means a build that did not finish, and running the migrator again repairs it.

## Going back

An older image does not start on the migrated database, as for every release (ARCHITECTURE §11 step 5). Two ways.

**A. Restore the dump (the rule, D-86)**, as in [the v0.10.2 runbook](../changelog/migrations-0.10.2.md#going-back-to-v0101), with the
`pre-notification-feed` dump. **Everything written after the dump is lost.**

**B. Take the index away (only with the owner's agreement: an exception to D-86 for this file).** It only adds an index, so
nothing is lost but the feed's speed. Stop `api` and `scheduler`, then, outside a transaction (a `CONCURRENTLY` drop cannot
be in one):

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 \
  -c "drop index concurrently if exists idx_notifications_feed" \
  -c "delete from kysely_migration where name = 'chat/0024_notification_feed_index'"
```

Pin `PURLAY_IMAGE` to the older image and start the stack. Each `-c` is its own statement, so the two are not one
transaction. **The older image starts only when the second has run** (until the row is deleted it refuses to start, as
above): if the command stopped after the drop, run it again, which is safe. Not rehearsed on a server; the same `DROP INDEX
CONCURRENTLY IF EXISTS` is the file's own first statement and ran in the rehearsal above.

## Kept in this release

- No migration of an earlier release was edited; `idx_notifications_unread` and the other indexes stay (D-455).
- One more index is written for each notification made or read; the table's writers are otherwise unchanged.
