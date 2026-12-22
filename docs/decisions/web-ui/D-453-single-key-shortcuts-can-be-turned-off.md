# D-453. Single-key shortcuts can be turned off, one personal setting for every module

**Decided (the owner, 2026-12-20, with Fikirler, D-450).** The product binds letters and digits to actions in Projects (and, with
Fikirler, more of them), and has no way to turn them off. WCAG 2.1.4 (Character Key Shortcuts) asks that a shortcut of a single
character can be turned off, remapped or made to work only while its control has the focus; speech input and a keyboard that is
touched by accident are the people it protects.

**What changed.**

1. **One personal setting, "Single-key shortcuts"**, on by default, in the settings page's keyboard section and at the top of the
   shortcuts sheet (⌘/). It applies to **every module's** single keys, Projects' existing ones included (`I`, `D`, `C`,
   `1`…`9`, `J`, `K`) and Fikirler's (`Y`, `S`, `H`, `B`), not to Fikirler alone.
2. **Off means a letter or a digit does nothing** where it was a shortcut: no key badge is drawn, no `aria-keyshortcuts` is set,
   and the shortcuts sheet says single keys are off. Everything with a modifier, the arrow keys, Home and End, Enter, Escape and
   the page's own chords (⌘K, ⌘/) work as before. A field that takes a letter takes it in either state.
3. **It is the person's**, kept with their other personal settings and not the workspace's. Where it is stored is decided where
   the setting is built: if the existing preferences hold no free-form value, that is an API change, and its change says so before
   it starts.
4. **One gate.** Every module's single-key layer asks the same function whether a single key may run; no layer reads the setting
   itself.

**Rejected.**

- **Remapping:** the larger part of the guideline's options and none of it asked for; off is the smallest thing that conforms.
- **Only while a control has the focus:** it would turn most of Projects' keys (a row's `1`…`9`, `C`) into something else.
- **A setting for Fikirler alone:** Projects' keys have the same problem, and two switches for one concern would disagree.
- **A workspace setting:** the need is a person's hands and tools, not a team's policy.

**Cost of reversing.** Remove the setting and the gate's read of it; the keys are as they were. An hour, plus the stored value
if it needed a new place.

**Built (2026-12-22, the builder's choices within the owner's "decide yourself").**

- **Where it is kept: the browser, per person**, under `purlay.keys.single.<user id>`, beside the theme, the language, the
  alert sound and the sidebar's arrangement, every one of them a device's (D-41, D-98, D-195). The server keeps no free-form
  personal setting, so the account would have needed a column and a migration; the design's §5 already said "remembered on the
  device", and a person's hands and tools are the device's too (a phone's dictation, one laptop's keyboard). The key is not among
  those a sign-out forgets: it names nothing anybody wrote. No API change, no migration.
- **The gate** is `singleKeyAllowed` (`features/shortcuts/single-keys.ts`), handed to every layer by `useSingleKeys().allowed`,
  which reads the setting at the press; key caps and `aria-keyshortcuts` go through `shown`. A single key is one letter or one
  digit, so the Timeline's `+` and `−` and every key with a modifier are never the gate's.
- **Every layer found**, not only the two the decision named: Projects' screen and row keys and Fikirler's (with the review
  session's), My work's `M`, the Calendar's `N` and `T`, the Timeline's `T`, and chat's `T`, `R` and `E` on a message. A single
  key added later (chat's `F`, should it ever act outside its menu, or Fikirler's `B`, named in §1 but bound by no screen yet)
  reads the same `allowed`; there is no second place to ask.
- **Not the gate's: the keys of an open menu** (a status menu's digits, the priority menu's, a split button's), its own
  accelerators while it holds the focus, as the design's table has chat's `F` ("in the menu"). They are active only while their
  control has the focus, which WCAG 2.1.4 allows.
- **The shortcut list** opens on the switch, so one Escape still closes it; while single keys are off it lists only what works,
  and a row left with no key says "Off".
