# D-387. One proportional scale for every size, its primitives and roles, and a list of what is off it that only shrinks — amends D-97

*Amended by D-401: only a value with no token behind it, a local raw property, a calc() factor and a place the scanner cannot read fail, unless a named exception covers them; the counted allow-list is gone, and the other findings are a measured report. A debt may move toward the scale. *Amended by D-404: the radius ladder with its popover role, one page title, the sizes folded onto the type scale, the angle family and the tray row's own size.*

**Decided (the owner, 2026-12-09).** The owner's rule is that no size, spacing, alignment or type value is hard-coded.
Each one comes from a token system built on a proportional scale with a stated ratio.

A measurement of every class and stylesheet declaration found that D-97's gates hold raw literals at about zero, but
the problem has moved into the tokens:

- 37 spacing steps, 13 radii, 38 type styles on 20 sizes, 112 sizes and 47 durations were each given a name, whether
  or not the value was on a scale;
- 60 lengths sat in a stylesheet's own custom properties (`--dash-fs-why: 13.5px`), which no gate judged.

The same measurement found seven ways past the gates:

- a local custom property;
- `scale-110`;
- `-z-10`;
- a unitless `stroke-width`;
- a `calc()` that scales a token;
- a px number kept in a TypeScript constant;
- a token used outside its own family.

