# Design tokens

> Generated from `packages/tokens/tokens.json` by `bun run tokens:generate`; `bun run tokens:check` fails when
> this page differs. Do not edit it: change the source. Why the scales are what they are: D-387 and D-97.

## Type

Base 14px, ratio 1.125 (a Major Second). A step is the base times a whole
power of the ratio, rounded; the second strand (half powers) gives two steps. Line heights sit on the
4px grid.

| Step | px | Power | Line heights (px) | Tracking (em) | Text styles on this size |
| --- | --- | --- | --- | --- | --- |
| `text-2xs` | 10 | ^-3 | 12 | 0 | badge-count, initials-sm, initials |
| `text-xs` | 11 | ^-2 | 16 | 0 | door, soon |
| `text-sm` | 12 | ^-1 | 16 / 20 | 0 | caption, fine, nav-count, pill, pill-small, initials-md, fine-loose |
| `text-ui` | 13 | ^-0.5 | 16 / 20 | 0 | label, code, control, note, meta, group-pill, initials-lg, meta-loose, card-line |
| `text-md` | 14 | ^0 | 20 / 24 | 0 | body, row, prose, comment, counter, lede |
| `text-md-plus` | 15 | ^0.5 | 20 | 0 | row-phone |
| `text-lg` | 16 | ^1 | 24 | -0.011 | title, heading, workspace, empty-title, summary-figure, card-title-spacious |
| `text-xl` | 18 | ^2 | 24 / 28 | -0.015 | dialog-title |
| `text-2xl` | 20 | ^3 | 28 | -0.015 | page-title-narrow, panel-title |
| `text-2xl-plus` | 22 | ^4 | 28 | -0.02 |  |
| `text-3xl` | 24 | ^4.5 | 32 | -0.02 | display, page-title |
| `text-4xl` | 28 | ^6 | 36 | -0.02 |  |

## Spacing

Base 4px. `space-N` is N × 4px; the one micro step is half the base, and
`space-hair` (1px) is for border compensation only.

| px | × base |
| --- | --- |
| 0 | 0 |
| 2 | 0.5 |
| 4 | 1 |
| 8 | 2 |
| 12 | 3 |
| 16 | 4 |
| 20 | 5 |
| 24 | 6 |
| 32 | 8 |
| 40 | 10 |
| 48 | 12 |
| 64 | 16 |
| 80 | 20 |
| 96 | 24 |

## Radius, sizes, strokes and motion

| Family | Allowed |
| --- | --- |
| Radius (px) | 4 · 8 · 12 · 16 · 9999 |
| Size | a multiple of 4px |
| Line width (px) | 1 · 2 |
| Icon stroke (px) | 1.5 · 2 |
| Duration (ms) | 100 · 150 · 200 · 250 |
| Stagger (ms) | 25 · 50 |

A celebration, a loop and a chart’s reveal have caps of their own and are not judged by the duration ladder.

## Roles and the names that alias a primitive

A role is re-valued by pointing it at another primitive; nothing is renumbered.

| Name | Family | Points at | Value |
| --- | --- | --- | --- |
| `radius-sm` | radius | `radius-1` | 4px |
| `radius-check` | radius | `radius-1` | 4px |
| `radius-chip` | radius | `radius-2` | 8px |
| `radius-segment` | radius | `radius-2` | 8px |
| `radius-md` | radius | `radius-2` | 8px |
| `radius-xl` | radius | `radius-3` | 12px |
| `radius-3xl` | radius | `radius-4` | 16px |
| `radius-control` | radius | `radius-2` | 8px |
| `radius-row` | radius | `radius-2` | 8px |
| `radius-card` | radius | `radius-3` | 12px |
| `radius-popover` | radius | `radius-3` | 12px |
| `radius-overlay` | radius | `radius-4` | 16px |
| `size-control` | size | `size-control-m` | 32px |
| `size-touch` | size | `size-control-touch` | 44px |
| `size-input` | size | `size-control-l` | 40px |
| `size-small` | size | `size-control-s` | 28px |
| `size-picker-row` | size | `size-control-l` | 40px |
| `size-timeline-tray-row` | size | `size-control-l` | 40px |
| `text-display` | text style size | `text-3xl` | 24px |
| `text-title` | text style size | `text-lg` | 16px |
| `text-heading` | text style size | `text-lg` | 16px |
| `text-body` | text style size | `text-md` | 14px |
| `text-label` | text style size | `text-ui` | 13px |
| `text-caption` | text style size | `text-sm` | 12px |
| `text-code` | text style size | `text-ui` | 13px |
| `text-page-title` | text style size | `text-3xl` | 24px |
| `text-page-title-narrow` | text style size | `text-2xl` | 20px |
| `text-panel-title` | text style size | `text-2xl` | 20px |
| `text-dialog-title` | text style size | `text-xl` | 18px |
| `text-workspace` | text style size | `text-lg` | 16px |
| `text-empty-title` | text style size | `text-lg` | 16px |
| `text-control` | text style size | `text-ui` | 13px |
| `text-fine` | text style size | `text-sm` | 12px |
| `text-row` | text style size | `text-md` | 14px |
| `text-row-phone` | text style size | `text-md-plus` | 15px |
| `text-prose` | text style size | `text-md` | 14px |
| `text-comment` | text style size | `text-md` | 14px |
| `text-counter` | text style size | `text-md` | 14px |
| `text-note` | text style size | `text-ui` | 13px |
| `text-meta` | text style size | `text-ui` | 13px |
| `text-nav-count` | text style size | `text-sm` | 12px |
| `text-pill` | text style size | `text-sm` | 12px |
| `text-group-pill` | text style size | `text-ui` | 13px |
| `text-summary-figure` | text style size | `text-lg` | 16px |
| `text-pill-small` | text style size | `text-sm` | 12px |
| `text-door` | text style size | `text-xs` | 11px |
| `text-soon` | text style size | `text-xs` | 11px |
| `text-badge-count` | text style size | `text-2xs` | 10px |
| `text-initials-sm` | text style size | `text-2xs` | 10px |
| `text-initials` | text style size | `text-2xs` | 10px |
| `text-initials-md` | text style size | `text-sm` | 12px |
| `text-initials-lg` | text style size | `text-ui` | 13px |
| `text-fine-loose` | text style size | `text-sm` | 12px |
| `text-meta-loose` | text style size | `text-ui` | 13px |
| `text-card-line` | text style size | `text-ui` | 13px |
| `text-card-title-spacious` | text style size | `text-lg` | 16px |
| `text-lede` | text style size | `text-md` | 14px |

