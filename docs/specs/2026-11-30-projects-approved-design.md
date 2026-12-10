# Purlay Projects — design spec (approved base, Nov 30 2026)

> **This is the approved design of the Projects screens** (the owner, 2026-11-30). Code, tokens and tests that cite
> "approved design §…" cite the sections of this file. Its clickable design (`purlay-projects.html`, kept as
> `v4-final.html`, about 150 KB) is not in the repository: it lives in the owner's design archive,
> `purlay-design-archive/2026-11-30/v4-final.html`, beside this text's original. Where the two disagree, this text is the
> values to build to and the clickable design the look. Light is the reference theme and midnight is not drawn (D-368); the
> retired edge rule of §1.2 is recorded there too. The plan it amends is `docs/specs/2026-11-29-projects-module-design.md`.
>
> **Amended 2026-12-10 (D-388, "less white").** The light page is no longer white: `table-page` takes a cool tint and the
> work sits on it in raised containers with an opaque edge (`edge-container`) and the card shadow; a secondary control's edge
> is opaque at 3:1; the menu has its own ground (`work-nav-surface`); pills gain an edge in their hue. The values in §1.1 and
> §1.2 that D-388 moves are `tokens.json`'s now, not this table's.
>
> **Names that landed differently.** Where this text marks a shared token **CHANGE**, the Projects screens got a token of
> their own instead, so the chat screens keep their values:
>
> | This text | In `packages/tokens/tokens.json` |
> |---|---|
> | `ink-muted` (dark `#c0c0c8`) | `ink-secondary` |
> | `ink-subtle` (`#63636e` / `#9a9aa4`) | `ink-tertiary` |
> | `border-strong` (translucent) | `edge-strong` |
> | `accent-subtle` (`#eff5ff` / `#172036`) | `accent-soft` |
> | `focus-ring` (`#2563eb` / `#6f8fe8`) | `work-focus` |
> | `accent`, `accent-hover`, **NEW** `accent-press` as a fill | `primary`, `primary-hover`, `primary-press` |
> | `scrim` (light `rgba(24,24,27,.32)`) | `work-scrim` |
>
> `primary-hover` in dark is `#326dee`, not `#3b74f0`: darkened so white words on it reach 4.5:1. **NEW**
> `surface-raised-2` ("rarely used") was not added: nothing draws it.

---

Source of truth for the look: `purlay-projects.html` (the clickable design). Build to the values below exactly. Every colour is a
token; no literal colour in a component. Names in `code` are the existing tokens of `packages/tokens/tokens.json`; **NEW** marks a
token to add first; **CHANGE** marks an existing token whose value changes.

Theme order: **light is the default and the reference** (the owner judges in light). This reverses spec §6.25 "dark first" for
the projects module; record it in the decision. Midnight is not drawn here; derive it from dark with the midnight surfaces.

---

## 1. Colour

### 1.1 Surfaces and ink

| Role | Token | Light | Dark | Note |
|---|---|---|---|---|
| Work area (page) | `table-page` **CHANGE dark** | `#ffffff` | `#111113` | Pure white in light. Dark was `#0a0a0a`; `#111113` lets raised surfaces read without grey slabs |
| Raised surface (panel, dialog, menu, card) | `table-surface` **CHANGE** | `#ffffff` | `#1b1b1e` | Dark was `#363636` (too grey, read as a slab). Light separation comes from soft shadow, not tone |
| Raised, second step | **NEW** `surface-raised-2` | `#fafafa` | `#18181b` | rarely used |
| Well (segmented track, outline pill fill, progress track) | **NEW** `surface-well` | `#f4f4f5` | `#26262b` | |
| Field fill (inputs, search, composer, timer box) | **NEW** `field` | `#f7f7f8` | `#18181b` | inputs are a fill tone, not a hard outline; white on focus |
| Row hover | `table-hover` **CHANGE** | `#f4f4f5` | `#1a1a1e` | neutral, never blue |
| Row selected | `table-selected` **CHANGE** | `#eaf1fe` | `#18233f` | blue only because it is selection |
| Row selected + hover | **NEW** `table-selected-hover` | `#e1eafd` | `#1d2a4b` | |
| Ink, primary | `ink` | `#18181b` | `#f4f4f5` | |
| Ink, secondary | `ink-muted` **CHANGE dark** | `#45454d` | `#c0c0c8` | |
| Ink, tertiary (labels, meta, keys) | `ink-subtle` **CHANGE** | `#63636e` | `#9a9aa4` | 5.9:1 on white, 6.6:1 on dark page |
| Ink, quaternary (disabled, "—") | **NEW** `ink-faint` | `#8a8a94` | `#75757f` | never for text that must be read |
| Scrim (modal) | `scrim` **CHANGE light** | `rgba(24,24,27,.32)` | `rgba(0,0,0,.55)` | |
| Toast / tooltip ground | **NEW** `toast-bg` | `#18181b` | `#2a2a30` | ink `#f4f4f5`, secondary `#b4b4bc`, action `#8db4ff` |
| Skeleton | **NEW** `skeleton`, `skeleton-hi` | `#ececef` / `#f7f7f8` | `#222226` / `#2c2c31` | |

