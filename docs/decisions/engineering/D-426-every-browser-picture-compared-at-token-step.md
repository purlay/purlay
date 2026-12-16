# D-426. Every browser picture is compared at a token step, and a still one to the pixel — amends D-425

**Decided under the owner's standing instruction to decide and proceed (2026-12-16)**, from #1832. D-425 held the
projects pictures to a colour distance of 0.01 and left the rest of the suite at Playwright's default of 0.2, because
many of their baselines were stale and one might hide a regression. Every browser picture was then compared to the
pixel in one CI run (`expect.soft`, so the looped pictures gave every actual at once): 50 pictures in the four projects
differed from their committed Linux baselines at threshold 0, 28 of them by fewer than ten pixels at 0.2. Two were
plainly stale: the page painted before JavaScript (`shell-before-javascript.png`) still showed the indigo navigation
and the rail's accent square that D-206 took away, and `not-found.png` the white ground D-362 replaced with the front
door's gradient. The rest were design changes the comparison could not see: the field's bottom edge (D-400), the one
radius ladder (D-404), the light theme's greys (D-362) and the projects module's words (D-364).

One was a regression the stale picture hid: the approved design of 2026-11-30 put the workspace's mark back at the head
of the rail, but the prerendered skeleton kept D-206's empty rail, so the mark appeared from nothing when the client
mounted. It is fixed apart from this decision (D-427), with a test that compares the two boxes.

**What changed.**

1. `SUITE` in `apps/web/screenshot-tolerance.ts`, the options every picture is compared with
   (`playwright.config.ts`), takes `TOKEN_STEP`: a colour distance of 0.01, which sees a step of two or three levels of
   grey. A picture added later is held to it without asking.
2. A picture nothing in moves with the day is `STILL` (not one pixel may differ): the page before JavaScript, the
   not-found page, the gallery, sign-in, the shortcuts dialog and the connection bar. They draw no date, no clock, no
   count another test moves and no mask. The gallery is the suite's only `fullPage` picture, so it also stops taking a
   share of its 1440 by 14 585 pixels (about 42 000) as its budget. The connection bar is a fraction of a pixel taller
   than 28, so its element picture took a row of whatever lay under it; it is clipped to its whole rows.
3. The pictures in the seeded world's channel keep the suite's share: the header's open-questions count moves with
   other tests, the conversation's times are masked by width, and the item pictures draw the run's own items.
4. Every stale Linux baseline was taken again from CI's actuals (CONTRIBUTING's browser-test paragraph), after each
   difference was traced to the decision that made it.
5. `apps/web/screenshot-tolerance.test.ts` holds `SUITE` itself to the token steps, and a mutation proves a suite
   left at 0.2 is caught. `scripts/screenshot-tolerance.test.ts` holds which pictures are still.

**Rejected.**

- *Every picture still.* A mask that takes the width of the day's words, or a count another test moves, would fail a
  picture on a date or on a neighbour's test, not on a change.
- *A threshold of 0 for the suite.* For the reason D-425 gives: 0.01 already sees every step the design takes.
- *`expect.soft` kept in the looped pictures.* It gave every actual in one run, which is how this was measured, but a
  loop that goes on after a failed picture is a change of its own; it was used for the measuring run only.

**Cost of reversing.** One spread in `SUITE` and six `STILL`s. The baselines taken under it pass under the looser
options; reversing would make a recoloured ground pass against a stale baseline again.
