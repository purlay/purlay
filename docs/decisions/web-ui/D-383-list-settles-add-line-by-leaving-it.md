# D-383. The List settles an add line by leaving it, shows its checkboxes and frames its table

*Amended by D-415: on a phone a held row is chosen, and the box column is drawn only while rows are chosen.*

**Decided (the owner, 2026-12-08).** After v0.10.0 the owner left eight notes on the List:
- Row checkboxes showed only on hover, so it wasn't clear that rows can be chosen.
- A typed add line was lost unless the person pressed Enter.
- Sub-items had no quick add.
- The table floated in the white page.
- A filter button whose menu was open looked exactly like one at rest.
- The view switchers did not move.
- Some hover edges read as black lines.
- The List needed a little life in its controls.

Measured before the change:
- The pill button's hover edge was the full ink (`currentcolor`), about 6:1 on its tint.
- The open toolbar button was drawn at its rest white.
- In light, the hover grey (#f4f4f5) and the disabled grey (#f1f1f3) are 1.02:1 apart.

**What changed.**

1. **The add line is a draft that leaving settles** (`views/tree-add-item.tsx`):
   - Enter adds the title and keeps the line open for the next one.
   - A click elsewhere adds what was typed and closes the line. An empty or blank line just closes.
   - Escape adds nothing. Leaving the window doesn't count as leaving the line.
   - A title that cannot be sent keeps the line open with its reason.
   - A title still on its way closes the line once it is made. If the server refuses it, the title comes back to the line,
     which stays open.
   - Enter followed by a click elsewhere makes one item.
   - Tab out of an empty line gives the focus to its row, as Escape does, never to the page.
   - A line closes only itself: opening another add line (a quick add, another stage's) never takes away one whose title is
     still on its way, so a refused title always has its line to come back to.
   - The form carries `data-draft-row` while its field holds the focus or its title is on its way. The item panel's
     close-on-empty-canvas must check for it at pointerdown and stay open when it is there, so one click never both settles a
     draft and closes the panel. This is a contract with the panel's package. A refused line the focus has left keeps its
     title and drops the mark, so it never holds the panel open; its focus edge shows only while it is focused.
2. **Every row shows its checkbox at rest**, the row open in the panel too (the approved design drew none there; the owner's
   "always" wins). Its press area grows from 26 to 32 square, and its tick springs in (`mark-settle`, off under reduced
   motion). The phone layout still draws none: at 390 the column costs a title's room and choosing many rows is a desk task.
   The owner can reverse either.
3. **Each row's quick actions start with a quick add.**
   - It adds under the row where something can go under it.
   - At the deepest level (`WORK_ITEM_DEPTH_MAX`) it adds beside the row, under the same parent.
   - It appears in the tree only, for one who may edit, never under a closed stage, and not on No project's List.
   - Its press is 32 over its 28.
   - The line it opens (`withAddUnder`) sits after the parent's branch, at its children's depth. A dragged block carries it.
4. **The List's tree and the Overview's table share one frame** (`parts/table-frame.ts`):
   - a `table-border` hairline and a card's corners;
   - the page's own ground, so hover and selection keep the tones they were measured on;
   - `overflow-clip`, so the Overview's sticky head still sticks.

   The first heading sits 12 under the head row (`size-stage-head-first`). The List's frame runs to the bottom of the screen,
   because the List scrolls inside it. The Overview's frame hugs its rows.
5. **A button whose menu, popover or dialog is open is drawn pressed:** `button-press` with ink words, read from
   `aria-expanded`. A ghost button also takes the secondary's edge. Open and disabled differ by more than their fill:

   | | light | dark |
   |---|---|---|
   | Ink on the open fill | 15.0:1 | 13.1:1 |
   | Disabled ink on the disabled fill | 4.0:1 | 4.8:1 |
   | Open edge | `control-edge-hover` | `control-edge-hover` |
   | Disabled edge | none | none |

   The fills are close: 1.05:1 apart in light, 1.15:1 in dark. In the built stylesheet the open rule comes after the hover
   rule, so it wins while the pointer is still on the button.
6. **The segmented switches slide** (`parts/segment-track.tsx`): the density switch and the Overview's Dashboard | Table.
   - The key moves from where it is drawn now.
   - It sets its width at once and scales from the old width, never animating a layout property.
   - It is put in place without a slide under reduced motion.
7. **`shadow-pill-hover` is 40% of the pill's ink, 45% in dark.** It was the full ink. This amends the approved v4 value.
8. **A view's fields** (the lead's Notion items 1–3, no contract change):
   - Fields (`parts/fields-picker.tsx`, keys in `parts/view-fields.ts`, shared with the Board's card fields) shows or hides
     the List's columns. The choice is the view's state: `fields=` in the address (`-` for every field shown, at most 32
     keys), Modified, and a saved view's existing `definition.fields.hidden`.
   - **`definition.fields.hidden` is read as the whole hidden list.** A view that says nothing hides the default set
     (Created by, Last edited by, Last edited), so every view saved before them looks as it did. A view saved with a list of
     its own keeps exactly that list, so a field added to the default-hidden set later shows in it until it is hidden there.
   - Created by, Last edited by and Last edited are columns; a Created column, a Last edited sort and a Created by filter are
     left out (they need `createdAt` in the snapshot or new definition literals).
   - A grouped List's headings say beside their count how many items are late, their estimate and the share done (left
     out under a status). Four facts at most, from the snapshot.
   - The first-use hint about views takes Escape as its Got it, so a menu it opens over (Fields) closes on the next Escape.

**Rejected.**

- **Closing the line on blur and dropping a refused title.** It loses what was typed.
- **Committing on the window's blur.** An alt-tab would make items.
- **A softer resting checkbox edge (`ink-faint`, firm on hover).** D-188's edge rules refuse an ink edge and a hover edge change.
  The owner can reopen this.
- **One add line at a time, the newest closing the others.** A title on its way lost its line when the server refused it.
- **Starting the view tab's line on the press.** Measured, the target moved once the new tab was current, which restarted the
  slide. The line slides as it did.
- **A frame with its own raised surface.** In dark, the row hover (#1a1a1e) is darker than the raised surface (#1b1b1e), so a
  row's hover would vanish inside it.

**Cost of reversing.** Each part comes back on its own:
- The draft rule is one component's blur handler.
- The checkbox's rest look is one class.
- The quick add is one button and `withAddUnder`.
- The frame is one constant used in two places.
- The open look is one constant in `work-button.tsx`.
- The sliding key is `SegmentTrack` in two places.
- The pill edge is one token value.
