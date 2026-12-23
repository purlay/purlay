# D-471. The interface is set in one cut of Inter, the variable one — amends D-110, D-362

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2218).** The product was set in two cuts of one
typeface. Chat, Settings, the sign-in and the setup used Inter's static cut, six files; Projects, the rail and the left menu
used its variable cut, two files, as Projects' approved design of 2026-11-30 has it. The variable cut's optical size follows
the type size, so a heading of one size was drawn tighter in Projects than in Chat, and every screen with the left menu fetched both cuts.

**What changed.**

1. **`font-sans` is Inter's variable cut** in every module. `font-work` is removed: it had become the same family under a second name.
   The Projects text styles read `font-sans`.
2. **The page sets `font-optical-sizing: auto` and no `font-feature-settings`.** `cv11` and `ss03`, which D-362 and Projects'
   design ask for, never drew anything: the subset files served, in both cuts, carry neither (their `GSUB` tables hold `calt`,
   `ccmp`, `dnom`, `frac`, `locl`, `numr`, `pnum` and `tnum`), and `calt` is on by default. No letter changes its shape by
   this. Kerning, smoothing and the type scale stay.
3. **The six static files are deleted.** Turkish letters come from the variable cut's Latin Extended file.

**What it costs.** Fonts on a first visit, cold cache:

| Screen | Before | After |
| --- | --- | --- |
| A channel | 429 kB, 10 files | 250 kB, 4 files |
| Projects | 291 kB, 5 files | 207 kB, 2 files |
| The sign-in | 201 kB, 7 files | 228 kB, 3 files |

The sign-in has no left menu, so it fetched only the static cut and now takes 27 kB more. The next screen needs that file anyway and finds it in the cache.

**Rejected.**

- **The static cut everywhere.** It would undo the approved look of Projects' titles, which rests on the optical size.
- **Keeping `font-work` as an alias.** Two names for one family is how the two cuts drifted apart.
- **A smaller subset of the variable files.** First rejected as a build step for fonts, for a saving on one screen. Both reasons
  were wrong, and it was done the same day: see the amendment.

**Amended 2026-12-23: the Turkish letters have a file of their own.** Every screen in Turkish fetched Latin Extended's 134 kB for
six characters: Ğ ğ İ Ş ş ₺ (ı ç ö ü and â î û are in the Latin file). `inter-variable-turkish.woff2` holds those six in
4.9 kB, with both axes, so they are drawn as before. Latin Extended is still served, and fetched when a page holds one of its other letters.

- **The ranges must not overlap.** Chromium fetches every face whose `unicode-range` has a letter on the page, so while
  `latin-ext` still named the six (and ı) it fetched both files. Inter's large file therefore takes the range `latin-ext-rest`.
  `tokens.e2e.ts` holds it: a page of Turkish letters fetches the Latin file and this one, nothing else.
- **What it saves.** Fonts on a first visit in Turkish, after this decision and then after the amendment: a channel 250 → 121 kB, Projects
  207 → 78 kB, the sign-in 228 → 99 kB.
- **How the file is made**, once, and again only if Inter's version changes (no build step), with fontTools 4.60.2, from the file served:

  ```sh
  python -m fontTools.subset apps/web/public/fonts/inter-variable-latin-ext.woff2 \
    '--unicodes=U+011E-011F,U+0130,U+015E-015F,U+20BA' '--layout-features=*' \
    --flavor=woff2 --output-file=apps/web/public/fonts/inter-variable-turkish.woff2
  ```

- **Its licence** is Inter's, the SIL Open Font License 1.1 (`public/fonts/OFL.txt`). It allows a modified version under the same licence, and
  Inter reserves no font name, so the family keeps its name.

**Cost of reversing.** One family in `tokens.json`, one line in `index.css`, and the six files from the history.
