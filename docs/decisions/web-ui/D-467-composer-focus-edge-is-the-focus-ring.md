# D-467. The composer's focused edge is the focus colour, 2px, as the message editor's — amends D-207 and D-318

*Amended by D-470: `focus-ring` is `#2563eb` in light and `#6f8fe8` in midnight, Projects' focus colour; `composer-focus` is removed.*

**Decided (the owner, 2026-12-22, from the chat UI/UX audit's B2, #2220; WCAG 2.2 §1.4.11 and the owner's standing rule for
places to type).** D-207 gave the focused composer its own calmer edge (`composer-edge`), because the focus ring's blue, held
for as long as somebody types, was the brightest thing on the dark screens; D-318 kept that blue a step calmer in dark. A later
polish (2026-11-24) went further and made the focused edge a neutral grey a step firmer than the resting one
(`composer-focus`), with the caret as the other cue. Measured by the audit, that edge was 1.86:1 against white and 2.05:1 in
dark, under the 3:1 WCAG 1.4.11 asks of what shows a control's state; it was a named exception in the gates (D-401,
`composer-focus-edge`) "until the composer's focus is reviewed". On the same screen the message editor showed a 2px blue edge:
two places to type, two focus languages.

**The owner's rule** for a place to type: no outer glow; focused, the edge turns the accent colour and thickens a little
without moving anything; at least 3:1; a forced-colours fallback.

**What changed.**

1. **The composer's card** draws, while focus is anywhere in it, a 2px outline in `focus-ring` laid over its hairline from
   inside (`outline-offset: -2px`): the editor's edge exactly, the same token and the same geometry, so the card neither moves
   nor grows. `focus-ring` is held to 3:1 as a boundary on every surface it sits on (`pairs.ts`); measured, light `#5479dd`
   and dark `#6f8fe8` both pass on the card's fill and on the page around it. Midnight's ring is its pale `#c4c4d8`, held
   to the same floor.
2. **An outline, not a shadow.** A shadow is not drawn under forced colours, and an inset shadow is what Projects' fields use
   beside a border turned blue; here the outline alone is the edge. Under forced colours the card's outline takes the
   system's `Highlight` (`index.css`), as a Projects field's does.
3. **The grey goes.** `composer-focus`, its contrast row and the `composer-focus-edge` exception are removed in their own
   token change, after this one.

**Accepted.** A blue edge is held for as long as somebody types, which is what D-207 avoided. The owner's rule and WCAG's
floor outweigh it: the caret alone does not say which box has the keyboard, and the edge is 2px of a moderate blue, not a
glow.

**Rejected.**

- **A darker grey that reaches 3:1**: it meets the number and breaks the rule (the edge turns the accent colour), and keeps
  two focus languages on one screen.
- **Projects' border and inset shadow** (`shadow-input-focus`): its blue is the accent's `#2563eb`, not the ring's, which is
  the message editor's; and a shadow needs its own forced-colours rule anyway.

**Cost of reversing.** The focused class list of the card in `composer.tsx`, its forced-colours rule in `index.css`, and the
token removed after this decision.
