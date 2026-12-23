# D-501. A dialog scrolls under its own title, and has one primary button — amends D-154

**Decided 2026-12-24, on #2349 (part of #2218).** A dialog taller than the window was scrolled as a page: the scrim scrolled
and the dialog went with it. Measured at 390×844, Close stood 403px above the window at the foot of a channel's details and
245px above it at the foot of a list of channels to browse, and at 1440×900 it left the window too. The Integrations tab had
three primary buttons, one per card, and a red **Remove** on every row of a list of people.

**What changed.**

1. **The dialog is its own scroller** (`ui/dialog.tsx`), both sizes, in every module that uses it: no taller than the window
   less its margins, with its **title and Close pinned** and everything else, the description too, scrolling under them. Once
   something is under the title a hairline closes it off (`data-scrolled`); at rest nothing is drawn. The keys that scroll
   work from the dialog's first focus. The scroll padding is 120px, more than a title of three lines, so a control reached
   by Shift+Tab does not come to rest under it. From Close, the last control, Tab goes round to the first, and Radix gives it
   the focus without scrolling: the dialog itself brings what a Tab focuses into sight, and scrolls for no other focus. Projects' `WorkDialog` already scrolls within itself and is not touched.
2. **At most one primary button in a dialog of Chat's**, a tab counted as one. It is what the dialog is for: the name's Save in About, Start conversation in New
   message. A button beside it that saves or makes one part is secondary: the history setting's Save, and Connect, Make
   webhook and Create outgoing webhook, the tab of three equal cards having no primary at all.
3. **Red is for the step that does it.** In a channel's details, a message's edit history and Settings → Members, Remove, Revoke
   and Disconnect are quiet on a row, and a solid red in the question they ask. Renewing an outgoing webhook's secret asks
   too, and is not solid: the webhook stays. The other Settings pages keep their red words on a row; they are not in #2349.
4. **Cancel is one button**: the bordered secondary, in the foot of every dialog and in the questions a channel's details and an
   edit history ask in place. New message has one. A question in place on a Settings page keeps its ghost.
5. **The three integrations are one card** (`integration-card.tsx`): a heading, a sentence saying what it is for, its list and its form.
   GitHub's was the one without.
6. **A choice of many people shows check boxes** in New message (`CheckMark`): each row stays one toggle button, the box is its drawing.

**Rejected.** *A scrolling body between a fixed head and a fixed foot*: a phone with its keyboard open would have a strip left
to read in, and every caller would have to say which part scrolls. *Pinning the description too*: with two lines of it the
pinned head was 141px, a sixth of a phone's window. *A pinned foot*: a form is sent once its end is read. *A shadow in place
of the line*: a hairline is how every other pinned head here is closed off.

**Cost of reversing.** One component's classes for the scrolling; a variant per button for the rest. No contract changes.
