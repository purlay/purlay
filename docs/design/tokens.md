# Design tokens

> Generated from `packages/tokens/tokens.json` by `bun run tokens:generate`; `bun run tokens:check` fails when
> this page differs. Do not edit it: change the source. Why the scales are what they are: D-387 and D-97.

## Type

Base 14px, ratio 1.125 (a Major Second). A step is the base times a whole
power of the ratio, rounded; the second strand (half powers) gives two steps. Line heights sit on the
4px grid.

| Step | px | Power | Line heights (px) | Tracking (em) | Text styles on this size |
| --- | --- | --- | --- | --- | --- |
| `text-2xs` | 10 | ^-3 | 12 | 0 | initials |
| `text-xs` | 11 | ^-2 | 16 | 0 | door, soon |
| `text-sm` | 12 | ^-1 | 16 / 20 | 0 | caption, fine, pill, pill-small, initials-md, fine-loose |
| `text-ui` | 13 | ^-0.5 | 20 | 0 | label, code, control, note, meta, group-pill, meta-loose, card-line |
| `text-md` | 14 | ^0 | 20 / 24 | 0 | body, row, prose, comment, counter, lede |
| `text-lg` | 16 | ^1 | 24 | -0.011 | title, summary-figure |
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
| `radius-md` | radius | `radius-2` | 8px |
| `radius-xl` | radius | `radius-3` | 12px |
| `radius-3xl` | radius | `radius-4` | 16px |
| `radius-control` | radius | `radius-2` | 8px |
| `radius-row` | radius | `radius-lg` | 10px |
| `radius-card` | radius | `radius-3` | 12px |
| `radius-overlay` | radius | `radius-2xl` | 14px |
| `size-control` | size | `size-control-m` | 32px |
| `size-touch` | size | `size-control-touch` | 44px |
| `size-input` | size | `size-control-l` | 40px |
| `size-small` | size | `size-control-s` | 28px |
| `text-display` | text style size | `text-3xl` | 24px |
| `text-title` | text style size | `text-lg` | 16px |
| `text-body` | text style size | `text-md` | 14px |
| `text-label` | text style size | `text-ui` | 13px |
| `text-caption` | text style size | `text-sm` | 12px |
| `text-code` | text style size | `text-ui` | 13px |
| `text-page-title` | text style size | `text-3xl` | 24px |
| `text-page-title-narrow` | text style size | `text-2xl` | 20px |
| `text-panel-title` | text style size | `text-2xl` | 20px |
| `text-dialog-title` | text style size | `text-xl` | 18px |
| `text-control` | text style size | `text-ui` | 13px |
| `text-fine` | text style size | `text-sm` | 12px |
| `text-row` | text style size | `text-md` | 14px |
| `text-prose` | text style size | `text-md` | 14px |
| `text-comment` | text style size | `text-md` | 14px |
| `text-counter` | text style size | `text-md` | 14px |
| `text-note` | text style size | `text-ui` | 13px |
| `text-meta` | text style size | `text-ui` | 13px |
| `text-pill` | text style size | `text-sm` | 12px |
| `text-group-pill` | text style size | `text-ui` | 13px |
| `text-summary-figure` | text style size | `text-lg` | 16px |
| `text-pill-small` | text style size | `text-sm` | 12px |
| `text-door` | text style size | `text-xs` | 11px |
| `text-soon` | text style size | `text-xs` | 11px |
| `text-initials` | text style size | `text-2xs` | 10px |
| `text-initials-md` | text style size | `text-sm` | 12px |
| `text-fine-loose` | text style size | `text-sm` | 12px |
| `text-meta-loose` | text style size | `text-ui` | 13px |
| `text-card-line` | text style size | `text-ui` | 13px |
| `text-lede` | text style size | `text-md` | 14px |

## Text styles

| Style | Size | Line height | Weight | Tracking | On the scale |
| --- | --- | --- | --- | --- | --- |
| `text-display` | 24px | 1.3 | 600 | -0.01em | no |
| `text-title` | 16px | 1.5 | 600 | -0.011em | yes |
| `text-heading` | 15px | 1.47 | 600 | -0.008em | no |
| `text-body` | 14px | 1.6 | 400 | 0em | no |
| `text-label` | 13px | 1.54 | 500 | 0em | yes |
| `text-caption` | 12px | 1.34 | 400 | 0em | yes |
| `text-code` | 13px | 1.54 | 400 | 0em | yes |
| `text-page-title` | 24px | 1.3334 | 600 | -0.017em | no |
| `text-page-title-narrow` | 20px | 1.4 | 600 | -0.017em | no |
| `text-panel-title` | 20px | 1.4 | 600 | -0.012em | no |
| `text-dialog-title` | 18px | 1.4445 | 600 | -0.01em | no |
| `text-workspace` | 15px | 1.3334 | 600 | -0.008em | no |
| `text-empty-title` | 15px | 1.3334 | 600 | 0em | no |
| `text-control` | 13px | 1.5385 | 500 | 0em | yes |
| `text-fine` | 12px | 1.3334 | 400 | 0em | yes |
| `text-row` | 14px | 1.4286 | 400 | 0em | yes |
| `text-prose` | 14px | 1.5715 | 400 | 0em | no |
| `text-comment` | 14px | 1.5 | 400 | 0em | no |
| `text-counter` | 14px | 1.4286 | 500 | 0em | yes |
| `text-note` | 13px | 1.3847 | 400 | 0em | no |
| `text-meta` | 13px | 1.3847 | 400 | 0em | no |
| `text-nav-count` | 12.5px | 1.44 | 400 | 0em | no |
| `text-pill` | 12px | 1.3334 | 500 | 0em | yes |
| `text-group-pill` | 13px | 1.2308 | 600 | 0em | no |
| `text-summary-figure` | 16px | 1.375 | 600 | 0em | no |
| `text-pill-small` | 12px | 1.3334 | 500 | 0em | yes |
| `text-door` | 11px | 1.2728 | 500 | 0em | no |
| `text-soon` | 11px | 1.4546 | 500 | 0em | yes |
| `text-badge-count` | 9.5px | 1.4737 | 600 | 0em | no |
| `text-initials-xs` | 8px | 1.25 | 600 | 0em | no |
| `text-initials-sm` | 9.5px | 1.2632 | 600 | 0em | no |
| `text-initials` | 10px | 1.2 | 600 | 0em | yes |
| `text-initials-md` | 12px | 1.3334 | 600 | 0em | yes |
| `text-initials-lg` | 13.5px | 1.2593 | 600 | 0em | no |
| `text-fine-loose` | 12px | 1.6667 | 400 | 0em | yes |
| `text-meta-loose` | 13px | 1.5385 | 400 | 0em | yes |
| `text-card-line` | 13px | 1.3847 | 400 | 0em | no |
| `text-lede` | 14px | 1.4286 | 400 | 0em | yes |

