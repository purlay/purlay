# D-502. The bar for chosen rows fits its list: what has no room is in "⋯"

**Decided (#2520).** The bar for chosen rows floats over its list at a desk and is as wide as its words: 719 px in English for the
List and the Board, up to 686 on My work while it says what could not be changed. Its list's frame, which clips it, is 500 px wide
in a window of 900 with the sidebar open and 689 in one of 721. At 900 the count and Status were cut on one side and Move, Delete
and Clear on the other, and could not be pressed.

**What changed.**

1. **It is measured, with no width of the window written down.** A ruler out of sight holds every part of the bar in the language
   on screen, and the parts are fitted into the list's frame less 8 px at each side, again as the frame is resized or the words
   change. The views bar measures itself the same way; both take the first step that fits (`parts/measured-fit.ts`).
2. **Its actions leave from the end into "⋯"**: Delete first, then Move, Due date and Priority. Status and Assignee stay on the List
   and the Board, Mark done on My work: what rows are chosen for most. Clear never leaves.
3. **What an action opens is the same in "⋯"**: a menu is a submenu with its keys, a picker opens beside "⋯" and gives the focus back
   to it, Delete keeps its red and its question.
4. **Where what could not be changed has no room beside the count, it takes the count's place**, as on a phone: the rows still
   chosen are those, and any chosen since. A screen reader is told the count either way.
5. **What the bar opens stands over the toasts.** The toasts stand just above the bar (D-449), where its menus open, and lay over
   them for as long as they were shown, up to 12 s after every change.
6. **A finger has 44 on every button of the bar** at a desk's widths too: the area pressed grows, "⋯" and Clear are drawn 44 wide, and
   the bar stays 48 tall.

Below 721 the bar is the phone's sheet, unchanged.

**Rejected.** *Icons without words*: an action that changes many items at once is named, not guessed from its icon. *Two lines*: the bar covers
twice as many rows, and the room kept for it (D-449) would change with the window. *Scrolling the bar sideways*: Clear and Delete
would be out of sight with nothing that says so.

**Cost of reversing.** One pull request: the fit and "⋯" dropped, the actions drawn in a row again. Nothing is stored, no address or
API changed.
