# D-502. The bar for chosen rows fits its list: what has no room is in "⋯"

**Decided (#2520).** The bar for chosen rows floats over its list at a desk and is as wide as its words: 719 px in English for the
List and the Board, up to 686 on My work while it says what could not be changed. Its list's frame, which clips it, is 500 px wide
in a window of 900 with the sidebar open and 689 in one of 721. At 900 the count and Status were cut on one side and Move, Delete
and Clear on the other, and could not be pressed.

**What changed.**

1. **It is measured, with no width of the window written down.** A ruler out of sight holds every part of the bar in the language
   on screen, and the parts are fitted into the list's frame less 8 px at each side, again as the frame is resized or the words
   change. The views bar measures itself the same way; both take the first step that fits (`parts/measured-fit.ts`).
2. **Its actions leave from the end into "⋯"**: Delete first, then Move and Due date. Status and Assignee stay on the List and the
   Board, Mark done on My work: what rows are chosen for most, and only an open panel leaves them no room. Clear never leaves. Priority is next to leave and rarely does: with
   a mouse and two rows chosen it is on the bar at every width from 721 to 1440 (475 px in the narrowest list's 484). It leaves
   that list, at 900 with the sidebar open, for a finger, whose "⋯" and Clear are 24 px wider, and for a count of three digits.
3. **What an action opens is the same in "⋯"**: a menu is a submenu with its keys, a picker opens beside "⋯" and gives the focus back
   to it, Delete keeps its red and its question.
4. **Where what could not be changed has no room beside the count, it takes the count's place**, as on a phone: the rows still
   chosen are those, and any chosen since. A screen reader is told the count either way.
5. **The toasts go under what the bar opens.** They stand just above the bar (D-449), where its menus open, and lay over them for as
   long as they were shown, up to 12 s after every change. The menu keeps the page's layer, under every dialog and the command
   palette, and the toasts come down to it while it is open; raised over the toasts it would be over the palette too.
   Their clocks stand still meanwhile and start again from the full time, or an Undo would be gone before it was seen. On a narrow window none makes way for an error (D-494) until then, and an Undo not at all.
6. **A dialog opened by its key over a Projects menu closes the menu**, the command palette (⌘K) and the shortcuts (⌘/), and gives
   the focus back to the menu's button as it closes. Chat's menus stay open under it, and the focus goes back to their item.
7. **The focus stays on the bar as the window is resized**, also from a menu or a picker the bar opened: it closes if its button
   moves, and the focus goes to that action, on the bar or in "⋯".
8. **A finger has 44 on every button of the bar** at a desk's widths too: the area pressed grows, "⋯" and Clear are drawn 44 wide, and
   the bar stays 48 tall.
9. **Beside the open item panel, never over it** (#2748). The panel covers the right 540 px of the page, and the bar lay over its
   lower part. While the panel is open the bar stands in the middle of what is left of the list, fitted to that: 532 px at 1440
   with the sidebar open, 116 at 1024. Where that is too little for Status and Assignee, they go into "⋯" too, then the count goes,
   and last what could not be changed. A number stands for the words then, if it fits, up to the list's very sides; the words head
   the menu of "⋯", with Retry under them, and a screen reader hears them in full. Where the panel covers the whole list, the bar is under it. **It does
   not come under the mouse:** the press that opened the panel was on a row, and the second one of a double click would have been on
   the bar, so with the mouse at its height the bar moves only once the mouse has.
10. **A change on its way is said in the place of the count**, or of what could not be changed, after a fifth of a second (#2748), and to
   a screen reader. It folds no action: where the bar as it stands has no room for the words, only the buttons show it. Retry waits
   where it was pressed and keeps the focus.

Below 721 the bar is the phone's sheet: Status and Assignee, or My work's three, on its second line, and the rest in "⋯" (#2748). It was
Status and Assignee alone, with no way to the others.

**Rejected.** *Icons without words*: an action that changes many items at once is named, not guessed from its icon. *Two lines*: the bar covers
twice as many rows, and the room kept for it (D-449) would change with the window. *Scrolling the bar sideways*: Clear and Delete
would be out of sight with nothing that says so.

**Cost of reversing.** One pull request: the fit and "⋯" dropped, the actions drawn in a row again. Nothing is stored, no address or
API changed.
