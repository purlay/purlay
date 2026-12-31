# D-448. Cells in the List edit in place; drag from the handle — amends D-366, D-446

*Amended by D-549: a press outside the estimate's card, and a field's, saves what was typed (point 4).*

*Amended by D-458: under the pointer a cell that edits in place shows one rounded well in the table's surface under its words, not a 1px frame (points 2 and 9); in forced colours a 1px line in the system's text colour.*

*Amended by D-458 (point 11): the Status and Priority menus open 4px under the whole cell, on the chosen value, named by their column, each digit a keycap said as `aria-keyshortcuts` (points 9 and 10).*

*Amended by D-458 (point 12): the conflict's dialog and its refusal line are one note line under the row, in the table head's surface, Keep theirs a ghost and Use mine a secondary, the words ending with a full stop; the cell's red underline is gone; a write that landed meanwhile is the same line with OK, kept on the List until answered (point 13).*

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
frame: ≤ 100 ms (p95 27 ms locally). A save, the new title in the document: the spec's line is 16 ms; measured p95
20.5–22.2 ms locally (p50 18–20, to the frame p50 20–23), from p95 28–33 ms before #2073, so it is not met yet. Both
ranges are three runs each of the test alone (`PURLAY_E2E_PERFORMANCE=only`, chromium-dark), main's and #2073's back to back
on one machine on 2026-12-20; the p95 23 ms first written here was one run on another day (57 ms before item 8). The save, the field's teardown and the focus handed back to the cell are
drawn in one pass with the screen; #2073 took two walks of every item out of it (the List's drawn order made again, and two
sets of its 5 000 ids in `useKeptPlace`; the closed bulk delete's words). What is left is the pass itself: the List and the
screen drawn again, the rows' second pass that hands the focus back, and the layout the held heading reads (status change
p95 16–20 ms in the same runs, against 14 ms here before: this machine reads slower now). The line stays in the test.

#2106 took three more passes out of the save's task. The focus handed back to a cell that already holds the tab stop is
given at once, not asked of two more renders of every drawn row (`windowed-rows.tsx`). The Projects toast is one object, so
the views' bar, memoised on it, is no longer drawn again for an item's change (D-369). A parent's row is drawn again only
when its children's count or done count changes, not when a child's title does. Measured p95 15.9–16.5 ms in four of five
runs, under the line in one of them, and 21.9 ms in the fifth (a busy machine: its cell steps were slow too, p95 24.6); 50
saves pooled, p50 13.9 and p95 16.5 ms. #2073's code, measured between them in the same session on 2026-12-21, gave p95
22.2–25.3 ms (pooled p50 18.2, p95 24.5). So the save is under the line at the median and at its edge at p95, which the test
holds it to: not met yet. The first save of a page is the slowest in four runs (15.9–17.8 ms: its code runs for the first
time). A trace of the key's task (10 saves, medians, the trace's own cost included) gives 20.7 → 15.0 ms:

| Part | Before | After |
|---|---|---|
| React's render: the screen, the List, the edited row (the views' bar and two row passes before) | 9.8 | 5.9 |
| Commit's layout effects: the focus handed back, one forced style and layout (two layouts before) | 3.1 | 2.4 |
| Commit's DOM changes: the field and its hint taken away | 2.5 | 2.1 |
| The request sent in the key's turn (D-366) | 1.0 | 0.9 |
| The snapshot's patch and the cancelled read | 0.5 | 0.5 |
| Passive effects | 0.4 | 0.5 |
| Other: the browser's own, microtasks, the key's handler | 3.2 | 2.6 |

The toast and its words are not in this frame: they follow the server's answer. Cutting further would mean the screen not
drawn again for one item's change, or the request sent after the frame (against D-366).

