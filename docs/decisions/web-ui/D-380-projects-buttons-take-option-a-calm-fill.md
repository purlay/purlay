# D-380. Projects buttons take option A's calm fill, an action button's cycle and a split New item with a remembered kind

*Amended by D-476: the primary's fill, its ring and a destructive button's are Chat's, Settings' and the sign-in's too.*

*Amended by D-385: the toolbar's New item and its menu's kinds open the New item dialog in full; C and the add lines stay the quick row.*

**Decided (the owner, 2026-12-04).** The owner called the toolbar's New item ugly. The buttons design (buttons v1, the 22:14
set in the design archive) measured why. The primary was Tailwind's blue-600 at full strength, the brightest thing on a dark
screen. Its words were 600 against its neighbours' 500. It carried a gloss line and a corner one step rounder than every other
control. Its blue focus ring on the blue fill measured 1.00:1 in light and 1.67:1 in dark. No Projects button showed that it
was working, done or refused. The owner chose option A, "Sakin dolgu" (calm fill), from three. The owner also asked for a
loading look only when the answer is slow, then a green "Added", and for a split add button whose main part runs the default
and whose menu sets a new one per person.

**What changed.**

1. **The primary's look** (`tokens.json`, `parts/work-button.tsx`):
   - The fill is a deeper blue than the accent: light #2a5bd7, dark and midnight #2b55c2, with darker hover and press tones.
     The accent stays where it is (the rail tile, checks, progress bars, tab lines, badges).
   - The words are 500, like every tier.
   - The corners are a control's (`rounded-md`) at every height. `radius-primary` stays for the segment tracks.
   - The shadow is an inner edge and a 1 px drop (`shadow-primary`), with no gloss line.
   - A filled button (the primary, a destructive one) draws its keyboard ring in `focus-on-fill` (`work-on-fill`): ink in
     light, near-white in dark. It stays 2 px, on the control, offset 0. `pairs.ts` proves at least 3:1 against the primary at
     rest, the success green, the destructive fill and the page, and in dark and midnight against the hover and press tones
     too. In light the ring is under 3:1 on the hover and press tones (2.52 and 2.04, 2.74 on the destructive hover), so
     **a filled button showing the ring keeps its resting fill when hovered or held** (`not-focus-visible:` on its hover and
     press tones), and both parts of a split keep it while either shows the ring, since the ring reaches over the line onto
     the other part's edge. A press still sinks it. `projects-buttons.e2e.ts` measures the ring on the hovered, the held and
     the neighbouring fill in both themes. (Audit F2, 2026-12-05.) Lighter hover and press tones would let the light ring
     hold without this; that changes the approved colours, so it is the owner's to choose.
