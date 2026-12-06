# D-370. The web build's sizes are reported, not limited; runtime performance is the gate — amends D-49, D-196, D-365, D-367

**Decided (the owner, 2026-12-01).** "There is no such thing as a budget." The web build carried byte limits: 400 KB of
first-page JavaScript gzipped as a backstop (D-196), a bound of its own for the shell (264 KB, D-367 after D-365 and the
raises before it), one for each module's chunk and one for every lazy chunk of projects. Each feature that grew past one
needed a dated raise; the shell had 24 bytes left of its bound, and the limits were measuring weight, which a person does
not feel, instead of speed, which they do.

**What changed.**
- `bun run budget:web` (`scripts/budget-web.ts`) **reports every size and never fails on one**: the first page's JavaScript
  gzipped and raw, chunk by chunk, with the sources inside the largest when the build kept a source map; each module's entry
  chunk; and every other chunk that holds a module's code, found by its source map. The numbers stay in every CI run's log.
  `SHELL_BYTES`, `MODULE_BYTES`, `LAZY_CHUNK_BYTES` and the 400 KB backstop are gone, and with them the raises.
- **The first page's shape is still held**, because it is not a size: no module's code in the first page (D-250, D-277),
  no syntax-highlighting grammar there (D-36), one locale catalogue (D-41), the first page in one file and the push worker
  in one of its own (D-126, D-163), and a source map to prove the first of these. A server that does not run a module still
  never sends its code. `budget:web` fails for these only.
- **Runtime performance is the gate**, and keeps tightening: frame time and interaction latency in the browser
  (`performance.e2e.ts`, `projects-performance.e2e.ts`, D-369), cold load and first render (`budget:browser`), the API's
  latency (`budget:latency`) and memory (`budget:api`). D-49's rule for them stands: the line on a person's machine, a
  regression against main's runs on a hosted runner (D-227).

**Rejected.** Keeping the 400 KB backstop alone: it is still a byte limit, and a heavier first page that loads faster is a
better product than a lighter one that does not; cold load measures what the backstop stood in for. Dropping the shape
checks with the sizes: they hold the module platform's promise (D-250), not a weight.

**Cost of reversing.** Constants and their checks in `scripts/budget-web.ts`, and a bound to choose for every chunk again.