## Off the scale

105 tokens, each listed at its value in `packages/tokens/scale-debt.json`, a list that only shrinks. Uses
off the scale are counted per file in `apps/web/scale-allowlist.json`.

| Token | Family | Value |
| --- | --- | --- |
| `text-dash-cell` | fontSize | 10.5px |
| `text-dash-axis` | fontSize | 11.5px |
| `text-dash-why` | fontSize | 13.5px |
| `text-dash-fig` | fontSize | 26px |
| `leading-dash-copy` | leading | 19px |
| `leading-dash-figure` | leading | 26px |
| `leading-dash-kpi-phone` | leading | 30px |
| `leading-dash-kpi` | leading | 34px |
| `tracking-dash` | tracking | -0.01em |
| `tracking-dash-title` | tracking | -0.006em |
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
| `radius-hair` | radius | 1px |
| `radius-bar` | radius | 3px |
| `radius-check` | radius | 5px |
| `radius-chip` | radius | 6px |
| `radius-segment` | radius | 7px |
| `radius-primary` | radius | 9px |
| `radius-lg` | radius | 10px |
| `radius-2xl` | radius | 14px |
| `size-badge` | size | 18px |
| `size-switcher-option` | size | 34px |
| `size-icon-compact` | size | 14px |
| `size-card-row` | size | 182px |
| `size-card-row-compact` | size | 166px |
| `size-row-compact` | size | 34px |
| `size-row-overview-compact` | size | 46px |
| `size-face-sm` | size | 22px |
| `size-glyph` | size | 10px |
| `size-bullet` | size | 6px |
| `size-sub-row` | size | 30px |
| `size-composer` | size | 42px |
| `size-stage-head` | size | 69px |
| `size-stage-head-comfortable` | size | 73px |
| `size-stage-head-first` | size | 55px |
| `size-composer-field` | size | 46px |
| `size-dash-cell` | size | 46px |
| `size-dash-leg-row-phone` | size | 26px |
| `size-dash-sp-name-phone` | size | 30px |
| `stroke-work-icon` | borderWidth | 1.75px |
| `stroke-tick` | borderWidth | 1.6px |
| `stroke-check-mark` | borderWidth | 2.25px |
| `stroke-icon-light` | borderWidth | 1.25px |
| `duration-collapse` | duration | 120ms |
| `duration-hover` | duration | 120ms |
| `duration-panel` | duration | 220ms |
| `duration-layout` | duration | 240ms |
| `duration-dash-morph` | duration | 280ms |
| `duration-dash-sheet` | duration | 260ms |
| `duration-module` | duration | 220ms |
| `duration-drawer` | duration | 260ms |
| `duration-page-delay` | duration | 70ms |
| `duration-calm` | duration | 120ms |
| `duration-dash-cross` | duration | 90ms |
| `duration-dash-swap-out` | duration | 90ms |
| `duration-dash-swap-in` | duration | 180ms |
| `duration-view-line` | duration | 240ms |
| `duration-view-out` | duration | 90ms |
| `duration-view-delay` | duration | 60ms |
| `duration-morph-out` | duration | 90ms |
| `duration-morph-delay` | duration | 40ms |
| `duration-morph-in` | duration | 180ms |
| `duration-draw` | duration | 260ms |
| `text-display` | text | 24px / 31.2px / -0.01em |
| `text-heading` | text | 15px / 22.05px / -0.008em |
| `text-body` | text | 14px / 22.4px / 0em |
| `text-page-title` | text | 24px / 32px / -0.017em |
| `text-page-title-narrow` | text | 20px / 28px / -0.017em |
| `text-panel-title` | text | 20px / 28px / -0.012em |
| `text-dialog-title` | text | 18px / 26px / -0.01em |
| `text-workspace` | text | 15px / 20px / -0.008em |
| `text-empty-title` | text | 15px / 20px / 0em |
| `text-prose` | text | 14px / 22px / 0em |
| `text-comment` | text | 14px / 21px / 0em |
| `text-note` | text | 13px / 18px / 0em |
| `text-meta` | text | 13px / 18px / 0em |
| `text-nav-count` | text | 12.5px / 18px / 0em |
| `text-group-pill` | text | 13px / 16px / 0em |
| `text-summary-figure` | text | 16px / 22px / 0em |
| `text-door` | text | 11px / 14px / 0em |
| `text-badge-count` | text | 9.5px / 14px / 0em |
| `text-initials-xs` | text | 8px / 10px / 0em |
| `text-initials-sm` | text | 9.5px / 12px / 0em |
| `text-initials-lg` | text | 13.5px / 17px / 0em |
| `text-card-line` | text | 13px / 18px / 0em |
