# D-434. The sign-in card keeps its place, says each answer once and becomes the workspace — amends D-366

*Amended by D-468: the moment of signing in plays in place of the hand-off's view transition (§7), which stays for reduced motion and where the moment cannot play.*

**Decided (the owner, 2026-12-17: the approved sign-in design, all seven of its open choices as recommended).** The card did its
work but not well: an answer pushed the button down, the second step was a different card that landed elsewhere, "too many
attempts" read as a fault and left a button that could only be refused again, a person offline waited for nothing, nothing
said which server the password was typed into, and the workspace arrived as a blank page after a redirect.

**What changed.** Only the `/sign-in` card; the sign-up, invitation, reset and setup cards are as they were.

1. **The top of the card never moves.** It stands at the top (#1475), each step sizes the card to itself, and only its bottom edge
   follows. One line is kept for an answer, so the usual sentence moves nothing; a longer one makes what is under it glide
   (`answer-line.tsx`).
2. **Two sides.** The server's side is the theme's navigation tone (`nav-rail`) with the product's mark, the name the
   administrator gave the server and its host. Under 900 px it is a row in the card's head, under 720 px the card is the
   screen, and in a window at most 640 px high the other ways in stand beside the password, so both are in view.
3. **An answer is said once** (`ui/announcer.tsx`). A field is described by its answer, so moving focus there reads it; the two live
   regions say only what focus does not. A wrong pair marks the password, selects it and focuses it. The words never say
   whether an account exists, and never "locked".
4. **Too many attempts is a wait.** The button is held for the time the server named — `Retry-After` from the password's
   throttle, `X-Retry-After` from the sign-in library's own limit on the second step, a minute where it named none — and told in
   whole minutes, so ten seconds reads as one minute. The minutes count down silently, and another address lets go of it,
   since the count is per address. The server refuses as before: the hold is a courtesy.
5. **The button has three faces** (`ui/submit-button.tsx`) and keeps focus while it works. *Signed in* is said only once the
   identity has been read (`use-identity.ts`, at most 15 s): a `200` whose cookie did not stay is *Signing in did not finish. Try again in a moment.*, with the button back.
6. **The app's sixth digit sends the code**, once for each code entered; a backup code waits for its button.
7. **The hand-off** (`hand-off.ts`). A sign-in made on the card goes straight to the first workspace in a view transition: the
   server's side grows into the rail and the sidebar, and the rest crosses. The order of where a person is going —
   an invitation, the native application, the first workspace — has one home (`shell/front-door.ts`), read by `/` and the
   card. Everyone else (an address with `?workspace=`, the native question, an invitation, a second step still to set up, no
   workspace, somebody already signed in) goes on plainly, as does a browser without view transitions or a frame not drawn
   within 400 ms. A sign-in made on `?independent=1` (the card without the company's door) now goes on to the workspace too,
   where before it stayed on the card. A person who left the card while it asked is not carried anywhere by its answer. It runs under its own mark, `data-handoff`, never beside the work views' `data-morph`.
8. **Less motion is a crossfade.** Under `prefers-reduced-motion: reduce` the card, its steps, its answers and the hand-off fade over
   `duration-calm` (100 ms) on opacity alone, as the left menu does (D-376): the change of step is still seen. This is the second
   exception to D-366's "every duration is 0".
9. **The card rises once**, as a person arrives in a page load, with its fields ready from the first frame.

**Rejected.** A card of one fixed height, which left up to 480 px of it empty. Two lines kept for an answer, a dead band above
the button on every visit. A shake on a wrong password, which blames. Waiting for the tick before going on. Naming the
navigation column at all times, which would have moved it on every later change of page.

**Limits.** The drawing turned to one column under 960 px; the build does at 900 px, the product's own line for a narrow window,
so the card is two-sided exactly where the workspace has a column. Under it the navigation is a drawer, so there is no column to grow into and the hand-off is the crossfade.
After it, focus is where the product puts it on any change of page (`UX.md` §7), not on a heading of its own. The viewport is the
product's as it was: `interactive-widget=resizes-content` was tried and left out, since it is every page's and on a short phone on
its side with the keyboard up it put the chat composer's send button out of reach. The card instead brings a field the
keyboard would cover to the middle of what is left, where the browser says the keyboard took room from the visual viewport.

**Cost of reversing.** The hand-off is one module, one mark and one block of `index.css`: without them the card goes on as a plain
change of page. The rest is the card's own files; nothing is stored and no contract changed.
