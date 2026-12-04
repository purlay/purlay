# D-376. Modules declare their sidebar in the navigation registry, and the shell draws every level — builds on D-250, D-364

**Decided (the owner, 2026-12-04).** The approved left menu (left menu v1, 2026-12-03, all twelve recommendations) gives a
selected project a sidebar level of its own: "‹ Projects", the project's header, which switches project, then the project's
pages. Until now each module drew its own sidebar: the manifest's `sidebar.load` was a component of the module's chunk, and the
shell only placed it. With levels, a back row, a switcher, folds, one Tab stop per level and interruptible motion, every module
would wire the same parts again, and the keyboard and focus rules would drift between them. The owner chose the declarative
alternative (decision 12) over shell-exported parts.

**What changed.**

1. **One navigation registry.** `apps/web/src/modules/navigation.ts` holds the types a manifest declares its sidebar with and the
   pure rules the shell reads it by: levels (a root and any number of context levels), sections (a label, a fold, one action,
   static pages or rows the module hands up), pages (a route, its query, the routes it also stands for, a count), and
   `placeOf` (the route decides the level), `currentPageOf` (exactly one current place), `walk` (the arrows) and `findOptions`
   (the switcher's find, Turkish-aware). Types and pure functions only: a manifest imports it.
2. **The manifest declares, the module's chunk supplies.** `ModuleManifest.sidebar` is `{ levels, source, head? }`. `source` is a
   component of the module's chunk (as `paletteSource` is) that hands up what only its data knows: counts, rows, the open
   context's header and the switcher's choices. `head` is unchanged (Projects' New item). The old `sidebar.load` is gone.
3. **The shell draws it all, for every module, the same way** (`features/shell/nav-levels.tsx`, `nav-switcher.tsx`,
   `roving.ts`, `nav-motion.ts`, `sidebar-head.tsx`): the stage the levels stand in, the back row, the context header and its
   switcher, folds remembered per person, one Tab stop per level with ↑ ↓ Home End → ←, the focus rule, Hide sidebar (⌘\), and
   every transition on `transform` and `opacity`. The shell names no module: `sidebarModule` no longer asks for chat by id
   (on a core screen the first running module with a door decides, in the registry's order).
4. **The route decides the level.** An address under a context's route opens that level, so a reload, a deep link, Back and
   Forward and a notice agree. The one level change that is not a navigation is the peek (Back keeps the page), and it is never
   written to the address. List and Board stay `?view=` addresses.
5. **The menu grows by declaration.** A page that is not built is not declared, so no row says "soon"; Timeline, Calendar, saved
   views and the workspace's Workload, portfolio timeline and My time are added in the release that builds them.

Chat keeps its own lists, drawn by the shell's first frame as `MODULES.md` §11 measured (the lists in a lazy chunk saved 2% of
the shell for a layout fallback). It declares no levels; its sidebar moves onto the renderer when it is next touched, its sections
mapping one to one. Until then it shares the band (Hide sidebar) and the module switch's motion.

**Rejected.** Keeping `sidebar.load` and exporting the shell's parts (level stack, back row, header, roving list, transitions) for
each module to assemble: less change now, but every module repeats the wiring, and the keyboard and focus rules become each
module's to get right. A route segment per page (`/p/:id/board`) instead of `?view=`: it needs redirects and changes saved
views' addresses (G7.8) for no gain.

**Cost of reversing.** Moving back to module-drawn sidebars means each module's chunk takes the renderer's parts again and
`ModuleManifest.sidebar` returns to a loader; the declaration of Projects (one block in its manifest) and its source (one
component) would be folded into a component. No data, address or server contract depends on it.
