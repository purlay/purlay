# D-448. Cells in the List edit in place; drag from the handle — amends D-366, D-446

**Decided (the owner, 2026-12-17: the List table design and its plan v2, issue #1858; this is its pull request 8; the number
is provisional and may be renumbered at merge).**
After D-446 a cell of the List took the focus but edited nothing: Enter and F2 opened the item in the panel, so a title or an
estimate was changed a screen away from where it was read. The design (spec §4.5, §7, §8, §11) asks for the title edited over
the title and the estimate in a small card under its cell, saved as the person goes, the way a spreadsheet does. A click on an
estimate cell now edits it, so a press on a row can no longer start a drag: D-366 (6)'s rows, carried from anywhere, are
carried from a grip.

**What changed** (`apps/web/src/features/projects/views/cell-edit.ts`, `cell-editor.tsx`, `tree-view.tsx`, `tree-row.tsx`,
`project-views.ts`, `project-screen.tsx`, `apps/web/src/features/shell/global-keys.tsx`, `apps/web/src/ui/windowed-rows.tsx`,
`apps/web/src/index.css`).

1. **Which cells.** Title and Estimate (`EDITS_IN_PLACE`), for whoever may edit the item (`rights.edit`); the other columns
   keep D-446's Enter (the panel) until the choice editors (plan PR 9). A reader's or a guest's cells say `aria-readonly`, F2
   and Enter open the panel as before, and the server refuses their change whatever a page sends (403).
2. **How an edit starts.** F2 or Enter on the cell; a click on the estimate; a double-click on the title. A single click on the
   title still opens the item (D-366's row click), so a double-click opens the panel *and* edits the title, the focus in the
   field: this is the prototype's behaviour, and it keeps the most common click unchanged. Enter on the row (no cell) opens the
   panel. There is no type-to-edit (spec A7). Only the estimate draws a frame under the pointer (`data-edits`): a frame on the
   title would promise a click the title does not give.
3. **Keys in an editor are its own.** Enter saves and keeps the focus on the cell; Tab and Shift+Tab save and move to the next
   editable cell, across rows; Escape and Shift+Escape put the value back and send nothing. `[data-cell-editor]` is topmost
   in `global-keys.tsx`, so Shift+Escape marks no channel read and Space chooses no row; Alt+↑/↓ never moves the row. Only the
   page's own chords go on: Alt+↑/↓ (next unread), ⌘/Ctrl K, ⌘/Ctrl /, ⌘/Ctrl ,.
4. **Leaving.** A title left by blur saves what the server would take; an invalid one is put back with a toast "Title of
   {key} not saved". A press outside the estimate's card cancels it, as a menu's does (spec §7.9); the focus taken from it
   without a press (the palette a page chord opens) saves it, as the title's blur does, and the palette gives the focus back
   to the cell edited. An untouched editor sends nothing on Enter. An editor taken away unsettled (Alt+↓ to a conversation, its row scrolled away) saves its words if valid, else says they were not saved.
5. **Rules.** A title is trimmed and 1–200 characters, its reason said beside the field as it is typed (`role="alert"`), and
   Enter keeps the field open on it. An estimate reads "2h", "90m", "1:30", "1,5", "6 sa" up to `ESTIMATE_MAX_MINUTES`
   (999h), empty clears it; its reasons are the panel's.
6. **Saving.** Through the view's one change path (`actions.change`), optimistic, with `expectedUpdatedAt`. Accepted: a toast
   "Title of {key} set to “…”" with Undo. Not sent (the network): the cell goes back and the view says so once, in a toast
   with Try again (`unsent: 'by-view'`), not again beside the row. A refusal by the server (D-378's open blocker, D-396's
   hard limit, a conflict) is said beside the row as before.
7. **Drag from the handle.** In Manual order at a desk, an item row's task glyph becomes a grip under the pointer
   (`data-drag-handle`, `cursor: grab`); a row is carried from its grip alone. A stage's heading, which edits nothing in
   place, is still carried from anywhere on it; touch never carried a row (D-366) and does not now.
8. **The whole page's restyle.** The Overview table's `[&>tbody:last-child>tr:last-child>*]` made the browser restyle every
   element (about 2 000 on the List) whenever any element's last child changed, so each menu, toast or editor put into the page
   cost a full style pass (14 ms at 4× CPU, measured). It names its cells (`:is(td,th)`) now, and `styles.test.ts` refuses a
   universal subject after a structural pseudo-class.

**Budgets** (`projects-performance.e2e.ts`, `budget:browser`, 5 000 items, 4× CPU). A cell's editor opened by F2, to its
frame: ≤ 100 ms (p95 27 ms locally). A save, the new title in the document: the spec's line is 16 ms; measured p95 23 ms
locally (from 57 ms before item 8), so it is not met yet: the field's teardown and the focus handed back to the cell cost
more than the optimistic change itself (status change p95 14 ms in the same run). The line stays in the test.

**Rejected.**
- *Blur cancels the title*: the spec saves on blur; a title typed and left is a title meant.
- *Drag from anywhere and click-to-edit only on a second click*: a press that might become a drag delays every edit, and a
  person cannot see which press is which.
- *A frame under the pointer on the title too*: its click opens the panel; the frame would say it edits.
- *Every key stopped, the page's chords too* (plan): Alt+↓ to the next unread would be lost while a title is being typed; it
  goes on, and the words are saved on the way.
- *The 1.2 s fade on a saved cell*: it needs a duration token of its own, a token pull request.

**Cost of reversing.** One pull request in the web: drop the editors from `tree-row.tsx`, the edit state from `tree-view.tsx`
and the grip test from the row's `onPointerDown`; nothing is stored and the API is unchanged.
