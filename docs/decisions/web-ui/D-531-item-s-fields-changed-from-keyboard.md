# D-531. An item's fields are changed from the keyboard, in the palette and by a key each

**Decided (the builder's choice within the owner's full authority for #2374, 2026-12-30, #2377).** Of an item's fields the keyboard reached
two at once: the assignee, as oneself (I), and the due date (D). Status had its digits; priority, another person, labels and the estimate
meant walking to a cell or opening the panel, and for the rows chosen, the bar.

**Amends D-420**, which kept status, priority and assignee out of the palette because the menus did not have them.

**What changed.**

- **⌘K on an item offers Status…, Priority…, Assignee…, Labels… and Estimate…**, after Change due date; for one item or the rows chosen. They are in the
  one list of item actions (`item-actions.ts`), and **the palette alone hands them their runs**, so no menu grows by them (D-529): the bar,
  the card, the cell and the panel already have each field's own picker a click away.
- **The first four go on to their choices in the palette** (`palette-fields.tsx`): those of the field's picker, in its order, what the item
  is now checked. Of the rows chosen, a choice is checked where every one of them is it.
- **A label is one choice, put on or taken off**, the others left as they are by then. Of the rows chosen it goes on those without it, and comes
  off once they all wear it. An item at its most labels takes no other, and says so; a project without labels has Labels… off, with why; an item
  in no project has no Labels….
- **Estimate… opens the panel with the field open**, where it is typed as ever. **For the rows chosen** it goes on, in the palette, to a field
  where the value is typed and read by the same rule as an item's own, the one row saying what Enter does (or why the words are no
  estimate); nothing typed, or zero, is No estimate. Where several are chosen and any has an estimate, the empty field's "No estimate" is offered and not current: an arrow or a press goes to it, so Enter alone takes nothing away; a typed `0` is asked for and runs. The words are said to a screen reader as they stand in the row, and where they are no estimate the field is marked wrong, described by that row, and Enter says it again. *(Amended 2027-01-01, #2939: it was one item's alone while D-511's request left
  the estimate out.)* The bar's Estimate opens the very same step. In a project it is in the bar's "⋯" at every width: as a button it would lay the bar over the rows' titles at 1440. In the Overview it is on the bar and the first to go into "⋯"; on a phone in "⋯".
- **Each is the mouse's change**: the same guarded write, the same words, the same Undo, by the toast or Cmd/Ctrl+Z (D-530). The bar's changes and the
  palette's are one set (`views/chosen-fields.ts`). One item's change is guarded by the item as it was when the choices were shown, so a
  value somebody else set meanwhile is not written over.
- **Who may not edit has none of them**, as in the menus.
- *(Amended 2027-01-01, #2386.)* **A row of the Overview's Items takes these keys too** (D-563). It has no cells to edit in, so
  a field's key on one row opens that field in its panel. Status and digits go by the item's own project; over chosen rows of
  more than one they say why not, and change nothing. `L` says that labels are changed in the project's own List, and stays
  nobody's on an item of no project.
- **My work has none of them yet.** Its rows are changed by their own list of actions, which has no picker for these fields; the item opened
  from there has them.

**A key each.** W for status, P for priority, A for assignee, L for labels, G for the estimate, beside I and D. None is bound in Projects,
Ideas (Y S H, C, J K, digits), My work (M) or Chat (T R E) where an item has the focus; S and E would have been the status's and the estimate's
own letters, and are Ideas' Sonra and Chat's edit. All five are on an English and a Turkish keyboard, and *Single-key shortcuts* (D-453) turns them off.

- **On one item the key opens the field's own picker at the item**: the editor in its List cell, else the field in the panel, as D did.
  The panel opens it once it has come in: placed while the panel slid, the picker stood off the window and jumped there a second later. What
  is typed meanwhile goes nowhere.
- **A digit sets the status of a Timeline row and a Calendar chip too**, by the List's rule. Neither view has rows to choose, so there it is one item's.
- **With several chosen and the focus on one of them, every item key is for them all**: I, D and 1–9 too, which until now changed the one row in
  focus and left the others, though the bar said "3 selected". A row outside the choice is still changed alone.
- **W, P, A and L then open ⌘K at the field's choices, a departure from the picker at the item.** The bar's own menus could not stand for them:
  it has none for labels, and in a narrow list its buttons are in "⋯". ⌘K has all four, says how many it acts on at the head of its field, and is one
  place at every width. Opened so there is no first list behind it: Escape closes it, the focus goes back to the row, and the rows stay chosen.
- **D opens the day picker at the row; I and a digit change them at once**, with one toast and one Undo.
- **G on the rows chosen opens that step** (#2939): never one of them in silence.

**Rejected.**

- **The key pressing the bar's button.** Where the button is in "⋯" it would have to open that first; there is none for labels.
- **With several chosen, a key still for the row in focus.** The person sees the rows chosen and the bar; one row changing alone is a mistake they
  may not notice.
- **The five in the menus as well**, as D-420 would have had it. A menu already as tall as a small window (D-529) would grow by five rows that say
  what the row itself shows and opens.
- **The field's own picker opened over the page from the palette.** A second floating layer, away from the field the person is typing in; D-420
  rejected it for Move to… and it holds here.
- **Several labels ticked before the palette closes.** Each choice would have to wait for a Done of its own; the picker does that, one key away.
- **The rows chosen given an estimate by a request each.** It would go round what D-511 decided, and cost the person's write budget once an item.

**Cost of reversing.** `palette-fields.tsx` goes, with the five actions in `item-actions.ts`; the keys are `FIELD_KEYS` in `keys.ts` and `views/chosen-keys.tsx`. Nothing is stored or sent anew.
