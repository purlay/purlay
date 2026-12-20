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
