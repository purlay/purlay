# D-452. Single keys follow the place: C and 1…9 mean what the screen they are pressed on is for — builds on D-385

*Amended by D-527: on a Board grouped by priority or by a field, `1`…`9` move the focused card to the column at that place.*

**Decided (the owner, 2026-12-20, with Fikirler, D-450).** Projects' single keys are one layer for the module (design §6.34): `C`
is "New item" anywhere in Projects, and `1`…`9` on a row or a card sets its status at that place in the project's order. Fikirler
needs both keys for its own work, and a second key for "new idea" would be one more to learn: `C` creates what the place is
about, and a digit sets what the row in front of it has.

**What changed.**

1. **`C` creates the place's own.** In Fikirler it opens the capture dialog (a new idea); anywhere else in Projects it is New item
   as D-385 has it. The palette's entries stay as they are.
2. **`1`…`9` set what the focused row has.** On a Projects row or card: its status, as before. On an idea's row and on the
   review card in Fikirler: a score step, `1` to `3` Impact, `4` to `6` Effort, `7` to `9` Confidence. The review session is
   the one exception to the gate's "nothing modal above": its card takes its own keys.
3. **`J` and `K`** keep one meaning, the next and the previous item of the list the open panel was opened from.
4. **`Y`, `S`, `H`** decide (Yap, Sonra, Hayır) in the idea's panel while the idea awaits a decision or its decision is being
   changed, and on the review card; they open the reason field. `B` merges in a review when a similar idea exists.
5. **The gate stays one**: no modifier, no field, menu or dialog holding the focus, nothing modal above, never a key chat binds on
   a message. Chat binds `T`, `R` and `E` on a message; `F` is free there. D-453 can turn all of it off.
6. The shortcuts sheet names each key by the place it is pressed in.

**Rejected.**

- **A separate key for a new idea (`N`):** one more key and one more rule; the place already says what "new" is.
- **Digits scoring everywhere, statuses nowhere:** Projects' status digits are in use and in the UX map; changing them is a
  change to the live board and the List.
- **`C` always New item, the dialog's Idea tab the only way:** Fikirler's own screen would then ask for two presses to do its
  main act.

**Cost of reversing.** Point `C` and the digits back at Projects' own in `features/projects/keys.ts`; Fikirler loses its
shortcuts and keeps its buttons. Two hours.
