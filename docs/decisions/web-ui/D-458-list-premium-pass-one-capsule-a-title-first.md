# D-458. The List's premium pass: the title reads first, a row wears one capsule, an empty cell is blank — amends D-390, D-439, D-445 and D-448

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
7. **A column head names its column's type** (L2, #2056): a 14 px icon before its word in the tertiary ink (`HeadGlyph`,
   each column's `glyph` in `list-columns.ts`), hidden from a screen reader so the head's name stays the column's. The band,
   its stickiness (D-429), the sort arrow and the chevron menu on hover (D-440) stay. Item's icon stands over the rows' key
   and the totals' first words under it, one edge since the row lost its task glyph (point 3). 14 px is under the 16 the rest of the
   scale folds the design's 14 to (D-387): beside a 12 px word a 16 px icon outweighs it.
8. **A group or stage heading is a white row** (L2): 48 px at every density (was a 40 px band), the rows' surface and their
   hairline under it; the grey shelf (`table-group`) and the firmer rule above it are gone. The pill and its quiet numbers,
   now 16 px apart, say it is a heading; the copy held under the heads is the same opaque row. A phone's headings are as
   they were.
9. **The totals speak as the cells do** (L2): 13/400 in `ink-secondary`, the estimate no longer 500 in `ink`; late stays red.
10. **Under the pointer, one well, and the quick actions inline** (L3, #2075). A cell that edits in place shows one rounded
    well (`radius-sm`, 4px in from the row's edges, 2px from the cell's sides) under its words instead of D-448's 1px
    frame; in forced colours, which drop fills, a 1px line in the system's text colour. The well is the table's own surface
    cut into the row's hover or chosen fill, not the design's 8% ink tint: on that tint an empty cell's hint fell to 4.40:1
    in dark and 3.8–3.9:1 on a chosen row, under AA; on the surface it holds 5.93 (light) and 6.16 (dark) on every row. The
    quick actions follow the title, 24px past its words where the cell has room for them, taking none of its room at rest;
    only where the title reaches them do they stop at the cell's end, 4px from it and as tall as their buttons, over the
    title faded out in 24px into the row's own fill (`--row-fill`, one value the row paints and the fade ends in, so a chosen row's fade is its
    blue): no card, edge or shadow. They show, stay pointer-only and keep their names as before (D-446); the keyboard reaches
    the same actions in the row's menu. A chosen row keeps `table-selected`, `table-selected-hover` under the pointer.
11. **A cell's menu opens under its cell, on the value the item has, and says its keys** (L4, #2025). The status and the
    priority menus, however they open (the cell's Enter or F2, a click beside the pill, the pill's own press), open 4px under
    the whole cell, their edge on the cell's, so they never cover the cell's ring; a row too low flips the menu 4px above
    the cell. The status pill measures its cell as the menu opens (`underCell`); Priority opened from the cell already did.
    The focus lands on the chosen choice, so ↓ and ↑ step from it (it was the first choice, or the card). Each choice keeps
    its digit beside the check, drawn as a keycap (20px, hairline edge in `table-divider`, no fill, the digit in the
    tertiary ink) and said as its `aria-keyshortcuts`. One name rule: a cell's menu is named by its column title ("Status",
    "Priority"); Radix named the status menu by its pill ("Status of {title}: {status}") over its own label, and Priority
    by its key ("Priority of {key}"). The pill keeps its own name. On a phone, where a row has no cells, the pill's menu is
    as it was. Measured (1440, light/dark): keycap digit 5.93/6.16 on the card, 5.40/5.40 on the reached choice; the check
    6.10/7.25; DOM per row unchanged (60–84, mean 68).
