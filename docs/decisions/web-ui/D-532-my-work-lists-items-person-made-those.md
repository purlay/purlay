# D-532. My work lists the items a person made and those they follow — amends D-386

**Decided (the owner's plan for the keyboard and My work, 2026-12-30, #2380).** My work held only what is assigned to a person.
What they asked of others, and what they chose to follow, could be found only by opening each project.

**What changed.**

- **Two lists beside the assigned work**, not two more sections: *Assigned*, *Made by me*, *Following*, links under the head
  with an address each (`?list=made`, `?list=following`, `&state=done`). The assigned work, its sections and its keys are as they
  were. A section is where a person puts work of theirs; an item somebody else has is not theirs to place, so these rows have no
  Move to, no `M` and no drag, and say who has the item instead.
- **One read**, `GET my-work/items?list=made|following`, on the statement every list of items is read with (`list.ts`): newest made
  first, by id, fifty a page on the screen, the open ones asked alone. Whose list it is is never asked.
- **What nobody may see is in neither**: an item in the trash, one of an archived project, one of another workspace. Every
  project is seen by everybody who reaches the module in its workspace (there are no private projects, D-514), so membership
  and the module's guard, asked at each read, are the whole of the authority. Having made an item, or following it, opens
  nothing: a person who left, or a guest let into chat alone, is answered `404`. Containers are left out, as in My work.
- **A guest** has *Following*, to read, and no *Made by me*: a guest makes no items.
- **No count and no search.** A page read is not a count, and a search over the pages read would say an item is not there when
  it is. ⌘K finds any item.

**Measured**, on 121,200 items in PostgreSQL 18 (101,000 of one workspace, in 200 projects, 20 archived), 25 reads each: the
first page of either list within 2.8 ms at p95, for somebody with 45,000 items made and 55,000 followed as for somebody with a
few; a page deep in the list 8.5 ms; the worst found, five thousand items of a person's all done and the open ones asked for,
21.6 ms. Under the 50 ms set beforehand with the indexes there are, so there is no migration. Whether a person follows an item
is asked in one of two ways: where the planner's statistics count no follower yet, the plain question read every follow of the
person once for every item (55,745 rows for 1,210 items), so there each item is asked for its own followers (#2837).

**Rejected.** *Two more sections in My work*: a list of thousands under four that are planned by hand, and rows that look
placeable and are not. *One list with a filter*: what a person must do and what they only watch would share a list. *The plain
list of items with `createdBy`*: it would tell anybody what anybody made, which nobody asked for. *An index of its own for each
list*: the numbers above need none.

**Cost of reversing.** Nothing is stored: the route, the two links and their screen go, and the assigned work stands alone again.
