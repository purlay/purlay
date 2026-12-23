# D-470. The keyboard's focus colour is one in every module and theme, the one Projects uses — amends D-318, D-401, D-467

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2218).** The product had two focus colours. Chat,
Settings, the sign-in and the setup drew `focus-ring`: `#5479dd` in light and, in midnight, a pale `#c4c4d8`. Projects, the rail and the left menu drew `work-focus`, which the owner approved with Projects' focus on
2026-12-01: `#2563eb` in light, `#6f8fe8` in dark and midnight. One Tab from the left menu into a channel changed the ring's
colour, and in midnight it went from blue to near-white.

**What changed.**

1. **`focus-ring` takes Projects' values**: light `#2563eb`, dark `#6f8fe8` as before, midnight `#6f8fe8`. No component changes.
   The ring's width and its place are as they were; only its colour is one.
2. **`composer-focus` is removed**, with its contrast row and the `composer-focus-edge` exception, as D-467 said it would be:
   nothing has drawn it since.
3. **A ring drawn over a control's own accent fill** cannot be this colour, which in light is the fill's own. Those controls
   take `focus-on-fill`, as D-380 has filled buttons do.

**What it costs D-318.** The owner had set `#2563eb` aside for the ring in November, as loud beside the quiet surfaces, for a
calmer blue. The approval for Projects came after it and is on every Projects screen, the rail and the left menu; two blues for one
meaning is the worse of the two. The light ring gains contrast by it.

**Rejected.**

- **Projects takes `#5479dd`.** It would undo an approved look on more screens than this changes, for a lower contrast.
- **Midnight keeps its pale ring.** The left menu beside it is already blue there, so the two would still meet on one screen.
- **Removing `work-focus` in the same change.** It is now an alias in all but name, and is used in Projects' styles and tests in
  many places. It goes in a change of its own that moves no pixel.

**Cost of reversing.** Two values in `tokens.json` and the generated files. The removed `composer-focus` would come back only
with D-467 undone.
