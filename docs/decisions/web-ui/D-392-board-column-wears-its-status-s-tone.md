# D-392. A Board column wears its status's tone: a tonal head, a tinted body and the tone's hairline

*Amended by D-402: a column is calm on the page: no band and no tinted body at rest, a solid count and a 2px line in its hue, the tint only on the column a card is carried over.*

*Amended by D-418: the head has no Collapse of its own; its menu folds the column, at a desk as on a phone.*

**Decided (the owner, 2026-12-10, choosing variant A of the approved Board design v1; the rest are the builder's choices
within it).** The Board's columns were the page's grey with a status pill at the top. The owner asked for coloured columns, and
the design drew two treatments with the same tokens: A, a head in the status's badge colours over a body tinted toward the
tone, and B, a neutral column under a 4px rule in the tone. The owner chose A.

**What changed.**

1. **A column's colour is its status's tone** (`project_statuses.tone`, the six of `projects/0014`); its category stays its
   glyph. A column by person is grey.
2. **The head** is the tone's badge: `pill-{tone}-bg` with the badge's hairline (`pill-{tone}-edge`), the glyph and the name
   in `pill-{tone}-ink`, the count on a white 16px badge in the tone's words and edge, and a second line, held when empty, with
   the late cards and the estimate, so every column's cards start at one height. Its buttons are Collapse (at a desk; a phone
   folds from the menu), Add item and the column's menu.
3. **The body** is `board-tint-{tone}`, new: the page mixed toward the badge's fill, far in light and only a trace in dark and
   midnight, so a card keeps its rise off it. The tone's hairline runs down its sides and along its foot. An empty column
   says so ("Nothing in Done"), and to whoever may add, how it fills. While the Board loads, its skeleton is the columns in
   their tones.
4. **The column's menu renames the status and gives it another tone** through the existing whole-list write
   (`PUT …/statuses`). The list is built from the project read fresh at that moment, not from the screen's copy: every status
   with its id, name and category, a tone only on the one changed, so a status someone added, a name they changed or a colour
   they gave meanwhile is kept. The change is drawn at once; a refusal puts the screen back and says so, and the project is
   read again either way. What remains is the write's own rule, last write wins: two people changing the same status in the
   same moment, or a status added between the fresh read and the write, as with Edit project. Only whoever may change the
   project's items sees these choices; a reader's menu keeps Collapse column alone.
5. **What the tokens must hold** is in `pairs.ts`, checked in every theme: a card a raised surface's step off the tint, the
   words drawn on the tint and the head at the text ratio, the keyboard ring on both at the boundary ratio, and the count on
   its white badge. The hairlines are decorative, as the badge's edge is (D-390): the band, its words and the tint carry the
   status.

**Rejected.** Variant B's rule (`board-rule-*`): not chosen, so its tokens are not added. Teal and pink: they widen
`STATUS_TONES` and its CHECK, a migration that comes with the WIP limit. Hide empty columns: it needs `hiddenColumns` on the
saved view's definition, which the v1 contract refuses. A colour per category: the category is the glyph, and the tone is
already the status's own choice.

**Cost of reversing.** Take the column back to the page's grey and its pill (`board-column-head.tsx`, `column-hues.ts`) and
drop the six `board-tint-*` tokens and their pairs. No data, address or server contract depends on it; a tone or a name changed
from the menu is an ordinary change of the project's statuses.
