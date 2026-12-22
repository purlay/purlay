# D-464. A Board view hides columns by key and, at a check, its empty ones, kept with the view as its `lanes` clause

**Decided (the owner, 2026-12-22, asking for more of the Board's customization; the clause, its words and the behaviours below
are the builder's, set with the coordinator).** A Board drew every column of its grouping: each status of the project, or
each person with a card and Nobody. A project with a Backlog nobody looks at during a stand-up, or a filter that leaves three
of eight statuses with cards, had no way to say "not this column" short of folding it, and a fold is a 44 px strip on one
device (`purlay.projects.board.collapsed`), never part of the view.

**What changed.**

1. **The clause.** A saved view's definition takes `lanes`, additive on version 1: `hidden`, 1 to
   `SAVED_VIEW_HIDDEN_LANES_MAX` (32) distinct column keys of `SAVED_VIEW_LANE_KEY_PATTERN` (`^[0-9A-Za-z_-]{1,64}$`: a
   status's id, a person's id, `nobody`, and room for a later grouping's own key, a priority or a field's option), and
   `empty: 'hidden'`. At least one of the two, so the clause is never empty. Taken on a view of any kind, so a List view
   made a Board keeps it; only the Board draws it.
2. **The address.** `lanes=` the hidden keys, sorted and joined by commas, and `empty=hidden`. Over a saved view an explicit
   empty value clears its own, as every clause does. Keys that cannot be one are dropped and at most 32 are read, so a link
   is never a definition the server refuses on Save.
3. **What the Board draws.** Every column of its grouping, then without the ones hidden by key, then, with `empty=hidden`,
   without the ones that have no card after the filter. A card in a hidden column is drawn nowhere, as a filtered card is;
   a hidden column is no drop target (a card's status menu still reaches every status); a column a drop empties is gone
   once the drop is taken; the first Tab stop stays on a drawn card.
4. **Where it is changed.** A column's menu holds Hide column, for everyone (a reader's change is their view's, not a
   write). The Group menu (on a phone, the view options) holds Hide empty columns, a check that keeps the menu open. While a
   column is hidden by key a quiet button ends the row of columns, "Hidden columns · n", whose menu shows each one again or
   all of them. Every column gone says so in the board's place with the way back: Show all columns, or, where only the
   empty ones are hidden, Show empty columns.
5. **Keys are written for the grouping on screen.** A hide or a show writes the keys that name a column the grouping can
   draw (the project's statuses; the members, nobody and every assignee of the project's items), so keys of a status removed
   since or of the other grouping are pruned at the next write and the cap stays honest. A key the grouping does not draw
   does nothing.
6. **Rollback.** The API that takes the clause and the web that writes it ship in one release: that release is the floor
   for a rollback from its first view saved with `lanes` (`docs/runbooks/saved-view-rollback.md`). An older web reads such
   a view as one it cannot draw and never saves over it (D-431's guard).

**Rejected.**

- **A device setting, as the fold is.** A column hidden for a stand-up is the view's point; a teammate opening the shared
  view should see the same columns.
- **Hidden columns as a fold everyone sees.** A strip per hidden column keeps the noise it was hidden to remove.
- **An order of the columns in the same clause.** Wanted later with F7 (columns by a field), and a reorder of statuses is
  the project's, not a view's; the clause leaves room for it by name.

**Cost of reversing.** Remove the clause's reading from the Board and the two controls; views saved with `lanes` would have
to be rewritten without it before the API stops taking it, or they leave the list (the runbook's effects).
