# @purlay/tokens

The visual vocabulary. **`tokens.json` is the source**; everything in `src/generated/` is derived from
it and checked against it (`bun run tokens:check`). What this is, why, and what was rejected:
`docs/DECISIONS.md` D-97.

## Changing a value

1. Edit `tokens.json`.
2. `bun run tokens:generate`. It refuses an unsound file (with every problem listed), a pair of
   colours that is not readable in both themes (`src/pairs.ts` says which pairs and how much), and a
   value off the proportional scale that `scale-debt.json` does not name (D-387).
3. Commit the source, the generated files and `docs/design/tokens.md` together.

## The scale (D-387)

`tokens.json`'s `scale` block states each family's ladder: type on a 14px base and a 1.125 ratio, spacing
on 4px, radius, sizes, strokes and durations. A value is a step of it, or it is debt:

- **Use a primitive or a role.** A primitive is named by its step (`radius-2`, `text-ui`, `leading-5`,
  `size-control-m`) and never changes value. A role (`radius-md`, `radius-control`, a text style's size)
  is an alias of one (`"value": "{radius-2}"`); it is re-valued by pointing it elsewhere, never renumbered.
- **A value the scale lacks is not added by hand.** `scale-debt.json` lists the tokens off the scale at
  their values; `tokens:check` and CI's `scale:ratchet` refuse a new entry, and a value that moves away
  from its step. A move toward its step passes; when a value reaches the scale, remove its entry.
- **The design gate is provenance and accessibility only (D-401).** A raw value that bypasses the tokens,
  a place the scanner cannot read, and a contrast under 4.5:1 (text) or 3:1 (a ring, a boundary) fail
  `bun run design:check`, `packages/tokens/src/application.test.ts` and `tokens:check`, unless a named exception in
  `exceptions.json` covers the site, with its value, reason and the record that names it. Taste (an
  off-scale token's use, role misuse, proportion, a surface's step) is `bun run design:report`, which
  never fails.
- **Code that computes with a length** reads `lengthPx['space-14']` from this package, not a number.
- **An opacity is a token too** (`opacity-carried`, a share from 0 to 1 in hundredths): code sets it with
  `cssVar('opacity-carried')`, never a number of its own.

A token that **chat and Projects both read** is changed for both or neither. When only Projects should move, give
Projects a token of its own (`shadow-work-card`, `stroke-work-icon`) and leave chat's as it is (`docs/UX.md` §7,
Projects' finish). Navigation is one family for both (`nav-*`, D-437): the rail and the left menu read the same grounds.

A new **colour** needs a decision about contrast: add it to a pair in `pairs.ts`, or to `EXEMPT` with a
reason. A new **size** needs a binding in `src/emit.ts` (which Tailwind utilities it creates is a design
decision, not a guess from its name).

## The design system

The design system the seed came from (a claude.ai artifact) reads the same layout: every family is
`{ tokens: [{ name, value, usage }] }` and `type` keeps its `groups`/`styles` layout. Since D-387 the file
also has a `scale` block, three type families (`fontSize`, `leading`, `tracking`), an `opacity` family (version 6) and aliases in plain
families and text style sizes (`{radius-2}`); a re-sync has to teach the design system those, or hand it
the resolved values (`docs/design/tokens.md` lists them). This repository owns the file; do not edit the
two independently.

## Layers

| | |
|---|---|
| `src/schema.ts` | the shape |
| `src/model.ts` | soundness: weights, motion, themes, aliases, names, the scale's own rule; reports every problem at once |
| `src/scale.ts`, `scale-debt.json` | which tokens are off the scale, and the list of them that only shrinks (D-387) |
| `src/scale-audit.ts` | each use's value through its `var()` chain: raw, off the scale, another family's (D-387, D-401) |
| `src/scan.ts` | what the application writes as a class, a style and a drawn number, and what it cannot read |
| `src/provenance.ts`, `src/design-cli.ts` | the design gate and the measured report (`design:check`, `design:report`) |
| `src/exceptions.ts`, `exceptions.json` | the named exceptions, the only way past a hard gate (D-401) |
| `src/ratchet.ts`, `src/ratchet-cli.ts` | `bun run scale:ratchet <base>`: the debt list did not grow against the base branch |
| `src/docs.ts` | `docs/design/tokens.md` |
| `src/contrast.ts`, `src/pairs.ts`, `src/audit.ts` | readability, computed, and complete |
| `src/emit.ts`, `src/cli.ts` | the three generated files |
| `src/vocabulary.ts` | does a class build to a token (used by the design gate and `apps/web/src/styles.test.ts`) |
