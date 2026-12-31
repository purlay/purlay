# D-542. A saved view's filter, grouping and calculations widen once — amends D-377, D-431, D-457

**Decided (the owner, 2026-12-31: the six answers to the List plan of v0.22.0, issues #2285, #2387, #2286 and #2273).** Four pieces
of work each need a saved view (D-377) to keep more: "or" in a filter; relative days, who made an item and items without a label;
a second level of grouping, a Board's rows across its columns; and a calculation under a built-in column. Every widening moves the
floor a server can be rolled back to ([the runbook](../../runbooks/saved-view-rollback.md)), so the contract widens once, ahead of
the screens. An "or" of one level and at most five sets is enough: sets in sets cannot be read on a screen.

**What changed.** First the contract and what accepts it; then, in the same release, the filter as the web applies it ("The filter
applied", below). The List draws a second level, and its Group menu chooses it ("Two levels in the List", below).

1. **Still version 1, additive, no migration.** Every new clause is optional and every stored definition reads as it did, word for
   word. The bound stays 4 096 octets (D-377): five sets of five statuses, five people, a range and three options of a field fit
   it, and a view past it is refused with the reason it had.
2. **"Or" sets.** `filter.any` holds two to five sets, each the filter's own clauses (`statuses`, `assignees`, `priorities`,
   `types`, `labels`, `due`, `start`, `makers`, `estimate`, `fields`). An item passes when it passes every clause of the filter's
   own **and** at least one set. `hideFinished` and `blocked` are the filter's own alone, so they hold for every set. One set is
   written as the filter's own clauses, never as `any`: a view without an "or" stays readable by an older release.
3. **A set always says something.** A set with no clause, or with an empty list, would let every item through and undo the sets
   beside it; both are refused. An empty list among the filter's own clauses stays accepted, as it was.
4. **Days.** `due` and the new `start` take one shape: before a day, between two days, none, or `{ kind: 'range', range }` with
   `past`, `today`, `this_week`, `next_week` or `this_month`. A date field's `dates` take the same five names. A range is kept by
   its name and read on the day the view is opened, in the workspace's day; a week runs Monday to Sunday (D-375, D-422, D-445).
5. **Nobody and nothing.** `null` among `labels` is an item without a label, and among `makers` an account deleted for good
   (`createdBy` is `null`); an erased, anonymised account keeps its id (D-256) and is not nobody.
   `estimate` is minutes at least, at most or both, or `{ none: true }`.
6. **A second level.** `subgroup` takes what `group` takes. It exists only in the shapes that also require `group`, so a second
   level without a first cannot be written.
7. **Calculations.** `calcs` also takes a built-in column's key: every column past Item (`CALC_COLUMNS`). The estimate takes every
   calculation, the rest `none`, `filled` or `empty`. A project's own field stays unchecked, as the server knows no field's kind.
8. **Refused on a write, by name, on `definition`** (`savedViewDefinitionFault`): a second level that is the first again, a day
   range or an estimate range the wrong way round, a set with an empty list, and a sum of a built-in column that holds no number.
   The shape refuses the rest. **A due range the wrong way round was accepted before;** a view that keeps one still reads,
   and is refused only when its definition is sent again. The web never wrote one.
9. **A web that does not draw a clause** opens the view as the nearest one it can (D-431) and offers no Save over it. A clause it
   cannot apply is left out whole: "this label or none" drawn as "this label" would hide items the view keeps, so the
   nearest view shows too many items, never too few. The later pull requests take each clause out of that mapping
   (`saved-sort.ts`, `calcs-address.ts`) as they draw it; the filter's are out of it.

**The filter applied (2026-12-31, #2285, #2387).**

- **One rule**, `filterMatcher` (`packages/types/src/projects-filter.ts`), says whether an item passes, for every view, the count on
  the Filter button and a saved view. A range becomes its days once a pass, on the workspace's day (D-375), for the due day, the
  start and a date field alike (`projects-date-ranges.ts`).
- **A set that asks nothing falls out of the "or"**: one whose every clause names a field since deleted, or a value the project
  lost, never passes every item. One set left is written as the filter's own clauses. Where the filter asks the same thing already
  (its own assignees and the set's), one clause cannot say both, so the "or" stays, of that one set; a definition, which takes two
  sets or more, then keeps it twice, and it reads back as one.
- **The address** says each clause as the older ones: `start=` as `due=`, both also `range:this_week`; `maker=` ids and `none`;
  `label=none`; `estimate=60~480`. The sets are one parameter, `or=`, with `|` between the sets and `;` between a set's clauses, each
  written and read by the code of the filter's own. One parameter rather than one a set: the view's state is a fixed set of
  parameters, each left out, given or cleared (`or=`) as one. What cannot be read is dropped; more than five sets are read as none,
  as the first five alone would hide what the others keep.
- **Counted**, every clause of every set, and cleared with the rest. The card (below) makes and edits them.
- **A view that keeps more than is drawn says so as it opens**, in a line under the bar, not only on Modified's tip once changed.
- **Who made an item is not judged against the members**: what a person made stays when they have left.

**The filter card (2026-12-31, the owner's approved pictures).**

- **It takes More filters' place**, opened by the same entry of the Filter menu and of a phone's Display options. The quick choices stay in
  that menu.
- **A group is made with its first condition and goes with its last**, so no group stands empty but the only one: an empty "or" group
  would say "everything" on the screen and nothing in the filter.
- **A condition that asks nothing yet is the card's alone.** The filter cannot say it, so it is not in the address and does not
  narrow; it is gone when the card closes.
- **Conditions beside "or" groups are drawn as a group of their own, "In every group".** The pictures have no such group, but a link, a
  saved view and a column's Filter by can make one. Folding it into each group would change what the view keeps.
- **Before a day stays** beside the ranges, which the pictures leave out: views and links from before the card hold it.
- **Blocked only is shown in the card only where it holds as it opens**, since it narrows the list and Clear lets it go.
- **Deleted account is a maker to choose only where one made an item here.** Someone who left the workspace is still filtered by where a
  link or a view names them ("Former member"), but cannot be offered: the web does not know their name.
- **A column's menu opens it on a condition** (Filter…, `WorkActions.filterBy` to `ToolbarFilter.ask`, #2273): the condition the lone group or every group holds,
  else a new one there, and the focus goes back to the head.

**Two levels in the List.** The List cuts each group by a second grouping (#2286, `group-lines.ts`): a sub-group's heading under its group's, then its items.

- **One model, two depths.** The items are put in order once, for the first level; the second only deals each group's out in that order.
  Counts, late, estimate and the column calculations are of the heading's own items. The share done is left out at a status and under
  one, the late count under a due group, where each would say what the heading above it says.
- **Folds** are kept with the first grouping's. A sub-group's key names its group and its grouping, so a sub-group folded under one group is open
  under another, and the group of none of one grouping is not that of another.
- **A change of a few items** takes each out of the group and sub-group it stood in and puts it where it stands now (`group-patch.ts`),
  with the same result as making the groups anew; every group no change touched stays the same object, so its rows are not drawn again. A
  changed stage, a place in the sort that may move and more than a hundred items at once make them anew.
- **Both headings are held** under the column heads while their rows scroll, each swapped on its own.
- **The keys and a screen reader** read three levels: a group 1, a sub-group 2, an item 3, each with its place and count in its set, since the
  grid draws only the lines in sight.
- **Chosen in the Group menu** (Sub-group, there only while something groups the List) and held as `subgroup=` in the address. One rule
  (`subgroupPart`, `view-state.ts`) says what may stand beside a first level, for the address, a definition, a deleted field and the
  menu's change alike: none without a first, none equal to it, as the server holds. What breaks it is dropped where it is read, without
  a word: nothing is hidden by it. Another first level keeps the second; the second chosen as the first is let go rather than
  the two changing places, which nobody asked for.
- **The List's and the Board's** (below). A Timeline and a Calendar neither read nor write one, so one made from a List keeps the first
  level only; one that already keeps two opens without the second, says so and is never saved over.
- **No drag between sub-groups in the List**: a grouped List drags nothing (D-445), at one level or two.

**A Board cut across (#2286).** On a Board the second level cuts the columns across: a band per group of it, in the List's groups and under the
List's group heading, with a well per column.

- **Said as "band" in the code** (`board-bands.ts`): "lanes" are the Board's columns there, in the address and in a definition (D-464).
- **The contract is unchanged.** A Board by status is one without a grouping in the address (`subgroup=` alone), and names its columns in a
  definition (`group: 'status'`), which holds no second level without a first. Both spellings read as one state, so neither is Modified.
- **By anything but a day and the columns' own.** A card that goes to another band takes its value, and a due group does not say which day. A field a
  Board makes no columns of (a person, a checkbox) leaves them the statuses', so status is then the columns' own. A Board that keeps either opens without it,
  says so and is never saved over.
- **A band stands for the cards drawn.** One whose every card is in a hidden column is not drawn; the hidden columns' button is there as long as the
  columns are hidden. A band of no card is not drawn, and with no card at all the columns stand as on any Board.
- **The Board scrolls in its own box, at a desk and on a phone**, the columns' heads held at its top and a band's under them. Without a second level it is the
  Board it was, drawn by the same code.
- **Always windowed** (`band-layout.ts`, `use-band-window.ts`): every card has a place by arithmetic, from its height once drawn and a guess before. A line at 200
  cards, as a column has, would change what is drawn and move the scroll as somebody else's card came or went across it. What stands
  at the top stays there as cards above it come, go or are measured.
- **A card let go in another band takes the band's value**, and the column's with it where that differs: a label (in its only one's place), a person, a
  priority, a choice, a tick; none of it in the group of none. One item is one `PATCH` with both in it, which the API writes in one transaction, so it is
  shown at once, has one Undo and is put back whole when refused or in conflict. Many carried together are the bulk change they were, each item's
  two values in its one entry. That entry holds one of a project's own fields (D-511), so many are refused where both the columns and the bands are such
  fields: two calls could leave half of it. No route was added.
- **A place that takes none says why while the card is over it** and shows no landing place: a card of several labels (which one gives way is
  the person's to say), a former member's band, a stage (Move under… changes where an item belongs, which may be a task deep in one), no right to
  edit. Of many, those that can't go are left out and named, and the place is refused only where nothing would be written.
- **The band is the one at the pointer's height**, read just inside the held heads and the foot, so nothing lands in a band scrolled out of sight. The Board
  goes on up and down by itself at its edges, as it does sideways.
- **A folded band takes the card by its head**, ringed, and stays folded, as a folded column does. It gives its own value alone: no column is shown there to
  let a card go in, so its status would change unseen. Opened under a held card it would move everything
  below away from the pointer, and be left open by a card that only passed.
- **By the keys, M carries the focused card** (or the chosen ones): arrows, Enter, Escape, each step said politely. Not Space, which chooses, nor an arrow with
  a modifier, which a screen reader or the system takes. Touch has the card menu's Move to group, as it has Move to status.
- **An item made by a band's +** starts with its value in the first status; a former member's band has none. One made at a column's head takes the column and no
  band's value, so it lands in the group of none, which opens and is brought into sight.

**Rollback.** Checked with the code of v0.20.2 and of main before this change: each reads every older definition and refuses every
new one; its API leaves such a view out of the list, answers a reorder of its part `409`, holds its name, answers its rename and
its copy `500` with nothing changed, and leaves what is stored as it was. The floor for a view that holds a new clause is v0.22.0.
A test runs the runbook's query against each new clause.

**Rejected.**

- **Widening with each feature:** four floors in one release line, each with its own query and its own effects.
- **Version 2:** every older server and tab would lose every view saved after it, those that hold nothing new among them (D-431).
- **Sets within sets, or a tree of "and" and "or":** no screen here can show one, and every later change would carry it.
- **`hideFinished` in a set:** "finished ones hidden, but only for Ayşe" is a filter nobody asked for and no line can say.
- **Storing a range as its days:** a view called This week would show the week it was saved in.
- **The second level as `groups: [first, second]`:** `group` would then be said in two ways, and an older release would read none
  of them.
- **Leaving a second level without a first to the check of a write:** the type would then allow what the server refuses.

**Cost of reversing.** Narrowing the contract makes every view that holds a new clause unreadable (left out of the list, with the
effects above) until its stored definition is changed.