## Text styles

| Style | Size | Line height | Weight | Tracking | On the scale |
| --- | --- | --- | --- | --- | --- |
| `text-display` | 24px | 1.3334 | 600 | -0.02em | yes |
| `text-title` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-heading` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-body` | 14px | 1.7143 | 400 | 0em | yes |
| `text-label` | 13px | 1.54 | 500 | 0em | yes |
| `text-caption` | 12px | 1.34 | 400 | 0em | yes |
| `text-code` | 13px | 1.54 | 400 | 0em | yes |
| `text-page-title` | 24px | 1.3334 | 600 | -0.02em | yes |
| `text-page-title-narrow` | 20px | 1.4 | 600 | -0.015em | yes |
| `text-panel-title` | 20px | 1.4 | 600 | -0.015em | yes |
| `text-dialog-title` | 18px | 1.3334 | 600 | -0.015em | yes |
| `text-workspace` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-empty-title` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-control` | 13px | 1.5385 | 500 | 0em | yes |
| `text-fine` | 12px | 1.3334 | 400 | 0em | yes |
| `text-row` | 14px | 1.4286 | 400 | 0em | yes |
| `text-row-phone` | 15px | 1.3334 | 400 | 0em | yes |
| `text-prose` | 14px | 1.7143 | 400 | 0em | yes |
| `text-comment` | 14px | 1.4286 | 400 | 0em | yes |
| `text-counter` | 14px | 1.4286 | 500 | 0em | yes |
| `text-note` | 13px | 1.5385 | 400 | 0em | yes |
| `text-meta` | 13px | 1.5385 | 400 | 0em | yes |
| `text-nav-count` | 12px | 1.3334 | 400 | 0em | yes |
| `text-pill` | 12px | 1.3334 | 500 | 0em | yes |
| `text-group-pill` | 13px | 1.2308 | 600 | 0em | yes |
| `text-summary-figure` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-pill-small` | 12px | 1.3334 | 500 | 0em | yes |
| `text-door` | 11px | 1.4546 | 500 | 0em | yes |
| `text-soon` | 11px | 1.4546 | 500 | 0em | yes |
| `text-badge-count` | 10px | 1.2 | 600 | 0em | yes |
| `text-initials-xs` | 8px | 1.25 | 600 | 0em | no |
| `text-initials-sm` | 10px | 1.2 | 600 | 0em | yes |
| `text-initials` | 10px | 1.2 | 600 | 0em | yes |
| `text-initials-md` | 12px | 1.3334 | 600 | 0em | yes |
| `text-initials-lg` | 13px | 1.2308 | 600 | 0em | yes |
| `text-fine-loose` | 12px | 1.6667 | 400 | 0em | yes |
| `text-meta-loose` | 13px | 1.5385 | 400 | 0em | yes |
| `text-card-line` | 13px | 1.5385 | 400 | 0em | yes |
| `text-card-title-spacious` | 16px | 1.5 | 500 | -0.011em | yes |
| `text-lede` | 14px | 1.4286 | 400 | 0em | yes |

## Off the scale

34 tokens, each listed at its value in `packages/tokens/scale-debt.json`, a list that only shrinks or
moves toward the scale. A use of one is reported by `bun run design:report`, not refused (D-401).

| Token | Family | Value |
| --- | --- | --- |
| `text-dash-cell` | fontSize | 10.5px |
| `text-dash-axis` | fontSize | 11.5px |
| `text-dash-fig` | fontSize | 26px |
| `leading-dash-copy` | leading | 19px |
| `leading-dash-figure` | leading | 26px |
| `leading-dash-kpi-phone` | leading | 30px |
| `leading-dash-kpi` | leading | 34px |
| `space-0-75` | spacing | 3px |
| `space-1-25` | spacing | 5px |
| `space-1-5` | spacing | 6px |
| `space-1-75` | spacing | 7px |
| `space-2-25` | spacing | 9px |
| `space-2-5` | spacing | 10px |
| `space-2-75` | spacing | 11px |
| `space-3-25` | spacing | 13px |
| `space-3-5` | spacing | 14px |
| `space-4-25` | spacing | 17px |
| `space-4-5` | spacing | 18px |
| `space-5-5` | spacing | 22px |
| `space-7` | spacing | 28px |
| `space-9` | spacing | 36px |
| `space-11` | spacing | 44px |
| `space-13` | spacing | 52px |
| `space-14` | spacing | 56px |
| `space-15` | spacing | 60px |
| `space-22` | spacing | 88px |
| `space-28` | spacing | 112px |
| `space-30` | spacing | 120px |
| `space-84` | spacing | 336px |
| `radius-primary` | radius | 9px |
| `stroke-work-icon` | borderWidth | 1.75px |
| `stroke-check-mark` | borderWidth | 2.25px |
| `stroke-icon-light` | borderWidth | 1.25px |
| `text-initials-xs` | text | 8px / 10px / 0em |

## Named exceptions

52 exceptions in `packages/tokens/exceptions.json`, the only way past a hard design gate (D-401): a raw
value, a place the scanner cannot read, a contrast under its floor. Each names its sites by content, its value, why, and the
record that allows it and names it.

| Exception | Gate | Value | Why | Record | Sites |
| --- | --- | --- | --- | --- | --- |
| `dashboard-dark-ramps` | local-raw | the dark theme’s chart greys: heat #222226–#d2d2db, status #45454e–#b9b9c4, burn-up #4a4a54–#d6d6de | The Overview dashboard’s chart ramps in the dark theme, written in its own stylesheet (approved v1.5, v1.6) before the token file had a chart family. Moving them into tokens.json is a colour change with its own contrast review, not this gate’s. | D-401 | 17 |
| `dashboard-opacities` | local-raw | 0.35, 0.5, 0.55, 0.7, 0.85 | The opacities the dashboard’s marks fade by, written in its stylesheet before the opacity family existed. A bare number in a stylesheet’s own property is raw since D-401; moving them into the opacity family is the follow-up. | D-401 | 5 |
| `angles` | local-raw | 0deg | pdf.js’s text layer resets `--rotate` to 0deg in its own contract. A chart’s start, the hatch’s slope and the spinner’s turn read the angle family now (D-404). | D-401 | 1 |
| `dashboard-layers` | local-raw | 1 and 2 | Layers inside one chart’s own stacking context. The zIndex tokens are the page’s layers; these never meet them. | D-401 | 2 |
| `dashboard-layer-uses` | raw-value | 1 and 2 | Where the chart reads its two local layers (`dashboard-layers`). | D-401 | 4 |
| `dashboard-measure` | local-raw | 64ch | A reading measure in characters, which no length token can say. | D-401 | 1 |
| `skeleton-shimmer` | local-raw | gradient stops 0 40% 50% 60% 100%, 90deg | The skeleton shimmer’s band: its stops are where the light passes, not lengths. | D-401 | 1 |
| `pdf-text-layer` | local-raw | 1 | pdf.js’s text layer reads these properties; the values are its contract, set to identity. | D-401 | 2 |
| `pdf-text-layer-runtime` | not-understood | var(--pdf-text-height) | pdf.js sets the text layer’s height at runtime, per line of the document. | D-401 | 2 |
| `dashboard-ring-strokes` | raw-value | 11, 12, 15, 16 | The ring’s and the arcs’ widths in their SVG’s own user units (its viewBox), not CSS px. | D-401 | 5 |
| `layer-below-content` | raw-value | -10 (-z-10, after:-z-10) | A fill drawn under its own content inside an isolated stacking context; the zIndex tokens have no layer below the base. | D-401 | 2 |
| `scale-transforms` | raw-value | 110% (hover), 50% (checked) | A glyph’s lift under the pointer and a radio’s dot. The token file has no scale family. | D-401 | 2 |
| `confetti-fall` | raw-value | ease-in | The celebration’s fall, a motion with its own cap (D-387 §1); the easing tokens name entries and exits, not a fall. | D-401 | 1 |
| `joined-button-overlap` | raw-value | -1px | Two joined buttons overlap by a hairline. `-ml-hair` is the token for it (view-bar.tsx already uses it beside this); found by the scanner’s new reach, fixed in a follow-up so this PR changes no class. | D-401 | 1 |
| `skeleton-heights` | calc-factor | sums of space tokens: 5 legend rows, two label lines, ring room | A skeleton as tall as what it stands for, summed from the tokens of what it stands for, so nothing moves when the content lands. | D-401 | 5 |
| `arrival-glow` | calc-factor | 800ms (4 × duration-arrive) | The arrival’s glow fades in four times the rise (UX §9, D-387 §8); no step holds it. | D-401 | 1 |
| `confetti-spin` | calc-factor | 0.45 of a piece’s spin | A confetti piece turns less than it travels; the celebration has its own cap. | D-401 | 1 |
| `flex-basis-pair` | calc-factor | 160px (2 × space-20) | Two columns’ basis, a step doubled. | D-401 | 1 |
| `radix-room` | not-understood | the room left in the viewport | Radix sets this at runtime to the room under or over the trigger; a menu’s and a popover’s height stops there. | D-401 | 7 |
| `toasts-foot` | not-understood | space-2 over the measured top of what stands at the window’s foot | A bar’s or a sheet’s height is known only once it is drawn (`ui/window-foot.ts`); the toasts stand above it, never over its buttons. | D-490 | 3 |
| `toasts-room` | constant | one toast of each kind and the room between them | Compared with what a sheet leaves over itself, not drawn: with less, the toasts stand over its buttons. | D-490 | 1 |
| `drag-transform` | not-understood | the drag library’s transform | dnd-kit sets the dragged row’s transform at runtime. | D-401 | 3 |
| `measured-positions` | not-understood | a position measured at runtime | A tip placed beside its mark, a confetti piece’s flight: measured or randomised when drawn. | D-401 | 2 |
| `heat-stagger-index` | not-understood | a cell’s index (week × 7 + day) | The heat calendar’s stagger: the stylesheet multiplies a duration token by it. | D-401 | 1 |
| `outline-indents` | not-understood | a token × depth, at most 3 levels | The Timeline’s outline indents a level by a space token, capped at three levels. | D-401 | 2 |
| `follow-tone-surgery` | not-understood | a ghost button’s tone swapped by string replace | Follow swaps the ghost tier’s ink for the accent by replacing text in its class list; its own tier replaces this in the button follow-up. | D-401 | 1 |
| `runtime-class-choices` | not-understood | a class chosen when the component mounts, or from a template’s art | The step’s movement is chosen once on mount from `movementClass`, whose table is judged; a template card’s art heights come from its data. | D-401 | 2 |
| `table-frame-join` | not-understood | `overflow-clip ${RAISED_CONTAINER}` | Two class lists joined with ${}; `overflow-clip` is not read where it is written. `cn()` fixes it in a follow-up; found by the scanner’s new reach. | D-401 | 1 |
| `timeline-skeleton-widths` | unknown-class | w-32 … w-72, ml-40 … ml-96 | Fifteen of the Timeline skeleton’s bar widths and offsets name no token: the Tailwind compiler emits no rule for them, so those bars do not get the length or the place the table gives them. Found by the scanner’s new reach; the fix changes pixels, so it follows in the Timeline polish, not here. | D-401 | 15 |
| `scroll-thresholds` | constant | 80, 48 px | Scroll distances: how near the end a feed counts as at the end. Thresholds, not drawn lengths. | D-401 | 2 |
| `drag-thresholds` | constant | 2, 4 px | How far a pointer moves before a drag starts, and the edge it reads: thresholds, not drawn lengths. | D-401 | 2 |
| `svg-user-units` | constant | 56, 48, 2.5, 4, 4, 4 | Geometry in an SVG’s own user units (its viewBox): the hero ring, the chart’s dots, the QR code’s quiet zone in modules. | D-401 | 6 |
| `overscan-rows` | constant | 4, 6 rows | How many rows a window draws past its edge: a count, which places rows at their token heights. | D-401 | 7 |
| `new-row-tint` | constant | 1200ms | The new row’s tint fades over 1.2s; no step holds it. Its motion moves onto the tokens in polish round 2’s motion PR. | D-401 | 1 |
| `lifted-row-opacity` | constant | 0.96 | A dragged row’s opacity, kept in a constant; it moves into the opacity family (`cssVar`) in a follow-up. | D-401 | 1 |
| `popover-placement` | raw-value | 4, 6, 8 px off the trigger; 8 or 16 px from the viewport edge | Radix places a menu, a popover and a tooltip by a number of px and takes no custom property. Found by the scanner’s new reach (any numeric attribute is judged now); reading them from lengthPx is the follow-up. | D-401 | 32 |
| `feed-motion-class` | not-understood | `animate-feed-${movement}` | The chat feed’s arrival motion picks its animation class by name at runtime, through classList, which no gate read before. Found by the scanner’s new reach; a table of whole class names replaces it in a follow-up. | D-401 | 1 |
| `burn-up-label-offsets` | raw-value | 4, 8 and 16 off a point or the plot | The burn-up chart’s labels sit a few px off the point or the plot they name, in the chart’s own SVG space. | D-401 | 10 |
| `burn-up-margins` | constant | margins 10, 26, 34; right 64 or 140; the tip 70 above | The burn-up chart’s plot margins and its tip’s offset, in the chart’s own SVG space. | D-401 | 4 |
| `glyph-geometry` | raw-value | a ring 0.75 inside its box, an edge at 0.7 | A health glyph drawn in its own viewBox: a ring’s radius, an edge’s opacity. | D-401 | 2 |
| `glyph-sizes` | constant | boxes 8, 12, 16 | A glyph’s viewBox at each size, the box its classes size it to. | D-401 | 2 |
| `chart-grid-placement` | constant | day and column counts | Counts that place a mark on the burn-up’s days and the heat calendar’s columns: a grid’s places, not lengths. | D-401 | 5 |
| `timeline-zoom-presets` | constant | 4, 16, 48 px a day | A day’s width at the Timeline’s Day, Week and Month presets (D-398); the zoom between them is continuous. | D-401 | 6 |
| `soft-control-edge` | contrast | 1.67–1.89:1 in light (3:1 and over in dark and midnight) | A control’s resting edge in the light theme is soft by design (D-247): the field’s fill and its label say it is a control, which WCAG 1.4.11 accepts when the boundary is not the only cue. It was held to 1.6 in pairs.ts; the floor is 3:1 now, so the soft edge is a decision the owner sees here instead of a lower number in a table. | D-401 | 6 |
| `calendar-week-columns` | calc-factor | one seventh of a week's width | A Calendar week has seven days (D-406): the divisor is a count of columns, not a length. A chip placed across the week counts its days in this width, so its place follows the week's width without a measurement. | D-406 | 1 |
| `list-column-bounds` | constant | each column's least and most width in px; Item's 40 % of the frame; Item's 312 px beside Labels | The List table spec's resize bounds per column (its defaults are the size-list-* tokens) and the pinned Item's cap: limits a width is clamped to, not drawn lengths. Item's standard width while Labels is shown (D-439) is the spec's figure that keeps the launch set and Labels inside a 1440 window's frame. | D-433 | 3 |
| `list-column-width-step-large` | constant | 32 px, a bigger step of a column's width | Shift+← → in Width… and the column menu's Narrower and Wider change a width by eight of the 4 px steps a width snaps to: an amount a width is changed by, not a drawn length. | D-440 | 1 |
| `fields-word-below-desk` | raw-value | the word Fields out of sight below a desk | Below 1360 px the Fields button draws its glyph and count alone; its word stays its accessible name's start (WCAG 2.5.3), so it is clipped, not removed. | D-433 | 1 |
| `list-key-on-phone` | raw-value | an item's key out of sight on a phone's List row | The approved phone card shows no key; the key stays the first word of the row's spoken name, so it is clipped below the phone line, not removed, and drawn as it was at a desk. | D-458 | 1 |
| `page-title-under-the-bar` | raw-value | a page's title out of sight on a narrow window | Below 900 px the bar over the page says its name; the heading stays the page's one h1 for a screen reader and takes the focus a screen gives it, so it is clipped, not removed; paper has no bar and shows it. | D-487 | 1 |
| `moment-shares` | constant | when each stage of a moment starts and how long it takes, as shares of the moment | A moment's length is its token (duration-moment-*); a stage is a part of it, 0 to 1, so a change of the token stretches the whole choreography and no stage has a length of its own. | D-468 | 15 |
| `moment-geometry` | constant | a moment's shapes, scales and opacities | Shapes drawn for under a second on a layer or in a glyph's own box, taking no room in any layout: the mark's artwork box, the fan the pieces fly on, what a shape grows from and shrinks to. | D-468 | 35 |

### `dashboard-dark-ramps`

- `local-raw & :root:not([data-theme='light']) { --heat-0: #222226 }`
- `local-raw & :root:not([data-theme='light']) { --heat-1: #2b2b31 }`
- `local-raw & :root:not([data-theme='light']) { --heat-2: #4c4c57 }`
- `local-raw & :root:not([data-theme='light']) { --heat-3: #6d6d79 }`
- `local-raw & :root:not([data-theme='light']) { --heat-4: #9d9daa }`
- `local-raw & :root:not([data-theme='light']) { --heat-5: #d2d2db }`
- `local-raw & :root:not([data-theme='light']) { --heat-ink-lo: #f4f4f5 }`
- `local-raw & :root:not([data-theme='light']) { --heat-ink-hi: #111113 }`
- `local-raw & :root:not([data-theme='light']) { --st-todo: #45454e }`
- `local-raw & :root:not([data-theme='light']) { --st-prog: #7a7a86 }`
- `local-raw & :root:not([data-theme='light']) { --st-review: #b9b9c4 }`
- `local-raw & :root:not([data-theme='light']) { --burn-done: #d6d6de }`
- `local-raw & :root:not([data-theme='light']) { --burn-fill: rgba(214, 214, 222, 0.08) }`
- `local-raw & :root:not([data-theme='light']) { --burn-scope: #75757f }`
- `local-raw & :root:not([data-theme='light']) { --burn-proj: #9a9aa4 }`
- `local-raw & :root:not([data-theme='light']) { --burn-bar: #4a4a54 }`
- `local-raw & :root:not([data-theme='light']) { --burn-bar-now: #d6d6de }`

### `dashboard-opacities`

- `local-raw @utility work-dash { --dash-dim: 0.35 }`
- `local-raw @utility work-dash { --dash-half: 0.5 }`
- `local-raw @utility work-dash { --dash-soft: 0.55 }`
- `local-raw @utility work-dash { --dash-prev-hover: 0.7 }`
- `local-raw @utility work-dash { --dash-hover-fill: 0.85 }`

### `angles`

- `local-raw [data-pdf-text-layer] > :not(.markedContent), [data-pdf-text-layer] .markedContent span:not(.markedContent) { --rotate: 0deg }`

### `dashboard-layers`

- `local-raw @utility work-dash { --dash-z-mark: 1 }`
- `local-raw @utility work-dash { --dash-z-over: 2 }`

### `dashboard-layer-uses`

- `raw-value & [data-d~='tl-ev'] { z-index: var(--dash-z-over) }`
- `raw-value & [data-d~='tl-today'] { z-index: var(--dash-z-mark) }`
- `raw-value & [data-d~='att-row'] [data-d~='pill'], & [data-d~='att-row'] [data-d~='nx'], & [data-d~='att-row'] [data-d~='av'] { z-index: var(--dash-z-mark) }`
- `raw-value & [data-d~='burn-tip'] { z-index: var(--dash-z-over) }`

### `dashboard-measure`

- `local-raw @utility work-dash { --dash-nm-measure: 64ch }`

### `skeleton-shimmer`

- `local-raw @utility skeleton-shimmer { --shimmer-band: linear-gradient( 90deg, var(--skeleton) 0 40%, var(--skeleton-hi) 50%, var(--skeleton) 60% 100% ) }`

### `pdf-text-layer`

- `local-raw [data-pdf-text-layer] { --min-font-size: 1 }`
- `local-raw [data-pdf-text-layer] > :not(.markedContent), [data-pdf-text-layer] .markedContent span:not(.markedContent) { --scale-x: 1 }`

### `pdf-text-layer-runtime`

- `unresolved [data-pdf-text-layer] > :not(.markedContent), [data-pdf-text-layer] .markedContent span:not(.markedContent) { font-size: var(--pdf-text-height) }`
- `unresolved [data-pdf-text-layer] > :not(.markedContent), [data-pdf-text-layer] .markedContent span:not(.markedContent) { line-height: var(--pdf-text-height) }`

### `dashboard-ring-strokes`

- `raw-value & [data-d~='ring'] [data-d~='arc'] { stroke-width: 12 }`
- `raw-value & [data-d~='ring'] [data-d~='arc'][data-d~='hot'] { stroke-width: 16 }`
- `raw-value & [data-d~='hero'] [data-d~='ring'] [data-d~='arc'] { stroke-width: 12 }`
- `raw-value & [data-d~='hero'] [data-d~='ring'] [data-d~='arc'][data-d~='hot'] { stroke-width: 15 }`
- `raw-value & [data-d~='hero'] [data-d~='ring'] [data-d~='arc'] { stroke-width: 11 }`

### `layer-below-content`

- `raw-value z-index -10 -z-10 in SegmentTrack`
- `raw-value z-index -10 after:-z-10 in RowBody`

### `scale-transforms`

- `raw-value transform 110% motion-safe:hover:[&_svg]:scale-110 in livelyIconClasses`
- `raw-value transform 50% peer-checked:scale-50 in Radio`

### `confetti-fall`

- `raw-value 38% { animation-timing-function: ease-in }`

### `joined-button-overlap`

- `raw-value -ml-px in ClusterRuler`

### `skeleton-heights`

- `calc-factor & [data-d~='sk-legend'] { min-height: calc(var(--dash-leg-row) * 5 + var(--space-2)) }`
- `calc-factor & [data-d~='sk-legend'] { min-height: calc(var(--space-10) * 5 + var(--space-1-5)) }`
- `calc-factor & [data-d~='sk-fbar'] { min-height: calc(var(--space-10) + var(--stroke-focus) * 2) }`
- `calc-factor & [data-d~='sk-figs'] { height: calc(var(--space-4) * 2 + var(--space-6) + var(--space-2) * 2 + var(--space-hair)) }`
- `calc-factor & [data-d~='hfigs'] { grid-template-rows: minmax(calc(var(--space-4) * 2 + var(--space-1)), auto) auto auto }`

### `arrival-glow`

- `calc-factor @utility animate-arrive { animation: arrive-rise var(--duration-arrive) var(--easing-standard), arrive-glow calc(var(--duration-arrive) * 4) var(--easing-standard) }`

### `confetti-spin`

- `calc-factor 38% { transform: translate(var(--x1), var(--y1)) rotate(calc(var(--spin) * 0.45)) }`

### `flex-basis-pair`

- `calc-factor & [data-d~='row'] [data-d~='opt'] { flex: 1 1 calc(var(--space-20) * 2) }`

### `radix-room`

- `unresolved max-height var(--radix-dropdown-menu-content-available-height) max-h-menu-room in ROOM`
- `unresolved max-height var(--radix-popover-content-available-height) max-h-popover-room in MoreFiltersPanel`
- `unresolved max-height var(--radix-popover-content-available-height) max-h-popover-room in FieldsPopover`
- `unresolved max-height var(--radix-popover-content-available-height) max-h-popover-room in DayPicker`
- `unresolved max-height var(--radix-dropdown-menu-content-available-height) max-h-menu-room in contentClasses`
- `unresolved @utility max-h-popover-room { max-height: var(--radix-popover-content-available-height) }`
- `unresolved @utility max-h-menu-room { max-height: var(--radix-dropdown-menu-content-available-height) }`

### `toasts-foot`

- `unresolved bottom var(--toasts-foot) bottom-(--toasts-foot) in stackClasses`
- `unresolved bottom var(--toasts-foot-narrow) max-narrow:bottom-(--toasts-foot-narrow) in stackClasses`
- `unresolved bottom var(--toasts-foot-narrow) max-narrow:bottom-(--toasts-foot-narrow) in Toaster`

### `toasts-room`

- `TOASTS_ROOM_PX = 5 * lengthPx['space-12'] in window-foot.ts`

### `drag-transform`

- `style ...attributes.style in MyWorkList`
- `style attributes.style in MyWorkList`
- `style ...attributes.style in TimelineList`

### `measured-positions`

- `style useState<{ left: number; top: number } | null>(null) in ChartTips`
- `style ...piece.style in Confetti`

### `heat-stagger-index`

- `style ['--i' as string]: week * 7 + index in Heat`

### `outline-indents`

- `style paddingLeft: phone ? 'calc(var(--space-2) + var(--space-2) * ${String(Math.min(row.depth, 3))})' : 'calc(var(--space-3) + var(--space-5) * ${String(Math.min(row.depth, 3))})' in RowView`
- `style paddingLeft: 'calc(var(--space-4) + var(--space-3) * ${String(Math.min(line.depth, 3))})' in TimelineList`

### `follow-tone-surgery`

- `class workButtonClasses('ghost').replace( 'text-ink-secondary hover:bg-button-hover hover:text-ink', 'text-accent-text hover:bg-button-hover', ) in FollowButton`

### `runtime-class-choices`

- `class height in TemplateCard`
- `class useState(() => animate ? movementClass(back ? 'step-back' : 'step-in', reduced) : '', ) in DoorStep`

### `table-frame-join`

- `class 'overflow-clip ${RAISED_CONTAINER}' in TABLE_FRAME`

### `timeline-skeleton-widths`

- `unknown-class w-32 in ROWS`
- `unknown-class w-40 in ROWS`
- `unknown-class w-56 in ROWS`
- `unknown-class w-36 in ROWS`
- `unknown-class ml-48 in ROWS`
- `unknown-class ml-40 in ROWS`
- `unknown-class w-72 in ROWS`
- `unknown-class w-44 in ROWS`
- `unknown-class ml-56 in ROWS`
- `unknown-class ml-72 in ROWS`
- `unknown-class w-48 in ROWS`
- `unknown-class ml-80 in ROWS`
- `unknown-class ml-64 in ROWS`
- `unknown-class w-60 in ROWS`
- `unknown-class ml-96 in ROWS`

### `scroll-thresholds`

- `STICK_TO_BOTTOM_PX = 80 in scroll.ts`
- `MARKER_MARGIN_PX = 48 in scroll.ts`

### `drag-thresholds`

- `EDGE_PX = 2 in sliding-strip.ts`
- `DRAG_FROM_PX = 4 in view-bar.tsx`

### `svg-user-units`

- `FUTURE_RADIUS = 4 in BurnUp`
- `DOT_RADIUS = 4 in BurnUp`
- `RING_CENTER = 56 in PortfolioHero`
- `RADIUS = 48 in PortfolioHero`
- `ARC_GAP = 2.5 in PortfolioHero`
- `QUIET_ZONE = 4 in TwoFactorQr`

### `overscan-rows`

- `OVERSCAN = 4 in DrillSheet`
- `OVERSCAN = 6 in RowView`
- `OVERSCAN = 6 in Summary`
- `OVERSCAN = 6 in Bar`
- `OVERSCAN = 6 in Scale`
- `OVERSCAN = 6 in Backdrop`
- `OVERSCAN = 6 in TimelineGrid`

### `new-row-tint`

- `NEW_ROW_TINT_MS = 1_200 in useNewRowTint`

### `lifted-row-opacity`

- `LIFTED_OPACITY = 0.96 in DraggedCopy`

### `popover-placement`

- `raw-value sideOffset={8} in ReferenceCardLayer`
- `raw-value collisionPadding={16} in ReferenceCardLayer`
- `raw-value sideOffset={4} in WhoCanRemove`
- `raw-value collisionPadding={8} in WhoCanRemove`
- `raw-value sideOffset={4} in AddLink`
- `raw-value collisionPadding={8} in AddLink`
- `raw-value sideOffset={4} in DayPicker`
- `raw-value collisionPadding={8} in DayPicker`
- `raw-value sideOffset={4} in PersonPicker`
- `raw-value collisionPadding={8} in PersonPicker`
- `raw-value sideOffset={4} in PlacePicker`
- `raw-value collisionPadding={8} in PlacePicker`
- `raw-value sideOffset={4} in WipLimitCard`
- `raw-value collisionPadding={8} in WipLimitCard`
- `raw-value sideOffset={4} in MoreFiltersPanel`
- `raw-value collisionPadding={8} in MoreFiltersPanel`
- `raw-value sideOffset={6} in NewView`
- `raw-value collisionPadding={16} in NewView`
- `raw-value sideOffset={8} in FirstUseHint`
- `raw-value collisionPadding={16} in FirstUseHint`
- `raw-value sideOffset={4} in DateField`
- `raw-value collisionPadding={8} in DateField`
- `raw-value sideOffset={4} in Menu`
- `raw-value collisionPadding={8} in Menu`
- `raw-value sideOffset={4} in AnchoredMenu`
- `raw-value collisionPadding={8} in AnchoredMenu`
- `raw-value sideOffset={look === 'slip' ? (side === 'right' ? 8 : 6) : 4} in Tooltip`
- `raw-value collisionPadding={8} in Tooltip`
- `raw-value sideOffset={4} in FieldsPopover`
- `raw-value collisionPadding={8} in FieldsPopover`
- `raw-value sideOffset={4} in LabelPicker`
- `raw-value collisionPadding={8} in LabelPicker`

### `feed-motion-class`

- `class 'animate-feed-${movement}' in play`

### `burn-up-label-offsets`

- `raw-value x2={width - right + (narrow ? 0 : 8)} in BurnUp`
- `raw-value x={MARGIN.left - 8} in BurnUp`
- `raw-value y={y(tick) + 4} in BurnUp`
- `raw-value y={plotBottom + 16} in BurnUp`
- `raw-value x={lastX + 8} in BurnUp`
- `raw-value y={lastY + 4} in BurnUp`
- `raw-value x={xAt(span) + 8} in BurnUp`
- `raw-value y={y(last.scope) + 4} in BurnUp`
- `raw-value y={y(projected) + 4} in BurnUp`
- `raw-value y={lastY + 16} in BurnUp`

### `burn-up-margins`

- `MARGIN holds 10 26 34 in BurnUp`
- `MARGIN holds 10 26 34 in Timeline`
- `right = narrow ? 64 : 140 in BurnUp`
- `tipTop = geometry === null || hovered === null ? 0 : Math.max(0, geometry.y(hovered.done) - 70) in BurnUp`

### `glyph-geometry`

- `raw-value r={c - 0.75} in HealthGlyph`
- `raw-value strokeOpacity={0.7} in HealthGlyph`

### `glyph-sizes`

- `HEALTH_SIZE holds 8 12 in HealthGlyph`
- `STATUS_SIZE holds 12 16 in StatusGlyph`

### `chart-grid-placement`

- `span = (points.length - 1) * 7 + daysAhead in BurnUp`
- `start = 3 + offset in Timeline`
- `room = Math.min(4, lastColumn - start + 1) in Timeline`
- `HEAT_STEP holds 7 in BurnUp`
- `HEAT_STEP holds 7 in Timeline`

### `timeline-zoom-presets`

- `ZOOMS holds 4 16 48 in RowView`
- `ZOOMS holds 4 16 48 in Summary`
- `ZOOMS holds 4 16 48 in Bar`
- `ZOOMS holds 4 16 48 in Scale`
- `ZOOMS holds 4 16 48 in Backdrop`
- `ZOOMS holds 4 16 48 in TimelineGrid`

### `soft-control-edge`

- `contrast border-strong on surface-000 (light)`
- `contrast border-strong on surface-050 (light)`
- `contrast border-strong on surface-100 (light)`
- `contrast border-strong on surface-200 (light)`
- `contrast border-strong on accent-subtle (light)`
- `contrast border-strong on code-bg (light)`

### `calendar-week-columns`

- `calc-factor @utility calendar-week { --calendar-column: calc(100% / 7) }`

### `list-column-bounds`

- `COLUMNS holds 44 64 80 96 140 160 180 240 280 360 720 in columnTemplate`
- `ITEM_PINNED_SHARE = 0.4 in columnTemplate`
- `ITEM_WIDTH_BESIDE_LABELS = 312 in columnTemplate`

### `list-column-width-step-large`

- `WIDTH_STEP_LARGE = 32 in ColumnHeads`

### `fields-word-below-desk`

- `raw-value max-desk:sr-only in FieldsPopover`

### `list-key-on-phone`

- `raw-value max-phone:sr-only in keyWords`

### `page-title-under-the-bar`

- `raw-value not-print:max-narrow:sr-only in PageTitle`

### `moment-shares`

- `SIGN_IN_SHARES holds 0.06 0.16 0.18 0.2 0.22 0.24 0.42 in fadeGround`
- `SIGN_IN_SHARES holds 0.06 0.16 0.18 0.2 0.22 0.24 0.42 in fadeCard`
- `SIGN_IN_SHARES holds 0.06 0.16 0.18 0.2 0.22 0.24 0.42 in gatherButton`
- `SIGN_IN_SHARES holds 0.06 0.16 0.18 0.2 0.22 0.24 0.42 in shrinkToPoint`
- `SIGN_IN_SHARES holds 0.06 0.16 0.18 0.2 0.22 0.24 0.42 in joinMark`
- `DISC_SHOWS holds 0.35 0.6 in shrinkToPoint`
- `COPY_FADES holds 0.45 0.75 in gatherButton`
- `PART_DRAWN = 0.45 in joinMark`
- `DECISION_SHARES holds 0.16 0.19 0.21 0.28 0.34 0.35 0.43 in flyPieces`
- `DECISION_SHARES holds 0.16 0.19 0.21 0.28 0.34 0.35 0.43 in closeWindow`
- `DECISION_SHARES holds 0.16 0.19 0.21 0.28 0.34 0.35 0.43 in drawTick`
- `DONE_SHARES holds 0.18 0.24 0.34 0.41 in fillDisc`
- `DONE_SHARES holds 0.18 0.24 0.34 0.41 in drawTick`
- `DONE_SHARES holds 0.18 0.24 0.34 0.41 in drawOnPill`
- `DONE_SHARES holds 0.18 0.24 0.34 0.41 in drawOnCard`

### `moment-geometry`

- `MARK_SIDE = 96 in shrinkToPoint`
- `MARK_SIDE = 96 in joinMark`
- `MARK_BOX = 1024 in shrinkToPoint`
- `MARK_BOX = 1024 in joinMark`
- `POINT_SCALE = 0.22 in shrinkToPoint`
- `LEAVING_SCALE = 1.12 in joinMark`
- `PIECES = 10 in flyPieces`
- `FAN_CENTRE = -90 in flyPieces`
- `FAN_STEP = 20 in flyPieces`
- `BURST holds 32 46 60 in flyPieces`
- `PIECE_SIDE = 16 in drawPiece`
- `PIECE_SIDE = 16 in flyPieces`
- `PIECE_SIDE = 16 in closeWindow`
- `PIECE_SIDE = 16 in drawTick`
- `DOT_RADIUS = 3.5 in drawPiece`
- `DOT_RADIUS = 3.5 in flyPieces`
- `STROKE_LENGTH = 11 in drawPiece`
- `STROKE_LENGTH = 11 in flyPieces`
- `DISC_SIDE = 32 in flyPieces`
- `DISC_SIDE = 32 in closeWindow`
- `DISC_SIDE = 32 in drawTick`
- `TICK_WIDTH = 2.5 in flyPieces`
- `TICK_WIDTH = 2.5 in closeWindow`
- `TICK_WIDTH = 2.5 in drawTick`
- `CLOSED_SCALE = 0.06 in closeWindow`
- `SMALL = 0.4 in flyPieces`
- `MERGED = 0.6 in flyPieces`
- `LANDING_SCALE = 0.3 in drawTick`
- `OPEN_RING = 0.75 in drawOnPill`
- `FILL_FROM = 0.2 in fillDisc`
- `TINT_PEAK = 0.35 in tint`
- `CARD_FACE = 12 in fillDisc`
- `CARD_FACE = 12 in drawTick`
- `CARD_FACE = 12 in drawOnPill`
- `CARD_FACE = 12 in drawOnCard`
