# D-139. Retention, account erasure and content erasure, as built — #83

*Amended by D-356: §5's sign-in is the session's recorded authentication as well as its issuance, so a native handoff keeps its browser's age.*

*Amended by D-225: A channel may keep its history longer than its workspace, never shorter.*

**Context.** D-27 decided the three pieces; building them met edges it is silent on — a thread whose root
is older than the window and whose replies are not, what of a person is theirs beyond `users`, who may
erase, and a process that cannot reach the sockets. D-125 §4 makes them this feature's to decide. A
critique of the first plan found four of its answers wrong; what follows is what survived.

**Decision.**
1. **Retention purges messages, as D-27 says, one by one.** A reply older than the window is
   hard-deleted, and its thread's summary — the reply count and the last reply's time — is recomputed
   from what remains. A top-level message older than the window with no replies left is hard-deleted; one
   that still has younger replies becomes a tombstone (D-9's row change: its words, mentions, pin,
   versions and files go, the row stays to hold the thread) and is deleted the night its last reply goes. I-10's
   "never a message newer than the window" holds, and nothing older survives but an empty row. Age is
   `created_at`, never the id (`MESSAGE_ID_SKEW` lets an id run behind its time). *Rejected:* the thread
   as the unit — one reply a month would keep a whole thread's personal data forever, against D-27 §1's
   wording.
2. **What a purged message added is taken back before it goes**: the unread and mention counters of the
   members it was counted for — the same rule as a delete, set-based and shared with it — and its
   waiting notifications marked read, before the foreign key sets a read position on it to `NULL`.
   Attachments' bytes come off `storage_used_bytes` from the rows the delete returned (I-7 stays exact
   under two runs at once), and their blobs are queued in the same transaction and removed after commit
   — one the store refuses waits for `sweep:deletions` (D-141). `channels.last_message_at` is not
   touched: it only moves forward (SCHEMA §5.1), and if its message went every message went. The
   memberships of a batch's channels are locked first, as every other writer takes them, then the
   messages and a reply's root `SKIP LOCKED` — the purge never waits on a message row, so no reader or
   sender can close a cycle with it — and a reply arriving at that moment either lands first and keeps
   its root, or finds the root gone and is told `404`, on HTTP and on the socket alike.
