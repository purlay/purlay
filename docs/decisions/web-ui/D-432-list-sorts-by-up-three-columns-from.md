# D-432. The List sorts by up to three columns, from its heads — amends D-429, D-431

**Decided (the owner, 2026-12-16: the List table design and its plan v2, issue #1858; this is its fourth pull request).** The
List sorted by one key, chosen in a menu, and its column heads, made a real grid row by D-429, said the sort without making it. A
saved view could already keep a chain of up to three keys and five more keys (status, assignee, estimate, last edited, created
by) since D-431, but this build drew only a chain's first key and opened a view holding more as one it would not save over.

**What changed.**

1. **One comparator, a chain of keys.** `compareBy` in `@purlay/types` (`projects-tree.ts`) takes the chain (`TreeSort`, up to
   three `{ key, dir }`; none is the manual order) and a `SortContext` (titles and names compared in the screen's language, a
   status's place in the project's order, a person's name). Each key breaks the ties of the one before. The keys: priority,
   due, start, created, title, status (the project's order), assignee and created by (by name, `Intl.Collator` of the screen's
   language, so "Çağrı" sits between "Cem" and "Deniz" in Turkish), estimate, last edited. `remaining` stays a key the
   comparator knows and nothing offers (D-431).
2. **Directions.** Each key reads first the way a person looks for it: priority most urgent first and last edited newest
   first (`desc`), every other key from the smallest (`asc`). A direction turns the comparison of values only: **a missing value
   is last both ways** (no due day, no estimate, no priority, nobody, a person the workspace no longer lists, a status the
   project does not list).
3. **Ties.** What every key leaves tied is settled by the order the project numbered its items in, then the id: deterministic
   and stable, as each single sort was. A chain that **ends in priority** keeps priority's own rule (design §6.34): its ties are
   the manual order (the rank among siblings, the tree's order across levels in a group), then the id. So a lone key orders
   exactly as before, and the old tests pass unchanged in what they assert.
4. **The tree and the groups.** The tree sorts each set of siblings by the chain; a grouping sorts each group's items, taken from
   every level, by it. Stages keep the plan's order under any sort (G0 minor 2). The one-item path holds: a change rebuilds the
   tree only when it touches a key of the chain (or the rank where ties are manual, or the parent) — `placedAlike`, shared by
   `updateTree` and the List's `patchedLines`. A change of anything under a sort by last edited moves that item, as it should.
5. **From the heads.** A click on a sortable head sorts by that column alone in its natural direction; again turns it; a third
   time, on the lone sort turned, returns to the manual order. **Shift+click** adds the column at the chain's end, natural, or
   turns it where it stands; a fourth is refused with a toast ("Three sorts at most. Remove one in Sort first"). **Enter** and
   **Space** on the focused head do what a click does, **Shift+Enter** and **Shift+Space** what Shift+click does (a held key
   sorts once; a click or a key with Ctrl, Alt or ⌘ is the system's, never a sort). The head stays the grid's focus target (D-429). Item, Status, Assignee, Due, Priority, Created by and Last edited
   sort; Last edited by does not (nothing orders "who edited"). Start, Created and Estimate are sorted from the Sort popover until
   their columns ship.
6. **The look** (review S13): a sorted head's label in `ink`, an arrow (up ascending, down descending) after it, and with two
   keys or more the column's place as an 11 px tabular numeral (`text-door`) after the arrow, never a superscript. A sortable
   head answers the pointer with the row hover's grey and the press with the buttons' press grey; its focus ring is the 2 px ring
   inside it, from the keyboard only.
7. **What is said.** `aria-sort` is on the first key's head alone. With two keys or more each sorted head's name says where it
   stands and which way ("Due, sorted 2nd, ascending"): in the name, not `aria-description`, which VoiceOver reads unevenly. A
   change of sort, from a head or from Sort, is said politely on the screen's live line ("Sorted by Priority, descending, then
   Due, ascending"; "Manual order").
8. **Sort popover.** *Amended by D-457 (F6, the approved fields prototype): the desk's popover is now a menu like the Board's
   and a phone's (below), with the first key's direction as its own choice above the keys and each key's glyph, choosing a key
   putting it first and naming the others under it. The chain editor is kept, not dropped (the owner's decision): it moved to the
   menu's foot, folded under **Sort chain** (`aria-expanded` on the item that opens it, the menu staying open), on a desk and in
   a List's phone options alike. Open, it draws a line per key (its place, the key, its direction with the head's arrow;
   choosing the line turns it where it stands) with its own Remove, the middle key's too; Add a sort, a submenu of the keys the
   chain does not hold (the List's own, then the project's fields), which closes the menu as a key chosen above does, the fold
   staying open for the next; "Three sorts at most", Add a sort gone at three; and on a desk alone, since a phone draws no head,
   "Shift+click a column head adds a sort". Every part is a menu item the arrows reach in its order; a line removed hands the
   focus to the Remove of the line that takes its place, else the one before, else Sort chain. Point 5's toast stands. A line
   no longer changes its key in place: remove it and add the other. The rest of this point describes the popover it
   replaced.* On a desk the List's Sort button opens a popover: a row per key (its place, the field, Ascending |
   Descending, Remove), Add a sort, Manual order, the reason a row cannot be dragged, and "Shift+click a column head adds a
   sort". The button says the chain ("Sort · Priority, Due") with a count from two keys. The popover opens under the button's
   left edge, so it does not slide while the button's words change; opened by a click the popover takes the focus (no ring for
   a click), from the keyboard its first field does; a field changed keeps the focus, Remove hands it to the Remove of the row
   that takes its place (else the one before, else Add a sort), Add a sort to the new row's field. The Board's Sort menu and a phone's
   options keep one key at a time: choosing a key puts it first and keeps the others after it (three at most). Under the
   chosen key a line says its direction and the keys kept after it, each with the head's arrow beside its word ("↓ Descending,
   then Due ↑ ascending"), read with it as its description; choosing the key already first turns it, since a phone has no head
   to click. Group by, Sort and Show only are each a labelled group of the menu, so Status and Assignee, a grouping and a sort
   alike, are said inside their own group. The Board reads the first key alone, as before (a card's column is already one
   key's group). The `title` key is called **Item** in every sort (the head's word, D-429; the design spec §6.34's "Title"
   names the field, not the sort), so a head, its announcement and Sort say the same word.
9. **The address and the view.** `sort=due` for one key in its natural direction (every old link still opens),
   `sort=priority.desc,due.asc` otherwise, written `priority.desc%2Cdue.asc` since the address is written by `URLSearchParams`,
   as `fields` already is (a typed comma reads the same); an unknown key or direction, a key twice, `remaining` and links past the third are
   dropped. A saved view is written `{ sort }` for one natural key, what a tab of an older build reads, and `{ sorts }` for
   anything else (D-431). Both read back to the same chain, so a view saved one way and shown the other is not Modified.
10. **The guard shrinks** (amends D-431 point 7). A view keeping a chain, or a sort by status, assignee, estimate, last edited
    or created by, opens as itself and is saved over as any view. Only columns, a grouping the List lacks, or a chain holding
    `manual` (which the web never writes) still open as the nearest view with Save as new alone.

**Rollback.** From this release on the web writes `sorts` and the new keys. The image is never rolled back below D-431's release
(`docs/runbooks/saved-view-rollback.md`): an older server leaves those views out, and reorders fail for their owners.

**Rejected.**

- **Negating the whole comparator for `desc`**: it would put the undated first and turn the final tie-break, so the same chain
  turned would not be the mirror a person expects.
- **The manual order as every chain's last word**: due, start and title have always settled ties by the order items were
  made; changing it would reorder lists nobody re-sorted. Only priority, whose rule it always was, keeps it.
- **A `<button>` inside each head** (the APG sortable table): the head is already the grid's focus target and row 1 of the
  keyboard's walk (D-429), and cells take the focus later the same way; a second focusable element per head would split it.
- **Writing `sorts` for a single natural key**: an older tab would read the view as unreadable for nothing.
- **Unsorted heads in `ink-tertiary`** (the design's table, raised by the review panel to widen the gap to a sorted head):
  D-429 drew the heads in `ink-secondary`, which reads crisper; the sorted state is carried by `ink`, the arrow and the
  numeral, not by greying the others.
- **The Turkish sentence of the design ("Önceliğe göre azalan … sıralandı")**: it needs each key's dative case, which a key
  name alone cannot give; "Sıralama: Öncelik, azalan, sonra Son tarih, artan" says the same without inflecting.
- **The refused fourth key as an assertive alert**: every refusal of the List is a toast, read politely; one assertive kind
  would be the only one.
- **Rewriting an address whose `sort` holds nothing valid**: the List draws the nearest chain and the next change writes the
  canonical form, as every other clause of the address does.
- **A second sorting implementation for the List** beside the tree's: the Board, the Timeline and the groups share
  `compareBy`, so every view orders alike.

**Cost of reversing.** One pull request in the web and `projects-tree.ts`; views saved with `sorts` would again open as the
nearest view (D-431's guard), nothing deleted.
