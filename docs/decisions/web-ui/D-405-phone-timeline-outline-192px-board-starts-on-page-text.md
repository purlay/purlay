# D-405. The phone Timeline's outline is 192px and shows an item's title, the Board's head and cards start on the page's text and a column's name takes the room it has — amends D-398

*Amended by D-418: the Board's column well starts on the page's text, as the List's table does, its head and cards 8 inside it.*

**Decided (the owner, 2026-12-13, from the smoke test of #1691).** The smoke test found three things on main. At 390 the Timeline's
outline was the design's 96px, "only the key" (D-398): with a 44px expand button a stage's name was drawn as "Ç…" and an item's title was
not drawn at all. The Board's head and cards started at x=24 (16 at a phone) while the page's text starts at 16 (at 1440: 376 against 368),
the 8px of the head's padding and the body's. And at 1440 the column "Bekleme listesi" was cut to "Bekleme lis…" with the room for it in the
head, the same 8px of padding taking it.

**What changed.**

1. `size-timeline-outline-phone` is 192px (was 96). A phone's outline holds the key and the title (the title in `text-fine-loose`, as a
   stage's was); the row stays 44px. The design's phone section drew 96px with a title in the cell; the title never fitted.
2. The Board's head has no horizontal padding and its hue line runs the column's width. A column's body bleeds 8px each side (`-mx-2`)
   inside the scroller's 8px of room (it was 2px, for the folded strip's ring), so the tint a card is carried over and its ring keep their
   place and the cards stand on the column's edge. The head's mark and the first card start at the page's title (e2e `projects-smoke-geometry`).
3. The 16px the head regained are the name's: it is cut with an ellipsis only where the head has no more room, its full name in the
   `title` and in the column's accessible name.

**Rejected.** A 160px outline: the key, 44px button and indents leave a title under 64px. Showing the title in the bar on a phone: bars are
read-only and short, a title there is cut by the bar's own length. Narrowing the head's buttons: they are 28px, the least a pointer's target
the board keeps at a desk.

**Cost of reversing.** One token value, two paddings and the margin; the e2e holds the measures, and the Linux baselines of the Board and the
Timeline are taken again.