3. **One audit row per workspace with retention set, per run**, `retention.purged`, actor none, counts as
   strings — written when nothing was purged too. A run with no workspace on retention writes none (the
   trail is a workspace's). No frame: a job has no bus, and an open screen keeps a purged message until it
   reloads.
4. **Retention is set by an owner**, `PUT /api/workspaces/:id/retention`, whole days from 30 to 36500 or
   `null` for forever, audit `retention.changed` with from and to. It is read by an owner only, on its own
   route: the `Workspace` shape is shown to people not yet in it (an invitation's preview).
5. **Account erasure is the person's own act, over HTTP** (`POST /api/me/erase`): the request must come
   from a session signed in within the last fifteen minutes and carry the account's username, typed — the
   one irreversible thing a stolen or forgotten session could otherwise do. In one transaction: the
   `users` columns of D-27 §2 and D-131 (email to an address of the server's own, `erased-<random id>@erased.invalid`, username and display name
   to the reserved `deleted-user-…` made unique as D-38's collision is, `github_id` and the profile
   cleared; addresses of the server's own are refused to everybody, `isOwnAddress`), every session revoked with its address and agent cleared (D-81), push subscriptions,
   pending sign-in links for the old address (under the address's lock, D-138 §7), saved messages and
   notifications deleted. Messages, reactions, memberships, responders and audit rows stay, under the
   anonymised row; every surface shows the person as one localised "deleted user". After commit their
   sockets are ended. The locks are taken in the order every other writer takes them, kept as one
   list in `modules/auth/person-locks.ts` — the sessions, the address's links, the workspaces in id order,
   then the person and their other one-time rows — so a send, a sign-in or a role change at that moment
   takes turns with it. *Amended 2026-12-28 (#2691): what is done in a workspace takes the workspace before anybody it names and
   before anything of theirs*, so giving an item, a project or a field to somebody, bringing them into a channel or deciding
   on what they reported is wholly before their erasure, which then takes them off it, or after it, and is refused as for
   anybody who is no member. The workspace is taken by its *gate*, a transaction's advisory lock of its own
   (`packages/db/src/workspace-gate.ts`), before its row: everybody at work holds it at once, and what ends the workspace or
   somebody's place in it (an erasure, a removal, a departure, a change of access by the directory or an administrator, the deletion
   and the purge) has it alone. After the gate the caller's membership, the workspace and the person named are read again.
   Who wants it alone waits three seconds at most for all the workspaces together, gates and rows, and is then answered `503`, to
   ask again: who comes meanwhile waits behind them with a connection in hand, so a long wait there would be everybody's.
   *Amended 2026-12-31 (#2757): a new message goes through the gate too*, whoever writes it: a person, the schedule, *Send
   now*, a webhook, a repository feed. The first statement it makes anyway tries the gate among its conditions
   (`throughGate`), so nobody pays a round trip for it; where somebody has the gate alone or waits to, it waits its turn with
   no row in hand and asks again what it had read.
   *Amended 2027-01-02 (#3198): what is written of a message that is there goes through the gate too*: an edit, a reaction, a pin,
   a thread resolved, a deletion, a report, a mark of one's own on it, and what the server takes away by itself (the night's purge,
   a content erasure). The query that finds the message tries the gate of its workspace (`holdMessageById`), for no
   round trip more. They had been left out as they name nobody, but their foreign keys lock the workspace and their writer, each only
   once the row is written: an edit held the message and wanted the workspace, a reaction to it held its writer's account and wanted
   the message, and a hand-over of the workspace (D-567) held that and wanted the account. The database ended one of the three, with
   a `500`.
   The row is held `for update` and not `for no key update`, which those keys would not hold up: a message with a file takes the
   counters of its channel's members first and writes the workspace's row last, so it and the removal of one of them would each
   hold what the other waits for. Other places lean on the same order too (who may post in an announcement channel, urgent
   messages, webhooks, the inbox), and none of them is rebuilt for this.
   *Why not the row:* measured with three sessions, one at work, one waiting to end the workspace, one that comes after. On the
   row, held `for key share` or `for share`, the newcomer was let in within 5 ms while the other still waited, and it went on
   waiting after the first was done; so under steady work an erasure waited 30 s and failed. On an advisory lock the newcomer
   waited, and the one who waited first had its turn when the first was done. *Rejected:* trying again after the
   database ended one of the two, which hides an order that is wrong and leaves the erasure to chance.
   *Amended 2027-01-01 (#3183): what ends a person's sessions never waits for one with their row held.* A session may be made
   until the row is held, and its own request holds it and then wants the row. So a session made meanwhile is taken if it is
   free; where it is at work, every lock is let go and taken again in the same order, that session among them
   (`holdSessionsWith`). It holds for every such act: a new password, a way in removed, a new address, a suspension, a denial,
   signing out everywhere and an erasure. An act that cannot have the locks is refused as busy, `503`, with
   nothing changed.
   A GitHub sign-in that read the account before it was
   erased writes nothing back onto the tombstone. *Rejected:* an operator's command — the process has no bus, so the person's open
   sockets would keep receiving every message until their session's natural end; erasing for somebody who
   cannot sign in is a separate issue.
6. **A workspace keeps a live owner.** An erased owner does not count as one — neither for the last-owner
   rule (I-2) nor anywhere else — and the last live owner of a workspace that has another live member
   cannot erase themselves: `409 LAST_OWNER`, naming the workspaces to hand over. Each workspace row is
   locked in id order first, so two owners erasing at once cannot each count the other. A workspace
   left with nobody live in it has its open invitation links revoked, or a newcomer holding one would
   join a workspace nobody could ever own again. *Amended 2026-12-28 (#2527): an owner who cannot sign in does
   not count beside one who can* (D-111), so whoever shares a workspace only with a suspended owner hands it over first. *Amended 2026-12-28 (#2646):
   a workspace whose deletion was asked for does not count*: it is closed to everybody and its clean-up needs no owner,
   and an owner who has erased their account does not take the deletion back, which the dialog says beforehand. The roles are
   read after the workspaces are locked, in a statement of their own, so an account made an owner at that moment counts as one.
   A workspace the person came into while the locks were waited for is locked with the others, all of them again in id order.
   So are those they were in before, and those a company's directory names them to (#2670): either lets them in again.
7. **Content erasure is an operator's command, per workspace** (`bun run erase:content <user>
   --workspace <slug>`; `--all` for a self-hoster who is the controller of every workspace, D-28): every
   message the person wrote there becomes a tombstone through the same set-based rule as a delete, and
   their attachments go with their blobs and bytes. Events, incidents' postmortems and runbooks (D-137 §3)
   are untouched. One `content.erased` audit row per workspace. No frame, as §3. A message another
   transaction holds when its batch runs is not waited for (`SKIP LOCKED`, as the retention purge) but
   counted: the row says `messagesLocked`, the command exits 1 and is run again — unlike the purge, whose
   next night finishes it, an erasure someone asked for may not read as done while words remain.

**Cost of reversing:** none for the data model — no column was added for any of it; what is purged or
erased is gone, which is the point.