### 1.2 Borders (owner, round 2: soft, colour-level)

Semi-transparent ink so one value adapts to every surface (white page, raised card, hover row, dialog).

| Role | Token | Light | Dark | On white ≈ |
|---|---|---|---|---|
| Row hairline, divider inside panels | `table-divider` **CHANGE** → | `rgba(28,28,52,.055)` | `rgba(255,255,255,.06)` | `#f1f1f3` |
| Edge: header underline, card, panel, dialog, template card, spec card | `table-border` **CHANGE** → | `rgba(28,28,52,.085)` | `rgba(255,255,255,.085)` | `#ebebee` |
| Edge, strong: card hover, placeholder mix | `border-strong` **CHANGE** → | `rgba(28,28,52,.15)` | `rgba(255,255,255,.15)` | `#dedee2` |
| Control edge: secondary button | **NEW** `control-edge` | `rgba(28,28,52,.12)` | `rgba(255,255,255,.12)` | `#e3e3e7` |
| Control edge, hover | **NEW** `control-edge-hover` | `rgba(28,28,52,.20)` | `rgba(255,255,255,.20)` | `#d0d0d6` |
| Checkbox edge (its edge is its only cue, so ≥3:1) | **NEW** `check-edge` | `#8a8a94` (3.42:1) | `#7a7a84` (4.44:1) | |
| Sidebar / rail edge | `nav-border` **CHANGE** | `rgba(40,56,120,.10)` | `rgba(255,255,255,.06)` | |

Rules
- Width is always 1 px (`stroke-hairline`); 1.5 px only for the checkbox and the drop placeholder (dashed).
- A boundary is never the only cue of a control: inputs have the field fill + label (+ icon for search); secondary buttons have
  a soft shadow (`0 1px 2px rgba(16,16,24,.05)`) + label; checkboxes have a 1.5 px `check-edge` box (≥3:1) and are shown on row
  hover/selection.
- The old ≥1.5:1 hairline rule is retired by the owner's call; surfaces stay distinguishable by tone + soft shadow
  (window/panel/dialog use `shadow-raised`/`shadow-float`).
- Measured non-text contrast (light / dark): focus ring vs page 5.17 / 6.08, vs raised 5.17 / 5.54; white on primary 5.17;
  checkbox edge 3.42 / 4.44. Tone steps: raised vs page 1.00 / 1.10 (light separates by `shadow-float` + edge, not tone),
  sidebar vs page 1.09 / 1.03 (plus `nav-border`), well vs raised 1.10 / 1.14, field vs page 1.07 / 1.06 (fields also carry a
  label, and a placeholder or icon).

### 1.3 Navigation chrome (the only blue-tinted surfaces)

| Role | Token | Light | Dark |
|---|---|---|---|
| Rail | `nav-rail` | `#e5e9f4` | `#08080a` |
| Sidebar | `nav-surface` | `#f3f5fa` | `#0d0d10` **CHANGE** (was `#0d0d0f`, same) |
| Nav hover | `nav-hover` **CHANGE** | `#e7ebf6` (sidebar) | `#1a1a1f` |
| Nav selected | `nav-selected` **CHANGE light** | `#d9e3fb` | `#232b47` |
| Nav ink / secondary | `nav-ink` / `nav-ink-muted` **CHANGE light 2nd** | `#1b1c2e` / `#474b70` | `#f5f5f7` / `#a9a9b3` |

### 1.4 Accent and buttons

