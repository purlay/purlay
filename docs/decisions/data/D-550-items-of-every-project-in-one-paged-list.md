# D-550. The items of every project come in one list the server filters, orders and pages, on an index of their due order

**Decided (2026-12-31, #2386).** What a workspace's own saved view (D-547) is drawn from. A project's screen takes its items whole and
filters them in the browser (D-366); a workspace holds too many for that, so here the server does it.

**What changed.**

- **`GET /api/workspaces/:workspaceId/all-items`** answers a `WorkItemPage` of at most 100. `filter` is a `WorkspaceFilter` as JSON
  text, what a view may keep and nothing else; `only` the caller's own or the overdue; `sort` the due day, the undated last, or the
  newest made; `after` the last page's cursor. It is a `GET`, for it changes nothing: a page spends no write from a person's budget. The
  text is held to 4 096 characters, and one that is longer, no JSON or no such filter is `400` on `filter`, never cut. The request's log
  line holds the path alone, never the query.
- **One rule for a filter.** The condition in SQL (`all-items-filter.ts`) keeps the items `filterMatcher` keeps in the browser. A test
  runs both over the same items for two hundred filters, "or" sets and ranges among them. "Today" is the workspace's day (D-375).
- **What it leaves out:** the trash; containers, which a filter never finds in a project's List either; and an archived project's items,
  unless the filter names that project, as in every list that names one (design §6.4).
- **Who may ask** is whoever reaches projects in the workspace, a guest let into it too: every project there is open to them.
- **The cursor** is the last item's place in the order, its day and its id, so an item nobody touches is read once and never passed
  over, whatever is made or deleted between two pages. An item whose day is moved meanwhile is read where it stands then.
- **An index**, `idx_work_items_workspace_due` on `(workspace_id, due_on, id)` (`projects/0039`, built `CONCURRENTLY`).

**Why an index, when the plan had none.** The plan's trial read the first page in 5.6 ms on a copy with narrow rows and no joins, so
`0038` was to carry no index unless the real statement passed 20 ms. It did. On a private PostgreSQL 18 (a laptop's, under other load), 10
projects and 50,000 items, 27,800 of them open, pages of 100, the best of five runs in milliseconds, with a custom and a generic plan:

| Read | No index | `(workspace_id, due_on, id)` | the same, open alone |
| --- | --- | --- | --- |
| First page | 27.7 / 16.7 | 0.1 / 0.1 | 26.1 / 15.1 |
| First page, open | 19.3 / 12.5 | 0.1 / 0.1 | 0.1 / 13.8 |
| A page from the middle, open | 21.0 / 19.2 | 0.2 / 0.1 | 0.1 / 21.1 |
| A page of the undated, open | 3.4 / 3.2 | 0.1 / 0.1 | 0.1 / 4.1 |
| Overdue | 4.4 / 13.7 | 0.1 / 0.1 | 0.1 / 12.9 |
| An "or" of two sets | 14.9 / 15.3 | 1.7 / 1.5 | 12.3 / 15.0 |
| One maker's | 2.1 / 2.1 | 0.7 / 0.7 | 2.1 / 2.3 |

It takes 2.9 MB there. Moving the due day of 2,000 items took no longer with it (159 ms against 185), and a maker's items, which the
plan feared for, read 1,780 blocks against 2,004.

**The index alone was not enough**, so two conditions of the list's statement, which My work asks too, are written another way. Neither
changes what a list answers.

- Archived projects and containers were left out by a `not exists` for each item. A server's few projects and types are too few rows for
  autovacuum ever to analyse; without statistics PostgreSQL took that join to leave 19 items of 10,000, and sorted them all beside the
  index: 53 ms at 50,000. They are now two short lists read once a statement.
- A page after a dated item was one "or" of three conditions, which starts at the first item and passes over every earlier page: 11 ms
  in the middle. It is now two ranges in one statement, the dated from the cursor and the undated after them, each stopped at a page.

**No index was dropped.** None that stood is a prefix of it, and it makes none needless: `idx_work_items_my_work` begins with the
assignee after the workspace, and `idx_work_items_project_due` with the project.

**Rejected.** The index over the items in use alone (`WHERE deleted_at IS NULL`): it is as fast and as large, but where the statistics
know nothing of the columns PostgreSQL took it for the way to one item by its id, for it spares that read a condition, and walked the
workspace for each: 87,120 rows for the overview's 1,210 items (`overview-why.integration.test.ts`, #2837). Over the open items alone, as
the plan had it: smaller by half, but the state reaches the statement as a parameter, so a generic plan never uses it. Sorting the keys
alone and reading the page after: 27 ms, for every item is still read. The filter in a `POST`'s body: it would spend the person's
budget of writes on reading.

**Cost of reversing.** A later migration drops the index (the statement is in `projects/0039`'s header), and the list sorts again; the
route and its contract go with the screen that reads them.
