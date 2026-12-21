# D-458. The List's premium pass: the title reads first, a row wears one capsule, an empty cell is blank — amends D-390 and D-439

**Decided (the owner, 2026-12-20, choosing direction A "Rafine defter" of two drawn and reviewed the same day).** The owner
found the List's table "simple, not premium", with Notion's database table as the reference, and could not say why. Measured
on the live List (a project of 7 items, Labels shown, 1440 px): the title was 14/400 in the same ink as the assignee's name,
so a row had no first read; a row could wear up to six capsules in five looks (status, priority badge, label chips, Blocked
and Blocks chips), the solid red Urgent badge the loudest mark on the screen; four marks stood before every title (box,
chevron, a task glyph every row repeated, the key); empty cells read "—" in four columns and blank in Assignee (#2025). Two
directions were drawn as clickable prototypes at 1440 and 390, light and dark, and audited by two independent panels (visual;
UX and accessibility). A keeps the approved language (D-390's raised container, the status pill, the group pill); B, white
head and column rules with soft tags, brought back the column lines the owner refused in D-390 and was not chosen.

**What changed, in the List only** (the Board, My work and the panel keep their marks):

1. **The title is the row's first read.** An open item's title is 14/500 in `ink`, a done one 14/400 in `ink-tertiary`; every
   other cell is 13/400 in `ink-secondary`. Numbers keep their tabular figures.
2. **One capsule a row: the status.** Priority is its bars in its hue and its word (`PriorityWord`), urgent the red square
   with "!" and its word in the red ink, no badge. A label is its dot and its name (`LabelMark`), no hairline, then "+n".
   Blocked is the lock in the red ink beside the title, its word the screen reader's sentence and the tooltip's; Blocks is
   its glyph and count in the tertiary ink. The phone's line under the title keeps Blocked's word.
3. **No glyph every row repeats.** The task glyph before the key is gone; where the List shows its manual order at a desk, the
   row's grip shows under the pointer and is the only place a row is carried from (D-448). It stands in the 12 px between
   the box and Item, clear of the box: the approved drawing put it in the gutter outside the frame, which clips at its edge,
   and the 8 px before the box put it on the box's edge.
4. **An empty cell is blank**, in every column. Where the person may fill it, its hint ("Tarih seç", "Kişi ata",
   "Öncelik seç", "Etiket ekle", "Ekle") shows under the pointer and on the cell's keyboard focus, in the tertiary ink; a
   screen reader hears what it lacks ("Son tarih yok", "Kimse", "Öncelik yok"…), so no cell has an empty name.
5. **A late day wears the clock** beside its red, so it is not told by colour alone.
6. **The Estimate column is 96 px** (`size-list-estimate`, was 80), so "1 sa 30 dk" keeps clear of its neighbour and the head's type icon and the word "Estimate" fit.

The pass continues in the pull requests the plan names (head and group head, hover and quick actions, the cell menus, the
conflict note, the phone's card, the docs); each adds its line here.

**Rejected.**

- **B, a white head with column rules and soft tags:** the column lines are the look the owner refused as a default in D-390,
  and its tags dropped the pills' edge D-418 relies on.
- **A box shown only under the pointer, as Notion does:** the owner asked for it always visible (D-383).
- **Restyling the shared marks in place:** `PriorityMark` and the Blocked chips are the Board's, My work's and the panel's
  too; the List takes its own quieter variants. The label chip was the List's alone, so it is gone, not kept beside its mark.
- **"—" in every empty cell (#2025's first idea):** a column of dashes is noise the eye reads; blank with a hint and a spoken
  name says the same with nothing to read.

**Cost of reversing.** Each point is a class or a small component in `tree-row.tsx`, `pill.tsx`, `label-chip.tsx` and
`blocked-chip.tsx`, and one token value; putting them back is an hour, with the tests and the List's visual baselines.
