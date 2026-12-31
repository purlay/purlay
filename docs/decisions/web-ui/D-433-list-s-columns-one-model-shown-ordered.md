# D-433. The List's columns are one model, shown, ordered and sized per view — amends D-429, D-431

*Amended by D-545: Fields lists the project's fields among the columns, shown above hidden, and moves them by a grip's menu too; the "+" offers hidden columns back.*
*Amended by D-543: the order and the widths hold a project's fields too, a field named only where it left its standing place.*
*Amended by D-440: the heads themselves resize (a grip on the edge that moves, the width on the frame alone until let go), move (dragged among the others) and open a column menu (its sorts, Move left / right, Hide, Reset width, Width… from the keyboard).*

**Decided (the owner, 2026-12-17: the List table design and its plan v2, issue #1858; this is its fifth pull request, 5a).** The
List drew a fixed set of columns from a list of fields and a set of width classes, narrowed them at 1360 px and dropped Priority
below 1180 px. Fields could only show or hide them, as a menu. A saved view could keep `columns` since D-431, but this build wrote
none and opened a view holding them as one it would not save over.

**What changed.**

1. **One model** (`apps/web/src/features/projects/views/list-columns.ts`). Every column the List has, in its standard order, with
   its key, its words, its standard width (its `size-list-*` token, read through `lengthPx`, D-387), the narrowest and widest it
   may be, whether the standard List shows it, the key its head sorts by, whether it draws a person, and whether it came with
   this model: Item (360, locked first and shown), Status, Assignee, Start (hidden), Due, Priority, Estimate, Created by, Last
   edited by, Last edited (the last three hidden). The lists that name columns are read off it: the fields a view hides by
   default (`DEFAULT_HIDDEN`), the people's columns (faces alone when narrow), each head's sort key (`SORT_KEY_OF_COLUMN`) and
   the columns an old view never had. The head, Fields, the address and the saved view read it; each row draws a column by its
   own cell, so a new column is a model entry plus its cell, and a test fails when the model holds a column a row does not
   draw. Columns and sort keys are kept in a `Map`: a key comes from an address or a saved view, where `constructor`,
   `toString` and `valueOf` pass the key pattern (D-431).
2. **Start and Estimate** are new, read-only columns. Start is a day as Due writes it, never coloured; Estimate is the panel's
   words (6h, 1h 30m) against the column's end edge in tabular figures. Each is a dash when empty.
3. **Widths are one CSS value.** The frame of the List carries `--cols`, the grid template of the drawn columns (the box at
   36 px, Item at its width growing into the slack, each other column at its width), and the head and every desk row are a grid
   on `var(--cols)`. A width a view keeps changes one value and draws no row again, so it is never part of the rows' memo
   (D-369). A person's column at 64 px or less draws faces alone (spec §3.2), its head keeping its name for a screen reader.
4. **No column is dropped for the window.** Wider than the frame, the columns keep their widths and the rows scroll sideways.
   The box and Item are then pinned at the frame's left edge, Item at most 40 % of the frame (rounded down to the 4 px step), and
   nothing is pinned where the pinned columns would take more than half the frame (review S8). Pinned cells take their row's
   surface over what scrolls under them, and Item's edge firms from the divider to the strong edge once the rows are scrolled
   sideways. A cell or head the focus moves to is scrolled clear of the pinned columns (the scroller's left scroll padding, WCAG
   2.4.11); a head the keys reach is scrolled whole into sight, the least that shows it and at once, since focus alone left a
   sticky head at the far edge mostly out of view. **Cues at the edges**: while any column lies past the frame's right edge
   (`data-more-x` on the scroller), the columns fade into the table's surface over 32px (`edge-fade-end`, stopping short of any scrollbar) to say
   there is more, since macOS hides the scrollbar (a shadow cast in from outside the edge was the first cue and said nothing
   on the dark page: the owner's scan before 0.19); while columns have gone under the pinned Item, the same shadow is cast from Item's edge
   beside its firmer rule. Each fades in and out with the scroll (an opacity change, kept under reduced motion as it moves
   nothing). Forced colours drop the fade and the shadow, and Windows, the one system with them, then draws its scrollbar. A stage, a group heading, an add line or a refusal is one cell as wide as the frame, held at its left edge, so its
   words stay in sight. The 1360 px narrowing, the priority bars dropped below it, and the Priority column's absence below
   1180 px are gone (amends D-429). The standard List's columns are 948 px wide, so a window under about 1350 px with the
   sidebar open (1280 included) scrolls them sideways with Item pinned and capped, and a row's hover tools, at Item's end, stand
   over the end of a long title there.
5. **Fields** is a popover (a dialog), no longer a menu: Item first, locked (its lock, never a box), then each column with a grip,
   its box (a `checkbox` button), its name and its width, or ↺ to put a changed width back to its standard. ↑ ↓ walk the boxes,
   **Alt+↑ / Alt+↓** move the focused column a shown place, past any hidden one (the focus stays on it), a pointer drags a row by
   its grip; a hidden column is not moved, as the address keeps only the shown columns' order (`cols=`). Each change is said
   politely with its place among the drawn columns ("Status moved to place 3", "Created by shown", "Due back to 96px"); a
   control that goes with its change hands the focus to its column's box or to the popover, never to the page. It is as tall
   as the window lets it be and scrolls inside past that. Its foot says the hint ("Drag or Alt+↑ ↓") and offers Show the
   default fields, which puts back the standard List's columns, order and widths. Its **Rows** line holds the density switch.
   Below a desk's width (1360 px) the toolbar's density switch leaves the toolbar for that line and the Fields button is its glyph
   and its count ("5/9"); the search gives up its width (to 120 px), so New item keeps the toolbar's line at 1180 px. The button's
   name starts with its visible words, "Fields 5 of 9 shown" (WCAG 2.5.3). Escape closes it and gives the focus back to the button.
6. **The address.** A List writes `cols=`, the shown columns past Item in order (`-` for none; nothing for the standard List's),
   and `w=key.px,…` for changed widths (nothing for none). A Board keeps `fields=`. An old List link with `fields=` still opens,
   and is written back as `cols=` at its next change; since the List writes `cols=` from this build on, a List `fields=` was
   written before Start and Estimate existed, and they stay hidden in it. An asked `cols=` wins over an asked `fields=`. Reading
   `cols=` keeps each hidden column in its place in the order, so a move never shuffles what is out of sight.
7. **The saved view.** A List view writes `columns: { order, widths? }` (D-431) every time it is saved: the whole order, even
   the standard one, Item left out (always first), and a width only where it was changed. The merge rule: a kept order's
   missing keys are appended at its end, unknown keys are ignored, and **a List view without `columns` was saved before this
   model and is read as the List of then**: its `fields.hidden` (or, saying none, the default set) hides what it hid, and the
   columns added with the model (`sinceModel` in the model: Start and Estimate) stay hidden in it. A view with `columns`, and
   the standard List, take the model's defaults (Estimate shown, Start hidden). The rule reads what the view says, never when
   it was saved: a rename, a share or an unshare moves `updated_at`, and a copy is a new row, so a rule by time let an old view
   gain Estimate (and, hiding its own list, Start too) without being modified. Since this build always writes `columns`, a view
   it saved is never read as an old one, and a tab of an older build still open after the release writes none, so what it saves
   stays an old view. A Board's fields are read as kept (its card already had `estimate`).
8. **The guard shrinks again** (amends D-431 point 7, after D-432). A view whose `columns` name only columns this build draws
   opens as itself and is saved over as any view. Only a column key this build has none for, a grouping the List lacks, or a
   chain holding `manual` still open as the nearest view with Save as new alone.
9. **Too big is refused before it is sent.** A definition over the 4 KB bound (`SAVED_VIEW_DEFINITION_MAX_BYTES`) is never cut
   to fit: Save says "This view holds too many people in its filter to keep its columns. Remove some people or columns" as an
   error toast, and Create view says it in its form; nothing reaches the server.
10. **Sorting by a hidden column** (the spec is silent; D-429's precedent): the sort stays, Sort names it, and no head carries
    `aria-sort`, since none is drawn. Grouping is unaffected.
11. **The head cell** stays the grid's focus, keyboard and click target (D-429, D-432). Its words and arrow sit in a sort zone
    that fills it but its own siblings, so plan PR 5b's resize grip and head menu can stand beside the zone inside the same
    `columnheader`, stopping their own clicks, with no control nested in another.
12. **The phone** keeps its row (the box, the title with its line under it, the status pill): no head and no columns, so neither
    `--cols` nor the pinned columns apply. The phone card is plan PR 10.

The places stay right as columns hide or move: `aria-colcount` is the number drawn and each cell's `aria-colindex` its place in
the drawn order; a head that held the grid's tab stop and is hidden hands it back to the row (D-429).

**Exceptions to the design gate (D-401).** Two values stand outside the tokens, named in `packages/tokens/exceptions.json`:
`list-column-bounds` (each column's least and most width and the pinned Item's 40 %, limits a width is clamped to; the defaults
are the `size-list-*` tokens) and `fields-word-below-desk` (the Fields button's word clipped below a desk, so its name still
starts with it).

**Deviation from the spec.** The spec moves the density switch into Fields and shortens the Fields button below 1280 px. The
tokens have no 1280 line, and a token needs its own pull request, so this uses the desk line (1360 px).

**Rollback.** From the release that contains this decision (D-432 ships in it too) the web writes `columns` on every List
view it saves. The image is never rolled back below D-431's release, v0.13.2 (`docs/runbooks/saved-view-rollback.md`). Back
to it, a view holding `columns` opens as the nearest view with Save as new alone, so no List view this web saved is saved
over and nothing stored is lost; one with no `columns` was never saved by this web and reads there as before.

**Rejected.**

- **Widths in the rows' memo** (a width prop on each row): a drag of a width would draw every row of a 5000-item List on every
  frame. One CSS value draws none.
- **Narrowing or dropping columns for the window** (D-429's 1360 and 1180 lines): a column a person chose to show would vanish
  at a width they cannot see. Sideways scroll with Item pinned keeps every column and the item's name in sight.
- **A `<button>` for the sort inside each head**: as D-432 records, the head is the grid's focus target; a second focusable
  element per head would split it. The sort zone is layout, not a control.
- **Fields as a menu of checkbox items** (as before): a menu cannot hold a reorder, a width and the density, and its items cannot
  be walked and moved with the same keys. A dialog with real checkboxes can.
- **Telling an old view by its time** (`updated_at` against the release's instant, this pull request's first round): a rename,
  a share, an unshare and a copy change the time and nothing the view shows, so old views gained columns unasked (the
  independent audit measured it in Chromium and WebKit). What the definition holds is the only thing that says who wrote it.
- **A marker of its own in `columns`** (a version or a flag): `columns` already says it, as `minProperties: 1` (D-431) is met
  by the order this build always writes; a new key would widen the contract for one release's merge.
- **Resetting Fields to the saved view** rather than the standard List: Reset in the views bar already returns to the saved
  view; Fields' button says the default fields, the standard List's.
- **Drag-reorder in the head, resizing and the head menu** in this pull request: plan PR 5b.

**Cost of reversing.** One pull request in the web: a List would again write `fields=` and no `columns`, and views saved with
`columns` would open as the nearest view (D-431's guard); nothing stored would be deleted.
