# D-435. A secondary button's hover is its own lighter fill in light — amends D-400

**Decided (the owner, 2026-12-18: the hover of Projects' white buttons is too dark in the light theme; the value is the
builder's, measured by an audit against Chat's secondary button).** D-400 gave every button under the pointer one fill,
`button-hover` (light `#e4e7ee`). On a white secondary button that is a step of 0.09 in lightness from rest, twice what Chat's
secondary takes, and it read as a grey slab; the ghost, which has no fill at rest, is the one `button-hover` was drawn for.

**What changed.** A new token, `button-secondary-hover`: light `#eef1f7` (rest to hover −0.042 in lightness, as Chat's secondary;
hover to press −0.048), dark and midnight `#222226`, today's value. It is the hover of the secondary (white) tier only:
`workButtonClasses('secondary')`, My work's bordered link, the export dialog's format cards (`opt`) and the Overview's drill chips
(`dchip`). `button-hover` stays the ghost's, the row, column and tab hovers'; `button-press` stays the pressed fill, an open menu
trigger's and a toggle's. `pairs.ts` holds the new fill by the same rules as `button-hover` (its words and the focus ring on it, the
firmed edge on it, a step off the container); no threshold changed.

**Rejected.** Lightening `button-hover` itself: the ghost's hover on a white container would then be seen by less than the
1.05:1 step D-400 holds, and the row, tab and column hovers would move with it. Changing the press as well: the press is
already one step from the new hover, and a pressed button reads the same across tiers.

**Cost of reversing.** Point the four consumers back at `button-hover` and delete the token; no data or contract is touched.
