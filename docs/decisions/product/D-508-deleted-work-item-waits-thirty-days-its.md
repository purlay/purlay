# D-508. A deleted work item waits thirty days in its project's trash

**Decided (the maintainer, 2026-12-27).** A delete of a work item was for good, and took the items under
it, their comments and their links with it, with nothing but the audit trail to say what had been there (#2280). A deleted item
now goes to a trash for thirty days, the same for everybody, and can be put back whole.

**What changed.**

- **What a deletion is.** The item and the items under it go as one deletion, under one id (`deletion_id`); a sub-item that was in the
  trash already keeps its own. The deleted item is taken out from under its parent and remembers it, so a row and its parent are in
  one deletion or both in use. Comments, links, labels, field values, followers and My work placements stay on the row, unread.
- **Nobody reads it but the trash.** Lists, counts, limits, search, references, links, the dashboard and the records other
  modules ask for leave it out, by one source (`liveItems()`) that a lint rule holds every query to. What was told
  before the delete stays told, as it is of an item gone for good: the audit trail, an inbox line, the project's recorded week, the
  line of the idea it was made from.
- **Who.** Every member sees a project's trash; a guest does not. Whoever deleted it, the project's lead, or whoever holds
  `projects.delete-any` (an owner, an admin) puts it back. Only the lead or that permission deletes it for good before its time.
  An archived project's trash is read and not written; the clock ends it all the same.
- **Back where it was, or said.** Under the parent it left when that still takes it, else at the top of its project. A `blocks` link that
  would now close a circle of items waiting on each other is removed, and no other: links too tangled to be judged refuse the restore
  in words, as they refuse a new link. Where little waits on what comes back, a walk forward from it, within a bound on its steps
  and items, shows that there is no circle and the links are not all read (#2632); a walk that cannot show it decides nothing, and
  they are. The answer says both. Its number is its own throughout and
  is never given to another. A link to GitHub that an item in use took meanwhile stays there. It is an idea's work again unless
  the idea has been decided otherwise or has other work since.
- **The limits.** What is in the trash counts towards neither the workspace's nor the project's items, nor a status's limit. A restore
  that does not fit is refused with the limit's own words, and nothing comes back in part. The limit of links does count a link to an
  item in the trash, which comes back with it.
- **The trash has a ceiling of its own.** A project's trash holds 5,000 items, as many as the project, and so does that of the items in
  no project. A delete that would pass it is refused (`409 TRASH_LIMIT`) and says to delete something for good from the trash first.
  Nothing goes early to make room: the thirty days are a promise. It is counted under the row the delete holds, the project's
  or the workspace's, so two deletes cannot both be the last.
- **A type or a status** an item in the trash has cannot be removed, and the refusal says where to look.
- **Copies.** The workspace's export leaves the trash out, with all that hangs on it and anybody only it names, and its manifest and the
  operator's command say how many items that is. A person's own export
  has the items they made or were given that are there, with when they were deleted. An erased account, and a member who leaves, are
  taken off the items in the trash as off the others.
- **Deleted at once, with Undo.** Since it can be put back, no screen asks before a delete: the panel, a row or card, the bar for many. One toast
  says what went and how many went with it, and its Undo restores all of it. What cannot be put back asks: deleting for good, and
  emptying.
- **Emptied by whoever may delete all of it for good**, in batches and up to the newest deletion they saw, so what somebody deletes
  while they are being asked stays. The question names the number of items; the trail has one line, not five thousand.
- **An item opened by its link while it is in the trash** is said to be there, with Restore for whoever may, not to be missing. A guest, who
  has no trash, is told it is not there.
- **The end.** `purge:trash`, a scheduled job of every process, deletes for good, every hour, what has been there thirty days; the trail
  names nobody for it. It is the module's `retention`: a workspace that lost the grant, or a module the administrator stopped, keeps
  nothing longer.
- `DELETE …/work-items/:itemId` answers `200` with the deletion's id and how many items went with the item, where it answered `204`.

**Rejected.**

- **A copy as JSON in a table of its own.** An erasure and every later migration would have to rewrite JSON, and every key that points
  at an item would be made anew at a restore.
- **A view, or the table renamed under one.** A view's columns are all nullable to the type generator, and it is frozen at the columns
  it was made with: every later column makes it again, for ever. A rename is no change an older release survives.
- **Each reader told to remember.** There are some hundred and thirty reads of the table.
- **A removed type or status mapped silently at the restore.** The item would come back as something nobody chose.
- **A number of days a workspace sets, and a trash for whole projects.** Neither was asked for; a project is archived instead.
- **The oldest deleted early once the trash is full.** Somebody would look for an item within its thirty days and find it gone.
- **Only the lead and admins see the trash.** Whoever misses an item is whoever worked on it.

**Cost of reversing.** Without the columns every item in the trash is in use again, at the top of its project: the trash is emptied
first, or what is to be kept is put back (`docs/runbooks/migrations-0.21.0.md`). The clients' Undo and trash would go with it.
