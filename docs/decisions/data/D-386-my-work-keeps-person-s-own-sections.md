# D-386. My work keeps a person's own sections, a private plan beside the shared due date

*Amended by D-532: the assigned work is one of three lists; the items the person made and those they follow stand beside it, in no section.*

**Decided (the owner, 2026-12-08, MW1 of the My work spec; the sections, the guest's rule and the manual order by the My work
design spec v1 of 2026-12-09, §1 and §7, settled with the coordinator; the API's shape by the builder of plan G4 slice 1,
2026-12-09).** The
My work spec (v1, 2026-12-04, §1) recommended groups derived from the due date (Overdue, Today, Later this week, Next week,
Later, No due date) and no stored plan (MW8). The owner rejected that and chose Asana's way: a person places the work assigned to
them in sections of their own, which needs a migration, `projects/0026`. "Recently assigned" is not a section (MW2: the Inbox
says what was assigned), and "today" stays the workspace's day (MW3, D-375). This records what the database and the API hold;
the screen is slice 2 (issue #1691).

**What changed.**

- **Two "when"s, kept apart.** An item's **due date** is the item's: one for everybody, shown to everybody, changed by the item's
  writers. A **placement** is a person's own answer to "when do I plan to do it": Do today, Do next week or Do later (`today`,
  `next_week`, `later`, `MY_WORK_SECTIONS`). Placing, moving or unplacing an item **never changes its due date**, and changing
  the due date never moves a placement. The spec's MW8 ("Purlay has one date") is superseded for this second, private date.
- **Overdue and Today are never sections.** They are the due date read by the workspace's day (D-375), drawn on the row as
  badges whatever section the row is in. Nothing is grouped by a date.
- **Four sections on the screen, three stored.** **To plan** (the default, Turkish "Planlanacak"), Do today, Do next week, Do
  later. To plan is no row: an item assigned to the person with no placement is unplaced, the API says `null`, and every new
  assignment lands there until the person places it.
- **Nothing moves by itself.** Only the person's hand moves an item between sections or within one: Do next week never becomes
  Do today when the week turns, and a due date coming near moves nothing (the row shows Today or Overdue instead).
- **The table** `my_work_placements`: the person, the item (named with its workspace by the composite key of `0007`, so a
  placement across workspaces is unrepresentable), the section (a check of the three keys), a `rank` (the manual order within
  the section, below), and when it was made and changed. One per person and item (the primary key, which is also the read
  path's). It goes with its item, its person's account and its workspace by `ON DELETE CASCADE`.
- **Only its person**, at the server: every statement names the caller, and no request can name another person. Anyone else,
  an admin included, is answered `404 WORK_ITEM_NOT_FOUND` for an item that is not their own work, as for one that never was, so
  who planned what never leaks. A placement is of the caller's **work now**: an item assigned to them, not a container (a stage,
  as the sidebar's count leaves out), in the workspace. It is in neither export of the workspace, only in the person's own (as
  `project_view_prefs`, D-377), and the trail records nothing of it.
- **A guest places their own work.** A guest let into projects reads items and changes none (D-371), but a placement changes
  no item: it is the guest's private plan. So the rule for a placement is **"they can see it and it is assigned to them"**, not
  "they can edit it": a guest whose access reaches projects places, moves and unplaces the items assigned to them; one whose
  access no longer reaches projects is refused by the module's guard as for every route, and their rows stay unread. This
  departs from D-377's rule for saved views (a guest keeps none) because a view shapes what a project shows and a placement does
  not. An archived project's item is neither placed, moved nor unplaced, by a member or a guest (`409 PROJECT_ARCHIVED`).
- **The manual order (`rank`).** A rank is a fractional key of `projects-rank.ts`, the items' own (D-366 design §6.28): base-62
  digits compared byte by byte (`COLLATE "C"`, a check of the shape `^[0-9A-Za-z]{1,48}$`). A move writes one row, the moved
  one: last of a section takes a key after the section's largest (`rankAfter`, at most four digits however long the section
  grew); between two neighbours a key strictly between theirs (`rankBetween`). A key grows only when its neighbours are adjacent;
  when the new key would pass `RANK_LENGTH_MAX` (48 characters), the section is **spread again** in the same transaction
  (`rankSpread`: evenly spaced keys of one width in the section's order, rank then item id), then the key is drawn. A write
  reads only the neighbours it needs, one step of the section's index each (the last key, the first, or the keys on either side
  of the item named), never the whole section; only a spread reads it all, and writes it 500 keys a statement. The person's own
  My work lock serialises it, so nobody else's writes wait on it; a section is one person's work in one workspace, at most the
  workspace's 50 000 items.
- **To plan has no manual order.** It is in due order (then by item id), as the list is paged; its items have no rank, so
  Alt+Up and Alt+Down are not offered there and the screen says "Move to a section first". A drag inside To plan moves nothing;
  a drag out of it places the item.
