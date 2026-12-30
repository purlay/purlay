# D-526. An item is duplicated beside itself, with what is under it where asked

**Decided (the builder's choice within the owner's full authority for #2374, 2026-12-30).** Work much like some that is there already was typed
again, or kept as a template first, which is its lead's to do and stays in the project's list for one use (#2381).

**What changed.**

- **Two item actions**, *Duplicate* and, where something is under the item, *Duplicate with sub-items*, in the one list every item menu of
  a project and ⌘K draw from (D-417, D-420). No window asks anything: the copy is made, shown where it landed and said, "KMY-31 made from
  KMY-7", with Undo and Open.
- **The server makes it** (`POST …/work-items/:itemId/duplicate`), in one transaction, all of it or none, through the make every item
  goes through (D-516's): numbers, limits, trail, followers and notices are a make's.
- **It goes right after the item**, under the same parent, not last as a new item does: the person is looking at the original.
- **It keeps what the work is**: title, description, type, priority, estimate, labels, field values, assignee and open status. The title is
  as it was, with no "copy of" for everybody to delete: the key tells the two apart. A done item's copy is open.
- **Dates are kept unless they are past.** A due date before today, or a start where there is no due date, gives neither: a copy is work
  to do, and one made late is wrong on every screen. A day in a field of the project's own is a fact of the work, and is kept.
- **It leaves what happened to the item**: comments, history, followers, links, the GitHub issue, reminders and the repeat. A copy blocks
  nobody, and two repeats would make the work twice.
- **What is gone** (somebody who left) is left out and said, as of a template.
- **Who may**: a member, as they may make an item; one that holds others is its project's lead's, an owner's or an admin's. A guest makes none.
- **Once.** The client gives the copy's id, and the trail says of each item which one it is a copy of (`copyOf`) and the first of
  that copy (`first`), so the same request again answers what it made. The page keeps the id until it knows.
- **At most fifty under it**, as a template: past that the action is off and says so, and the server refuses.

**Rejected.**

- **Copying in the browser**, an item at a time: half a branch is left where the connection is lost, and descriptions and values would be
  read first.
- **A window with a box for each part.** Two entries say the one thing people choose; what a copy should not have is quickly taken off it.
- **Making and deleting a template** for it: a guard, a name and a lead's right, for nothing kept.
- **In My work and over several items chosen.** A list of what is given to oneself is not where a project is planned, and it does not know
  what is under an item. Nobody asked for many; both can be added on the same endpoint.

**Cost of reversing.** The endpoint and the two entries go. No table changed; entries of the trail keep two ids that nothing reads.
