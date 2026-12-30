# D-439. Project labels — amends D-431

*Amended by D-528: the Board has columns by label, the item panel a Labels row, and the lead or an admin manages the labels in one dialog; an item is made with its labels too (`labelIds` on the create request).*
*Amended by D-458: the List's Labels cell draws a label as its dot and its name, with no hairline, then "+n"; its phone line does too. The hairlined chip, which only the List drew, is gone.*

**Decided (the owner, 2026-12-18: the List table design and its plan, pull request 11; built now, merged only after v0.15.0
is published and released alone as v0.16.0, the owner applying the migration first).** A project's items had a status, a
type, a priority and an assignee, but no free way to mark a cross-cutting trait (a customer, a theme, "needs design"). The
List table's design asks for labels: a column, a filter and a grouping by label. This is their data model, rights and API; the
web's label interface is the next pull request.

**What changed.**

1. **Data model** (`projects/0029`). `project_labels` (a project's label: `name` 1–40, `name_key`, `tone`, `position`,
   `created_by`) and `work_item_labels` (an item's labels: `position` 0–9, its order). Every key carries the workspace or the
   project: a label's project is `(workspace_id, project_id)` → `projects(workspace_id, id)` (so `projects` gains the unique
   `(workspace_id, id)` it lacked); an item's row names `(workspace_id, work_item_id)` → `work_items`, `(work_item_id,
   project_id)` → `work_items(id, project_id)` and `(label_id, project_id)` → `project_labels(id, project_id)`, each key led by
   a column an index leads with (the FK-index rule), so no cascade or key check scans the table. So the
   database refuses a label of another workspace or another project whatever the code does, and an item's row always names the
   project it is in. Uniques: one name a project (`project_id, name_key`), one place a project (deferred, so a reorder may
   swap), an item's label once and one per place (a deterministic first label). Indexes: `label_id` (the snapshot's read and a
   label's delete), `workspace_id` (export, purge), `created_by` (the FK-index rule).
2. **Limits**: `LABELS_PER_PROJECT_MAX` 100, counted under the project's row; `LABELS_PER_ITEM_MAX` 10, the contract's and the
   table's ten places; a name 1–40 characters.
3. **Names** are compared by the one folding of a project's names, `savedViewNameKey` (invisible format characters dropped,
   NFKC, Turkish İ, I and ı as `i`, lower case): "İş akışı", "IŞ AKIŞI" and "ış akışı" are one label. A view's name and a
   label's are folded alike so a person meets one rule.
4. **Tones** are the status tones (`neutral`, `blue`, `violet`, `teal`, `green`, `amber`, `red`, `pink`), so a label and a
   status share one palette and its measured contrast.
5. **Rights**, the server's: making a label is for whoever may change the project's items (any member; it is part of labelling
   an item); renaming, recolouring, reordering and deleting change every item that wears it, so they are the project's lead's,
   or an owner's or an admin's (`projects.delete-any`), as a shared view's order is. A guest reads labels (in the snapshot) and
   changes nothing; an archived project's labels do not change (D-371).
6. **An item's labels** are given whole and in order (`labelIds` on the item's change). A change of them is a change of the
   item: `updated_at` and `updated_by` move, so a guarded change against an older reading is refused and the conflict names the
   labels. **A move to another project, or out of every one, takes the item's labels off in the move's transaction**: a label
   is its project's, and the database would refuse the move otherwise.
7. **A label deleted** is taken off every item by the key; their `updated_at` stays (the label went, nobody changed the item).
   The snapshot's validator hashes the labels and what each item wears, so every such change answers `200`.
8. **Snapshot**: the project's labels once, in order, and each item's `labelRefs` (places in that list, left out for none),
   read in one aggregate statement for every item: a place is a few bytes where a quoted id is 38. The volume test's project
   of 5 000 items wearing three labels each, with 100 labels and 2 000 links, answers 3.8 MB raw, 204 KB gzipped (ceiling
   600 KB), in a median 92 ms, and its `304` in 22 ms (2026-12-18, a laptop).
9. **Saved views** (amends D-431): `SAVED_VIEW_GROUPS` gains `label`, grouping by each item's first label, and `SavedFilter`
   gains `labels`. A build that does not draw either keeps such a view and never saves over it (`keepsMoreThanDrawn`).
10. **Trail**: `project.labels_changed` for a label made, renamed or deleted (`label`, `from`, `to`: the names, empty for
    none); a new tone or order is not recorded, nor an item's labels (as its other fields are not).
11. **Lock order**: a label's write holds the project's row for no key update, then the label; an item's change holds the
    item, then the labels it names for key share. A label's delete waits for a change that holds it, or is done before it reads.

**The web (plan pull request 12, 2026-12-20).** The List draws labels; the API and schema above are unchanged.

1. **A Labels column**, hidden by default (`shown: false` in `list-columns.ts`), 120 px (96–360). Shown, it moves Item's
   default minimum from its own to 312 px (328 until Estimate became 96 px wide, #2048, so the set still fits a 1440
   window beside the sidebar), so a title keeps room beside a row of chips. Its cell draws as many chips as its width holds (one per
   84 px after the cell's padding, at least one), then "+N" with "and N more labels" said to a screen reader; the cell's
   title names them all, and an item with none shows a dash. The phone's second line shows the first label while the view
   shows Labels.
2. **The cell's editor** is a list of the project's labels with a search, ticked many at once, in the order ticked (the first
   is marked "Sets the group" when more than one is ticked). A name the search does not find is offered as "Create label
   “…”" to whoever may edit the project's items: made by `POST …/labels` with an id of the client's (so a lost answer made
   again makes one label), put into the held snapshot, then ticked. The search and "Create" fold names as the server does
   (`savedViewNameKey`), so "IZMIR" finds İzmir and offers no second one; a name taken meanwhile is said and the labels
   read again. At ten ticked the rest are off and the list says why; a project's hundred, and a name over 40, are said
   too. Done (or Mod+Enter) saves the whole list once, a list equal to what the item wears sends nothing, Escape sends
   nothing. Its change goes through the cell's conflict and refusal (D-448): "… changed the labels to Acil while you were
   editing", Turkish "… etiketleri … olarak değiştirdi".
3. **Grouped by label**: each item under its first label, in the project's order of labels, with "No label" last;
   the group's mark is the label's tone as a dot. **Filtered**: More filters lists the project's labels (six, then "N more
   labels"); an item is kept if it wears any chosen, and the address carries them as `label=<id>`. A label id the project
   no longer has is dropped from the address, as an unknown person's is.
4. **Saved views made before Labels keep it hidden**: one without `columns` reads as it did, and one whose `columns.order`
   does not name `labels` keeps every hidden-by-default column it does not name hidden (`hiddenSinceSaved`). A build that
   draws the label grouping and filter no longer counts them as more than it draws (`keepsMoreThanDrawn`).
5. **Colours** are the eight status tones' tokens; no token is new. A label made in the List is `neutral`; its tone, name,
   order and deletion are the lead's, from a place not yet built.
6. **Budget** (`projects-performance-plan.e2e.ts`, the third measuring shard; `budget:browser`): the 5 000-item world with
   every item wearing three of a hundred labels, Labels shown, at 4× CPU: the scroll under the frame lines, a labels editor opened ≤ 100 ms to its frame,
   and the List grouped by label no more than a quarter slower than grouped by priority, the two measured turn about on the
   same List (a hundred and one groups to five). Measured beside each other because the List test's 150 ms line is for its
   sorted List: on this unsorted one, grouping by priority itself measured 175–200 ms on a laptop, and Labels shown changed
   nothing (grouped by label and back, 170 ms with the column shown and without it).

Left out: the Board's lane by label (a card dropped in another label's lane has no single meaning: replace the first,
add, or move), the phone's item sheet row (its sheet is not on main), and the label management place (rename, recolour,
reorder, delete), each for a decision or a pull request of its own.

**Rejected.**

- **Labels shared by the workspace.** One list for every project would let one project's lead rename another's label, and its
  rights would need a new role; per project keeps the lead's authority and the limit small. A workspace-wide set can be added
  later without changing an item's rows.
- **Labels as a JSON array on `work_items`.** No key could refuse another project's label, a delete could not cascade, and a
  rename would mean nothing to stored names; a row per label is a key the database holds.
- **Ids in the snapshot** (`labelIds` per item): the design's review estimated about 585 KB more at 5 000 × 3, against the
  snapshot's 600 KB gzipped ceiling; places in one list are a few bytes each.
- **Keeping labels across a move** by name match in the destination: silent and surprising (a label "Urgent" in one project is
  not another's); the move clears them, and the same change may give the destination's.
- **Any member renames or deletes** a label: one person's rename would change every colleague's items.

**Cost of reversing.** A later migration drops both tables and the projects index (the reversing SQL is in `0029`'s header)
and **deletes every label and every item's labels**; the contract's fields are optional, so a client of this release reads an
older server, and the routes go with the code. The saved views' `label` grouping and `labels` filter would have to be
refused or dropped from stored definitions.