2. **The disabled primary is grey** (amended 2026-12-05). The design proposed grey (its D10) and the 2026-12-04 build kept the
   G0a audit's B7a half tone until the owner answered; on 2026-12-05 the owner chose grey, so this **reverses B7a** (2026-12-02).
   The pale blue read as "enabled, light", not as "cannot". A disabled primary takes `disabled-bg` and `disabled-ink` like
   every other tier, in the one line `DISABLED_FILL` in `work-button.tsx`; `primary-disabled-bg` and `primary-disabled-ink`
   are retired. `disabled-ink` is darker (light #75757f, dark and midnight #8a8a96) and `pairs.ts` holds it to 3:1 on
   `disabled-bg` in every theme: WCAG asks nothing of an inactive control, but the label must stay legible. A busy button
   is never grey: it is `aria-disabled`, not `disabled`, and its waiting, done and failed looks are its own.
3. **`ActionButton`** (`parts/action-button.tsx`, `parts/action-cycle.ts`) is the cycle of a button whose press waits on the
   server:
   - No waiting look for the first 200 ms. If the answer is still out, a turning ring and "Creating…" or "Saving…" show for
     at least 400 ms.
   - Then solid green `button-success-bg` "Created" or "Saved" for 1.4 s, or the red tint "Try again" for 5 s.
   - Where the button sits in a dialog or form that ends on success (Create item, Create project, Save, Create view), the
     green shows for `closeHoldMs` (600 ms, 400 ms under reduced motion) before the dialog closes or the route changes
     (`press(work, afterDone)`, spec §8's "hold 600"). It holds on every success, a quick answer included, whether or not
     the waiting look showed, because a fast server is exactly when the green would otherwise never be seen. It counts from
     Created, not from the press. The shorter hold under reduced motion is intended (audit F11, 2026-12-05): there the faces
     cross in the 120 ms calm fade with nothing rising, so 400 ms is that fade and a moment to read Created, and a person who
     asked for less motion waits less on a dialog that is done. A press during the hold is ignored, so nothing is made twice. Escape, Cancel and a click
     outside close at once; an item already made is then not kept as a draft. Nothing runs if the button has gone first, and
     a failure ends nothing. ⌘/Ctrl Enter's "keep open" has no close, so it shows Created for the usual 1.4 s.
   - A press while it works is ignored, so nothing is made twice. A press from done or failed starts afresh.
   - It is `aria-busy` and `aria-disabled` while it works, never `disabled`, so the focus and its ring stay.
   - Its name is always its words at rest. Its own polite line says the waiting words once they show, then Created or the
     failure, each once. Where the screen's toast says the work was made (Create item, Create project, Create view), Created
     is the toast's alone (`toastSaysDone`), so a screen reader hears it once. (Audit F6, 2026-12-05.)
   - Every face sits in one grid cell, so its width never changes.
   - The timings are named constants (`ACTION_TIMING`), not motion tokens: they time states and must hold under reduced
     motion.
   - The motion is opacity and transform only: `duration-morph-out/-delay/-in`, `duration-draw` and `duration-spin`. Under
     reduced motion the faces cross in the 120 ms calm fade and the ring stands still.
   - Create item, Create project, Save (the project's settings) and Create view use it. Openers (New item, New project)
     stay plain buttons that only sink when pressed.
4. **`SplitActionButton`** (`parts/split-action-button.tsx`) is the toolbar's New item where a project offers two kinds or
   more:
   - The main part keeps its name ("New item") and its plus (spec D6: a kind's glyph in a blue button, a check-square,
     reads as "done") and opens the add row on the default kind. The kind shows in the menu (checked) and in the part's
     tooltip and accessible description ("Makes: Bug").
   - The chevron opens a `WorkMenu` of the kinds, as `menuitemradio` rows with digits. A choice opens the add row on that
     kind and becomes the default.
   - The default is kept in this browser per person and project, under `purlay.addDefault.v1.<personId>.<context>`
     (`parts/remembered-choice.ts`). A refused storage keeps it for the page. A kind no longer offered falls back to the
     first kind that holds nothing. C and the palette's New item follow the default.
   - The split is one group with one Tab stop. ArrowRight and ArrowLeft move between the parts. Alt+ArrowDown on the main
     part opens the menu.
   - The parts are 44 px tall on a phone. The focused part rises (`z-raised`) so its ring is never under its neighbour.
   - A project with one kind keeps the plain button. The sidebar's New item is a plus, not the pencil.
   - The Overview's New project is the head row's 32, lined up with Export and the view switch.
5. **The loop allowance** (`model.ts`): `duration-spin` joins the shimmer as a loop allowed up to 2 s. Every other motion
   stays under 300 ms.

**Rejected.**

- **Option B, the quiet tint.** A pale blue at rest reads as a selected chip, and the dialog's commit would need a second,
  solid look.
- **Option C, ink.** It is the biggest change and drops the approved blue from buttons.
- **The design's two Tab stops for the split (its D8).** The brief asked for one stop with arrows between the halves, the
  pattern of a toolbar group.
- **A label that names the kind ("New bug").** The button's name would change with the default, and every place that asks
  for New item would have to follow. The menu, the tooltip and the description carry the kind instead.
- **A main glyph that turns into the kind's** (first shipped, reversed 2026-12-05). Spec D6 preferred the plus.
- **A server-side default.** It needs a migration and an endpoint for a preference this browser can keep.
- **Moving Chat's `ui/button` now.** It uses the accent, not `primary`, so Chat is untouched until its own redesign.

**Cost of reversing.** Each part comes back on its own:

- The colours and the shadow are token values.
- The 500 weight and the corners are one tier string.
- The ring on a fill is one utility.
- The cycle and the split are two components with five call sites and one toolbar prop. Taking them out restores each
  site's own busy flag and the plain New item.
- The remembered defaults are browser keys that nothing else reads.
