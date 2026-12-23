# D-485. The owner's revised mark, in colours for a light ground and for a dark one, and a small drawing for the tab — amends D-339, D-230, D-148

**Decided (the owner, 2026-12-23).** The owner revised the logo and gave a kit: the mark in deeper blues, a second set of
colours for a dark ground, a small drawing for a tab's icon, and the grounds of the installed application's pictures. On the
dark theme's sign-in card the old mark's deep blue fold and stem were hard to see, since one file served every ground.

**What changed.**

1. **Two files, one drawing.** `apps/web/public/purlay-mark.svg` is for a light ground and `purlay-mark-dark.svg` for a dark
   one. They differ in colour alone, which `apps/web/scripts/app-icon-art.test.ts` holds. The mark is now four gradient paths:
   the stem, the fold, the ribbon and the ribbon's end.
2. **In the interface**, `LogoMark` keeps its `on-accent` tile and the light file. The sign-in's `Wordmark` stands on the
   theme's own ground, so it shows the file made for it: the light one in the light theme, the dark one in dark and midnight.
   The moment of signing in (D-468) reads the same file as the theme does; the ribbon and its end fly as one part, so it is
   still three parts that join.
3. **The tab's icon is the small drawing**: three flat colours and no tile, since gradients turn to mud at sixteen pixels. It
   follows the browser's colour scheme by a media query in the picture itself; the light colours are attributes, so a
   browser that ignores the style still draws the mark. The waiting variant's dot is `danger` in the light theme, and the mark
   is cut away round it in place of the white ring.
4. **The installed application's pictures** stand on the kit's ground, white to `#eef4fc` from top to bottom, with the mark 16
   of 1024 right of the middle, as the kit has it. The maskable one is drawn at 0.8, and the test measures that the whole
   mark is inside the safe circle. The ground is no token: it belongs to a picture read outside the document.
5. **The manifest lists the PNGs alone**, because the favicon has no ground of its own and a launcher would put it on any.
   For the same reason a notification names `/icon-192.png`, which closes what D-339 left open.

**Rejected.** *One file with a media query for the interface too:* it would follow the system's scheme, and a person may
choose the other theme in Purlay. *The gradient mark in the tab:* its fold cannot be told from its stem at sixteen pixels.
*A white tile behind the small mark:* the kit's drawing is made to stand on the tab strip, and the tile takes a third of its
size. *Copying the kit's PNGs:* a second source beside the SVG, which no test could hold to it.

**Cost of reversing.** Low: two files, one script and the pictures it writes; the tests move with them.