- **The list contract (the coordinator's choice (a), 2026-12-09).** `GET my-work` stays a due-ordered keyset list; it is not
  paged per section. The client asks `state=open` and **loads every page** of the person's open work before it draws the
  sections, their counts and their rank order, so a drag's `after` or `before` always names an item it holds. The ceiling is
  **1 000 open items**: the client stops after ten pages of 100, draws what it has, and says "Showing your first 1 000 open
  items, by due date" above the list; placing still works on every item drawn. Measured on the API in process, a person's 500
  open items in a workspace of 5 000 read in five pages in 36 ms (median of six, a loaded host), the database's part of each
  page about 1 ms, so 1 000 is some ten requests and well under a tenth of a second. Paging per section (`section=` with a
  keyset on rank and id, and counts) is the way on if people are measured holding more.
- **What takes a placement away, and how.** In the transaction that does it, so nothing stale is ever left to read:
  - the item **given to somebody else, or to nobody** (`updateWorkItem` deletes every placement of it but the new assignee's):
    given back later, it is unplaced, not where it was;
  - the person **leaving the workspace** (the `core.member-left` consumer deletes all of theirs there, done items' too) or
    **erased** (the module's erasure hook deletes all of theirs);
  - the **item deleted**, the **account deleted**, the **workspace purged**: the keys' cascade.

  Two cases are a filter at read time instead, because they are undone: an **archived project's** items drop out of My work, as
  from every list, and their placements are kept unread and unwritable until the project is restored, when they are back where
  they were; a **guest whose access no longer reaches projects** reads nothing of projects and keeps their rows unread until it
  does again. The read joins on the assignee as well, so a placement left by any path is never shown. Two such paths are known
  and accepted: a write already past the membership check when its person leaves may commit after the departure's delete (the
  done items it may name stay theirs), and an item moved to a container type keeps a placement nobody reads or reaches; both
  are unread, and the first goes when the person is erased or the item is given away or deleted.
- **The API.** `GET my-work?state=&after=&limit=`: the caller's work in due order, keyset as `GET work-items?order=due` pages,
  with `placements` naming each item of the page (its placement or `null`); the screen asks `state=open`, loads every page up
  to the ceiling above, and groups and orders by it. Without `state` the list holds done work too. `completed_from=` (an
  instant, included) keeps the work done since it, by `completedAt`: `state=done&completed_from=` is Done lately (G4.4), in the
  same order and pages, each done item keeping its placement.
  `PUT my-work/placements/:itemId` `{ section, after? | before? }`: neither puts it last, or leaves it where it is when it is in
  that section already, so a repeated request changes nothing; `after: null` puts it first; `after` an id puts it right after
  that item and `before` an id right before it, which must be in the same section (`400` otherwise); a repeat of a move to where
  the item already sits changes nothing either. `DELETE my-work/placements/:itemId`: unplaced, `204` whether it was placed or
  not. `PUT my-work/placements` `{ placements: [{ itemId, section | null }] }`: in the order given, each last of its section or
  unplaced, all or nothing, each item once, at most `MY_WORK_PLACEMENTS_PER_REQUEST_MAX` (100). Every write is a state-changing
  `/api/` request, so it spends the person's write budget (10 a second, 60 at once); the cap bounds what one request buys.
- **Concurrency.** A write takes the person's own My work lock (a transaction-level advisory lock), so one person's writes take
  turns and never draw one key; then the items for share, deepest first and by id, so a reassignment and a placement of the
  item take turns and the placement never outlives the item being given away; then the placements. `lock-order.ts` says why a
  spread may rewrite placements whose items it does not hold. A section whose neighbours leave no key within the bound is
  spread again in the same transaction (`rankSpread`), its order kept.

**Rejected.**

- **Groups derived from the due date** (the spec's MW1 recommendation): the owner chose a plan the person makes themselves.
- **A private plan *date*** instead of sections: three coarse sections are what Asana proved people use, and a second date beside
  the due date is easier to confuse with it.
- **A query-time filter alone** for a reassignment: a placement would come back when the item is given back (A to B to A), the
  person's old plan resurfacing for work that was somebody else's meanwhile.
- **Deleting placements on archive**: archiving is undone by a restore, and a restore should bring the person's plan back as it
  brings the items back.
- **Refusing a guest's placements** (as D-377 refuses a guest's saved views): a guest given work could not arrange it, though
  arranging it changes nothing anybody else sees.
- **Sorting each section by due date** instead of a manual order: drag would only move between sections.
- **Integer positions sent by the client**: two tabs would write the same number, and every reorder would renumber the section.

**Left for the owner.** The design spec's recommendations taken here (To plan's name, a guest placing, the manual order) are its
open questions Q1 to Q3, to confirm. A done item keeps its placement, so an Undo puts it back (spec §7), until the item is given
away; Done lately is G4.4.

**Cost of reversing.** A later migration drops the table (`projects/0026`'s header gives the statement, rehearsed up, down and up
by `projects-migration.integration.test.ts`); every placement is lost, which the release that does it says. The routes, the types,
the hooks that delete placements and the inventory entries go with it.
