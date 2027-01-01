# D-567. The server's administrator makes a workspace for somebody, and reads one workspace's page — amends D-278, D-503

**Context.** The console listed workspaces and changed their quota and modules (D-278). Where not everybody may make a workspace (D-155), whoever may had to make one and then hand it on, being a member of it meanwhile. An administrator who adds a person (D-503) had no way to give them a place to work.

**Decision.**

1. `POST /api/server/workspaces` `{name, slug, ownerEmail}` makes a workspace owned by an account that already exists. That account must be one that may sign in: not erased, not suspended, approved, and with its address proven where its admission asked for that. Any other is refused, as a workspace whose only owner cannot sign in is one nobody can run. The account is named by its address; an address nobody holds says so, which tells the administrator nothing the Users page does not.
2. It is made by the one piece of code that makes a workspace (`createWorkspace`), with what the modules start it with (D-174). The administrator gets no membership and reads nothing inside it. Who may make a workspace of their own (D-155) is not asked: this is the administrator's act, not the owner's.
3. The act is on the server's trail as `server.workspace_created`, with the workspace and its owner. No address is written to a log. A tab of the owner’s that is inside a workspace is told `WORKSPACE_UPDATED` and offers the new one at once. Somebody waiting at `/` with no workspace has no connection to be told over (the socket belongs to a workspace’s shell, and a second one is not opened for this): that page reads the session again when its window takes the focus back, and opens the workspace then. Until it does, it shows what it showed.
4. The same request sent again answers `200` with what the first made, told by the trail: this administrator made it, for this owner, under this name and short name. Any other holder of the short name is `409 WORKSPACE_SLUG_TAKEN`. Two sendings at once take turns on the administrator's lock.
5. `GET /api/server/workspaces/:workspaceId` answers what the list says of one workspace, with up to 50 owners and whether each can sign in. Metadata only, as D-278 has it.
6. No recent sign-in is asked (D-517): the workspace is new and empty, and nobody gains a way into anything.
7. Where the server sends mail, the new owner gets one letter after the workspace is committed, in their language: its name, its address, and that an administrator of their server made it. It goes as the other letters about an account go (D-560): to an address that was proven, so an owner whose address nobody proved gets none; a letter that cannot be made or sent is logged and undoes nothing. The request sent again sends none. The window says a letter goes only where the server sends mail.

**Rejected.** Making an account and a workspace in one step (the person is added first, by D-503's link, so the account's rules stay in one place). Making the administrator a member until the owner arrives (it opens content to them). An idempotency key from the client (the trail already says what was asked and by whom).

**Cost of reversing.** Remove the two routes and the page. The workspaces made are ordinary ones and stay.
