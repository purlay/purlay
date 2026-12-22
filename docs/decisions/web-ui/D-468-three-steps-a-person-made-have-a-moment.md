# D-468. Three steps a person made have a moment of motion: signing in, a Yap, and work made done

*Amends D-434: a sign-in made on the card plays the moment in place of the hand-off's view transition, which stays for
reduced motion and for a browser that cannot play it.*

**Decided (the owner, 2026-12-22, on a live prototype: the mark's joining at sign-in "is what I wanted", a little slower and
smoother; the rest is the builder's, set with the coordinator).** Three steps change the page at once and said nothing of
having been made: the workspace replaced the sign-in card, an idea decided Yap vanished from Awaiting with its window, and
work made done changed one small glyph. The screens stay as they are; only the step between them moves.

**What changed.**

1. **Signing in** (`features/sign-in/sign-in-moment.ts`, `duration-moment-sign-in`, 1000 ms). The button pressed gathers into a
   point, the card fades round it, and the mark's three parts fly in and join over the workspace, which is drawn under them. It
   plays from every way of signing in on this page: a password, a two-step or backup code, and a link from the mail. A
   sign-in through a provider leaves the page and comes back as a plain load, so it has none.
2. **A Yap** (`features/projects/ideas/decision-moment.ts`, `duration-moment-decision`, 860 ms). Once the server has taken the
   decision, pieces leave Save and gather into a green tick as the window closes into it. Where the window stays, the form
   alone closes. Where the person closed the window or went on to another idea before the server answered, nothing plays.
   Another answer (Belki, Hayır) has none.
3. **Work made done** (`features/projects/views/done-moment.ts`, `duration-moment-done`, 680 ms). The status's glyph draws itself, the
   ring closing into a disc and the tick on it, and the row or the card is tinted with the done pill's green and gives it
   back. It plays where the person did it: on the List's row, on the Board's card, whose key's glyph becomes the tick for the
   moment, or on the panel's pill. It is drawn inside that element, so a row moving to its group and a card gliding to its
   column carry it. Another person's change plays nothing; a refusal ends it as the status goes back.

**The rules all three keep** (`ui/moment.ts`).

- **The step is made first.** The page underneath is the real one, already changed, and takes the focus and what is said as
  before. Nothing waits for a moment, and a press, a key or, where it is drawn over a place on the page, a scroll ends it at
  once, whole. One plays at a time.
- **One token each.** A moment's length is its token; its stages are shares of it, so one value stretches the choreography. The shares and the shapes' own measures
  are named exceptions of the design gate (`moment-shares`, `moment-geometry`): they lay nothing out and nothing else uses them.
- **Transform, opacity and a line's dash alone.** What moves over the page is a layer of its own for the compositor, so it
  goes on while the page's thread is busy drawing what comes next; a shape moving inside one drawing would stall with it.
- **Under reduced motion none is drawn**, and the sign-in card hands off by its 100 ms fade (D-434).
- **The layer is decoration**: hidden from assistive technology, never in the way of a press.

**Measured.** The frames that reached the screen (the trace's `DrawFrame`), not `requestAnimationFrame`'s gaps, which measure
the page's own thread and read a stall where the compositor drew on. Five plays each at 1440 px in Chromium, in the light and
the dark theme, at the machine's speed and slowed four times: a Yap's 95th percentile is 18 to 19 ms and its longest frame
22 ms; work made done, 18 to 22 ms and 57 ms (the panel's first frames, slowed); signing in, by all three ways, 22 to 32 ms
and 72 ms. Signing in is over §9's 16.7 ms: its long frames come near its end, as the workspace is first drawn under it. The
longest frame counts those that start within the moment's own length. After it, slowed four times, the page's thread can hold
the last one while the workspace is drawn: 332 ms from 1171 ms on in one play, with the layer gone by 1650 ms at the latest.

**Rejected.**

- **The view transition and the moment together.** A view transition holds every frame until the next page is drawn, so the
  moment would stand still for its middle.
- **A moment for every success.** A saved field, a sent message and a new item are made many times an hour; they keep the
  quiet marks they have.
- **An animation library.** The Web Animations API does all of it with no dependency.

**Cost of reversing.** Each moment is a module and one call where its step is made; without the call the step is as it was.
Signing in goes back to D-434's hand-off by itself, which steps aside only while a moment plays.
