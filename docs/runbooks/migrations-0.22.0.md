# Runbook: the migrations of v0.22.0 (a workspace's own saved views, the due order of its items, letters about waiting accounts, the last sign-in by each way, changes of address that wait, passkeys, suspended workspaces)

What upgrading a server to the release that first carries `0144_waiting_accounts`, `0145_last_sign_in`, `0146_email_changes`,
`0147_passkeys`, `0148_workspace_suspension`, `projects/0038_projects_workspace_views` and `projects/0039_projects_due_order_index` does to its database, and how to go
back. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back") and, for a
Dockhand server, in [DEPLOY.md](../DEPLOY.md#on-a-server-managed-with-dockhand); this page adds what is particular to these migrations. The
file name carries the release it was planned for: if it ships in another, rename the page and the version below. A later pull request
that adds a migration to this release adds its row here.

## What runs

| Migration | What it does | Locks |
| --- | --- | --- |
| `0144_waiting_accounts` (D-559) | adds four columns to `users`: three nullable, one with a constant default; no row is rewritten | `ACCESS EXCLUSIVE` on `users`, for milliseconds, waiting at most ten seconds |
| `0145_last_sign_in` (D-562) | adds a nullable column to `accounts` and one to `users`; no row is rewritten | `ACCESS EXCLUSIVE` on `accounts`, then on `users`, never both at once, for milliseconds, waiting at most ten seconds for each |
| `0146_email_changes` (D-565) | makes `email_changes`, empty, with its keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `users` and `sessions`, for milliseconds, waiting at most ten seconds for each |
| `0147_passkeys` (D-566) | makes `passkeys`, empty, with its keys and index, and lets `session_authentication_evidence.method` say `passkey`; no row changes | `SHARE ROW EXCLUSIVE` on `users`, and `ACCESS EXCLUSIVE` on `session_authentication_evidence` for the replaced check (`NOT VALID`, no row read), for milliseconds; then `SHARE UPDATE EXCLUSIVE` while its rows are read: sign-ins go on. Each waits at most ten seconds |
| `0148_workspace_suspension` (D-569) | adds six nullable columns to `workspaces`, two checks, two keys to `users` and two small indexes; no row is rewritten | `ACCESS EXCLUSIVE` on `workspaces` for the columns and `SHARE ROW EXCLUSIVE` on `users` for the keys, for milliseconds, waiting at most ten seconds for each; then `SHARE UPDATE EXCLUSIVE` while the rows are read and the indexes built: reads and writes go on |
| `projects/0038_projects_workspace_views` (D-547) | makes `workspace_saved_views`, empty, with its keys and indexes; no existing table changes | `SHARE ROW EXCLUSIVE` on `workspaces` and `users`, for milliseconds, waiting at most ten seconds for each |
| `projects/0039_projects_due_order_index` (D-550) | `CREATE INDEX CONCURRENTLY` of `idx_work_items_workspace_due` over every item; no row changes | `SHARE UPDATE EXCLUSIVE` on `work_items`: reads and writes go on |

`0146` and `0038` run in the migrator's transaction: refused a lock in ten seconds, either leaves nothing behind and runs again at the next
start. No row is read or changed, so the size of the database does not matter. The previous release knows nothing of `email_changes`; a session
it ends takes the change that waits with it, by the table's key.

`0147` runs outside the migrator's transaction too, and every statement of it can run again. While its `ACCESS EXCLUSIVE` lock on
`session_authentication_evidence` is waited for, behind a transaction that uses the table, whoever comes after waits as well, reads too, for
at most `lock_timeout` (ten seconds). The previous release offers no passkeys and
does not know the table: an account it erases keeps its keys until the next hourly sweep of the new one, and it may refuse to remove a
provider from an account that a passkey would still open.

`0148` runs outside it as well, and every statement of it can run again. The previous release does not read the columns: **suspend
nothing until every node runs the new one**, for a node of the old one lets everybody into a suspended workspace.

`0144` and `0145` run outside the migrator's transaction: refused a lock in ten seconds, either can run again at the next start, and the size of
`users` and `accounts` does not matter. While the previous release still serves beside the new one, a sign-in through it leaves no last
sign-in; nothing else differs.

`0039` runs outside it and reads every item: 37 ms for 50,000 on a laptop, 2.9 MB. Its build waits for every transaction that began
before it, and waiting blocks nobody; while it waits, do not restart the container, for the migrator holds its lock. A build cut off
is dropped and built again by the next start.

**Order: the migration first, then the image**, as at every upgrade. With `MIGRATE_ON_START=true` the new API applies it itself and is
not ready until it has.

## How to see that it worked

```bash
docker exec <stack>-postgres-1 psql -U purlay -c "select to_regclass('workspace_saved_views'), count(*) from workspace_saved_views"
```

The table's name, and `0` until somebody keeps a view.

```bash
docker exec <stack>-postgres-1 psql -U purlay -c "select indexrelid::regclass, indisvalid from pg_index where indexrelid = to_regclass('idx_work_items_workspace_due')"
```

The index's name and `t`. An `f` was cut off in its build, and the next start builds it again.

## Going back

**Once one of these files is recorded, the previous release is not ready**: its `/health/ready` answers 503, and a container of it that
restarts does not start. So going back takes all seven away. **List the suspended workspaces first**: the previous release opens every one of them, and the
reasons are lost with the columns.

```bash
docker exec <stack>-postgres-1 psql -U purlay -c "select slug, suspended_at, suspension_reason from workspaces where suspended_at is not null"
```

A workspace that must stay closed has to be closed another way before the previous release starts, by suspending the accounts of its members. Passkeys are lost with their table, and the check keeps `passkey`: sessions
already opened by one would break the narrow check, and `0147` runs again over the wide one. A change of address that waits is given up, and its link opens nothing; an address changed already stays. The views people kept over the whole workspace are lost with their table, which
cannot be undone but from the dump, and so are which administrators turned the letters about waiting accounts off and when accounts were decided on, and when each way last signed in; no project's view, project or item changes, and nothing is lost with the index.

Stop `api` and `scheduler`, run it, pin `PURLAY_IMAGE` to the previous release, and start the stack:

```bash
docker exec <stack>-postgres-1 psql -U purlay -v ON_ERROR_STOP=1 -c "begin;
  set local lock_timeout = '10s';
  drop index if exists idx_work_items_workspace_due;
  drop table if exists workspace_saved_views;
  drop table if exists email_changes;
  drop table if exists passkeys;
  alter table workspaces drop column if exists suspended_at, drop column if exists suspended_by,
    drop column if exists suspension_reason, drop column if exists suspension_lifted_at,
    drop column if exists console_deletion_at, drop column if exists console_deletion_by;
  alter table users drop column if exists waiting_letters, drop column if exists waiting_letter_at,
    drop column if exists waiting_told_until,
    drop column if exists admission_decided_at, drop column if exists email_sign_in_at;
  alter table accounts drop column if exists last_sign_in_at;
  delete from kysely_migration where name in ('0144_waiting_accounts', '0145_last_sign_in', '0146_email_changes', '0147_passkeys', '0148_workspace_suspension', 'projects/0039_projects_due_order_index', 'projects/0038_projects_workspace_views');
  commit;"
```

It is one transaction: if a statement is refused, nothing has changed. `projects-migration.integration.test.ts` rehearses each migration
on a database of the release before it: forward, back with views there, and forward again, with every account and workspace as before.