| Role | Token | Light | Dark |
|---|---|---|---|
| Accent (primary fill, selection bar, focus) | `accent` | `#2563eb` | `#2563eb` |
| Accent hover | `accent-hover` | `#1d4ed8` | `#3b74f0` **CHANGE dark** |
| Accent pressed | **NEW** `accent-press` | `#1e40af` | `#1d4ed8` |
| Accent as text/link/selected icon | `accent-text` | `#1d4ed8` | `#8db4ff` |
| Accent soft (drop zone, selected template, running timer) | `accent-subtle` **CHANGE** | `#eff5ff` | `#172036` |
| Focus ring | `focus-ring` **CHANGE** | `#2563eb` | `#6f8fe8` |
| Secondary button hover / pressed | **NEW** `button-hover`, `button-press` | `#f4f4f5` / `#ececee` | `#222226` / `#2a2a2f` |
| Destructive fill / hover | `danger` used as fill **NEW** `danger-fill`, `danger-fill-hover` | `#dc2626` / `#b91c1c` | `#dc2626` / `#ef4444` |
| Disabled | **NEW** `disabled-bg`, `disabled-ink` | `#f1f1f3` / `#9b9ba5` | `#1f1f23` / `#6b6b75` |

### 1.4.1 Button specs

| Tier | Height / padding / radius | Fill | Edge / shadow | Text | Hover | Pressed | Disabled |
|---|---|---|---|---|---|---|---|
| Primary | 36 / 0 16 / 9 | `accent` | none; `0 1px 2px rgba(16,16,24,.12)` + inset top 1 px white 12 % | white 13 / 600, icon white | `accent-hover` | `accent-press`, scale .98 | `disabled-bg`, `disabled-ink`, no shadow |
| Secondary | 32 / 0 12 / 8 | `raised` | `control-edge`; `0 1px 2px rgba(16,16,24,.05)` | `ink` 13 / 500, icon `ink-muted` | `button-hover` + `control-edge-hover` | `button-press`, scale .98 | same as primary disabled |
| Ghost | 32 / 0 12 / 8 | none | none | `ink-muted` 13 / 500 | `button-hover`, text `ink` | `button-press` | `disabled-ink` |
| Destructive | 32 / 0 12 / 8 | `danger-fill` | none | white 13 / 600 | `danger-fill-hover` | scale .98 | as disabled |
| Destructive, quiet | 32 / 0 12 / 8 | none | none | red text 13 / 500 | red tint fill | scale .98 | as disabled |
| Small (any tier) | 28 / 0 10, 12.5 | | | | | | |
| Icon button | 32 × 32 (28 in rows, cards) / 8 | none | none | icon `ink-subtle` | `button-hover`, icon `ink` | `button-press`, scale .96 | — |

Focus on every tier: 2 px `focus-ring`, offset 2. Every icon-only button shows its name as a tooltip after 400 ms.
One primary per region (page header, toolbar, dialog footer). Destructive filled only in a confirmation step.

### 1.5 Meaning (pills, health, status)

Pill = tinted fill + coloured text, no outline. Dot/glyph uses the `-dot` value.

| Meaning | Text | Fill | Dot | Used for |
|---|---|---|---|---|
| Red | `#b91c1c` / dk `#ffaaaa` | `#fdeeee` / dk `#3a1a1c` | `#dc2626` / dk `#f87171` | Late, overdue dates, Blocked chip, Urgent, refusals |
| Amber | `#a14a08` / dk `#fcc94d` | `#fdf3e2` / dk `#33270f` | `#d97706` / dk `#f59e0b` | At risk, High priority, "changed by" |
| Green | `#137336` / dk `#74e3a0` | `#e8f6ed` / dk `#13301f` | `#16a34a` / dk `#22c55e` | On track, Done status, closed stage |
| Blue | `#1d4ed8` / dk `#9cbfff` | `#eaf1fe` / dk `#1a2745` | `#2563eb` / dk `#5b8cf5` | In progress, @mention chip |
| Violet | `#6127c7` / dk `#cdb8ff` | `#f1ecfd` / dk `#2a1f45` | `#7c3aed` / dk `#a78bfa` | In review |
| Neutral | `#45454d` / dk `#c8c8d0` | `#f1f1f3` / dk `#26262b` | `#8a8a94` / dk `#8f8f99` | To do, Done health, stage without health |

All are **NEW** tokens (`pill-red-ink`, `pill-red-bg`, `pill-red-dot`, … per hue) except the existing `table-*-text` values they
reuse in light. Health is also a **shape**: Late = filled circle, At risk = half circle, On track = ring, Done = grey filled,
empty project = faint ring. Status icon: To do = dashed ring, In progress = half, In review = three-quarter, Done = filled check.

