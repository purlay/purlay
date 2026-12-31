# D-494. A phone's toasts are used beside a sheet, and Chat's is one press — amends D-490

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2474, part of #2218).** On a phone Chat's toast lay over
the composer. Beside an open sheet a press on any toast, its Undo too, closed the sheet; Tab did not reach it, and a screen reader
was not told of Chat's. Chat's own said the name twice beside a button that left the words a narrow column: 174 to 218 high for a
long name.

**What changed.**

1. **Chat's composer stands at a narrow window's foot**, and so does what a channel has in its place (Join, an announcement
   channel's line): below 900 wide, not on a phone alone, both stacks stand 8 over it and over a bar, and Projects' over Chat's. At
   a desk they keep their places. Under a dialog neither it nor a bar counts, being out of reach.
   **What is drawn stays drawn** until its time is up or it is put away, though the window gets lower; one there is no room for
   (96 of height for each, one at least and three at most in a stack) waits its turn in the store, neither said nor timed, and has its whole time from when it
   is drawn. An error waits for nothing and is drawn over what is there, but never more than three in a stack: the oldest that is not being read goes, as at a desk, or fourteen refusals offline cover the page. An error with no action said again in the same words renews the one there, at any width, its words drawn anew so that a screen reader hears it again. My work's errors have a `tag` each and are not joined, only held to three. Of words without an action and of messages the three
   newest wait; an Undo is never dropped unseen, and a view's delete held for it is still sent as the page is left. At a desk
   all are drawn and a fourth takes away the oldest that is not being read (amended 2026-12-28, #2499): the one with the focus,
   or under a pointer while it holds, stays and the next oldest goes, by the one rule of the store both stacks ask (`crowdOut`);
   the new one shows at once. Should all the older ones be read, four stand until the next comes. A toast that goes with the
   focus in it, whatever takes it away, gives the focus back where it came from, never to the page; with that place gone, by the rule of a closing window
   (`ui/focus-home.ts`, #2543).
   **One that waits for the person** (`closeLabel`: Use mine, whose text is nowhere else, D-384) stands beside all these. It has
   no time, is not counted, and neither a fourth toast nor an error takes it away; an Undo after it does not wait for it. Only
   another of its kind does, where there is little room. It is drawn at the foot, under the others, so it does not move as they come
   and go, and in a window too low for all it is the one that is cut until they have gone. Its Close gives the focus back as
   Escape does (#2490).
   **Below 900 wide the offers of one item share one card** (amended, #2591): three covered the field being chosen between on a
   phone. Each stays a toast of its own, and together they count as one against the room. The card shows the first; **Next
   (1 of 3)** goes round them, and its action and Close are for the one shown. One that arrives does not take the place of the one
   shown, so a press never takes another text than the one read. Refused: a list in a sheet, a new surface for what a toast
   already does, and a sheet over the field.
2. **A toast is used without leaving what covers the page**, in one place for both stacks and every dialog (`ui/toast-round`): a
   press or a focus in a toast is not one outside the dialog, Tab goes round the dialog and the toasts, and Escape in a toast puts
   that toast away and gives the focus back. This holds at a desk too.
   A press on a toast takes the focus from nothing: on its button never, on its words not while something covers the page, so what
   is being written in New item goes on. With nothing over the page its words can be selected.
   An action that goes somewhere (Open) closes the dialog over it, by the dialog's own way of closing, or the place would open
   under it; an Undo leaves the dialog as it is.
3. **Tab inside a toast is stepped by us**, as Safari's passes buttons by.
4. **Both stacks say `aria-live`**, which a dialog does not hide from a screen reader; the role alone it does.
5. **Below 900 wide a toast that opens something is one press** (`opens`), as a name wrapping beside a button made it 218 high on a phone turned on its side too: the title and why, a line each, cut to the eye alone; the
   whole toast opens the conversation, Close is 44 by 44 on a phone. 62 high for any name.
6. **A name the title says is not said again** ("Wrote to you"), and that only in a conversation of two; in a channel or among
   several, who it was is news. The message's own words are still not shown.
7. **A Projects toast's action takes 44 by 44 on a phone.**
8. **What was begun in New item is kept however its window goes.** It was kept as the window was closed, and lost by
   Back.

**Rejected.** A listener on each dialog: seven places to forget one. Two buttons, Open and Close, under the words: 44 higher, over the
sheet's fields. The name dropped in a channel: "Mentioned you" under a channel's name does not say who. The newest drawn in place of the oldest where there is no room: it took the focus with it,
left a held toast without its time, and said it a second time as it came back.

**Known limits.** Another form left by a press on the toast loses what was typed, as it did when that press closed it, until it is
kept the way Edit project is (D-520, #2483). An error over a full low window lies over what is at the foot while it is there.

**Cost of reversing.** `useToastStack` in the two stacks, `opens` and `brief` on a toast, a `ref` at the composer and its two
stand-ins, and four phrases in each language.
