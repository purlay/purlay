# D-567. The server's administrator makes a workspace for somebody, and reads one workspace's page — amends D-278, D-503

*Amended by D-568: which workspaces its acts reach is asked in one file, as `existingWorkspace`.*
*Amended by D-569: a suspended workspace is handed over as any other, and stays suspended.*

**Context.** The console listed workspaces and changed their quota and modules (D-278). Where not everybody may make a workspace (D-155), whoever may had to make one and then hand it on, being a member of it meanwhile. An administrator who adds a person (D-503) had no way to give them a place to work.

**Decision.**

1. `POST /api/server/workspaces` `{name, slug, ownerEmail}` makes a workspace owned by an account that already exists. That account must be one that can sign in: not erased, not suspended, approved, its address proven where its admission asked for that, and something signs in to it (rule 8). Any other is refused, as a workspace whose only owner cannot sign in is one nobody can run; one that may sign in and has nothing to do it with is told apart (`no-way-in`), since a password link (D-503) can mend that. The account is named by its address; an address nobody holds says so, which tells the administrator nothing the Users page does not.
2. It is made by the one piece of code that makes a workspace (`createWorkspace`), with what the modules start it with (D-174). The administrator gets no membership and reads nothing inside it. Who may make a workspace of their own (D-155) is not asked: this is the administrator's act, not the owner's.
3. The act is on the server's trail as `server.workspace_created`, with the workspace and its owner. No address is written to a log. A tab of the owner’s that is inside a workspace is told `WORKSPACE_UPDATED` and offers the new one at once. Somebody waiting at `/` with no workspace has no connection to be told over (the socket belongs to a workspace’s shell, and a second one is not opened for this): that page reads the session again when its window takes the focus back, and opens the workspace then. Until it does, it shows what it showed.
4. The same request sent again answers `200` with what the first made, told by the trail: this administrator made it, for this owner, under this name and short name. Any other holder of the short name is `409 WORKSPACE_SLUG_TAKEN`. Two sendings at once take turns on the administrator's lock.
5. `GET /api/server/workspaces/:workspaceId` answers what the list says of one workspace, with up to 50 owners and whether each can sign in. Metadata only, as D-278 has it.
6. No recent sign-in is asked (D-517): the workspace is new and empty, and nobody gains a way into anything.
7. Where the server sends mail, the new owner gets one letter after the workspace is committed, in their language: its name, its address, and that an administrator of their server made it. It goes as the other letters about an account go (D-560): to an address that was proven, so an owner whose address nobody proved gets none; a letter that cannot be made or sent is logged and undoes nothing. The request sent again sends none. The window says a letter goes only where the server sends mail.

**Hand over (added with #2518).**

8. `POST /api/server/workspaces/:workspaceId/owner` `{userId}` makes a member an owner **only while no owner can sign in**.
   Whether somebody can is one answer wherever an owner is counted: the console's list, a workspace's page, the users page's
   sole ownerships, the members offered, the act itself, a workspace made for somebody and the rule that the last owner
   stays (I-2), which reads it under the owners' rows. It is: the
   account may (not erased, not suspended, approved, its address proven where asked) and something signs in to it, by the rule
   about the ways in (D-507) or by that workspace's own company sign-in (D-309): a binding to a connection that is open, or an
   account its directory made that has yet to sign in.
9. The new owner is a full member who can sign in, not a guest and never the acting administrator. Former owners keep their
   place and role: they cannot act, and whoever becomes able to again is an owner beside the new one.
10. It asks a recent sign-in (D-517), since it decides who reaches what is inside. All of it is asked again in one transaction,
    with the administrators' lock, the workspace alone, and the rows of the owners and the chosen member held for update, so a
    suspension lifted, a password given or a member removed at that moment is seen. The same request sent again writes nothing.
11. It is on both trails (`server.workspace_handed_over`, `workspace.handed_over`). The new owner's open tabs are told
    `WORKSPACE_UPDATED`. Where the server sends mail, the new owner gets a letter with the way to it, and each former owner one
    with nothing to open, suspended or not; both to proven addresses only.
12. The members offered are read when the window opens: name, address and role, in pages. Nothing else of the inside is read.
    A member the company's directory alone keeps is not offered, since their role is not changed from here: sent anyway, the
    server answers as a role change does (`WORKSPACE_MEMBERSHIP_MANAGED`, D-200 §6). The members are asked about 500 at a
    time whatever the page's size, so a page past thousands with no way in costs a few steps.

**Rejected.** Making an account and a workspace in one step (the person is added first, by D-503's link, so the account's rules stay in one place). Making the administrator a member until the owner arrives (it opens content to them). An idempotency key from the client (the trail already says what was asked and by whom).

**Cost of reversing.** Remove the two routes and the page. The workspaces made are ordinary ones and stay.