The owner accepted the save as it stands for v0.19 (2026-12-21). The 16 ms line stays in the budget as information and is not
loosened. Revisiting D-369 (one redraw per item change) or D-366 (the request in the key's turn) to get under it is #2108, for
v0.20.

**Rejected.**
- *Blur cancels the title*: the spec saves on blur; a title typed and left is a title meant.
- *Drag from anywhere and click-to-edit only on a second click*: a press that might become a drag delays every edit, and a
  person cannot see which press is which.
- *A frame under the pointer on the title too*: its click opens the panel; the frame would say it edits.
- *Every key stopped, the page's chords too* (plan): Alt+↓ to the next unread would be lost while a title is being typed; it
  goes on, and the words are saved on the way.

**The choice editors (plan PR 9a, issue #1996; the same decision, extended).** The Status, Priority, Assignee, Start and Due
cells join (`EDITS_IN_PLACE`, chosen columns in `cell-edit.ts`); item 1's "other columns keep D-446's Enter" now holds only for
Created by, Edited by and Last edited.

9. **Opened over the cell, drawn as the panel draws them.** Enter, F2 or a click on the cell (a frame and the pointer's hand
   under it, `data-edits="chosen"`); D on a row or a cell opens the due date's (the panel and the Board keep their D). The
   Status is its pill's own menu, which the cell now opens too (`StatusMenu`'s `cell`; the pill's own press opens it by
   itself, as before, so the most common status change costs what it did); Priority a menu as the bulk bar's; the
   Assignee the person picker; Start and Due the day picker (`cell-choice-editors.tsx`). The pickers take an `inCell` prop: open
   as drawn, at an anchor over the cell, how they ended told to the List, the focus never handed to the anchor. The person
   picker in a cell lists Assign to me first and Nobody last (the panel keeps Nobody first). Panels, cards and My work draw
   them as before.
10. **Keys.** A digit in the Status menu is the status at that place (the first nine have one; past nine none, as the panel's
    menu draws them), in the Priority menu 1–4 and 0; never the row's. The picker's search has the focus, so I is typed there.
    Tab from a typed editor lands on a chosen cell unopened (a menu is never opened by passing it); Tab in a menu or the
    person picker leaves for the next editable cell; Escape closes, sends nothing and gives the cell its focus. A menu's or
    picker's keys and presses stop at its cell (`EditorScope`; the status pill's menu, which is no editor of its own, keeps
    them by its menu's handling, a letter and a press in it measured in Chromium), and its card is `[data-cell-editor]`.
11. **Saving.** A choice is guarded by the item as it was when its editor opened (#1980's `ChangeGuard { seen }`, closing its
    gap for the List's menus, the status pill's included; a row's digit and the Board's menus still guard as the change
    leaves). A status goes through
    `status-moves.ts` (D-378, D-396), an assignee through `assignee-move.ts`, the others through the List's save as item 6
    says, each with its own words ("Due date of OM-12 set to Dec 23"). Start ≤ due is kept by the picker: the days past the
    other of the pair are off and say why when picked. The same-field conflict dialog and Retry's re-read are plan PR 9b,
    below.

**Budgets of the choice editors** (the same run's way). A cell's menu opened by Enter, to its frame: ≤ 100 ms (p95 34–35 ms
locally). A choice in it, the new priority in the document: the spec's 16 ms line, measured p95 24–27 ms locally since
#2073 (p50 21–22; from p95 33–36 ms before it), about a title's save above, so not met yet either; the line stays in the
test. Since #2106, p95 19.0–23.8 ms (p50 16.2–18.6) in the five runs above, against 23.5–27.2 (p50 20.1–22.4) for #2073's
code in the same session: still over the line. The status pill's own
change is as on main: p50 to the document 7.4 ms, to the frame 25.4 ms, against main's 7.5–8.2 and 25.1–27.2 ms. (While the
pill's press began the cell's edit, its frame was p50 31–33 ms: that is why the pill keeps its own menu.)

**A conflict decided under the cell (plan PR 9b, issue #2006; the same decision, extended; #1991 closed by it).** D-366's
409 path stays: a refused stale change reads the item again and compares what the person sent with what was shown
(`conflictOf`). What follows is one pure choice of the screen's, `courseOf` in `conflict.ts`:

12. **Held, resent or asked.** The item already holding the person's values counts as saved, said as any save is (its
    toast with Undo), and no conflict is. A
    write to other fields only sends the change again at once against the item as it is. A field the change sets that no longer
    has the value the person saw asks, whoever wrote last. The row, the item panel and a change of many items ask this one
    choice (#2745); a change of many has nobody to ask, and says the item was not changed.
    *Amended 2026-12-29 (#2745):* a last write by the viewer themselves (`updatedBy`), from another tab, was sent over at once.
    An item knows only its last writer: where somebody else had written the title and the viewer then another field, their title
    was overwritten unseen. It asks now as any other, and only the words differ: the viewer's own write is never said as
    someone else's, and names nobody ("While you were editing, the priority changed to Urgent.", **Leave it**).
    **An Undo asks before it sends** (#2745, `put-back.ts`): where the item no longer holds what the change left, it is not
    sent, and a toast names the item and says that it changed, or that it is gone. Sent with the item's newest time, it was
    taken by the server and wrote over their value. A change of another field is no hindrance; an item put back already says
    nothing. So is the Undo of every change of one item's values made in a project's views and panel. Two have a way of their
    own: closing a stage (D-511), and My work's Mark done, whose list holds no finished item to ask: its Undo is sent guarded by
    the time its own answer gave, so any change since refuses it, and a toast says so. A row dragged within its siblings is a
    place and no value: its Undo puts it after the row it followed, whoever moved it since.
13. **Asked under the cell.** A view may say a conflict itself (`SaidByView.conflict`); the List does. While the focus is
    still in that cell, a dialog opens under it (`cell-conflict.tsx`, `role="alertdialog"`, the menus' card): "{name} changed
    the {field} to {value} while you were editing" and "Your change to {value} wasn't saved.", **Keep theirs** focused and
    **Use mine**, of one weight; Tab and Shift+Tab stay between them; Escape and Keep theirs give the cell its focus back; a
    press or the focus outside keeps theirs and leaves the focus where it went. Moved on, the focus is not taken: the same words
    are the row's refusal line (`role="alert"`, as a blocked finish's) with **Use mine**, and no toast says them again; a row
    not drawn (folded, filtered out, scrolled away) has them said in a toast with Use mine instead. "On the cell" is the cell
    itself having the focus: an editor opened on it again is not interrupted. Use mine is guarded by the item as it was read
    after the refusal, so a write landing while the person decides refuses it in turn and is asked about afresh. The other
    views and the panel keep D-366's note and toast.
14. **Try again reads first.** A change the network never answered may have been saved with its answer lost. Try again
    (`change(…, { reread: true })` in `optimistic-change.ts`) reads the item before sending: holding the values already, it is
    settled as saved and nothing is sent; otherwise it is sent against the item as it was when the edit began, so a write
    that landed meanwhile still meets the conflict path. A read that fails is said as the send was.
15. **The panel's title keeps what is typed (#1991).** A live write of the title while the person types in the panel's title
    field no longer replaces their words; a field not changed follows it. Their save is then refused as stale (#1980's guard)
    and the panel's Use mine decides, as for any field. The panel looks as it did.

**Budget of the dialog.** Opening it is one line of D-369's: ≤ 100 ms at 4× CPU, from the item's answer read again after
the refusal to the dialog's frame (`conflictOpen`), on the 5 000-item List. Measured p50 37 ms, p95 41.7 ms locally. `budget:browser` holds its median against the runs before it
("projects cell conflict dialog at 4× CPU, to the frame, median"), as it holds the cell's menu.

**The save's fade (issue #2085, its token #2083; the same decision, extended).** It was left out above for want of a token.

16. **A cell the server took fades.** Once a cell's save is accepted, the whole cell fades from the accent's soft fill
    (the colour of its editing fill) back to the row's ground over `duration-save-fade`, 1.2 s (the table spec §7, step 2).
    This covers a title, estimate, start, due, priority or labels saved in place, a status from its pill's menu, and an
    assignee. The value is drawn at once and the fill only fades behind it, so the token gate counts it among the motions
    that delay nothing.
    - A refused or unsent save does not fade.
    - A status set by a digit on the row, its menu closed, is the row's shortcut rather than the cell's edit, and does not
      fade.
    - Under reduced motion no cell is marked (`prefers-reduced-motion`, read by `ui/reduced-motion.ts`), and the token is 0 ms
      as well. A fade of no length was seen in Chromium to end without its event at times, which would have left the mark on.
    - In forced colours the system paints the cell's ground, so no fill shows there either.
    - The toast still says the save.
17. **Off the save's paint.** The List marks the cell (`data-saved`, `saved-fade.ts`) when the change ends accepted, and a CSS
    animation draws the rest. No row is drawn again for it.
    - The mark goes when the animation ends, or is cut off (its row hidden), so a row drawn or shown again later does not
      replay it.
    - A second save while it fades starts it over.
    - The text on the fill at its start reads at 16.2 / 8.7 / 5.4:1 in light (ink, secondary, tertiary) and 14.9 / 9.0 /
      5.8:1 in dark.
    - The save's own line (`cellSaved` at 4× CPU, three runs each, on one machine) is unchanged. Without the fade:
      p50 19.9–22.6 ms, p95 22.5–27.8 ms. With it: p50 20.3–24.5 ms, p95 22.3–28.9 ms.

**Cost of reversing.** One pull request in the web: drop the editors from `list-cells.tsx` and
`list-title-cell.tsx`, the edit state (`use-cell-editing.ts`) and the grip test from the row's `onPointerDown` (`list-item-row.tsx`); nothing is stored and the API is unchanged.
