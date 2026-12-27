# D-441. Projects loading and error states keep the screen's shape and say one thing

*Amended by D-447: the project's reads are asked for as its route is matched, so a cold load draws the project rather than a waiting shape, and the waiting head draws the places the overview's row already says.*

**Decided (the owner, 2026-12-19: fix group C of the Projects UI audit of 2026-12-18, F6–F8).** The audit measured three gaps
against UX §9 and §13. A project's screen loaded as eight table rows at the top of the page, with no head, views bar, toolbar or
summary, so the rows moved down about 420 px under a head that appeared from nothing (CLS could not see it: the skeleton was
replaced, not moved). Every Projects page shifted 0.0044 as the sidebar's Archived section was pushed down by the projects
arriving, and the item panel shifted a further 0.004–0.008 as its description, dependencies and mentions replaced one-bar
skeletons, two of three runs over D-369's CLS ≤ 0.01. The error states disagreed: the item route and the item opened on the
Overview drew a framed card with a secondary Retry, no Request ID and a 24 px gutter; the Overview's Retry was a second primary
beside New project; My work said "check your connection" for a server's failure.

**What changed.**
- **A screen loads in its own shape.** A project's screen (and the items with no project) draws, while it is read, its head as
  lines at their heights (crumbs, the title's line, the meta line), the real views bar and toolbar, the summary strip's frame,
  then the view's skeleton where the view will be. The head's lines are drawn as the head's places are (health, lead, due date,
  stage, progress), and the line under the views bar that says how a view is made stands while the saved views are read, for
  whoever may make one, as it will for a project with none. The item route (`/projects/i/:id`) draws the panel's shape beside a
  project's head and nothing under it until it knows the item's project and sends it there: the views bar, the toolbar and the
  rows are that screen's and appear in its waiting shape, rather than rows that would drop under them. A project opened with `?item=` draws the panel's shape too, and the panel
  that lands then does not slide in a second time.
- **My work loads in its shape:** the lede's figures as bars beside the workspace's day, the toolbar's search box, and in the
  list's frame its column names' band, the first group's heading and the rows.
- **A Markdown description waits for its renderer as the renderer draws it**, each paragraph a block with the renderer's gap,
  not an empty line between, so it does not lose a line's height when the renderer comes.
- **The item panel's sections wait in their shapes.** The description its heading and the room of an empty field; the
  dependencies their three groups by name, each a line; the mentions the empty note's frame, its words unseen holding its height.
  A description or a list longer than that still grows when it lands: its length is not known before.
- **A sidebar section under a list that waits waits with it** (`module-nav.tsx`, every module), and appears once the list has
  landed or failed; a folded section is drawn, its height does not depend on its rows.
- **One error state for a Projects screen's failure**, `WorkError`: what failed, why in the words of whose failure it was (the server's "Something
  went wrong on our side", the connection's only for a request that did not reach the server), Retry, and the Request ID where
  the server answered with one. Retry is the surface's primary unless the surface already shows one (the Overview's New project
  for a person who may make one, My work's New item), and then it is the secondary. The item route draws it in the page's own
  frame and gutter; the item opened on the Overview draws it in its marked section, not in a card within the section. The
  one-line failures inside a surface (the sidebar's list, the views bar's saved views, the panel's sections) keep their compact
  form with Retry; telling whose failure each was, with its Request ID, is left to its own change.
- **The waiting panel holds the keyboard on a phone**, where it covers the page as the panel does: a dialog, said as the item
  loading, with nothing under it reachable until the panel lands and takes the focus. Escape leaves it as the panel's Close
  would (to the project, or from an item's own address to the Overview), so a read that hangs holds no one; if the read fails,
  the page's title takes the focus.

**Measured** (`layout-shift`, 3 runs each, the preview world): before, at 1440 in English, every page shifted 0.0045–0.0144.
After, at 1440, every page and the panel shift at most 0.0065 in English and 0.0034 in Turkish, and at 390 at most 0.0024,
but for what is not known before the data:

- an empty project, which has no due day or progress, draws a shorter meta line: 0.0032 at 1440, 0.007–0.016 on a phone;
- a description longer than the emptiest form: up to 0.0065 at 1440, 0.026 on a phone, where the panel covers the page;
- a project with views of its own loses the hint under the views bar when they land: 0.0011–0.0111 at 1440, and up to 0.08 on a
  phone in one run of three. The hint stands while they are read because most projects have none, and would otherwise appear
  under every one of those instead.

The waiting meta line names its places in the reader's language, as the line will, so it wraps on a phone where the project's
does; the health pill and the stage wait as bars when the overview lands after the project.

**Rejected.** Changing the shared `ErrorState` (`ui/states.tsx`) instead: about thirty chat, settings and administration screens
draw it, and the audit was of Projects; those screens are left as they are. Reserving the sidebar's projects list a fixed
height: the number of projects is not known before they are read, so any height is wrong for most workspaces. Hiding the panel's
lower sections until the item's whole record has come: the sub-items are already known from the project, and holding them back
would show less sooner for the sake of a shift the shaped waits already remove.

**Cost of reversing.** Each part is local to its component (`project-screen.tsx`, `project-states.tsx`, `panel-host.tsx`,
`project-head.tsx`, `summary-strip.tsx`, `item-route.tsx`, `opened-item.tsx`, the panel's sections, `markdown-text.tsx`, `my-work-screen.tsx`, `use-view-bar.tsx`,
`module-nav.tsx`, `work-states.tsx`); no data, contract or token is touched.
