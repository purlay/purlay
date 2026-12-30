# D-445. The List groups by priority and due, its group heads fold, and a row of totals ends it — amends D-429, D-431, D-440

*Amended by D-446: the row of totals is a stop of the keys, ↓ from the last line, and → on an open item branch enters its cells rather than its first child (a heading's → is unchanged).*

*Amended by D-458: a group's or stage's head at a desk is a white row 48 px tall with the rows' hairline under it, no `table-group` band and no firmer rule above it; the totals are 13/400 in the secondary ink.*

**Decided (the owner, 2026-12-17: the List table design and its plan v2, issue #1858; this is its pull request 6; the number
is provisional and may be renumbered at merge).**
The List grouped by stage, status and assignee only; a saved view grouped by priority or due opened as the stage tree (D-431's
adapter). A group's head was a pill on the List's ground that could not fold (D-429: "a group does not fold yet"), a stage's
was the same pill with a bar of its own, and nothing said how much work the List held. The design (spec §4.4, §6, §7, §11,
review S18) asks for both groupings, one look for every head, folds a person keeps, and totals.

**What changed** (`packages/types/src/projects-tree.ts`, `apps/web/src/features/projects/views/tree-lines.ts`,
`group-head.tsx`, `stage-cell.tsx`, `list-totals.tsx`, `sticky-group.tsx`, `apps/web/src/ui/windowed-rows.tsx`,
`project-work.ts`).

1. **Group by priority** — Urgent, High, Medium, Low, then No priority — **and by due**: Overdue, Today, This week, Next week,
   Later, Earlier, No due date (`dueBucketOf`, pure, tested at the week's and the year's edges and in a zone east of UTC).
   - The day is the workspace's (`work.today`, D-422 and MW3), never the device's: an item due "today" in Istanbul at
     00:30 is Today there, whatever the clock of a device in UTC says.
   - **The week runs Monday to Sunday for every viewer.** The prototype's buckets and the day picker are Monday-based; a
     per-locale week would put the same item in two buckets for two people of one workspace, and the buckets are shared words.
   - **Finished work is never Overdue** (MW3): a done or cancelled item whose day has passed goes to its own bucket,
     **Earlier**, after Later and before No due date, so the past-due open work is alone at the top and done work stays in
     the List rather than being hidden by the grouping.
   - A due group's heading carries its pill and count only: a share done or a late count would repeat what its name says.
   - The saved-view adapter (D-431) now draws both; a view grouped by label still opens as the stage tree.
2. **One head for groups and stages** at a desk: a 40 px band (`table-group`, `size-row-medium`) with a hairline under it and a
   1 px `edge-strong` rule over it where rows end above; a chevron, then the group's pill (`pillLook(hue, 'group')`, 28 px, 13/600,
   its count inside, tabular). Status pills keep their status look, priority pills their priority's hue (Urgent solid red),
   Overdue red and Today amber. Then the stats, in a stage heading's order: a 48 px bar of the share done (`ink-tertiary`,
   `pill-green-ink` at 100 %) — 64 px under a stage, none under Status — then late in red 500, then "{time} estimated". The
   band is opaque, so it draws its row's keyboard ring itself. Rows keep the List's sort inside a group: grouped by due, a
   person who wants the dates in order sorts by due as well. A phone keeps its headings as they were, accent bar included
   (its pass is plan PR 10), and draws no totals.
3. **A group folds.** Its row says `aria-expanded`; a click on it, Enter, ← and → fold and open it, → on an open one goes to its
   first item and ← on an item at its top goes back to it. The folds are kept on the device as the keys folded, per person,
   project and grouping (`purlay.projects.folds.<person>.<project>.<grouping|plan>`), the plan's loose-items heading as `loose`;
   the plan's stages keep their own open set (`purlay.projects.expanded.<project>`, unchanged). **Fold every group / Open every
   group** in the desk's Group menu fold them all. A fold is said politely ("Overdue folded"), and so is a grouping ("Grouped
   by Priority. 4 groups"). Groups are made once per items, grouping and sort (`groupsOf`), so a fold only draws the lines again
   from them (`groupedLines`); the performance budget holds it.
4. **The held heading** (review S18): while a group's or a stage's rows scroll under the column heads, a copy of its heading is
   held under them — one element outside the rows' spacer, `aria-hidden`, out of the tab order, swapped only when the heading
   it holds changes (read at its bottom edge by a binary search over the rows' offsets). Its chevron folds by pointer and brings
   the real heading back into sight; the real heading row stays in its place for the keys and a screen reader.
5. **A row of totals** ends the grid, sticky at the frame's foot (`role="row"`, named Totals, the grid's last `aria-rowindex`):
   the items shown, the share done, the people assigned, the late ones and the estimate, over the work the List shows (its
   filter and search), folded or not, never a stage. It is counted apart from the lines, on every change of the items, the
   one-item path too. The chosen rows' bar stands above it.
6. **Group by in the column menu** (D-440): Status, Assignee, Priority and Due's menus group by their column; the one the List
   is grouped by already is off, with why.

**Budgets** (`projects-performance.e2e.ts`, `budget:browser`): at 5 000 items and 4× CPU a grouping change is held to 150 ms to
its frame, a fold to 100 ms, and the grouped List's scroll to the D-369 frame line. A List of eight fields is held to the same
150 ms (#2182): a modal menu's closing changed inherited values on the body, so every cell was styled again, twice, inside the
grouping's time; the root and the List's frame now keep their own (`index.css`). On a shared runner, where no time is asserted,
the test counts the elements styled as the Group menu closes, fewer than the List holds. Rejected: a Group menu that is not
modal, whose press outside would act on the row under it.

**Left out.** The Group menu's relabelled descriptions (spec §4.4: "The plan", "Stage") stay as they were; the phone's heads and
totals are plan PR 10's.

**Cost of reversing.** One pull request in the web and the shared types: the groupings would map back to the stage tree as
before (views saved with them keep them, D-431), the folds' keys left in a device's storage would be read by nothing, and
nothing on the server would change.
