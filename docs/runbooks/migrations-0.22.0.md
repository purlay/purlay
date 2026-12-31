# Runbook: the migration of v0.22.0 (a workspace's own saved views)

What upgrading a server to the release that first carries `projects/0038_projects_workspace_views` does to its database, and how to go
back. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back") and, for a
Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page adds what is particular to this migration. The
file name carries the release it was planned for: if it ships in another, rename the page and the version below. A later pull request
that adds a migration to this release adds its row here.

## What runs

| Migration | What it does | Locks |
| --- | --- | --- |
| `projects/0038_projects_workspace_views` (D-547) | makes `workspace_saved_views`, empty, with its keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `workspaces` and `users`, for milliseconds, waiting at most ten seconds for each |

It runs in the migrator's transaction: refused a lock in ten seconds, it leaves nothing behind and runs again at the next start. No row
is read or changed, so the size of the database does not matter.

**Order: the migration first, then the image**, as at every upgrade. With `MIGRATE_ON_START=true` the new API applies it itself and is
not ready until it has.

## How to see that it worked

```bash
docker exec <stack>-postgres-1 psql -U purlay -c "select to_regclass('workspace_saved_views'), count(*) from workspace_saved_views"
```

The table's name, and `0` until somebody keeps a view.

## Going back

An older image never reads the table. Two things follow of leaving it there: its rows wait, unseen, for the server to come forward
again, and an account erased meanwhile keeps its personal views, which the older image does not know to delete. **To stay on the older
image, take the table away**; the views people kept over the whole workspace are then lost, which cannot be undone but from the dump.
No project's view, project or item changes.

Stop `api` and `scheduler`, run it, pin `PURLAY_IMAGE` to the previous release, and start the stack:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop table if exists workspace_saved_views;
  delete from kysely_migration where name = 'projects/0038_projects_workspace_views';
  commit;"
```

It is one transaction: if a statement is refused, nothing has changed. `projects-migration.integration.test.ts` rehearses the migration
on a database of the release before it: forward, back with views there, and forward again, with every account and workspace as before.