The model also licensed off-grid spacing below 24px (`FINE_BELOW`). The migration has ten steps (#1694).
This record covers its steps 0 to 3, which change no pixel, the durations and tracking of step 4 (§8), the
widths, heights and opacity of step 5 (§9), the 6 and 10px half steps of step 6 (§10), and the line heights of
step 7 (§11).

**What changed.**

1. **The scale is part of `tokens.json`.** A `scale` block holds:
   - type: base 14px and ratio 1.125. A step is the base times a whole power of the ratio, rounded. The `second` strand
     (half powers) gives `text-ui` (13px) and `text-3xl` (24px). Each step has one or two line heights on the 4px grid
     and one tracking.
   - spacing: base 4px, with the ladder 0·2·4·8·12·16·20·24·32·40·48·64·80·96. 2px is the one micro step;
     `space-hair` is for border compensation.
   - radius 4·8·12·16 and the pill;
   - sizes: a multiple of 4px;
   - strokes 1/2px, and 1.5/2px for an icon;
   - durations 100·150·200·250ms, plus stagger 25/50ms. Celebration, loop and reveal keep their own caps.

   The file's `version` goes from 4 to 5, since a reader of the old shape cannot read the new one.
   `model.ts` checks that each ladder keeps its rule. The ladders name primitive tokens rather than repeating their values.
2. **Primitives and roles, nothing renumbered.**
   - The new primitives are the type steps `text-2xs` to `text-4xl` (family `fontSize`), the line heights `leading-3`
     to `leading-9` (family `leading`), the trackings `tracking-none` to `tracking-tightest` (family `tracking`),
     `radius-1` to `radius-4`, and the control ladder `size-control-s/m/l/touch`.
   - A plain token may now be an alias of a literal in its own family, one hop: `{radius-2}`. A text style's size may
     alias a type step.
   - The old names whose value is on the scale became aliases: `radius-sm/md/xl/3xl`, `size-small/control/input/touch`,
     and every text style whose size is a step. The generated CSS keeps the link (`--radius-md: var(--radius-2)`), so
     every computed value is the same.
   - The roles `radius-control`, `radius-row`, `radius-card` and `radius-overlay` are added. A row and an overlay alias
     today's 10px and 14px until their value step.
   - No token was removed or renamed.
3. **What is off the scale is listed, and the list only shrinks.**
   - `packages/tokens/scale-debt.json` names every off-scale token at its value (`scale.ts`). `tokens:check` refuses a
     new off-scale token, an entry whose token has gone or moved onto the scale, and an entry whose value changed.
   - `apps/web/scale-allowlist.json` counts, per file, every *use* the audit finds off the scale (`scale-audit.ts`). The
     audit follows each built class and each declaration in `index.css` and `dashboard.css` through its `var()` chain,
     and finds:
     - an off-scale value;
     - a token of another family (`--space-4-5` as a line height);
     - a negative spacing;
     - a 1–3px margin, inset or translate;
     - a stylesheet's raw custom property;
     - a `calc()` factor other than −1 or ½.

     This closes six of the seven ways past the gates. `scale.test.ts` requires the counts to be exact: one more is
     refused with its lines, and one fewer must be lowered in the same change.
   - CI's static job runs `bun run scale:ratchet` (`packages/tokens/src/ratchet-cli.ts`) on a pull request. It refuses either list growing against the base
     branch, so a list can only get shorter. When a list is empty, its gate is hard.
4. **A number kept in a constant.** `purlay/no-raw-visual-value` refuses two things, which closes the seventh way:
   - a constant whose name says it is a length (`*_PX`, `*GAP*`, `*HEIGHT*`) holding a bare number;
   - a `const` number read by a `style`.

   The constants that are thresholds or SVG units (scroll distances, a drag's start, an arc's gap in its viewBox) are
   named one by one in the allow-list's `constants`, which also only shrinks.
5. **Stylesheet lengths are tokens.**
   - `dashboard.css`'s and `index.css`'s raw local lengths moved into `tokens.json` at today's values: `size-dash-*`,
     `text-dash-*`, `leading-dash-*`, `tracking-dash-*`, or a primitive when the value is one.
   - Each local keeps its name and now reads the token, so the nested scopes that re-point a local still work.
   - The off-scale ones joined the debt list. Colours, opacities, angles and `64ch` stay local and are counted by the
     ratchet.
6. **Code reads lengths from the tokens.**
   - `@purlay/tokens` exports `lengthPx`, generated: each spacing and size token in px.
   - The six places that kept a pixel in a constant (a menu's edge, a view's travel, the drill sheet's row, a chart's
     label gap, two tips' gaps) read it from there.
   - The proposal named `tokenPixels`, which reads the computed style at runtime. It falls back to 32 when nothing is
     loaded, and it would read the DOM during render. A length is the same in every theme, so the number is generated
     beside the names instead.
7. **The token page.** `tokens:generate` writes `docs/design/tokens.md` from the model: the scales, the aliases, the
   text styles and the debt. `tokens:check` fails when the page drifts.
8. **Step 4: durations and tracking are on their ladders (2026-12-09).** Each token keeps its name; only its value
   moves, so every class and `var()` follows without an edit.
   - Durations go to the nearest step, as the proposal set them:
     - 90 and 120ms go to 100ms. These are hover, collapse, calm, the chart cross and the swap, view and morph
       outs. Hover is used in every area and is 20ms quicker.
     - 180ms goes to 200ms (the dashboard swap's and the action button's in).
     - 220, 240, 260 and 280ms go to 250ms. These are panel, module, layout, view-line, drawer, dash-sheet, draw and
       dash-morph.
   - The delays had no default, so each went to the stagger's 50ms, the nearest value:
     - page-delay 70ms;
     - view-delay 60ms;
     - morph-delay 40ms.

     Each out still ends after its in begins, so the overlaps stay short: 50ms where 40 to 60 were.
   - `duration-calm` is 100ms. It is still the one length that reduced motion keeps, and every other length there is
     0ms. Reveals, loops and the celebration keep their own caps.
   - The export dialog's print waited a fixed 240ms, which its comment called the panel length and a frame. The dialog
     leaves by its scrim's fade-out over `--duration-exit`, so the wait now reads that token and adds a frame. No number
     can drift from the motion again.
   - UX §9's bands now read 100ms for feedback and 250ms for a panel and for a layout move.
   - Tracking:
     - `text-page-title` goes from −0.017 to −0.02em, its 24px step's value.
     - `text-page-title-narrow` (−0.017em) and `text-panel-title` (−0.012em) go to −0.015em, the 20px step's.
     - The dashboard's `tracking-dash` sits on 20px figures and aliases `{tracking-tighter}`.
     - `tracking-dash-title` sits on the 15px workspace size, which has no step. It aliases `{tracking-tight}`, the 16px
       step's −0.011em and the nearest value to −0.006em, because the proposal folds 15px to 16.
   - What stays listed, since the ratchet refuses a debt whose value moves while it is still off the scale:
     - `text-display`, `text-dialog-title` and `text-summary-figure`, whose line heights are also off (31.2, 26 and
       22px). They fold with step 7.
     - The 15px styles, which fold with step 10.
     - The arrival's glow, `calc(var(--duration-arrive) * 4)` (800ms), in six files. It is the fill that fades in four
       times the rise (UX §9), and no step holds it.
   - Twenty-five tokens left the debt list: 20 durations, 2 trackings and 3 text styles. The allow-list fell from
     1,320 uses to 1,081.

9. **Step 5: widths and heights are on the 4px grid (2026-12-10).**
   - A size token off the grid takes the nearest step and keeps its name. A tie goes to the step that keeps what the
     box holds whole: the larger one, unless a sum around it would leave the grid.

     | Token | Before | After | Where it shows |
     |---|---|---|---|
     | `size-badge` | 18 | 20 | chat's unread count, the settings and invitation pills, the List's pill. D-97 named 18 a prototype measure; this supersedes it |
     | `size-icon-compact` | 14 | 16 | the workspace chevron, Projects' small glyphs and status marks (the glyph's viewBox follows) |
     | `size-glyph` | 10 | 12 | the health mark (its viewBox follows), My work's spacer |
     | `size-row-compact` | 34 | 32 | every compact List row, read by the List's window |
     | `size-sub-row` | 30 | 32 | Follow, and the add fields under a List, a Board and a project |
     | `size-row-overview-compact` | 46 | 48 | the Overview's compact rows |
     | `size-face-sm` | 22 | 20 | the small face; 20 keeps a step between 16 and 24 |
     | `size-composer-field` | 46 | 48 | the empty comment field |
     | `size-dash-cell` | 46 | 48 | the dashboard's heat cell |
     | `size-dash-leg-row-phone` | 26 | 24 | the phone legend's row; its reach to 40 becomes 8 each way, on the scale (28 would leave 6) |
     | `size-dash-sp-name-phone` | 30 | 32 | the phone stage name's row |
     | `size-card-row`, `-compact` | 182, 166 | 180, 164 | a windowed Board card's row: the card is 2px shorter now that its face is 20, so the row follows it and the gap under it stays 12 or 8 |
     | `size-switcher-option`, `size-bullet`, `size-composer` | 34, 6, 42 | 32, 8, 44 | nothing draws them |

     `size-stage-head-first` (55px) was read by nothing and is removed.
   - A half step used as a width or a height takes a step at its place; the spacing token waits for step 6:
     - bars 6 → 8 (a project's progress, the group bar, the dashboard's bars);
     - swatches, marks and skeleton bars 10 and 11 → 12, the current stage segment 14 → 16;
     - the rail's unread badge 14 → 16 (its 14px line fits), the Board's and a pill's stripe 3 → 4;
     - the menus' keys 18 → `size-kbd` 20, the kbd every other shortcut draws;
     - icon buttons 22 → 24 (the view tab's options, the dashboard filter chip's clear), a pill → `size-pill` 24;
     - the dashboard sentence's reserved line 18 → 20, and its attention pill 26 → 24 (it read a line height as a
       height).

     A grid column that holds one of these follows it, so nothing spills into its gap (the legend's swatch, the
     agenda's mark, the event box).
   - What stays listed:
     - `size-stage-head` and `-comfortable` (69, 73): a row the List's window reads, a heading plus its hairline.
       Moving one moves the space above the heading. Deriving them in code instead would change the List's tests,
       which assume 32 for every line.
     - Two dashboard skeletons (206 and 73px), as tall as the content they stand for, rules included. U1-H4 checks this.
     - The List's branch stroke and its unstaged heading's spacer (10px). Each is set on the half-step indents it joins,
       which move with step 6.
   - **Opacity is a family.** `opacity-carried` (0.35) is what stays of a carried row or card in its place. The List and
     the Board drew 0.35, My work 0.4. All three read the token, so My work's place is a little fainter.
     - A value is a share from 0 to 1 in hundredths, refused otherwise.
     - Code sets it with `cssVar()`, so no number is kept beside the stylesheet's.
     - `tokens.json` goes from version 5 to 6, since a reader of the old shape refuses the new family.
   - Seventeen tokens left the debt list: sixteen sizes on the grid, and the one removed. Two sizes stay. The allow-list
     fell from 1,078 uses (main, after later changes lowered step 4's 1,081) to 997: the widths and heights, a 7px reach that is now 8, and the 11px inset the view options' press no
     longer needs.

10. **Step 6: the 6 and 10px spacing sits on 4, 8 and 12 (2026-12-10).**
    - Each use was folded by its role, not by its value, so one token went two ways:

      | Before | Role | After |
      |---|---|---|
      | 6 | a glyph, dot or face and its own words; inside a chip, a pill, a tooltip or a kbd group | 4 |
      | 6 | a label tight on its value, a caption under its bar | 4 |
      | 6 | between items, between blocks, the padding of a container, a chip's words | 8 |
      | 10 | a glyph and its words in a row, a menu item or a banner; a 28px control's side | 8 |
      | 10 | a 32px control's, a field's, a row's or a menu's side; under a heading; between text blocks | 12 |

      The same job reads the same value: the menu item (`workMenuItemClasses`) is 8 and 12, a field's side 12, a
      button's glyph and words 4 (`WorkButton`), a pill's inside 4.
    - Where a fold would move a column, the pair was chosen to keep it:
      - the navigation row's glyph moves from 10 to 12 and its gap from 10 to 8, so the words stay at 36; the section
        headings and the rows' states sit on 12 with the glyphs;
      - a search field's glyph sits on the control's 12 and its words 4 after it (`pl-8`);
      - the dashboard's project row keeps its words where they were (an 8 track and a 12 gap for 10 and 10).
    - Some boxes change height:
      - The comment composer, the two dialogs' text areas and the panel's description are 4px taller (12 or 8 each
        side for 10 or 6).
      - The dashboard's agenda, next-week and current-stage rows are 4px taller, and the refusal banner 4px shorter.
      - The rail's door is 2px shorter; the open door's tint reads its box, so it follows.
      - A compact Board card's padding is 8, so the card is 152px and `size-card-row-compact` goes from 164 to 160.
        Its window reads the token, so the gap under a card stays 8.
    - The List's two tree lines:
      - A branch's stroke is 12px, from its parent's stroke to 2px short of where the row's content starts.
      - The heading of items in no stage keeps a 12px spacer. With the 12 gap after it, its pill starts at 24, where a
        stage's pill starts after its 16px chevron and 8 gap. The 10px spacer had been 2px short since step 5 made
        the chevron 16.
    - **A negative cannot move to another negative.** The ratchet counts each value as its own entry, so −6 → −8 is a
      new one and refused. Each negative was laid out again instead, or it stays:
      - Touch areas drawn past a control are now a box centred on it, at a control height: 44 on a phone where they
        reached 40 to 44 (a stage's and a project's pill, a status pill), the property's 40 (`size-input`), and 32
        for the toast's action and the Overview's notice links. View options' 44 already did this (step 5).
      - A navigation section that folds takes its heading's inset on its button, so the button no longer undoes it.
      - The workspace's band has 8 and its button 8, so the name stays at 16 and its fill starts where the rows' do.
      - The drop line's end dot sits before the line (`right-full`), 2px further left.
      - The dashboard's person row had two touch reaches, and the later one won; only the 4px one is left.
    - What stays listed (24 uses in six files). Each is a fill drawn past a column, which a positive value cannot
      draw, so the negative and its matching padding stay one pair at 6 or 10:
      - the panel's title and description (6);
      - the comments' "older" ghost button (10). Its pair is `WorkButton`'s small padding, 10, which is shared, so
        every small button keeps 10 until the pair moves. (The pair moved on 2026-12-15, #1711, as the builder's
        default: a small button's side is the role table's 8 for a 28px control, and the older button's bleed 8 with it.
        The rule that refused −10 → −8 was the old allow-list's; since D-401 a negative is a report finding, not a gate,
        and the debt list keeps `space-2-5` for its other uses, so the ratchet holds.)
      - the phone crumb drawn up into the page's top padding (10);
      - the view options' button drawn into its tab's end, and its ruler (6);
      - the dashboard's timeline event and its flipped twin, the phone stage track, and the later link (6). The other
        dashboard links take 8.
    - `space-1-5` and `space-2-5` therefore stay as tokens and on the debt list. Six dashboard radii also read them
      (step 8), as does the legend skeleton's sum.
    - Moving those needs one of two changes:
      - a gate change that lets a negative move onto the scale;
      - or a design change that drops the bleeds, which the owner signs off.
    - The allow-list fell from 997 uses to 690 (307 uses). Every use is under **Step 6, use by use** below.

11. **Step 7: the text styles' line heights are on the 4px grid (2026-12-10).**
    - A text style whose size is a step takes the nearest of its step's lines; each keeps its name and its ratio, which
      is written to four places so it lands on the line. Three titles also take their step's tracking, which step 4
      left waiting for this one (§8).

      | Style | Size | Line before | Line after | Tracking | Where it shows |
      |---|---|---|---|---|---|
      | `text-body` | 14 | 22.4 | 24 | 0 | chat's messages and most body copy, in 128 files |
      | `text-prose` | 14 | 22 | 24 | 0 | a project's and an item's description |
      | `text-comment` | 14 | 21 | 20 | 0 | an item's comments, now 4px a line tighter than the description's 24 |
      | `text-meta` | 13 | 18 | 20 | 0 | Projects' stage line, group meta, the summary strip's words, a field's error |
      | `text-note` | 13 | 18 | 20 | 0 | the Overview's reason and cause, notices, refusals |
      | `text-card-line` | 13 | 18 | 20 | 0 | a template card's description line |
      | `text-door` | 11 | 14 | 16 | 0 | the rail's product names, a menu's and the new item dialog's key |
      | `text-display` | 24 | 31.2 | 32 | −0.01 → −0.02em | the headings of sign-in, setup, settings, administration, home and an empty state |
      | `text-dialog-title` | 18 | 26 | 24 | −0.01 → −0.015em | a Projects dialog's title |
      | `text-summary-figure` | 16 | 22 | 24 | 0 → −0.011em | the summary strip's figures; the strip stands 50 for 48, 12 a side and a hairline each way |

    - The chat feed measures its rows, so nothing there assumed a line: the scroll anchor reads each row where it is,
      the composer reads its line from the computed style, and a grouped message's time sits in a box with the body's
      line.
    - One windowed row holds a style that moved: the List's refusal under a stage, in `text-note`. On a phone its
      height adds the lines its words wrap to, which were counted as the spacing token's 18px. They are now the
      note's own line (`textLinePixels('note')`, 20px), so a phone's blocked finish has 184px where it needs 180 and
      no longer spills 2px into the row under it. The Board's and My work's rows hold no style that moved.
    - The model kept a text style's ratio from 1.2 to 1.7; 14px on 24px is 1.7143. A style on one of its step's lines
      is now judged by the step, and every other style keeps the band.
    - UX §9 states the body and code lines in px, 24 and 20, and `ux-binding.test.ts` binds them.
    - What stays listed, since the ratchet refuses a debt whose value moves while it is still off the scale:
      - the styles whose size has no step: the 15px `heading`, `workspace` and `empty-title`, `nav-count` (12.5px),
        `badge-count` and `initials-sm` (9.5px), `initials-xs` (8px) and `initials-lg` (13.5px). Their lines move with
        their sizes, at step 10;
      - `group-pill`, 13px on 16px: its line is on the grid but under the 13px step's 20, and its pill is drawn to it.
    - The dashboard's own line heights are not text styles and stay as they are: the four `leading-dash-*` tokens (19,
      26, 30 and 34px) and the 79 uses of a spacing token as a line height. The proposal leaves 26 and 30 as ties and
      18 as 16 or 20, and the layout tests bind the no-match card's 22 and 18.
    - Ten text styles left the debt list, which holds 53 tokens. The allow-list stays at 690 uses: a text style is judged
      on the debt list, not use by use.

**Rejected.**

- **Hard gates now.** 1,320 uses and 105 tokens were off the scale (1,081 and 80 after step 4, 997 and 63 after step 5, 690 and 63 after step 6, 690 and 53 after step 7). Folding them moves
  pixels on every screen, and the owner is still deciding the folds (13 and 15px type, radius 10 and 14, the control ladder). A ratchet keeps new ones out until then.
- **Renumbering, or dropping the half-step names.** Every class would move at once with its value. Instead the
  pixels stay first, and each value moves later as its own change with screenshots.
- **A single type strand.** No single ratio of 1.125 or more holds more than two of 12, 13 and 14px. Those three sizes
  carry 1,352 of 1,542 uses. A minor second holds them all, but it has so many steps that it no longer restricts
  anything.
- **Hoisting the dashboard's locals to root tokens.** Two nested scopes re-point `--dash-tl-label` and `--dash-tl-od`,
  and the cascade depends on the local names.
- **Lint for `scale-*`, `rotate-*` and `-z-*` classes as well.** The audit already finds them with file and line, in
  one ratchet. A second gate would need a disable comment in each existing file.

**Follow-ups.** My work (D-386) landed while this was open. Its uses that are off the scale are counted on the
allow-list: no on-scale value draws them identically. It also asked for four tokens, which step 5 settled:

- the due column's width, 152px: `size-col-due-badge`. It replaces the List's 148px column the build drew;
- the Move to menu's width, 248px: `size-menu-move`. It replaces the menus' 200px;
- the carried row's dim: `opacity-carried`, at the List's and the Board's 0.35, folded from 0.4;
- the dragged copy's width stays measured. It is 72% of the row's width (`my-work-drag.ts`), a share, not a length.

**Cost of reversing.**

- Delete the `scale` block, the three type families, the primitives and the aliases, and restore the literals. The
  generated CSS computes the same values either way.
- Drop `scale-debt.json`, `scale-allowlist.json`, the two tests, the CI step and the lint branch.
- Step 5: put each folded size back at its value with its debt entry and allow-list counts. Drop the `opacity` family
  (schema, model, emit, version 6 → 5) and restore the three numbers.
- Step 6: put each class back at its half step (the pull request lists every use) with its allow-list count, and
  `size-card-row-compact` back to 164.
- Step 7: put each of the ten styles back at its ratio and tracking (§11) with its debt entry, the 1.2 to 1.7 band
  for every style, and UX §9's 1.6 and 1.54.
- The design-system artifact that once read this file unchanged (D-97 §1) needs the new keys or the resolved values.
  A re-sync has to teach it the `scale` block and the alias form.

**Step 6, use by use.** Each changed line under `apps/web/src` that held a half step, as the line reads after the change:

| File:line | Before | After |
|---|---|---|
| `features/chat/sidebar/workspace-menu.tsx:126` | `-ml-1-5 gap-1-5 px-1-5` | `gap-1 px-2` |
| `features/projects/dashboard/blocked-widget.tsx:86` | `gap-2-5 px-1-5` | `gap-2 px-2` |
| `features/projects/dashboard/blocked-widget.tsx:215` | `gap-2-5 px-1-5` | `gap-2 px-2` |
| `features/projects/dashboard/blocked-widget.tsx:261` | `px-1-5 py-1-5` | `p-2` |
| `features/projects/dashboard/blocked-widget.tsx:265` | `px-1-5` | `px-2` |
| `features/projects/dashboard/chart-tips.tsx:14` | `space-1-5` | `space-1` |
| `features/projects/dashboard/chart-tips.tsx:118` | `py-1-5` | `py-1` |
| `features/projects/dashboard/dashboard.css:95` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:97` | `padding: 0 var(--space-1) 0 var(--space-2-5);` | `padding: 0 var(--space-1) 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:310` | `padding: var(--space-1) var(--space-1-5);` | `padding: var(--space-1) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:427` | `gap: var(--space-1-5); / margin-top: var(--space-1-5);` | `gap: var(--space-1); / margin-top: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:505` | `gap: var(--space-2-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:627` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:710` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:730` | `gap: var(--space-1) var(--space-2-5);` | `gap: var(--space-1) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:734` | `padding: var(--space-1-5) 0;` | `padding: var(--space-2) 0;` |
| `features/projects/dashboard/dashboard.css:845` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:861` | `gap: var(--space-2-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:863` | `padding: var(--space-2-5) 0;` | `padding: var(--space-3) 0;` |
| `features/projects/dashboard/dashboard.css:941` | `padding: var(--space-2) var(--space-2-5);` | `padding: var(--space-2) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:973` | `padding: 0 var(--space-2-5) 0 var(--space-2);` | `padding: 0 var(--space-3) 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:998` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:1195` | `padding-top: var(--space-1-5);` | `padding-top: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:1200` | `margin: var(--space-1-5) 0 0;` | `margin: var(--space-1) 0 0;` |
| `features/projects/dashboard/dashboard.css:1271` | `padding: 0 var(--space-1-5) 0 var(--space-2);` | `padding: 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:1301` | `margin-bottom: var(--space-2-5);` | `margin-bottom: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1360` | `gap: var(--space-0-5) var(--space-2-5);` | `gap: var(--space-0-5) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1362` | `padding: var(--space-1-5) var(--space-2);` | `padding: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:1401` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:1585` | `padding: var(--space-2) var(--space-2-5);` | `padding: var(--space-2) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1619` | `gap: var(--space-1-5) var(--space-4);` | `gap: var(--space-2) var(--space-4);` |
| `features/projects/dashboard/dashboard.css:1628` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:1654` | `margin-top: var(--space-2-5);` | `margin-top: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1758` | `margin-top: var(--space-2-5); / padding-top: var(--space-2-5);` | `margin-top: var(--space-3); / padding-top: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1780` | `gap: var(--space-0-5) var(--space-2-5);` | `gap: var(--space-0-5) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:1816` | `margin-top: var(--space-2-5); / padding-top: var(--space-2-5);` | `margin-top: var(--space-3); / padding-top: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1823` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:1860` | `padding: var(--space-1) var(--space-1-5);` | `padding: var(--space-1) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:1941` | `padding: var(--space-2-5) var(--space-3);` | `padding: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:1959` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:2067` | `gap: var(--space-1-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2069` | `padding: var(--space-2-5) var(--space-5);` | `padding: var(--space-3) var(--space-5);` |
| `features/projects/dashboard/dashboard.css:2074` | `padding: 0 var(--space-2-5);` | `padding: 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2082` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:2130` | `gap: var(--space-0-5) var(--space-2-5);` | `gap: var(--space-0-5) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2167` | `gap: var(--space-1-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2229` | `grid-template-columns: var(--space-2-5) minmax(0, 1fr) auto; / gap: var(--space-0-5) var(--space-2-5);` | `grid-template-columns: var(--space-2) minmax(0, 1fr) auto; / gap: var(--space-0-5) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:2378` | `padding: var(--space-2) var(--space-2-5);` | `padding: var(--space-2) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:2407` | `padding: var(--space-2) var(--space-2-5);` | `padding: var(--space-2) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:2489` | `padding: var(--space-1) var(--space-1-5);` | `padding: var(--space-1) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2560` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:2584` | `padding: var(--space-2-5) var(--space-3);` | `padding: var(--space-2) var(--space-3);` |
| `features/projects/dashboard/dashboard.css:2601` | `margin-top: var(--space-1-5);` | `margin-top: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:2855` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:2900` | `var(--space-3) var(--space-2-5) minmax(0, 1fr) var(--dash-leg-count)` | `var(--space-3) var(--space-2) minmax(0, 1fr) var(--dash-leg-count)` |
| `features/projects/dashboard/dashboard.css:3022` | `top: var(--space-1-5);` | `top: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3129` | `margin: 0 0 var(--space-1-5);` | `margin: 0 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3155` | `grid-template-columns: var(--space-2-5) minmax(0, 1fr) auto;` | `grid-template-columns: var(--space-2) minmax(0, 1fr) auto;` |
| `features/projects/dashboard/dashboard.css:3157` | `gap: var(--space-0-5) var(--space-2-5);` | `gap: var(--space-0-5) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3196` | `margin: 0 0 var(--space-2-5);` | `margin: 0 0 var(--space-3);` |
| `features/projects/dashboard/dashboard.css:3263` | `gap: var(--space-1-5); / margin: var(--space-1) 0 var(--space-1-5);` | `gap: var(--space-1); / margin: var(--space-1) 0 var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3290` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:3353` | `gap: var(--space-2-5);` | `gap: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:3413` | `gap: var(--space-1-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3420` | `margin-right: var(--space-1-5);` | `margin-right: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:3469` | `padding: var(--space-1-5) 0;` | `padding: var(--space-2) 0;` |
| `features/projects/dashboard/dashboard.css:3596` | `margin: 0 0 var(--space-2-5);` | `margin: 0 0 var(--space-3);` |
| `features/projects/dashboard/dashboard.css:3611` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:3653` | `gap: var(--space-2-5);` | `gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3688` | `padding-top: var(--space-1-5);` | `padding-top: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3782` | `gap: var(--space-2-5) var(--space-4);` | `gap: var(--space-3) var(--space-4);` |
| `features/projects/dashboard/dashboard.css:3806` | `grid-template-columns: var(--space-2-5) minmax(0, 1fr) var(--space-7); / gap: var(--space-1-5);` | `grid-template-columns: var(--space-2) minmax(0, 1fr) var(--space-7); / gap: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:3835` | `inset: calc(var(--space-1-5) * -1) 0;` | `inset: calc(var(--space-1) * -1) 0;` |
| `features/projects/dashboard/dashboard.css:3899` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:3911` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `features/projects/dashboard/dashboard.css:3965` | `padding-top: var(--space-2-5);` | `padding-top: var(--space-3);` |
| `features/projects/dashboard/dashboard.css:3979` | `padding: var(--space-1-5) 0 var(--space-2-5);` | `padding: var(--space-1) 0 var(--space-3);` |
| `features/projects/dashboard/dashboard.css:4008` | `padding-block: var(--space-1-5);` | `padding-block: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:4016` | `margin-top: var(--space-2-5); / padding: var(--space-2-5) 0 0;` | `margin-top: var(--space-3); / padding: var(--space-3) 0 0;` |
| `features/projects/dashboard/dashboard.css:4136` | `gap: var(--space-1-5) var(--space-2);` | `gap: var(--space-1) var(--space-2);` |
| `features/projects/dashboard/dashboard.css:4186` | `left: var(--space-2-5);` | `left: var(--space-2);` |
| `features/projects/dashboard/dashboard.css:4189` | `right: var(--space-2-5);` | `right: var(--space-2);` |
| `features/projects/description-editor.tsx:323` | `py-1-5` | `py-2` |
| `features/projects/description-editor.tsx:389` | `py-1-5` | `py-2` |
| `features/projects/description-editor.tsx:429` | `mb-1-5 mb-2-5` | `mb-2 mb-3` |
| `features/projects/description-editor.tsx:448` | `px-2-5 py-1-5` | `px-3 py-1` |
| `features/projects/edit-project-dialog.tsx:167` | `gap-1-5` | `gap-2` |
| `features/projects/edit-project-dialog.tsx:397` | `py-2-5` | `py-3` |
| `features/projects/finish-anyway-dialog.tsx:26` | `py-2-5` | `py-3` |
| `features/projects/finish-anyway-dialog.tsx:109` | `gap-1-5` | `gap-2` |
| `features/projects/finish-anyway-dialog.tsx:146` | `mt-1-5` | `mt-2` |
| `features/projects/item-comments.tsx:248` | `py-2-5` | `py-3` |
| `features/projects/item-comments.tsx:352` | `gap-2-5 px-2-5` | `gap-2 px-3` |
| `features/projects/item-comments.tsx:383` | `gap-1-5` | `gap-2` |
| `features/projects/item-comments.tsx:399` | `gap-1-5` | `gap-1` |
| `features/projects/item-comments.tsx:458` | `gap-2-5` | `gap-3` |
| `features/projects/item-comments.tsx:579` | `gap-2-5` | `gap-3` |
| `features/projects/item-description.tsx:235` | `mb-2-5` | `mb-3` |
| `features/projects/item-description.tsx:272` | `mt-1-5` | `mt-2` |
| `features/projects/item-fields.tsx:42` | `max-phone:after:-inset-1-5` | `max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-input max-phone:after:-translate-y-1/2` |
| `features/projects/item-fields.tsx:54` | `gap-1-5` | `gap-1` |
| `features/projects/item-links.tsx:225` | `mb-2-5` | `mb-3` |
| `features/projects/item-links.tsx:271` | `gap-1-5` | `gap-1` |
| `features/projects/item-links.tsx:757` | `px-2-5` | `px-3` |
| `features/projects/item-links.tsx:762` | `py-2-5` | `py-2` |
| `features/projects/item-links.tsx:772` | `mt-1-5` | `mt-2` |
| `features/projects/item-links.tsx:788` | `mt-1-5` | `mt-2` |
| `features/projects/item-links.tsx:802` | `px-2-5` | `px-3` |
| `features/projects/item-links.tsx:809` | `px-2-5` | `px-3` |
| `features/projects/item-links.tsx:828` | `px-2-5` | `px-3` |
| `features/projects/item-links.tsx:857` | `px-2-5` | `px-3` |
| `features/projects/item-links.tsx:871` | `px-2-5 py-1-5` | `px-3 py-2` |
| `features/projects/item-panel.tsx:123` | `gap-2-5 px-2-5` | `gap-2 px-3` |
| `features/projects/item-panel.tsx:531` | `gap-2-5 py-2-5` | `gap-2 py-2` |
| `features/projects/item-panel.tsx:566` | `max-phone:after:-inset-y-2-5` | `max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2` |
| `features/projects/item-panel.tsx:813` | `mb-2-5` | `mb-3` |
| `features/projects/item-panel.tsx:963` | `gap-1-5` | `gap-1` |
| `features/projects/item-sub-items.tsx:87` | `mb-2-5` | `mb-3` |
| `features/projects/item-sub-items.tsx:133` | `gap-2-5` | `gap-2` |
| `features/projects/my-work/move-menu.tsx:140` | `px-2-5 pb-1-5` | `px-3 pb-2` |
| `features/projects/my-work/my-work-row.tsx:145` | `max-phone:py-2-5` | `max-phone:py-2` |
| `features/projects/my-work/my-work-row.tsx:198` | `gap-2-5` | `gap-2` |
| `features/projects/my-work/my-work-screen.tsx:135` | `gap-1-5` | `gap-1` |
| `features/projects/my-work/my-work-screen.tsx:151` | `gap-1-5 px-2-5` | `gap-1 px-3` |
| `features/projects/my-work/my-work-screen.tsx:612` | `left-2-5` | `left-3` |
| `features/projects/my-work/my-work-screen.tsx:622` | `pr-2-5` | `pr-3` |
| `features/projects/my-work/my-work-screen.tsx:629` | `gap-1-5` | `gap-1` |
| `features/projects/my-work/my-work-screen.tsx:633` | `gap-1-5` | `gap-1` |
| `features/projects/my-work/my-work-screen.tsx:771` | `pb-2-5` | `pb-2` |
| `features/projects/my-work/my-work-screen.tsx:817` | `mb-1-5` | `mb-1` |
| `features/projects/my-work/my-work-screen.tsx:1111` | `before:-left-1-5` | `before:right-full` |
| `features/projects/my-work/my-work-screen.tsx:1211` | `pl-2-5` | `pl-2` |
| `features/projects/my-work/my-work-screen.tsx:1223` | `right-2-5` | `right-2` |
| `features/projects/new-item-dialog.tsx:153` | `gap-1-5` | `gap-2` |
| `features/projects/new-item-dialog.tsx:444` | `gap-1-5` | `gap-2` |
| `features/projects/new-project-dialog.tsx:52` | `h-2-5` | `h-2` |
| `features/projects/new-project-dialog.tsx:64` | `h-2-5` | `h-2` |
| `features/projects/new-project-dialog.tsx:168` | `top-2-5 right-2-5` | `top-3 right-3` |
| `features/projects/new-project-dialog.tsx:413` | `gap-2-5` | `gap-3` |
| `features/projects/new-project-dialog.tsx:426` | `gap-1-5` | `gap-2` |
| `features/projects/new-project-dialog.tsx:435` | `pl-1-5` | `pl-2` |
| `features/projects/no-project-head.tsx:26` | `mb-1-5 gap-1-5` | `mb-2 gap-1` |
| `features/projects/overview-screen.tsx:136` | `max-phone:after:-inset-y-1-5` | `max-phone:after:top-1/2 max-phone:after:bottom-auto max-phone:after:h-control max-phone:after:-translate-y-1/2` |
| `features/projects/overview-screen.tsx:459` | `max-phone:after:-inset-y-1-5` | `max-phone:after:top-1/2 max-phone:after:bottom-auto max-phone:after:h-control max-phone:after:-translate-y-1/2` |
| `features/projects/overview-table.tsx:163` | `py-1-5` | `py-2` |
| `features/projects/overview-table.tsx:180` | `mt-1-5` | `mt-1` |
| `features/projects/overview-table.tsx:205` | `gap-1-5` | `gap-1` |
| `features/projects/overview-table.tsx:369` | `mt-2-5` | `mt-3` |
| `features/projects/overview-table.tsx:596` | `my-2-5` | `my-3` |
| `features/projects/overview-table.tsx:661` | `max-phone:after:-inset-y-1-5` | `max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2` |
| `features/projects/overview-table.tsx:714` | `max-phone:mt-1-5 max-phone:gap-y-1-5` | `max-phone:mt-2 max-phone:gap-y-2` |
| `features/projects/overview-table.tsx:717` | `gap-2-5` | `gap-2` |
| `features/projects/parts/blocked-chip.tsx:16` | `pl-1-5` | `pl-2` |
| `features/projects/parts/blocked-chip.tsx:135` | `px-2-5` | `px-3` |
| `features/projects/parts/blocked-chip.tsx:152` | `space-1-5` | `space-1` |
| `features/projects/parts/board-card.tsx:115` | `p-2-5` | `p-2` |
| `features/projects/parts/board-card.tsx:134` | `10 inset-y-2-5` | `8 inset-y-2` |
| `features/projects/parts/board-card.tsx:140` | `gap-1-5` | `gap-1` |
| `features/projects/parts/board-card.tsx:148` | `mt-1-5` | `mt-1` |
| `features/projects/parts/board-card.tsx:170` | `mt-2-5 gap-1-5` | `mt-3 gap-2` |
| `features/projects/parts/board-card.tsx:189` | `gap-y-1-5` | `gap-y-2` |
| `features/projects/parts/board-card.tsx:244` | `gap-1-5 px-2-5` | `gap-2 px-3` |
| `features/projects/parts/day-picker.tsx:52` | `gap-2-5` | `gap-2` |
| `features/projects/parts/day-picker.tsx:237` | `pb-1-5` | `pb-2` |
| `features/projects/parts/density-switch.tsx:20` | `gap-1-5 px-2-5` | `gap-1 px-2` |
| `features/projects/parts/person-picker.tsx:165` | `px-2-5` | `px-3` |
| `features/projects/parts/person-picker.tsx:167` | `mx-1-5` | `mx-2` |
| `features/projects/parts/person-picker.tsx:232` | `px-2-5 py-1-5` | `px-3 py-2` |
| `features/projects/parts/pill.tsx:37` | `gap-1-5 pl-1-5 gap-1-5 pl-2-5` | `` |
| `features/projects/parts/pill.tsx:41` | `gap-1-5` | `gap-1` |
| `features/projects/parts/pill.tsx:315` | `gap-1-5` | `gap-1` |
| `features/projects/parts/place-picker.tsx:155` | `px-2-5` | `px-3` |
| `features/projects/parts/place-picker.tsx:157` | `mx-1-5` | `mx-2` |
| `features/projects/parts/place-picker.tsx:200` | `px-2-5 py-1-5` | `px-3 py-2` |
| `features/projects/parts/summary-strip.tsx:66` | `gap-1-5` | `gap-1` |
| `features/projects/parts/summary-strip.tsx:102` | `gap-1-5` | `gap-1` |
| `features/projects/parts/work-button.tsx:25` | `gap-1-5` | `gap-1` |
| `features/projects/parts/work-field.tsx:19` | `px-2-5` | `px-3` |
| `features/projects/parts/work-field.tsx:32` | `mt-1-5 gap-1-5` | `mt-2 gap-1` |
| `features/projects/parts/work-menu.tsx:20` | `gap-2-5 px-2-5` | `gap-2 px-3` |
| `features/projects/parts/work-menu.tsx:203` | `px-2-5 pt-1-5` | `px-3 pt-2` |
| `features/projects/parts/work-menu.tsx:205` | `mx-1-5` | `mx-2` |
| `features/projects/parts/work-toast.tsx:168` | `gap-2-5` | `gap-2` |
| `features/projects/parts/work-toast.tsx:288` | `after:-inset-y-1-5` | `after:top-1/2 after:h-control after:-translate-y-1/2` |
| `features/projects/project-head.tsx:184` | `mb-1-5 gap-1-5` | `mb-2 gap-1` |
| `features/projects/project-head.tsx:286` | `max-phone:gap-y-2-5` | `max-phone:gap-y-3` |
| `features/projects/project-head.tsx:659` | `left-2-5` | `left-3` |
| `features/projects/project-head.tsx:669` | `pr-2-5` | `pr-3` |
| `features/projects/project-head.tsx:751` | `gap-1-5` | `gap-1` |
| `features/projects/views/board-view.tsx:281` | `gap-1-5` | `gap-1` |
| `features/projects/views/board-view.tsx:398` | `gap-2-5` | `gap-2` |
| `features/projects/views/board-view.tsx:590` | `gap-1-5` | `gap-1` |
| `features/projects/views/more-filters-panel.tsx:48` | `gap-2-5 px-2-5` | `gap-2 px-3` |
| `features/projects/views/more-filters-panel.tsx:312` | `px-2-5 pb-1-5` | `px-3 pb-2` |
| `features/projects/views/more-filters-panel.tsx:324` | `px-2-5 pb-1-5` | `px-3 pb-2` |
| `features/projects/views/more-filters-panel.tsx:357` | `pr-1-5` | `pr-2` |
| `features/projects/views/new-view.tsx:111` | `mb-1-5` | `mb-1` |
| `features/projects/views/new-view.tsx:131` | `px-2-5` | `px-3` |
| `features/projects/views/new-view.tsx:134` | `mb-1-5` | `mb-1` |
| `features/projects/views/new-view.tsx:137` | `gap-1-5` | `gap-2` |
| `features/projects/views/new-view.tsx:147` | `px-2-5` | `px-3` |
| `features/projects/views/new-view.tsx:157` | `mb-1-5` | `mb-1` |
| `features/projects/views/new-view.tsx:171` | `px-2-5` | `px-3` |
| `features/projects/views/row-parts.tsx:159` | `max-phone:after:-inset-y-2-5` | `max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2` |
| `features/projects/views/stage-cell.tsx:75` | `max-phone:gap-y-1-5` | `max-phone:gap-y-1` |
| `features/projects/views/stage-cell.tsx:86` | `max-phone:after:-inset-y-1-5` | `max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2` |
| `features/projects/views/tree-row.tsx:161` | `max-phone:py-2-5` | `max-phone:py-2` |
| `features/projects/views/tree-row.tsx:215` | `w-2-5` | `w-3` |
| `features/projects/views/tree-row.tsx:328` | `gap-2-5` | `gap-2` |
| `features/projects/views/tree-view.tsx:1128` | `w-2-5` | `w-3` |
| `features/projects/views/tree-view.tsx:1144` | `mb-1-5` | `mb-1` |
| `features/projects/views/tree-view.tsx:1182` | `gap-2-5 py-2-5` | `gap-2 py-2` |
| `features/projects/views/view-bar.tsx:420` | `px-2-5` | `px-3` |
| `features/projects/views/view-bar.tsx:530` | `mx-1-5 mb-2-5` | `mx-2 self-center` |
| `features/projects/views/view-bar.tsx:636` | `px-2-5` | `px-3` |
| `features/projects/views/view-bar.tsx:646` | `mx-1-5` | `mx-2` |
| `features/projects/views/view-bar.tsx:667` | `gap-1-5` | `gap-1` |
| `features/projects/views/view-bar.tsx:728` | `px-2-5 pb-1-5` | `px-3 pb-2` |
| `features/projects/views/view-bar.tsx:756` | `px-1-5` | `w-7 px-0` |
| `features/projects/views/view-bar.tsx:773` | `px-1-5` | `w-7 px-0` |
| `features/projects/views/view-bar.tsx:829` | `px-1-5` | `w-7 px-0` |
| `features/projects/views/view-bar.tsx:867` | `px-1-5` | `w-7 px-0` |
| `features/projects/views/view-bar.tsx:944` | `px-1-5` | `px-2` |
| `features/projects/views/view-bar.tsx:980` | `mt-2-5` | `mt-3` |
| `features/projects/views/view-bar.tsx:984` | `px-1-5` | `px-2` |
| `features/projects/views/view-motion.ts:21` | `space-1-5` | `space-1` |
| `features/shell/module-nav.tsx:65` | `gap-2-5 pl-2-5` | `gap-2 pl-3` |
| `features/shell/module-nav.tsx:73` | `pl-2-5` | `/** A section s heading its left inset the rows glyph column sits on the heading or when it folds on its button. */` |
| `features/shell/module-nav.tsx:233` | `px-2-5` | `px-3` |
| `features/shell/module-nav.tsx:256` | `px-2-5` | `px-3` |
| `features/shell/module-nav.tsx:271` | `px-2-5` | `px-3` |
| `features/shell/module-nav.tsx:293` | `px-2-5` | `px-3` |
| `features/shell/module-nav.tsx:360` | `-ml-2-5 gap-1-5 pr-1-5 pl-2-5` | `gap-1 pr-4 pl-3` |
| `features/shell/rail-item.tsx:47` | `pt-1-5` | `pt-1` |
| `features/shell/rail.tsx:311` | `my-1-5` | `my-2` |
| `index.css:324` | `gap: var(--space-1-5);` | `gap: var(--space-1);` |
| `index.css:1153` | `padding: 0 var(--space-2-5) 0 var(--space-2);` | `padding: 0 var(--space-3) 0 var(--space-2);` |
| `index.css:1283` | `row-gap: var(--space-2-5);` | `row-gap: var(--space-3);` |
| `index.css:1303` | `gap: var(--space-1-5);` | `gap: var(--space-2);` |
| `index.css:1507` | `padding: var(--space-2-5) var(--space-3);` | `padding: var(--space-3);` |
| `index.css:1532` | `column-gap: var(--space-1-5);` | `column-gap: var(--space-1);` |
| `index.css:1550` | `gap: var(--space-1-5); / margin: var(--space-1-5) 0 0;` | `gap: var(--space-1); / margin: var(--space-2) 0 0;` |
| `index.css:1593` | `padding: var(--space-1-5) var(--space-2-5);` | `padding: var(--space-2) var(--space-3);` |
| `index.css:1613` | `padding: var(--space-2-5) var(--space-3);` | `padding: var(--space-3);` |
| `ui/tooltip.tsx:84` | `gap-1-5 py-1-5` | `gap-1 py-1` |
