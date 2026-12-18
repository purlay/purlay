# D-379. Projects' views move to a bar above the tasks; the sidebar's project level is dropped — amends D-376

*Amended by D-437: Overview, My work and No project are places under Projects' door on the rail; the sidebar at the workspace's level holds the projects in use and the archived ones.*

**Decided (the owner, 2026-12-04).** D-376 gave a selected project a sidebar level of its own ("‹ Projects", the project's
header with its switcher, then List and Board), and the project's head showed a compact List | Board switch only where the
sidebar's pages were not drawn. The views design (views-v1, the 1701 set in the design archive, spec §1 V5 and V16) moves a
project's views to a tab bar above its tasks, beside the saved views they grow into. With the views gone from it, the
project's level would hold one line the page's head already shows and an empty body behind a drill-in, so the owner chose to
drop it.

**What changed.**

1. **The sidebar stays at the workspace's level.** Projects' sidebar is Overview, No project, the projects in use (a fold,
   `+` New project) and the archived ones (folded). A project's row is a plain link to its screen, and it is the current
   place (`work-nav-selected` tint, semibold, `aria-current="page"`) while that project is open, whatever the query: a view
   chosen (`?view=`) or an item open in the panel (`?item=`).
2. **Currency is the registry's, never a module's.** `isCurrentRow` in `modules/navigation.ts`: a row is current when the
   address is on the row's route and carries every one of the row's params. A page is current on its route.
3. **The level machinery is gone**, since Projects was its only user: context levels and `placeOf`, the back row, the context
   header and its switcher (`nav-switcher.tsx`), the peek, the level-change motion and its four `duration-level*` tokens, a
   row's `opens`, a page's query (`search`), the drawer's 300 ms wait after a project, and the source's header, switcher
   choices and `place`/`switching` props. → and ← in the list now only unfold and fold. The registry itself stays as D-376
   set it: the manifest declares the root's sections, pages and rows, the module's source hands up its data (counts, rows,
   `prefetch` on a row hovered or focused), and the shell draws (`features/shell/module-nav.tsx`).
4. **The views bar owns the views at every width** (`features/projects/views/view-bar.tsx`, UX §2). `viewsInSidebar` and the
   head's compact List | Board switch are gone: the bar holds the standard views, the project's shared views and the person's
   own, its menu, N more, + and Modified · Reset · Save view, as the views-v1 spec and plan G1.V draw them (built in G1.V.2).
   A saved view's state is one codec for the address and its versioned definition (`views/view-state.ts`): the address holds
   only what differs from the view, and a definition of a version the build cannot read opens as its kind and is never saved
   over.
5. **Routes are unchanged.** A project's address and `?view=board` are what they were (`?view=` also names a saved view by its id); a saved link, a notice and the
   palette open the same places.

**Rejected.** Option B of the spec: keep a header-only project level ("‹ Projects" and the project's header with its
switcher). It costs a drill-in for a line the page's head already shows and leaves the level's body empty; the spec weighs
it worth it only if project pages of the sidebar's own (Activity, Settings) were coming soon.

**Cost of reversing.** Bringing the level back means restoring the context levels, the back row, the header and switcher, the
peek and their motion and tokens from the history of D-376 (one renderer, one source, one manifest block), and choosing again
who owns the views at which width. No data, address or server contract depends on it.
