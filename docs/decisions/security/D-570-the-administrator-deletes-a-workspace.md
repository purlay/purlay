# D-570. The server's administrator asks for a workspace's deletion, and takes their own request back — amends D-242, D-278, D-517, D-569

**Decided (2027-01-02, #2518).** A server's administrator could close a workspace (D-569) and not be rid of one: only its
owner could have it erased. Where no owner will, or may, the operator had SQL. Erasing is the one act here that cannot be
undone after its week, so it is the owner's own deletion, asked by somebody else, and not a second one.

**What changed.**

1. **The act.** `POST /api/server/workspaces/:workspaceId/deletion` `{confirm}`, the workspace's name typed as for an owner,
   and `DELETE` to take it back. One piece of code does both deletions (`modules/workspaces/deletion.ts`), taking who asks as
   its authority: the same week, the same purge, the same closing of the workspace at once.
2. **A recent sign-in to ask** (an act of D-517's list): it ends in an erasure, and it is done by somebody who lives nowhere
   in what is erased. Suspending and lifting do not ask (D-569), nor does taking it back, which only gives back what was there.
3. **Who takes it back.** Any owner who can sign in, as their own; one who cannot (a suspended account, or a sign-in by the
   company alone, which closes with the workspace) asks the administrator, and the letter says so.
   An administrator only what an administrator asked for, whichever of them;
   an owner's own request answers `403 FORBIDDEN`, `details.reason` `owner-asked`.
4. **Whose it is** is the row's `console_deletion_at` standing equal to `deleted_at`, both written from one instant
   (`administratorsDeletion`, `platform/workspace-standing.ts`). Not a flag: the release before this one writes and clears
   `deleted_at` without knowing of it, and an owner's later request would pass for the administrator's.
5. **Asked when it was asked already** answers the first date, records nothing and writes to nobody, and it stays whose it was.
6. **A suspended workspace** can be deleted by an administrator (its owner still cannot, D-569), and taken back is suspended as
   it was, with its reason. The purge empties the suspension, and who asked for the deletion, with everything else: the reason may name people, and the tombstone
   keeps only what the trails need.
7. **Each owner is written to** once the request is committed, where their address is proven: that an administrator asked, the
   day after which it is erased, in the workspace's zone, and that an owner takes it back where they sign in. A suspended
   account is written to as well: what is theirs is going. Nobody else is written to, none at a suspension or its lift, and a
   letter that cannot be posted undoes nothing.
8. **Both trails**: the workspace's `workspace.deletion_requested` and `…_cancelled` with `by: administrator`, and the server's
   `server.workspace_deletion_requested` and `…_cancelled`, naming who.
9. **The order** is `auth/person-locks.ts`': the administrators' lock and their session, the workspace alone, the administrator
   asked again. So a hand-over, a second administrator, an owner asking at that moment and an erasure each come wholly before
   or wholly after.
10. **A last owner may erase their account while it waits** (D-242, D-139 §6), and the administrator's request is then the only
    one left that can be taken back. It is: the workspace comes back with no owner who can sign in, which the console says and a
    hand-over mends (D-567). With nobody live left in it, its open invitation links are closed, as the erasure closes those of a
    workspace it leaves to nobody.

**Read by the console**: `deletion` of `ServerWorkspace`, `{ purgeAt, started, by }`, where `by` is the owner's side unnamed, or
the administrator with their name while their account stands.

**Rejected.** *An administrator erasing at once*: one slip loses a team's history. *Taking back any deletion*: an owner who
wants it gone would not have that. *A boolean column*: see 4. *Refusing to take back what has no owner left*: everybody else
in it would lose their work to somebody else's departure.

**Cost of reversing.** Remove the two routes and the act of D-517's list; a deletion asked for meanwhile goes on as any
other, and any owner takes it back. The two columns may stay, unread.
