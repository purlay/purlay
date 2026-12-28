# D-511. Many work items change in one request, each judged on its own — amends D-80

**Decided (the maintainer, 2026-12-28).** A change of many items was one request for each. Two hundred took some twenty seconds at the
write budget's pace, two such runs at once refused each other, and a page closed half way left half of it done
(#2281, #2426).

Measured on a workspace of 11,800 items and 2,000 links, one process, a message sent every 20 ms and two items edited by somebody else
every 40 ms. The single requests were sent with no pause; the write budget alone makes 500 of them 44 seconds.

| 500 items | One request each | One request |
|---|---|---|
| Assigned, with a priority | 4.1 s | 0.06 to 0.08 s |
| Finished | 17.0 s | 0.09 to 0.10 s |
| Deleted | 15.7 s | 0.09 s |
| Put back | not measured | 0.09 to 0.12 s |

Through 40 requests of 500 without a pause, finished and reopened in turn, a message took 18.8 ms at the 95th percentile and 12.9 before
them; another person's edit in the same project 17.7 ms and 12.6; no deadlock.

**What changed.**

- **Three requests**, for items of any projects of one workspace: `POST …/work-items/changes`, `POST …/work-items/deletions` and
  `POST …/trash/restorations`, each of 1 to 500 items (`WORK_ITEMS_PER_REQUEST_MAX`), each item once. A change carries a value for
  each item, not one for all: status, priority, assignee, dates, labels, one field's value, the item it is under and its place. An
  item's words, type, estimate and project, and finishing it over an open blocker with a reason, stay with the item's own request.
- **What can be done is done.** The answer names every item, in the order asked, as `changed`, `unchanged` or `refused`, a refused one
  with the code and the words its own route gives. An item of another workspace is not found, as everywhere. The request itself is
  refused only for what no item could pass: its shape, a guest, a budget, or the workspace's queue of deliveries being full, and then
  nothing is written.
- **As if sent one after another.** The outcome is one that single requests could have come to. An item refused is judged again once
  others went through, so a stage and its items, or a chain of blockers, finish together whatever their order. Under a hard limit
  the first ones fit.
- **Sent twice, done once.** An item that is as asked already is `unchanged`, and that is asked before whether it changed since the
  caller read it. A request whose answer was lost is sent again as it was.
- **Undo is a request like any other.** A change is undone by the values from before, with each item's `updatedAt` from the answer, so an
  item that somebody changed meanwhile is left as it is and said. A delete is undone by its deletions.
- **One deletion for each item deleted,** with what is under it, as D-508 makes it, and not one for the request: a trash is a project's
  and a line of it is one item, which somebody may want back alone. An item that went with one above it names that one's.
- **One transaction, all locks first**, in the order every write of a work item takes them (`lock-order.ts`), each kind of lock in one
  statement. Then the items are judged in memory and what passed is written together. The number of statements does not grow with the items.
- **One notice** for a person told the same thing of many items: it names the first and says how many more (`others`). The trail has a
  line for each item, as if each were changed alone.
- **It costs what it is.** A request costs one write for each 25 items begun (`WORK_ITEMS_PER_WRITE`), so 500 cost 20 of the 60 a person
  may make at once: a change and its Undo pass together, and a loop of them does not. The body of a change may be 500,000 bytes
  (`WORK_ITEM_CHANGES_BODY_MAX_BYTES`), the one JSON body of a client's longer than a message, matched by its path at the edge (D-80).

**Rejected.**

- **All or nothing.** One item that is blocked would hold back the other 199, and the person would have to find it first.
- **One value for all the items.** An Undo, a move of a group and a paste each give every item its own.
- **A list of operations, or one route for all three.** A delete and a restore have limits, answers and rights of their own.
- **A batch of single requests inside one request.** It keeps the statements of each and the locks of one until all are done: 200 moves
  took 3 seconds, and other writers waited up to 1.6 of them.
- **A job in the background.** Five hundred items take less time than asking how far a job has come.
- **A key kept for each request**, to know one sent twice. What is asked is a state, so the items say it themselves.
- **A budget of its own.** The bucket is there to bound what one person costs the server, and this is the same work.

**Cost of reversing.** Nothing is stored for it. The clients that send many go back to one request for each item.
