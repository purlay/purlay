# D-541. Every notice is the dark strip in the page's middle — amends D-322 and D-490

**Decided (the owner, 2026-12-30, #3012).** Chat said what happened on a white card at the bottom left, Projects on a dark
strip at the bottom middle. One app, one way.

**What changed.**

1. **The shell's notices look as Projects' do**, their action and Close too. The look and the place are written once
   (`ui/toast-look`), for both stacks. An error leads with a red warning glyph.
2. **They stand where Projects' do**: the page's middle, 24 over its foot, at every width. **At a desk too they stand 8 over
   the composer**, as on a narrow window (D-494): the middle is where the composer is.
3. **Where both stacks show, Projects' stand over the shell's** at a desk too, as on a phone (D-490 §4).
4. What each says, for how long, what a screen reader is told and where the focus goes are as they were. The shell's keeps a
   Close on every notice. Its buttons have no tip and Chat gets no Cmd/Ctrl+Z.

**Rejected.** The corner of D-322, now that there is one look for both: two places for the same strip. D-322's objection to
the middle, that it lies over the composer's hints, is answered by standing over the composer.

**Cost of reversing.** `ui/toast-look` and its two users.
