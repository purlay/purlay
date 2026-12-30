# Runbook: the migrations of v0.19.0 (the notification feed's index, Fikirler, project fields, an idea's GitHub issue)

What upgrading a server to the release that first carries `chat/0024_notification_feed_index`, `projects/0030_projects_ideas`,
`projects/0031_projects_fields` and `projects/0032_projects_work_item_github` does to its database, what to do
before it, how to see that it worked, and how to go back. The general procedure stays in
[ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back") and, for a Dockhand server, in
[DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page adds what is particular to these migrations, with the
numbers of a rehearsal (2026-12-20). The file name carries the release it was planned for: if it ships in another, rename the
page and the version in the commands below. A later pull request that adds a migration to this release adds its row here.

**Order: the migration first, then the image.** The image that reads the new tables must not run before they exist, so the
migration is applied and seen to have worked, then the image is moved. The owner applies it.

## What runs

Four new migrations, applied in the order of the table. `chat/0024` adds one index to `notifications`; the three of `projects`
create fourteen new tables, empty, with no backfill, and change no existing table. No row is changed.

| File | Changes | Locks on existing tables |
|---|---|---|
| `chat/0024_notification_feed_index` (D-455) | `CREATE INDEX CONCURRENTLY idx_notifications_feed` on `notifications`; its own page, [the notification feed's index](migrations-notification-feed.md), says what it waits for and what to watch | `SHARE UPDATE EXCLUSIVE` on `notifications`: reads and writes go on |
| `projects/0030_projects_ideas` | creates `idea_counters`, `ideas`, `idea_votes`, `idea_followers`, `idea_views`, `idea_notes`, `idea_events` and `idea_work_items`, with their keys and indexes, and the function `idea_steps_are_lines` that a bug's steps are checked by | `SHARE ROW EXCLUSIVE` on `workspaces`, `users` and `work_items`, for the keys that point at them |
| `projects/0031_projects_fields` (D-457) | creates `project_fields`, `project_field_options`, `work_item_field_values` and `work_item_field_choices`, with their keys and indexes | `SHARE ROW EXCLUSIVE` on `projects`, `users` and `work_items`, for the keys that point at them |
| `projects/0032_projects_work_item_github` (D-454) | creates `work_item_github_links` and `work_item_github_operations`, with their keys and indexes | `SHARE ROW EXCLUSIVE` on `users` and `work_items`, for the keys that point at them |

`SHARE ROW EXCLUSIVE` lets reads go on and makes writes to those tables wait until the file commits: a make, change or delete
of a workspace, a project, an account or a work item waits for it. Each `projects` file is one transaction (D-86) with a 10 s
`lock_timeout`; its tables are new, so no row is checked. `chat/0024` is outside the migrator's transaction and sets **no
`lock_timeout`**: the build waits for every transaction that began before it, readers too. The API applies the files as it
starts (`MIGRATE_ON_START=true` in the Dockhand stack).

## Measured

Rehearsed on the development PostgreSQL (a laptop, not the stacks' server), on a copy of a database migrated to the file
before it and filled with 200 workspaces, 5,000 projects and 100,000 work items; the file's SQL in `psql`, in a transaction,
rolled back.

| | Result |
|---|---|
| The whole of `0030` | 24 ms |
| Locks `0030` holds until the commit | `workspaces`, `users`, `work_items`: `ShareRowExclusiveLock` (and `AccessShareLock` on each) |
| The whole of `0031` (2026-12-20, the same volume, on a private PostgreSQL a laptop runs) | 12 ms |
| Locks `0031` holds until the commit | `projects`, `users`, `work_items`: `ShareRowExclusiveLock` (and `AccessShareLock` on each) |
| The whole of `0032` (2026-12-22, on a private PostgreSQL a laptop runs, filled with 200 workspaces, 2,000 accounts and 100,000 work items; twice) | 8 ms |
| Locks `0032` holds until the commit | `users`, `work_items`: `ShareRowExclusiveLock` (and `AccessShareLock` on each) |

Not rehearsed: this apply step as written, the stacks' server, a database of production size, and a long transaction holding a
write lock on `workspaces`, `projects`, `users` or `work_items` while it runs (expected, as for v0.10.3: the start waits 10 s, fails on its
lock timeout, records nothing, and the next start applies it).

## Before the update

1. **Take a dump that rotation will not delete**, as in [the v0.10.2 runbook](../changelog/migrations-0.10.2.md#before-the-release-is-published)
   step 1, named `pre-<release>-<time>.dump`.
2. **Note the running image**, so going back can pin it: `docker inspect <stack>-api-1 --format '{{.Config.Image}}'`.
3. **Look for long transactions.** One older than 10 s that has written `workspaces`, `projects`, `users` or `work_items` makes the start
   fail and retry:

   ```bash
   docker exec <stack>-postgres-1 psql -U purlay -c "select pid, state, now() - xact_start as age, left(query, 60)
     from pg_stat_activity where xact_start < now() - interval '10 seconds' order by xact_start;"
   ```

   None is normal. Let one finish, or end it with `select pg_terminate_backend(<pid>);`.
4. **For `chat/0024`, look for any transaction older than 30 s**, whatever it read or wrote, and count the notifications, as in
   [its runbook](migrations-notification-feed.md#before-the-update) step 2. While its build waits, the migrator holds its lock,
   so do not restart a container ([While the build waits](migrations-notification-feed.md#while-the-build-waits)).

## Applying the migration first

With the dump taken and no long transaction, run the release's migrator once, against the running database, while the
previous release still serves (the image's entrypoint is `bun`, and it carries the migrator):

```bash
docker run --rm --network <stack>_default --env-file production.env \
  …-api:<release> packages/db/src/cli/migrate.ts
# … applied chat/0024_notification_feed_index
# … applied projects/0030_projects_ideas
# … applied projects/0031_projects_fields
# … applied projects/0032_projects_work_item_github
```

The image is the release's (`PURLAY_IMAGE` names it), the `--network` the stack's (`docker network ls`), and `production.env`
holds the `DATABASE_URL` the API uses. The previous release keeps serving while it runs: it reads none of the new tables, and
its writes to `workspaces`, `projects`, `users` and `work_items` wait the milliseconds each `projects` file takes. **Once
`chat/0024` is recorded, a container of the previous release that restarts does not start** (`previously applied migration
chat/0024_notification_feed_index is missing`, below): move to the release's image now, by changing `PURLAY_IMAGE` and
`up -d --wait`, which finds nothing to apply. Without this step, `MIGRATE_ON_START=true` applies the files as the new API
starts, which is the same SQL under the same lock timeouts.

## After the update

```bash
docker logs <stack>-api-1 2>&1 | grep 'migrations are current'
# … "applied":["chat/0024_notification_feed_index","projects/0030_projects_ideas","projects/0031_projects_fields",
#    "projects/0032_projects_work_item_github"] …
docker exec <stack>-postgres-1 psql -U purlay -Atc "select indisvalid from pg_index where indexrelid = 'idx_notifications_feed'::regclass;"
# t
docker exec <stack>-postgres-1 psql -U purlay -Atc "select count(*) from ideas; select count(*) from project_fields;
  select count(*) from work_item_github_links; select count(*) from work_item_github_operations;"
# 0
# 0
# 0
# 0
```

If the API restarts in a loop with `migrating on start failed at projects/0030_projects_ideas` (or `0031_projects_fields`, or
`0032_projects_work_item_github`) and `could not get a lock it
needs in time`, step 3 above is the cause. Nothing is half-applied; end the long transaction and it finishes on the next
restart.

## Going back

The previous release does not start on the migrated database (`corrupted migrations: previously applied migration
chat/0024_notification_feed_index is missing`, as for every release, ARCHITECTURE §11 step 5). There are two ways back.

**A. Restore the dump (the rule, D-86, ARCHITECTURE §11 step 6)**, exactly as in
[the v0.10.2 runbook](../changelog/migrations-0.10.2.md#going-back-to-v0101), with the dump taken before and the previous image pinned.
**Everything written after the dump is lost.**

**B. Take the change back (only with the owner's agreement: an exception to D-86).** Possible because every file only adds.
**All four have to be taken back: while any one of them stays recorded, the previous release does not start.** **It deletes every idea, decision, vote, follow, note and history line, every project field, option and value, and which
GitHub issue or pull request each item has and every attempt to open one**, which exist nowhere else; the work items made from
ideas, the items that held values, and the issues on GitHub stay. Take an export of what is to be kept
first: the workspace's export holds the fields from the API that first writes them, the ideas from the API of Fikirler. The
reversing SQL is the one in each file's header, the newest file first:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop table if exists work_item_github_operations;
  drop table if exists work_item_github_links;
  delete from kysely_migration where name = 'projects/0032_projects_work_item_github';
  drop table if exists work_item_field_choices;
  drop table if exists work_item_field_values;
  drop table if exists project_field_options;
  drop table if exists project_fields;
  delete from kysely_migration where name = 'projects/0031_projects_fields';
  drop table if exists idea_work_items;
  drop table if exists idea_events;
  drop table if exists idea_notes;
  drop table if exists idea_views;
  drop table if exists idea_followers;
  drop table if exists idea_votes;
  drop table if exists ideas;
  drop table if exists idea_counters;
  drop function if exists idea_steps_are_lines(text[]);
  delete from kysely_migration where name = 'projects/0030_projects_ideas';
  commit;"
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 \
  -c "drop index concurrently if exists idx_notifications_feed" \
  -c "delete from kysely_migration where name = 'chat/0024_notification_feed_index'"
```

The second command takes `chat/0024` back, the oldest, so last; it stays outside the transaction because a `CONCURRENTLY` drop
cannot be in one ([its runbook](migrations-notification-feed.md#going-back)). Stop `api` and `scheduler` first, run both, pin
`PURLAY_IMAGE` to the previous release, and start the stack. If either stops part way, run it again, which is safe. What is
lost: every idea and everything hanging on it, every field and its values, every item's GitHub link and attempt, and the
notification feed's speed. No item, project or view is otherwise changed. Both commands' SQL ran on a development PostgreSQL
with empty tables (2026-12-22), after which v0.18.0's migrator found nothing to apply; not rehearsed on a server. Each `projects` file's
reversing SQL is run by its migration's test (`projects-migration.integration.test.ts`), which then applies the file anew.
`0031`'s keys lean on the projects' key `0029` made: undoing `0029` needs `0031` undone first.

## Kept in this release

- No migration of an earlier release was edited.
- The tables of Fikirler are in the workspace's export from the API that first writes them (`apps/api/src/features/projects/
  export.ts`), each person's seen marks excepted; a person's own export holds the ideas and notes they wrote and their votes,
  follows and seen marks (`personal-export.ts`). The account's erasure deletes a person's votes, follows and seen marks and leaves what they wrote or decided under the
  anonymised account (`TABLE_LIFECYCLE`); the workspace purge empties every table by name.
- The four tables of project fields are in the workspace's export, and in no person's own (D-457: a value is the project's).
  The account's erasure leaves a field's maker and a person value under the anonymised account; the workspace purge empties
  every table by name.
- An item's GitHub link is in the workspace's export and in no person's own; the attempts to open an issue are in neither, and
  are swept thirty days after their last change by projects' `sweep:github-operations` worker (D-454). The account's erasure
  leaves the link's maker and an attempt's actor under the anonymised account; the workspace purge empties both tables by name.
