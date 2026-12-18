# D-436. The List's density follows the view, comfortable is 40 — amends D-394

**Decided (the owner, 2026-12-18: the List table design and its plan v2, issue #1858; this is its sixth pull request, 5c; the
number is provisional and may be renumbered at merge).** D-394 left the List and the Overview on one device setting
(`purlay.projects.density`, two values) while the Board took its density from the view. So a List's row height could not be
saved with a view, shared, or sent in a link, and its only air was 48 px, a row that shows 13 lines at 1440×900 where the
design's everyday row shows 16.

**What changed.**

1. **The List reads the view's `density`**, the field D-394 already put in a saved view and in the address (`density=`,
   `SAVED_VIEW_DENSITIES`): compact 32 (`size-row-compact`), **comfortable 40 (`size-row-medium`), the default**, spacious 48
   (`size-row-comfortable`, the List's row until now). A view or a link that says nothing is comfortable, so a view saved
   before this reads at 40; no migration, no new field, no new token. The same value is the Board's card density, as D-394
   set it: one view, one density.
2. **Three keys, in the toolbar and in Fields' Rows line**, drawn as four, three and two lines (the design's glyphs), both
   writing the view's state, so Modified says a change and Save keeps it. The Overview keeps its two-way switch and the device
   setting: its rows (68, 48) are its own and are not the List's.
3. **Headings keep their airs.** A stage's or group's heading is 24 above when the rows are compact, 32 otherwise, as it was;
   the design's 36/40/48 heading heights belong to the group-pill work (PR 6), which reshapes them. A phone's rows are its own
   (64) at every density.
4. **The device's choice reaches the standard List once.** The List's 48 was the device's "Comfortable", so on the first
   standard List shown after this release a device value of `comfortable` becomes `density=spacious` in the address (the
   standard List keeps its density in the address only), and `compact` stays `compact`; a device that chose nothing starts at 40.
   A marker (`purlay.projects.density.carried`) is set at that moment, and the List never reads the device key again. A saved
   view, a Board and a link that names a density are not the standard List and do not spend it. The List then reads Modified
   until its density is saved or cleared, as any address change does.
5. **Visible to everyone:** the default row goes from 48 to 40.

**Rejected.** Reading the device key as a fallback for ever: the List would answer to two places and a shared view would look
different to each person. A new device-only "List density" key: the view is the owner's choice for the setting, and a key per
screen is the D-394 problem again. Carrying only a stored value of "spacious": the device never held one, so the rule would
carry nothing. Resetting every heading to 40/48 here: it is the group-pill change's, and doing it twice moves the List twice.

**Cost of reversing.** Small and revertible alone: the List reads the device key again, the switch goes back to two keys, the
marker is ignored. A view saved with `density: compact` or `spacious` since keeps the field; the Board reads it as before.
Every List picture changes, in both directions.