12. **Somebody else's write is a note line under the row** (L5, #2025, #2026). A conflict and a write that landed
    meanwhile are one line in the flow under their row (`NoteLine` in `cell-conflict.tsx`, a `note` line of the tree): a
    card in `table-head` with a hairline in `table-divider` and the row radius, starting on the item's key, its words
    13/20 in `ink-secondary`, a person's name and the values in 500 `ink`, never cut (`text-pretty`, wrapping). A conflict
    wears the amber alert (`pill-amber-ink`) and two answers, **Keep theirs** as a ghost and **Use mine** as a secondary,
    28px; no ×, no red. Asked on the cell, the line is the dialog D-448 point 13 drew (`role="alertdialog"`, named by its
    first sentence, described by its second, Keep theirs focused, Tab kept between the two, Escape keeping theirs with the
    cell's focus back, a press or the focus outside keeping theirs); moved on, it is `role="alert"` and takes no focus. A
    press outside keeps theirs once it is let go, after its click: kept as it went down, the line left under the pointer
    and the rows below moved up before the release, so the click landed on another row or none. A line that does not ask
    is no Tab stop of its own (D-446's one stop): its row is one of the List's lines, reached by ↑ ↓ as a heading is; → enters
    its buttons, ← → Home End walk them, ← on the first or Escape gives the row back. A blocked finish's refusal line
    (D-378) keeps its buttons in the Tab order, as before this pass. A write that landed meanwhile wears the info glyph in
    `ink-tertiary` and one ghost **OK**; on the List it stays until OK or the row's next change, and choosing another view
    clears it. The rows under the line move twice, each time on the person's own act or what they see arrive: down by its
    height as it appears, and up as it is answered (OK, Keep theirs, Use mine, a press outside once let go). They never
    move on a timer, as the page's ten-second toast would make them. The words end with a full stop; Turkish names the field and the value with "olarak" ("{name} siz
    düzenlerken önceliği Acil olarak değiştirdi."), so no ending is put on a person's or a status's name. The cell's red
    underline under a conflict is gone: the line under the row says it. Measured (1440, light/dark): words 8.94/9.99,
    names and values 16.68/16.58, the alert 5.65/11.70, the info glyph 5.59/6.48, Use mine 17.72/15.78; the card is 46px at
    a desk (one line of words), the line 55px with its inset and hairline, and 108px on a phone (two), measured into the
    rows' heights, kept while its note stands (a line scrolled out of the window keeps its height) and let go with the note;
    the List places a new line at a desk's 55 before it is measured, so a line of one line of words is drawn once, and a
    note puts its line in under its row alone, the 5 000 rows not drawn anew (the conflict's dialog to its frame, D-369); the
    List's tab stop and its window follow the dialog's focus as a transition, its scroll clear of the head and the foot made
    at once, so the List is not drawn a third time before the dialog's frame; DOM per row at rest unchanged (60–84, mean
    68).
13. **A phone's row is a card on one edge** (L6, #2094). Below the phone line the title is 15/20 (`text-row-phone`, its own
    token, #2093), 500 when open and 400 in `ink-tertiary` when done as at a desk, at two lines at most with an ellipsis; in
    a windowed List (200 lines or more), whose rows stay one 64 px height, at one. The key is out of sight but still first
    in the row's spoken name (clipped, not removed: the design gate's named exception `list-key-on-phone`). Title and line start 16 px in from the frame, with no chevron's room before them, unless some
    row of the List opens (`data-nested` on the List): then every row keeps it and starts 16 past it, where the chevron's
    44 px press ends, so the status pill under the title neither covers that press nor loses its own; the titles still
    share one edge. The
    line under the title holds, in the cells' 13/400 `ink-secondary`: the status pill (moved from the row's end, still the
    status menu with its 44 px press, which reaches 6 px into the foot of the title's last line; the line is clipped
    across only, so the press is not cut), Blocked's and Blocks' words (point 2), the due day (late: the clock and the red, said
    with its days to a screen reader, as the cell), the face (its name to a screen reader), the priority's word and the
    first label. It is one line: the last fact takes only the room left, cut with an ellipsis, and where Blocked's and Blocks'
    words leave too little, the priority keeps its mark and drops its word whole (never cut to a letter; a screen reader
    still hears it). The box keeps its place out of sight (D-415). Measured (390,
    light/dark): title 17.72/15.78 (done 5.93/6.16), line words 9.5/9.5, late day 6.47/9.48, pill words 5.02–7.91 /
    7.46–8.46; a row 65 px with one line of title, 85 with two (was 59/79); DOM per row on a phone 34–57 → 39–62 (the
    priority, the clock), at a desk 61–85 → 57–72 (the line under the title is no longer drawn hidden there). A desk's List
    is unchanged to the pixel.