Avatars: `avatar-1..6` (existing) with initials in `#2a2a33` light / `#ececf1` dark; dark avatar fills **CHANGE** to
`#2c2c52 #173622 #40281a #1a3150 #402035 #36301a` (old ones were too close to the page). Stacked avatars ring 2 px in the page colour.

Measured (script over every visible text node, both themes, Overview/List/Board/Item/States at 1440): **light min 4.83:1, dark
min 4.83:1, 0 failures over 1,140 text nodes per theme** after moving the rail badge and Urgent glyph to `danger-fill` (`#dc2626` + white, 4.8:1).

---

## 2. Type

Family: **Inter** (variable, `opsz 14..32`, weights 400/500/600), fallback `system-ui, -apple-system, "Segoe UI", Roboto,
"Helvetica Neue", Arial, sans-serif`. `font-feature-settings: "cv11"`. `tabular-nums` on every date, count, time, key, percentage.
No uppercase labels anywhere (Turkish i/İ), sentence case.

| Style | Size / line | Weight | Tracking | Where |
|---|---|---|---|---|
| Page title | 24 / 32 (20 / 28 ≤720) | 600 | -0.017em | Overview, project name |
| Panel title | 20 / 28 | 600 | -0.012em | item title (editable) |
| Dialog title | 18 / 26 | 600 | -0.01em | |
| Body | 14 / 20 (desc 14 / 22) | 400 | 0 | row titles, descriptions, comments |
| Row title | 14 / 20 | 400 (500 in Overview project name, cards) | 0 | |
| Label | 13 / 20 | 500 | 0 | buttons, nav rows, tabs, props values |
| Meta | 12.5 / 18 | 400 | 0 | Why, stage line, gmeta |
| Caption / column label | 12 / 16 | 500 labels, 400 meta | 0 | column heads, keys, counts |
| Pill | 12 / 16 (11.5 small) | 500 (600 in group headers) | 0 | |
| Rail door label | 11 / 14 | 500 | 0 | |

---

## 3. Space, size, radius, depth

- Grid: 4 px. Page padding 28 top / 32 sides / 48 bottom (≤900: 20 / 16 / 40). Section gap 24–28. Panel padding 20 × 24.
- Shell: rail 72 (`size-rail`), sidebar 264 (`size-sidebar`), sidebar header 56, nav row 32 (sub-row 30), nav section gap 20.
- Row heights — comfortable / compact (**NEW** `size-row-comfortable` 44, `size-row-compact` 34; Overview **NEW** 60 / 46):
  List 44 / 34, Overview 60 / 46 (two-line), table head 40 (Overview) / 36 (List), group header ≈ 56 incl. 24 top space.
- Tree indent 24 per level; guides 1 px `table-divider` at chevron centre (x = 13 + 24·(level-1)); 10 px elbow.
- Controls: secondary button 32, **primary 36**, small 28, icon button 32 (28 in rows/cards), input 40 (search 32), checkbox 16.
- Board column `flex: 1 0 240px; max-width 320px` (≤720: 280 fixed, snap). **Departs from `size-board-column` (288)** so four columns fit at 1440 beside the sidebar; change the token to a min/max pair. Card padding 12 (compact 10), card gap 8.
- Item panel width **540** (**NEW** `size-item-panel`; replaces the 440 of `size-thread` for this panel), full width ≤720.
- Dialog 720 max (≤720: bottom sheet, 16 top corners). Toast max 440. Menu min 200.
- Radius: pill 999; checkbox 5; kbd 5; control/button 8 (primary 9); menu item 8; view switch 10/7; **card 12**; template card 14;
  dialog, spec card, app window 16; avatar round.
- Shadows (existing): `shadow-card` on cards, secondary buttons (1 px variant), segmented selected; `shadow-raised` on the window,
  quick-action bar, card hover; `shadow-float` on panel, dialog, menus, toasts, bulk bar. **NEW** `shadow-lift` (drag):
  light `0 2px 4px rgba(16,16,24,.06), 0 12px 28px rgba(16,16,24,.14), 0 28px 56px rgba(16,16,24,.10)`; dark the same at
  `.4 / .45 / .35` black.

---

## 4. Motion

`transform`/`opacity`/colour only. Everything 0 ms under `prefers-reduced-motion` (skeleton shimmer stops).

