# D-569. The server's administrator suspends a workspace with a reason, and lifts it — amends D-242, D-278, D-567, D-568

**Decided (2027-01-02, #2518).** A server's administrator could suspend an account, and could do nothing about a workspace but wait for its owner. Closing one has to be whole at once for everybody in it, and has to leave everything there as it was, since it may be lifted tomorrow.

**What changed.**

1. **The act.** `POST /api/server/workspaces/:workspaceId/suspend` `{reason}`, 1 to 200 characters that are not all blanks, and `…/restore`. The reason stands on the row with when and by whom, and goes with the lift. Asked twice is asked once: the second changes and records nothing, and the first reason stays. Nobody is mailed.
2. **Who is refused, and how.** Everybody in it, its owner too, on every route that names the workspace: `403 WORKSPACE_SUSPENDED` with `workspaceId`, `suspendedAt` and `reason`. The guard reads it in the statement that reads the membership, so no request asks the database more than before, and refuses only once the membership is known and a guest's access is live. A stranger, a guest whose time is over and a session limited to another company's workspace are told what they are told of an id of nothing.
3. **Where a door names something inside** (a channel, a message, a file, a report), it is not there: the same `404` as for a stranger. Where a door acts for somebody else (an invitation opened, a sign-in through the company), the reason is not handed on.
4. **Who reads the reason**: everybody in it, guests too, at the door and in `suspendedWorkspaces` of `GET /api/me`; and the console. Neither trail holds it, nor does a log: a reason may name people, and a trail is never erased.
5. **The owner** cannot export it, delete it or leave it while it is suspended. A deletion asked for before can be taken back, and the workspace is then suspended as it was. A person's own export still holds what they wrote there. Who owns it is counted as before: its last owner cannot erase their account, and it is handed over (D-567) only where no owner can sign in.
6. **The order.** The administrators' lock, their session asked again, the workspace alone (`auth/person-locks.ts`), the administrator asked again, then the row and both trails. So whoever was at work in it has ended, and whoever waited asks again and is refused; where the work does not end within three seconds the act is answered `503 DATABASE_UNAVAILABLE` and has done nothing. What the gate does not hold, as at a deletion, is a request that passed the guard before and does not ask again at its writing: it may still land just after. That is harmless, so nothing more is held for it: it is one request, which its person was allowed a moment earlier; nobody reads what it wrote until the lift; an invitation made so opens nothing meanwhile; and the next request is refused. What would outlive the suspension otherwise, a change of who is in the workspace, of its owners or its deletion, does wait and is refused.
7. **The open connections.** After the commit every subscription to a channel of it ends, and each member is told `WORKSPACE_UPDATED`, at both acts. The sockets stay: a session may be at work in other workspaces.
8. **Neither act asks for a recent sign-in.** It is as D-517 says (rule 2): what takes access away or gives it back does not wait. Neither opens a way in to anybody who had none.
9. **`workspace-standing.ts` tells its questions apart now** (D-568): `openWorkspace` is not suspended; `existingWorkspace` may be; `suspendedWorkspace` is for what waits; `retainableWorkspace` is open, and not lifted within the last seven days, so that what fell due meanwhile is not removed by the first hourly run.
10. **Whoever catches the guard's refusal decides on both codes** (`refusesTheWorkspace`), and a test reads the source for one that names the one without the other. A letter about what was missed waits; an export cut off says `WORKSPACE_SUSPENDED`.
11. **What is still owed is a list in the code** (`testing/suspension-doors.ts`), by the part of #2518 that brings it. Its test reads the jobs, the workers, the repeating timers and the frames from the source, so a new one fails until it is decided. `bun run release` refuses while one is owed: with half of it a reminder would be deleted while nobody can read it. Nothing in the web offers the act until then.
12. **What runs by itself stands still.** A scheduled message and a reminder wait; a message whose time passed meanwhile is
    not sent at the lift, since its words may be for a day long gone: it fails with `WORKSPACE_SUSPENDED` and its author may
    send it. That is its reason also where the session that
    scheduled it ran out meanwhile. A reminder that fell due meanwhile is told after the lift, also where the session it was
    set in merely ran out: its row is still there, unrevoked and no company's. Where the data cannot say how it ended
    (revoked, a company's, or the row is gone, as the hourly sweep of expired sessions leaves it) the reminder is neither
    told nor deleted and stays in its person's list, as does one that cannot be opened without a session (D-310). An ended
    guest's reminder is not touched in the week after the lift. No urgent repeat, item, item reminder, date check, return or outgoing webhook; no push. Incoming webhooks and
    feeds are not found. The directory is answered `503`, to a read as to a change, so that it asks again. Nothing is removed
    by age, the sweep of ended guests included: an owner has the week after the lift to extend one. A report's letter goes to
    the server's administrator alone. The modules' workers ask once more behind the workspace's gate, in `inWorkspace`, as do the
    claim of a reminder and of a scheduled message and each removal of a night: in a statement of its own once the gate is
    got, since one statement reads one snapshot, taken before it. One query more for each act, none for a quiet night. Going on: facts already in the outbox and what they tell, and the GitHub App's deliveries,
    which GitHub does not send twice.

**In the database** (0148): six nullable columns on `workspaces`. Two of them (`console_deletion_at`, `console_deletion_by`) are for the administrator's own deletion, which comes later, so that the table is changed once.

**Rejected.** *The same `404` for its people too*: they would think their work was gone, and write to somebody who cannot help. *`deleted_at` with another meaning*: the purge would erase it. *Ending every session of its members*: they may be in other workspaces. *Asking for the suspension in a second statement*: it is one more on every request there is. *Keeping the reason on the trail*: see 4.

**Cost of reversing.** Lift every suspended workspace, then remove the two routes, the refusal and the field of `GET /api/me`; the columns may stay, empty. The release before this one reads none of them: beside it, or after going back to it, a suspended workspace is open.
