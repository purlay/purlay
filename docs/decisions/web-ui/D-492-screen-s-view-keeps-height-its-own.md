# D-492. A screen’s view keeps a height of its own in a short window, and the screen scrolls — amends D-449

**Decided (the owner’s session, 2026-12-23).** In a short window the head, the view bar, the toolbar and the summary took the
whole of a project’s screen, which did not scroll: at 720 × 450 (1440 × 900 at 200 % zoom) the List’s frame was 0 px tall and no
row could be reached (WCAG 1.4.10), and at 1280 × 600 its 261 px held the head, four stages and the totals. The Calendar, at
least 888 px tall, was cut at its foot even at 1440 × 900, and the Board by 19 px at 1280 × 800.

**What changed.**

1. **A view keeps `size-view-floor` (340 px), on a phone `size-view-floor-phone` (280 px)**, or the whole of the screen’s
   scrolled area where that is shorter. The area is the page’s flex box and the page’s top padding, so the view’s `min-height`
   is `min(token, 100% + padding)`. No window-height breakpoint: with more room than that left under the head, the view fills
   it as before. A phone’s is lower because a 390 × 844 window has 321 px left there, and is to stay still.
2. **The project’s screen scrolls** where the view cannot have that, and to whatever a view holds past its box: the Calendar’s
   last weeks and a Board’s foot, which were cut before. All four views, and **My work** (#2479), whose list is as tall as its
   rows in a room of the same floor; the other screens are unchanged.
3. **What the keys, a drag and a choice reach stays in the window.** A list the keyboard focuses into, the List or My work’s list
   at the start of a row’s drag and the chosen rows’ bar are scrolled into the page (`parts/show-in-page`), since each scrolls
   only within its own frame, part of which may stand past the window’s foot. A pointer’s focus moves nothing. A bar over a page says where it stands again as anything
   is scrolled (`ui/window-foot`, #2433), so a toast stays off it.
4. **A wheel or a finger goes on from a view to the screen.** The Timeline holds only its sideways overscroll now
   (`overscroll-x-contain`).

**Rejected.** *A height breakpoint below which the screen scrolls as a page*: two layouts, and a jump between them. *Hiding the
trail or the summary in a short window*: at 720 × 450 the head would still take nearly all of it. *A measure in script*: the
box’s own height says it in CSS. *A size container* (`container-type: size`, `100cqh`): in the older browsers served (D-113:
before Chrome 129, Firefox 133, Safari 18.4) it holds `fixed` descendants to itself, which moved the carried row and a phone’s
chosen rows’ sheet. *Clipping the view at its box, as before*: the Calendar and the Board would stay cut.

**Cost of reversing.** One pull request: the two tokens, the `min-h-view-room` utility, the scroll-into-view calls and
the bar’s listener for scrolls. Nothing is stored, no address or API changed.