| What | Duration | Easing |
|---|---|---|
| Hover, pill/button colour | `duration-hover` 120 | `easing-standard` `cubic-bezier(.2,0,0,1)` |
| Press (button scale .98, icon button .96) | `duration-feedback` 100 | standard |
| Chevron rotate (-90° → 0), branch children fade + rise 4 px | `duration-opening` 150 | standard / `easing-enter` |
| Menu, tooltip (delay 400), dialog scale .98 → 1 + fade | 150 in / `duration-exit` 100 out | enter / exit |
| Item panel slide from right edge, out the same way | `duration-panel` 220 | enter in, `easing-exit` out |
| Toast in (rise 12 px) / out | 220 / 150 | enter / exit |
| Card drop settle, rows re-sorted (FLIP) | `duration-layout` 240 | `easing-spring` linear() |
| Refused move back (card slides 16 px back) then reason toast | `duration-layout` 240 | standard |
| Counter tab underline scale | 150 | standard |
| Skeleton shimmer | 1.4 s loop | linear |
| Running timer dot | 1.6 s loop opacity | ease-in-out (the only ambient loop; it is live state) |

---

## 5. Component inventory (variants and states)

| Component | Variants | States |
|---|---|---|
| Rail door (Chat, Projects) | icon 20 + label 11 | rest, hover `nav-hover`, current `nav-selected` + `accent-text` icon, focus ring |
| Rail button (Inbox, Search, Mentions, Saved) | icon only, tooltip to the right | rest, hover, badge (danger fill, 2 px rail ring) |
| Sidebar nav row | plain, with count, project with health glyph, sub-view row (indented, guide line), disabled "Soon" | rest, hover, current, disabled, folded section (chevron) |
| Health pill | Late / At risk / On track / Done / empty; regular and small | static; text carries the reason ("Stage 9 days late") |
| Status pill (button) | To do / In progress / In review / Done | rest, hover inset 1 px currentColor, open (menu), focus |
| Group header pill | health (Overview), stage (red/green/neutral), status (List grouped by status) | with count, chevron expanded/collapsed, hover actions (Close stage, +) |
| Blocked chip | 6 px radius, lock icon | static; tooltip names the blocker |
| Priority | Urgent (red square "!" + red text), High/Medium/Low bars (3/2/1 filled) | — |
| Avatar | 22 / 24 / 28 / 32, stack with +N | initials, tooltip name |
| Button | primary 36, secondary 32, ghost, destructive filled, destructive ghost, small 28 | rest, hover, pressed, focus ring 2 / offset 2, disabled (`disabled-bg`, no shadow) |
| Icon button | 32 (28 in rows) | rest, hover, pressed, focus; **always a tooltip** (aria-label shown) |
| Segmented control | view switch (List / Board / Timeline / Calendar), density, theme | selected raised + `shadow-card`; disabled with "Soon" |
| Counter tabs (Overview filter) | All + four health | selected underline accent 2 px; counts coloured red/amber |
| Search field | 32, fill tone, icon | rest, focus (white + accent edge + 3 px ring 22 %) |
| Text input / date / select-like | 40, fill tone | rest, focus, invalid (red edge + message with icon) |
| Overview table | row two-line; group rows | hover, focus; ≤1360 Lead shows avatar only; ≤720 cards |
| Tree row (List) | depth 1–3, with/without children | hover (quick actions: Open, Timer, Copy link, More), selected (checkbox), open in panel (selected fill + 2 px accent inset left), done (muted title), pending ("Saving…", 55 %), keyboard focus |
| Inline add row | per stage | rest (muted), hover (accent text), editing (input, accent 1.5 px ring) |
| Stage refusal banner | stage gate, blocker | red fill, title in red 600, body in ink-2, dismiss |
| Bulk bar | n selected + Status, Assignee, Due date, Move, Delete | slides up 12 px; ≤720 full width |
| Board column | header pill + count + add + menu, body, "Add item" | drop target (accent-soft body) |
| Card | task / sub-item (parent line) | rest, hover (raised; the edge stays soft, owner 2026-12-08), dragging source (35 %), lifted (flat, no turn, scale 1.02 on the layout spring, `shadow-lift`; owner 2026-12-08), settle, reject; card options per person: edge accent by priority (status only where columns are not statuses); fields are the view's (shared picker); density is one setting per device |
| Drop placeholder | dashed 1.5 px accent-mix, accent-soft fill | height of the dragged card |
| Item panel | header (crumbs, Follow, link, more, close), title, props list, description, sub-items + progress, dependencies, time (timer, totals, entries), activity (events, comments), composer | open/closed slide; Follow toggled; timer running (accent-soft box, red dot); "changed by" chip |
| Menu | status (radio + check + number keys), row actions, group/sort/filter, project | item hover/focus, checked, destructive, disabled |
| Tooltip | dark ground, 12 px | after 400 ms hover |
| Toast | info + Undo, conflict (avatar + "Use mine"), error (alert icon, role alert) | in / out; max 3 stacked |
| Dialog (New project) | template radio cards (art, title, line), preview of stages, fields | selected card (accent edge + tick), Create disabled until valid; ≤720 bottom sheet |
| Empty / error / loading | sentence + action; error with Retry + request id; skeleton in the view's shape | — |

