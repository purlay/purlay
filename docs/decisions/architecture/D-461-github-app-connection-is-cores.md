# D-461. The GitHub App's connection is the core's, not chat's — amends D-454, D-275

**Decided (2026-12-22, under the owner's mandate for D-454).** D-454 lets Projects open a GitHub issue for its work with a
person's own App token, through the workspace's installation. Both were chat's: the three tables
(`github_app_installations`, `github_user_authorizations`, `github_app_handshakes`) were chat's in `TABLE_OWNERS`, and the
code that reads and writes them was in `features/chat/integrations/github-app.ts` and `github-issues.ts`. Projects could
not reach them by any rule the platform has: its handle cannot name another module's table, and `core-tables.test.ts`
forbids the core to name one. A capability that chat provides would need Projects to list `optional: ['chat']`, and chat
already lists `optional: ['projects']`, which the registry refuses as a cycle (`platform/module-kit/registry.ts`). A port
is a read (D-283 §1), and its writes may only be into the core's own rows, so a port could not hand Projects chat's
handshakes and tokens to write either. The App's settings were already the core's (`server_settings.github_app_*`,
`modules/setup/settings.ts`), and the tables were made by a core migration (`0075_github_app.sql`) with keys only to
`workspaces` and `users`.

**What changed.** A move of ownership, with no migration and nothing on the wire changed:

1. **The three tables are the core's** (`packages/db/src/table-owners.ts`), and their lifecycle classes are unchanged. Chat
   reads `github_app_installations` as a core read (`CORE_READS`): a plain read, in the subquery that picks which links a
   work event updates; nothing locks it. No entry of `CORE_WRITES` is added: chat's issue flow writes
   `github_user_authorizations` only through the core's functions in `access.ts` (a refreshed token kept, a refused one
   forgotten), as it writes the audit trail through `recordAudit`. The six `server_settings.github_app_*` columns leave
   `CORE_COLUMNS_FOR_A_MODULE`, whose cap falls from nine to three: they are the core's App, not chat's.
2. **The code is `apps/api/src/modules/github/`**, the names chat uses opened to every module (`scripts/module-reach.mjs`): `app.ts` (the App's
   status, the installation and the authorization, the trip back), `access.ts` (a person's token, the workspace's
   installation and its token, the repositories both reach), `connection-events.ts`, `erasure.ts` and `sweep.ts`. The code
   is chat's as it was, the same queries, refusals and audit lines. Its erasure is not opened to a module, and `github`,
   a folder of `modules/`, is a name no module may take (`RESERVED_MODULE_IDS`).
3. **The routes are the core's** (`CORE_ROUTES`, `ingress/http/routes/github-app-routes.ts`): `/api/github-app/authorization`,
   `/api/github-app/callback`, `/api/workspaces/:workspaceId/github-app`, `…/github-app/installation` and
   `…/github-repositories`, at the same URLs and with the same bytes; a server with no App answers them as before (`404`
   where there is nothing to connect). `released-manifests.json` excuses chat's manifest for no longer listing them.
4. **The App's webhook stays chat's.** `POST /api/webhooks/github-app` is chat's, as are its deliveries table, its limiter
   and the work it applies. What a delivery says of the connection (an installation removed or suspended, a person's
   authorization revoked) is applied by the core's `applyConnectionEvent`, which chat's receiver calls in its own
   transaction. **A server without chat hears no such event**: an installation removed on GitHub stays connected until an
   owner disconnects it, and what is asked of GitHub through it fails there. A webhook of the core's
   is the step that would close this, and it is not needed until a server runs Projects without chat.
5. **The duties follow the tables**: the core's erasure deletes an erased person's authorization and asks GitHub to revoke it
   after commit, and replaces a personal account's login with the anonymised name (D-256); the core's purge of a deleted
   workspace deletes its installation and handshakes; both exports exclude the three tables as before, now in the core's
   lists; `github_app_handshakes.state_digest` is a collated column of the core's. The expired handshakes are still swept by
   chat's `sweep:github-deliveries`, which calls the core's `sweepGitHubHandshakes`; a server without chat does not sweep
   them, and each is refused when read once its ten minutes are over. That is a known gap, left because moving the sweep
   renames a job and its tests in what is a move of ownership: a server without chat can start a trip
   (the routes are the core's) but has nothing that needs one yet, so the sweep becomes a job of the core's with the first
   thing that does, D-454's issues from work items. Until then the rows it leaves are at most one per trip started,
   each useless after ten minutes.
6. **The audit actions** `integration.app_connected` and `integration.app_disconnected` are the core's
   (`CORE_AUDIT_ACTIONS`), since only the core records them now; the list of every action is the same.

What changes in practice is only what the owner of a route decides: the moved routes take the core's share of the pool, its
deadline and its entitlement, and a chat that is switched off at run time no longer closes them. The web still draws the
GitHub App's settings inside chat's Integrations page.

**Rejected.**

- **A capability chat provides to Projects:** the cycle above, and a port that writes another module's rows (D-283 §1).
- **Projects' own App tables:** a second record of the same installation and the same person's grant, which an owner would
  connect twice and a person authorize twice, and which would drift apart.
- **Moving the webhook too:** the deliveries and the work events it applies are chat's, so the address would be the core's
  receiving mostly chat's events. The connection's events are a function the receiver calls, so a receiver of the core's
  can be added later without changing them.

**Cost of reversing.** Moving them back is the same edits the other way (the owners, the routes, the lifecycle lists, the
manifest exception), with no migration; but D-454's issues from work items need the connection where Projects can reach it.
