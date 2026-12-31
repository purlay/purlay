# D-431. Saved views keep sorts, columns and widths — amends D-377

*Amended by D-457: a column, a hidden field, a sort key and a grouping may name a project's field as `f:<id>`, and a filter keeps clauses on fields (additive).*

*Amended by D-432: the web writes `sorts` (and `sort` for one key in its natural direction) and draws every stored sort key and whole chains; only columns, a grouping the List lacks, or a chain holding `manual` still open as the nearest view with Save as new alone.*

*Amended by D-445: the List groups by priority and due, so a view grouped by either is drawn as it is; only a grouping by label still maps to the stage tree.*

*Amended by D-433: the web writes `columns` for a List view and opens a view whose columns it draws as itself; only an unknown column key still opens as the nearest view with Save as new alone.*

*Amended by D-439: `SAVED_VIEW_GROUPS` gains `label` (by each item's first label) and the filter gains `labels`; a build that draws neither keeps such a view and never saves over it.*

*Amended by D-542: a definition groups by one level or two (`subgroup`) and its filter widens; a view that holds what the web does not draw yet opens as the nearest view with Save as new alone, a clause it cannot apply left out whole.*

**Decided (the owner, 2026-12-16: the List table design and its plan v2, issue #1858; this is its third pull request).** The List
becomes a data table: sorting by up to three columns, columns that a person orders, sizes and hides, and grouping by priority and
due. A saved view (D-377) must keep all of that, or a view would open as something other than what was saved. The definition held
only one sort key, from a list tied to the sorts the tree draws today (`SAVED_VIEW_SORTS satisfies TreeSort[]`), and the groupings
likewise (`satisfies TreeGrouping[]`), so widening what a view keeps meant widening, in the same change, every sort and grouping the
web draws: the later pull requests' work, which this contract had to ship ahead of (review S14).

**What changed.** The contract only: the server accepts and keeps the new clauses, and the web reads them; the web writes none of
them yet.

1. **Still version 1, additive, no migration.** Every new clause is optional, so every stored definition still reads (`v` stays
   `1`). The column is JSONB with its octet backstop (D-377), so no migration is needed. Exports copy the definition as stored.
2. **One sort or a chain, never both.** A definition sorts by `sort`, one key in that key's natural direction (what a view
   held before, and what an older tab reads), **or** by `sorts`, a chain of one to three `{ key, dir }` (`dir` is `asc` or
   `desc`). The definition is a TypeBox union of the two shapes, each closed (`additionalProperties: false`), so a definition with
   both is refused: two answers to "what order?" are not representable. A chain names each key once: JSON Schema's
   `uniqueItems` compares whole objects, so `due asc` beside `due desc` passes the shape, and the API refuses it
   `400 VALIDATION_FAILED` on `definition` (`savedViewDefinitionFault`).
   One cost of the union: a definition that fits neither shape is refused on `definition` as a whole ("Is not any of the shapes
   this field may take."), where a wrong clause used to be named by its path (`definition/sort`). The code and the field stay
   the same, and no client reads the deeper path.
3. **The stored lists are their own** (review S14, option a). `SAVED_VIEW_SORTS` is `manual due priority start title created`
   and `status assignee estimate edited createdBy`; `SAVED_VIEW_GROUPS` is `status assignee stage` and `priority due` (a label
   grouping waits for labels). Neither is tied to `TreeSort` or `TreeGrouping` any longer. The web reads a view through
   `treeSortOf` and `treeGroupingOf` (`apps/web/src/features/projects/views/saved-sort.ts`): a key the List cannot sort by yet is
   manual order, a chain is drawn by its first key in that key's own direction, and a grouping the List cannot draw yet is the
   stage tree. The pull requests that widen the List's sorts and groupings shrink that mapping.
4. **`remaining` stays out** of saved views (QC m3e M3): nothing in the product sets it, so it would sort by nothing. It is in
   neither list, and the definition refuses it, as before. It is written down here so that nobody adds it with the other keys.
5. **Columns.** `columns: { order?, widths? }`. `order` is the columns in the order they stand, column keys (the `fields.hidden`
   pattern), 1 to 32, each once. `widths` is a width per column key, an integer of 32 to 720 px. A record keyed by a pattern
   does not refuse other keys by itself, so it is also closed to keys outside the pattern. Neither may be empty, and `columns`
   itself holds at least one of them: each is written only where it differs from the standard List, so an empty one would be a
   second way of writing nothing. A key no column has today (but within the pattern) is kept: the web ignores it, and a column
   shipped later is not refused by an older server.
   **Two rules are the API's, not the shape's:** a width is on the 4 px step, and there are at most 32 widths. The contract is
   what the native client is generated from, and the generator's vocabulary (`SUPPORTED_KEYWORDS`,
   `apps/api/src/contract/bundle.ts`) has no `multipleOf` or `maxProperties`. Both are refused `400` on `definition` by the same
   pure check as a repeated sort key (`savedViewDefinitionFault` in `@purlay/types`), which the web can run before it saves;
   the schema's `description` says them in words, so a generated client carries them as text.
   **For the reader of `widths` (PR 5a):** `constructor`, `toString` and `valueOf` match the key pattern and are kept as width
   or order keys (`__proto__` does not, and is refused). A reader looks a width up with `Object.hasOwn` or through a `Map`,
   never with `widths[key]` on a plain object, so such a key never reads an inherited function.
6. **The bound stays 4 096 octets** of compact JSON (D-377). With today's column keys the new clauses take about 480 bytes at
   most; the contract itself allows more, 32 order keys of 32 letters and 32 widths with three sorts being about 2.5 KB, and the
   bound holds either way. A filter of many people crowds them out, and over the bound the refusal says what to remove: some
   people from the filter, or some columns.
7. **A tab of this build never saves over what it cannot draw.** A view whose definition keeps a chain, columns, or a sort or
   grouping the List lacks (`keepsMoreThanDrawn`) opens as the nearest view this build shows, and Save is not offered on it:
   Save writes only what is shown and would drop the rest. Save as new view stays, and Modified says why ("This view uses
   options this version can't show. Save your changes as a new view."). It is the guard a newer definition version always had
   (D-377: "Save would destroy what they cannot"), kept for the clauses this build reads but cannot draw. Tabs are not reloaded
   on a deploy, so a tab of this build open after PR 4 or 5a ships meets such views.

**Rollback.** API and web ship in one image (`docs/DEPLOY.md`), so the web cannot be rolled back first. Rolled back below this
change after a later build has written `sorts`, `columns` or a new key, an older server leaves those views out of the list (not
deleted), refuses every reorder of that person's or that project's part (`409 SAVED_VIEW_CHANGED`, since the order must name every
row), counts the hidden views toward the 50, and still holds their names. A rename or a duplicate of such a view, sent by a tab
still open from the newer build, is answered `500 INTERNAL` by the older server (its answer would be a view it cannot draw), with
nothing changed and an error in its log. Hence the rule that once the web writes these clauses, the image is never rolled back
below this change's release (`docs/runbooks/saved-view-rollback.md`); the same floor moves up with every later extension of the
contract (labels add a grouping and a filter clause). A tab opened on a build before this change cannot read such a view and
keeps it out of its writes, the tested fallback since D-377.

**Rejected.**

- **Widening `TreeSort` and `TreeGrouping` here** (review S14): every switch and comparator over them would
  have had to sort by status, assignee, estimate and edited, and group by priority and due, in a contract change. That is the later
  pull requests' work, and this one would not compile alone.
- **`sorts` beside `sort`, the chain winning** (spec v1): a definition could say `sort: 'due'` and a chain starting with
  `priority`, and an older tab would show the order the view no longer has.
- **Version 2.** Every older tab and server would read every view written after it as unreadable, including views that hold
  nothing new. Optional clauses under `v: 1` leave views without them readable everywhere.
- **Letting an older server strip clauses it does not know** (`Value.Clean` on reads), or skip unreadable rows in the reorder
  check, so a rollback hides nothing. It helps only a rollback to a build that already carries it, never one to the builds before
  this change, and it would need a record of its own. The rule above, with the runbook, is what this change carries.
- **`multipleOf: 4` and `maxProperties: 32` in the schema** (the plan's first wording, review S16): the contract bundle
  refuses keywords its client generator is not taught, and teaching the generator is a change outside this repository. The
  check in `savedViewDefinitionFault` says the same two rules, and the bound of 4 096 octets caps the record either way.
- **A closed list of column keys.** The column keys are the web's (`parts/view-fields.ts`);
  a closed list in the contract would make every new column a contract change, and an older server would refuse views a newer web
  saves.

**Cost of reversing.** Narrowing the contract again would make every view stored with the new clauses unreadable (left out of the
list, with the reorder and name effects above); removing them would take a data change of the stored definitions.
