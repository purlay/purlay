# D-549. A card left saves what was typed, and Cancel lets a draft go — amends D-448, D-520

**Decided (the owner, 2026-12-31, on #3025 and #3059).** Two rules had exceptions, so a person had to learn which place did what.
A press outside the Estimate's card in the List cancelled it, and saved it once something in the card had been pressed first, while a
title, a day and labels saved. Cancel let the words go in every dialog but New item and New idea, which brought them back.

**What changed.**

1. **A card with a typed value has one way to end** (`useTypedCard`, `views/cell-editor.tsx`): the Estimate's in the List, and a
   number's, a text's, a link's and an e-mail address's, in the List and in the item panel. Escape puts the value back. Enter and Tab
   save, or keep the card open on why not. **A press outside saves**, by any button and whatever was pressed before, as does the focus
   taken elsewhere or the cell going away. It saves before what the press does. The day picker (#3020) and the pickers of several
   already did so.
2. **What cannot be read is put back, and said not to be saved**, as a title in the List is. A press outside must not hold a person in
   a card. The item panel says it too, where it said nothing.
3. **Cancel lets the whole draft go**, through one button (`ui/cancel-begun.tsx`, and `parts/work-cancel.tsx` for the look of
   Projects): also in New item, in New idea, and in the reason of a decision on an idea. In New item that is all the window holds: the
   words in sight, those on their way and a title that waits behind them. An item already asked for may still be made, and is said.
4. **Every other way out keeps the draft** as D-520 has it: Escape, the ✕, a press outside, Back, a toast's Open.

**Rejected.**
- *Cancelling on a press outside everywhere*: a value typed and left is a value meant, and a title, a day and labels would lose theirs.
- *Keeping the card open on a value that cannot be read*: it would lie over the row the person has gone to, and cannot stay where the
  press takes the screen away.
- *Keeping a title that waits behind, after Cancel*: New item would open with words again after the person asked for none.
- *The WIP limit's card saving too*: it is a small form with a Save of its own and a choice of mode, not a field's card.

**Cost of reversing.** Small: the two rules stand in one place each, and nothing is stored differently.