**Corrections (L5, #2090).**

- **Point 10's hint contrast holds on a hovered row, not on every row.** On the table's surface the empty cell's hint is
  5.93:1 (light) and 6.16:1 (dark) under the pointer. On a chosen row reached by the keys it is 4.78/5.05, and on a chosen
  row under the pointer 4.61/4.80 (computed from the tokens). Every case is over AA's 4.5:1, with less room than point 10
  said.
- **Point 11's name rule is the menus'.** The Status and the Priority menus are named by their column. The cell editors that
  are fields or searches keep "{column} of {key}" ("Assignee of IZM-6", "Labels of IZM-6", as Title, Estimate, Start and
  Due): what is typed there changes that item, and the name says which one.
- **Point 10's well in light is the hover tint, off a chosen row (owner's choice, 2026-12-21, #2109).** A white well on the
  grey hovered row read as an input field and inverted the approved darker well. In light the well is `tint-hover`
  (#e1e3e7 over the hovered row, 1.17:1 from it; the empty cell's hint 4.63:1, the assignee 7.41:1, the keyboard ring 4.04:1).
  A chosen row and the row open in the panel keep the white surface, where the translucent tint would take the hint to
  3.95:1; dark keeps the surface, as before. No token changes.

**Corrections (the 0.19 pre-release scan, 2026-12-21).**

- **Point 1's title starts on one edge (#2122).** An item's key holds the width of the project's longest key, so a title
  starts at the same x for KSA2-9 and KSA2-10 (497 and 500 px before, 500 on every row after). The figures a shorter number
  lacks are drawn unseen (tabular, hidden from a screen reader); the digits are those of the project's highest item number
  over every item, so a filter does not move the column. The phone shows no key and is unchanged.
- **Point 10's quick actions leave the title while any cell is edited (#2126).** They were hidden only under the title's
  field; with Priority open on a row in a 280 px Item column they stood over the words of the item being changed. They are
  now hidden while any cell of the row is edited, as for the title (hidden, not taken out, D-448). A press on the status
  pill's own menu does not set the edited state and still shows them.
- **Point 2's priority is the same in More filters (#2132).** The panel drew the four priorities as the capsule badge the
  Board, My work and the panel keep; it draws them as the List does, bars and word (`PriorityWord`). Status keeps its pills,
  as the List's status does.
- **The edge cue of D-433 is a fade (#2128).** Recorded in D-433, where the cue is defined.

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

**Cost of reversing.** Each point is a class or a small component in the row's cells (`list-cells.tsx`, `list-title-cell.tsx`),
`pill.tsx`, `label-chip.tsx` and `blocked-chip.tsx`, and one token value; L2's in `list-columns.ts`, `sort-head.tsx`,
`group-head.tsx` and `list-totals.tsx` and the heading's height in `use-line-heights.ts`; L3's in `index.css` (the well, `row-fill-*`, `row-quick-fade`) and the row's
classes in `tree-row.tsx`; L4's in `work-menu.tsx` (`inCell`, `CellKey`, `focusChosen`), `row-parts.tsx` (`underCell`) and
`cell-choice-editors.tsx`; L6's the phone classes and the line under the title in `list-title-cell.tsx`, `data-nested` in
`list-grid.tsx` and the `row-phone` text style (#2093). Putting them back is an hour, with the tests and the List's visual baselines.