---

## 6. Breakpoints

- ≥1361: everything. ≤1360: Overview Lead = avatar only; List assignee = avatar only, header label hidden.
- ≤1180: List drops Priority; templates 2 × 2.
- ≤900 (`size-narrow`): rail + sidebar become a drawer from a top bar with a menu button.
- ≤720: Overview table → cards (name, health pill, why, due · lead · open/overdue); List rows two lines (title, then due +
  avatar), quick actions off; panel full screen, crumbs show the key only, Follow icon-only; dialog = bottom sheet; board
  columns 280 with scroll snap; bulk bar full width.

---

## 7. What the design shows that today's API/data cannot supply

Checked against `packages/types/src/projects.ts` and migrations up to `projects/0010`:

1. **Item keys** (`IZM-14`) and a **project key prefix**: items are UUIDs, projects have no key. Needs a per-project sequence
   number and a `key` on the project (the New project dialog's Key field).
2. **Priority**: no field on `WorkItem`. Needs a column + enum (urgent/high/medium/low or none).
3. **Logged time, time entries, timer, remaining shown as "Logged / est."**: M4 (`logged_minutes`, `time_entries`,
   `work_item_timers`). Only `estimateMinutes`/`remainingMinutes` exist.
4. **Dependencies / Blocked chip / "Blocks" list / blocker refusal**: M4 (`work_item_links`, `BLOCKED_BY_OPEN_ITEM`).
5. **Health reasons "Waiting on a late item" (`blocked_by_late`), "Short of time" (`short_of_time`) and the muted cause chain in
   Why**: §6.15, not in `OverviewReason` yet.
6. **Project progress "41 % by estimate" and stage "5/14 done" + bar**: `projects-rollup.ts` does not exist; the snapshot can
   derive counts, the by-estimate basis needs the rollup function.
7. **Overview "Done" row text "Finished Nov 24 / finished early"**: no project `completedAt`; derive from latest item
   `completedAt` or drop the words.
8. **Empty project ("No items yet")**: `OverviewRow` has `openItems` but no total; an empty project and an all-done-less project
   are indistinguishable. Add `totalItems` (or `itemCount`).
9. **Comment count on rows/cards**: comments exist (0009) but `SnapshotItem` carries no count (checked).
10. **Project header extras**: "Conversation: #izmir-sube" (no channel link field), people stack (no project membership — every
    member sees every project; the stack would be "assignees in this project", derivable from the snapshot), Share (no
    sharing model; it is a copy-link).
11. **"Use mine"** on the conflict toast: needs the client to re-send its value; the API supports it (a second PATCH). Not
    verified whether `optimistic-change.ts` offers it (a grep for it found nothing).
12. Timeline and Calendar views are drawn as "Soon": not built (the plan puts the Timeline in M5, "Plan the project").
13. Saved views, filter "Assigned to me / Overdue / Blocked" counts: filters derive from the snapshot; saved views are §6.17, not built.
14. **Status colours and icons**: a project's statuses carry only name, position and open/done category. The four hues (To do
    grey, In progress blue, In review violet, Done green) need either a `color`/`glyph` on the status or a rule (category done =
    green; first open = grey; others by position).
15. **Why sentences need more than the reasons carry**: `items_overdue` has only a count, so "“Depo B sayım listesi” was due on
    Nov 26" needs the earliest overdue item's title and date; `stage_overdue` has no open count, so "with 9 items open" needs one.
16. **Stage group header numbers**: the pill count is the stage's direct items; "2/11 done" counts every level below. Both come
    from the snapshot (derivable now).
