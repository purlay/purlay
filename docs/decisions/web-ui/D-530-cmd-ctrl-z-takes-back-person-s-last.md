# D-530. Cmd/Ctrl+Z takes back the person's last change in Projects, through the Undo its toast has

**Decided (the builder's choice within the owner's full authority for #2374, 2026-12-30, #2378).** A change in Projects could be undone from
its toast alone, for as long as the toast stood; a field saved in the panel or a row stepped up or down had no toast, and no way back.

**What changed.**

- **One Undo, two ways to it.** Whoever offers an Undo hands one function to the toast's button and to the key (`parts/undoable.ts`). Used by
  either it is gone from both, and *Undone: …* says what was taken back. Changes that are seen where they are made (the panel's fields, a
  step up or down, a due date and an order in My work) still have no toast, and are kept for the key.
- **The last twenty changes, for ten minutes, in this page's memory** (`parts/last-changes.ts`), of this person in the workspace on screen.
  A reload, a sign-out or another workspace forgets them; each tab has its own. They are taken back newest first.
- **A change has its place from when it is sent.** A press while its answer is on its way waits for it. If the change is then refused, the press
  is over: an older one is never taken back in its stead. Presses are done one after another. Every change is sent through
  `duringChange`, which ends it however the sending ends, so none can hold a later press up. A press with no answer in a minute is given up and
  said: writes are given up after thirty seconds, but a read is not bounded, and offline it waits for the connection.
- **Somebody else's value is never written over.** Each Undo asks whether what the change left is still there, as the toast's did, and what it
  sends is an ordinary write the server judges anew. Changed since, refused or gone, it is said so and is not offered again; many items together
  put back those they can and name the rest. An Undo that breaks off is said and offered again.
- **A delete comes back through the trash** (D-508). A duplicate goes into the trash, unless somebody has changed it, commented on it or put an item
  under it since. The server is asked, not this page's copy: where it does not answer, or no longer has the item, nothing is deleted and it is
  said why.
- **In a field, an editor, a menu or a dialog the key is the browser's**, and so it is with nothing left to take back. The listener is not in
  the capture phase: whoever handles the key first keeps it. It is a chord, so the setting for single keys (D-453) leaves it on.
- **Not kept:** an item, a comment or a link made, a description (its editor has its own undo), a view's saved settings, an idea's score, vote and note,
  and anything in Chat, an idea captured from a message included.

**Rejected.**

- **A history on the server**, which would outlive the page and the tab. It needs storage, a retention rule and rights of its own, for a key
  pressed within seconds.
- **Redo with Shift.** Every Undo would need a second way back, guarded as the first; Shift+Cmd+Z is left to the browser.
- **Taking back the next older change where the last was refused.** The person would see a change undone that they were not thinking of.
- **A toast for every silent change**, so that the key and the toasts match. A field typed in the panel would be said each time.

**Cost of reversing.** `last-changes.ts`, `undoable.ts` and `undo-key.ts` go and each caller gives its toast the function again. Nothing is stored.
