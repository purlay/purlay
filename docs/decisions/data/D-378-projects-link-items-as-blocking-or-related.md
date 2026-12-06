# D-378. Projects link items as blocking or related and an item cannot finish over an open blocker

**Decided (the owner, 2026-12-04).** The owner approved the migration of plan G2 (Dependencies): one table, `projects/0024`, with
`work_item_links` and its kind type, and the backend that holds design §6.12 and §6.29. This records how the API holds it; the
panel, the chips, the filter and the dashboard's widget are the web's (G2.5–G2.7).

**What changed.**

- **A link** is `blocks` (the source blocks the target, which cannot reach a done status while the source is open) or
  `relates` (a pointer for people, stored the smaller id first). One link per pair of items, whatever the kind and the
  direction (a unique index on the pair's least and greatest id; `409 LINK_EXISTS` naming it); never to itself; never across
  workspaces (both ends carry the workspace by the item's composite key); gone with either item. Links cross projects within a
  workspace, and an item in no project may be linked.
- **No cycle in the wait graph**: the `blocks` edges, blocker to blocked, and every child to its parent. A `blocks` link between
  an item and its own ancestor or descendant is `400`; one that would close a cycle is `409 LINK_CYCLE` with the path from the
  link's target round to its source (`{ id, key, title }`, at most ten); a parent change runs the same walk. The walk is one
  recursive statement over node ids de-duplicated by `UNION`, bounded at `WAIT_GRAPH_VISIT_MAX` (20 000) items, past which the
  link is `409 WAIT_GRAPH_TOO_LARGE`; the path is rebuilt only when a cycle is found. Measured: the walk at the bound, a chain
  of 20 002 items, is about 50 ms in the database, by `(source_id, kind)`.
- **Limits**: fifty links an item (both directions and kinds), a hundred thousand a workspace (`409 LINKS_LIMIT`).
- **The lock order** (`lock-order.ts`): a link's write takes the workspace's row, then the one or two projects of its items by
  id for share, then its two items for key share, deepest first and then by id; the link's row last. The workspace's row is
  what makes two links that would close a cycle only together take turns (fifty rounds with real commits).
- **Who.** Any member who sees both items makes or removes a link (removing a `blocks` link: amended below); a guest reads them and writes none (D-371). **Departure from
  the spec, by the owner's brief:** the spec let a link be made into an archived project; the brief freezes an archived project
  as D-371 does, so a link with an item of an archived project at either end is neither made nor removed (`409
  PROJECT_ARCHIVED`, before the body is read). A link it already holds stays, still blocks, and is named "archived".
- **A blocked item cannot finish.** After the gate (§6.11), a change that finishes an open item while one of its blockers is
  open is `409 BLOCKED_BY_OPEN_ITEM` with the first three blockers by due day, their count, and whether the caller may finish it
  anyway. The lead of the project it is in, or whoever holds `projects.override-block` (owner, admin), finishes it with
  `override: { reason }`: the reason is an `override_reason` comment, not counted and never edited or deleted alone, and the
  trail records `work_item.block_overridden` with the blockers and the comment by id. The check takes no lock on the blockers
  (amended below: it holds the links).
  `override` on a change that finishes nothing blocked is ignored.
- **The say is where the item is (amended 2026-12-05 for audit F1, at the owner's word: least privilege, decided on the
  server).** The first text gave it to the lead of the project the item *ends in*, so the lead of project X could finish a
  blocked item of project Y over Y's lead, by moving and finishing it in one change, or moving it first. Authority now comes
  from where the item is when the change is asked: the override is weighed against the project the item is in before the
  change (an item in no project: owner and admin only), and the `409`'s `mayOverride` says the same. A change that moves an
  open item with an open blocker out of its project, into another or into none, is `403 FORBIDDEN` but for that same caller;
  once moved by them, the say is the new project's. One change that moves and finishes is so never worth more than its two
  steps. Unblocked and done items move as before; a container's move still also needs the gates of both projects (§6.6). No
  migration; the order of locks is unchanged.
- **Removing a link that holds work back (amended 2026-12-05, approved by the owner; audit F1's remainder).** "Any member
  removes a link" above let a member take the `blocks` link away and finish the dependant, so the override was a soft
  control. A `blocks` link whose blocker and dependant are both open is now removed only by the lead of each project it
  joins (the blocker's and the dependant's; one lead when both are in one project) or whoever holds `projects.override-block`
  (owner, admin); an end in no project, or in a project with no lead, leaves it to the latter, as an override there does.
  Anybody else is `403 FORBIDDEN`, nothing removed and nothing recorded. A guest is `403` and a stranger `404` as before, and
  an archived project at either end is still `409 PROJECT_ARCHIVED` before this rule is asked, whoever asks. A related link,
  and a `blocks` link whose blocker or dependant is done, stay any member's. The leads are read from the projects' rows the
  removal already holds for share and the states from the items it already holds for key share, so the order of locks
  (workspace, projects, items) and the number of statements are unchanged; a blocker reopened at the same moment is the
  same history in the other order, as for the finish. Making a link is unchanged: any member. No migration.
- **A block is a hard control (amended 2026-12-05, the owner's delegated ruling; audit P0.6
  finding A and items 1-2).** The two amendments above still let any member undo a block in three requests: finish the
  blocker, finish the dependant, reopen the blocker. What a block holds is now undone only by who has its say, least privilege:
  - **Reopen.** A change that takes an item from done to open (`state`, or any status of the open category, alone or with a
    move) while a done item waits on it through a `blocks` link is for the lead of each such done item's project, or whoever
    holds `projects.override-block` (owner, admin); a done item in no project, or in a project with no lead, leaves it to the
    latter. Read as "a reopen that would leave a done item with an open blocker": any done dependant counts, in the item's own
    project too, whether or not something else already holds it back. With no done item waiting on it, a reopen is any
    member's, as before. A container reopened by its own lead needs the dependant's lead as well; the dependant's lead does not
    pass the container's gate.
  - **Move (widened past the brief's rule 1; owner to confirm).** An item at either end of a `blocks` link, done or open,
    leaves its project, into another or into none, only by its own project's lead or the permission (the same say as a blocked
    item's move); with no lead, or in no project, only the latter. Rule 1 as briefed (an open item holding an open item back)
    left two bypasses, both proved with real requests: a member who leads a project of their own moved a done dependant there
    and then reopened its blocker as that project's lead; the lead of the dependant's project moved a done blocker in,
    reopened it (nothing done waited on it) and removed the link as lead of both. An item with only related links, or none,
    moves as before.
  - **Delete.** An item whose branch (itself and the items under it) holds open work back outside the branch, an open item of
    the branch blocking an open item elsewhere, is deleted only by who may also remove those links: the lead of each project
    they join, or the permission. This comes on top of who may delete an item (its maker, owner, admin), so a maker alone no
    longer frees another lead's blocked work. A project whose items hold open work back in another project is deleted the same
    way (its maker or lead alone no longer may); links within the branch or the project go with it as before.
  - "In another project", as the brief worded rules 1 and 2, was read as any open dependant for an item's move and delete,
    since a link inside one project is already its lead's to remove (above) and a filter would leave the maker's delete open
    there; for a project's delete it is literal, since a link inside the project goes with it.
  - Every refusal is the new `403 BLOCKING_LEAD_REQUIRED` with `details.act` (`reopen`, `move`, `delete`) and
    `details.leadless` (whether only an owner or an admin can), so a client names who may; nothing is changed or recorded. A
    guest is `403 FORBIDDEN`, a stranger `404` and an archived project `409 PROJECT_ARCHIVED` first, as before.
  - **Held (not changed):** the maker of a link still may not remove it (the owner has not approved it).
  - **Locks.** The finish's "no lock on the blockers" stays for the blocker rows, but a finish now holds the links that block its
    item for share, and a reopen the links its item blocks through for no key update, each before it reads the other end in a
    statement of its own: a reopen and the finish of an item it blocks take turns, and no race leaves a done item over a blocker
    reopened beside it (thirty raced rounds). Every lead a change or a delete asks, a gate's included, is read under the
    project's row held for share from before the item (`holdProjects`), so a demoted lead's close or override waits for the
    demotion and is refused (audit finding 5); a project the write did not hold because the item moved or a link appeared
    between its look and its lock is `409 WORK_ITEM_CHANGED`. The order stays workspace, projects by id, items, links. No
    migration.
  - **Unlink across projects (decided by the conductor for the owner, 2026-12-05).** A `blocks` link with a done end was any
    member's to remove, so a member could finish the blocker, remove the link, reopen the blocker and finish the dependant
    (four requests). A `blocks` link whose ends are in different projects (an end in no project counts as another) is now
    removed only by the lead of each project it joins or the permission, whatever its ends' states; inside one project the rule
    above stands (gated while both ends are open, any member's with a done end). Its refusal is `403
    BLOCKING_LEAD_REQUIRED`, `act: unlink`, where it was `403 FORBIDDEN`. The widened move rule and the project's delete above
    are confirmed. Inside one project, with a done end, it stayed any member's (closed below).
  - **Unlink inside one project (decided by the conductor, 2026-12-05, P0.3c).** The four requests still worked inside one
    project, so every `blocks` link, whatever its ends' states and wherever they are, is now removed only by its gatekeeper:
    the lead of each project it joins (that project's lead, for a link inside one), or the permission; with an end in no
    project, or in a project with no lead, only the latter. A related link stays any member's. The maker of a link removing it
    stays not built.
  - **A reopen sent with a move (P0.3b audit F1, fixed in P0.3c).** The reopen check returned before the move check, so one
    change that reopened an item and moved it out of its project skipped the move's say: with no done dependant nobody was
    asked, and with one only its lead. A member who leads a project of their own reached a done item over an open blocker in
    five requests. A change that reopens and moves is now asked both: the reopen's say over the done dependants' projects, then
    the move's say over the project the item is in. Its projects were already held, so no lock is added. No migration.
- **Unblocked.** A finish, or the delete of an item that holds no others, that leaves an item blocked by nothing open tells its
  assignee and followers but the actor (`work_item_unblocked`), filtered by whether they still reach projects; a branch's or a
  project's delete tells nobody.
- **Reads.** `GET work-items/:itemId/links` (an item's Dependencies; kept off `WorkItem`, as following is); the snapshot carries
  the project's links and the items at their far ends, hashed into its validator, and blocked is derived by `blockedIds` in
  `@purlay/types`; the keyset lists carry each blocked row's first open blocker and count and filter by `blocked=true`; the
  dashboard counts each project's blocked tasks. The new snapshot, page and dashboard fields are optional in the contract only so
  an answer a client builds of its own needs none; the server always sends them.
- **Data.** The table is the work's: anonymised under an erased maker, in the workspace export and not a person's, taken by the
  purge. No project event is written for a link: it moves no health input yet (blocked work feeds health in §6.15, G5).

**Rejected.** Locking only the two items: two links over four items can each see no cycle and close one together. Carrying the
path in the recursion: a diamond-shaped graph makes it exponential. Links on `WorkItem`: every list would carry a field only the
panel reads. A separate table per kind: one pair rule would span two tables.

**Cost of reversing.** A later migration drops the table and its type (the statements are in `projects/0024`'s header, rehearsed
up, down and up by `projects-migration.integration.test.ts` and on a copy of the preview's data); every link is lost, which the
release that does it says. The routes, the blocker check, the types and the inventory entries go with them.
