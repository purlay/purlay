# D-476. Chat, Settings, the sign-in and the setup take Projects' primary fill, its way of drawing focus and its counts — amends D-110, D-380

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2218).** Projects' buttons, focus and figures were
approved in December and stopped at its door: D-380 left Chat's `ui/button` "until its own redesign", and `UX.md` §7 left
Chat's rings the same way. Side by side in one window that is two primaries, three places for a ring (with a gap, inset,
on the control) and two faces for a time.

**What changed.**

1. **One primary.** `ui/button`, `ui/icon-button`, `ui/submit-button`, the composer's Send and the setup's link fill with
   `primary`, with its hover and press tones, and a destructive button with `danger-fill`. The ring on them is `focus-on-fill`
   and the fill rests while it shows, as D-380 has it.
2. **Focus is drawn as the owner set it for Projects.** The ring is on the control with no gap. A row packed against its
   neighbours in a navigation column, or a control in the composer's card, draws it 2px inward. A place to type draws no ring:
   its edge turns the focus colour and is 2px, an invalid one stays in the error's colour. A panel beside a conversation is
   not a packed column, so its controls take the ring on them.
3. **A box that clips gives the ring room.** The heading of a conversation cuts a long name short and cut the name's ring away
   on all four sides, in every theme. It now has 2px of room, cancelled by a negative margin, so nothing moves.
4. **Times, dates, sizes and counts are Inter with tabular figures** everywhere, as D-362 made them in the message list. The mono
   face marks code, a key, a hash, an address: what is copied or typed as it stands.
5. **A field's hint takes `ink-placeholder`** and a check box's edge `check-edge`, the tokens Projects' own take.
6. **A button that cannot be pressed does not answer the pointer**, in Projects too. The ring's rule (`not-focus-visible:hover:`)
   outranks `disabled:`, so a disabled primary took the hover's blue under its grey words: 1.35:1 in light, 2.76:1 in dark. The
   hover and the press now name `not-disabled:`, which holds on a link as well; `enabled:` does not.

The rail is not touched.

**Rejected.**

- **Moving a ring inward wherever a box cuts it.** The owner ruled it out on 2026-12-03: the box gives room.
- **Chat's screens under `work-type`.** The rules would hold there without a line of CSS, but that class also carries Projects'
  own surfaces' exceptions. The general rule now says the same thing for every screen, and `work-type` keeps only what is its own.
- **Removing `size-focus-offset` here.** Tokens change in a pull request of their own.

**Cost of reversing.** The ring's offset and the fields' edge are two rules in `index.css`; the fills are one line in each of
three components.
