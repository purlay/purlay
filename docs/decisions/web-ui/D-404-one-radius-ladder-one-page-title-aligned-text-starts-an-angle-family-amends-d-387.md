# D-404. One radius ladder with a role for each floating kind, one page title, text that starts on the same x, an angle family and the Timeline's own tray row — amends D-387

*Amended by D-487: Chat's list pages take the 24px page title and the 32px inset; a channel keeps its 56px bar and its 24px inset.*

**Decided (the owner, 2026-12-12, polish round 2 and #1694: "design wins over the scale"; the values are the builder's, measured,
recorded here).** D-387 put every size on a scale and left the values that were not yet on it in `scale-debt.json`. Step 8 (radius)
and step 10 (type) were left, and the gate had forced five designs off their intent (polish round 2 §9). This record folds the
values, adds the roles and tokens the design needed, and takes the deviations back.

**What changed.**

1. **Radius, one ladder: 4, 8, 12, 16 and the pill.** A nested radius is the outer one less the padding between them.
   - `radius-row` is 8 (was 10), for a row, a sidebar item, a rail item, an avatar tile and a hover toolbar. A menu's row sits in
     the menu's 12 and its 4px of padding: 12 − 4 = 8.
   - `radius-popover` is **new**, 12: a menu, a date picker, a mention list, a hover card, a Board's selection bar and a toast of
     the Projects module. An overlay's 16 would break the nesting (16 − 4 = 12 is not the row's 8), which is why a menu is not an
     overlay.
   - `radius-overlay` is 16 (was 14 and, in `work-dialog`, 16): a dialog, the palette, the composer, a sign-in card, a toast.
     Their padding of 20 to 24 holds an 8px control.
   - `radius-chip` and `radius-segment` are 8 (were 6 and 7), `radius-check` 4 (was 5). The segment sits in a 32px track with 4px
     of padding: 12 − 4 = 8.
   - `radius-bar` (3px) and `radius-hair` (1px) are gone: a progress bar and a tick are `radius-pill`, which reads the same
     at 4 to 8px tall and is a role, not a number. `radius-lg` and `radius-2xl` are gone with their uses (`rounded-row`,
     `rounded-popover`, `rounded-overlay`, `rounded-card`).
   - The Overview's stylesheet had taken its corners from the spacing family (`var(--space-2-5)`, a wrong-role token with the
     right pixels). It reads the radius family now: bars `pill`, chips and rows `radius-control`, cards `radius-card`.
   - **Left alone:** `radius-primary` (9px) and the buttons (the button change, D-400), the Board's column radius
     (`radius-3xl`, the Board column change in flight).
2. **Type: one page title, fewer sizes.**
   - A page title is `page-title`, 24 on 32 (20 on 28 on a phone), on the Overview (it was 28; the approved v1.6 drew 28, and the
     owner asked for one size), a project, My work, No project, Settings, administration, Inbox, Saved and every other chat page
     (they were 15 on 22).
   - `heading`, `workspace` and `empty-title` are 16 on 24 (were 15). An empty state's title is `empty-title` in chat and in
     Projects (it was 24, 16 and 15); a dialog's title is `dialog-title`, 18 (it was 16 in two of three dialogs).
   - A chat sidebar row, and the settings' and administration's, is `text-meta`, 13 on 20 (it was 14 on 24), as the Projects menu
     is; the weight still says unread and current.
   - `nav-count` is 12 on 16 (was 12.5), `badge-count` 10 on 12 (9.5), `initials-sm` 10 (9.5), `initials-lg` 13 (13.5),
     `text-dash-why` 13 (13.5). `text-ui` takes `leading-4` as well as `leading-5`, so the group pill's 13 on 16 is on the scale.
     `initials-xs` (8px, a 16px face) stays in `scale-debt.json`: 10px overflows it.
   - A Markdown heading of level 3 and below is `text-body` in semibold, so that it still differs from level 2 now that
     `heading` and `title` are one size.
3. **Alignment.**
   - The view tabs' first icon starts where the page title starts (368 at a desk; it was 380): the first tab has no left padding.
   - The Projects menu's rows start where the workspace name and the chat rows do (icon at 88; it was 92).
   - A List's sub-items start where their heading does (the panel's rows lose 4px of padding).
   - Settings' content starts at the same 32px inset as Projects (it was 40).
   - **Chat pages keep their 24px inset** (their bar and list column, 360 where Projects and Settings are 368): the 56px bar's
     inset is 24 in polish round 2 §4, and moving every chat column is a change of its own. The first view tab drops its left padding, so its icon and its line start at the
     title's edge.
   - The Overview's stat figures stay 28 (`text-4xl`, the dashboard's KPI) and so outrank the 24px page title; the figures are
     data, the title a label.
   - A hairline is drawn inside its box: the tabs' nav is 36 (was 37), the summary strip 48 (was 50), the settings card's header
     80, and the List's stage heading is 68 and 72 (was 69 and 73), so each top is on the 4px grid.
4. **Deviations the gate forced, taken back** (polish round 2 §9).
   - The Timeline's assumed-start hatch is on the diagonal again, `angle-hatch` (135deg), where it was upright "because the scale
     holds no angle". **`angle` is a new family** (`angle-hatch`, `angle-quarter-back`, `angle-eighth`, `angle-turn`); the
     dashboard's chart start and hatch and the spinner's turn read it, and the `angles` exception keeps only pdf.js's `--rotate: 0deg`.
   - The No dates tray's row has its own `size-timeline-tray-row` (40px) and no longer borrows the item picker's.
   - **Not done here.** The Board's folded column (`w-11`, 44 where the design drew 48) and the Timeline's open end share their
     lines with the Board column change in flight; the folded column is left to follow it. The open end draws no right border through a class and a
     utility, which the gate does not refuse; the done tick's 1.6 stroke is still not located.

**Measured** (Playwright on a scratch instance of the preview seed, 1440 and 390, light and dark; the table is in the pull
request, the shots are not committed). Distinct font sizes per screen fell by one to three at a desk (the chat screen 9 to 6, the
Overview 11 to 9, the List 9 to 7), distinct radii per screen from 6 to 12 to 3 to 6 (the List 11 to 5, the Timeline 10 to 5,
the Overview 10 to 5), and `design:report`'s findings from 704 to 502 (off-scale 269 to 109, proportion 4 to 1). Every screen
shows the ladder's five radii at most, but the Overview's and the List's primary button, which is the button change's.

**Rejected.** *A 12px overlay* — the dialog's padding is 24 and its controls 8, so 16 nests, and a 12 would sit flush against the
sheet's drop shadow. *Radius 12 for a menu's row* — a menu's row would be as round as its menu. *Keeping `radius-bar` as an alias
of the pill* — `tokens.json` refuses a second token that is a pill. *A 28 or 24 Overview title with a smaller one elsewhere* —
the owner asked for one. *A 24px title and its lede on two lines in a 56px bar* — it fills the bar to its edge and sits against
the sidebar's band; the lede goes on the title's baseline instead.

**Cost of reversing.** Values in `tokens.json` and the roles the components read: a popover's 12 or an overlay's 16 is one value
each. The screenshot baselines moved with them (every Linux baseline).
