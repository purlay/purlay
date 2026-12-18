# D-437. Each product's places under its own door on the rail, one navigation family — amends D-376, D-379, D-390, D-400

*Amended by D-438: the rail is v0.14.0's layout again — the doors, a hairline, then the open module's places alone: chat's Inbox, Search, Mentions and Saved on a chat or core screen, Projects' Overview, My work, No project and Search on a Projects screen; no tray, no shared foot, no names under places on a phone, each place its own Tab stop, the rail's hover `nav-hover` and `nav-rail-hover` retired.*

**Decided (the owner, 2026-12-18: the rail sub-navigation design, its ten choices K1–K10 taken as recommended).** The rail
drew the products' doors and then chat's places (Inbox, Search, Mentions, Saved) whichever product was open, and Projects'
own pages (Overview, My work, No project) sat at the top of its sidebar. A person in Projects saw chat's places on the rail
and their own one column further. Measured on the demo in light, Projects' left menu stood on `work-nav-surface` `#e4e9f5`
against the rail's `#e5e9f4` (1.00:1): rail and menu read as one dark block, while chat's read as two tones (1.11:1); the
current row and the edges were a step darker than chat's. That fork was D-390's, made while the Projects page itself was
tinted, which D-400 then took back. The rail's hover in light was 1.02:1 on the rail: not seen.

**What changed.**

1. **Each door holds its places, one module open at a time (K2).** Under the open module's door its places stand on a tray of
   the left menu's ground (`nav-surface` with the `nav-border` hairline, K6), the door's tint (`nav-selected`) on its door. The
   other doors are folded. Chat holds **Search** and **Saved**; Projects holds **Overview**, **My work**, **No project** and
   **Search**, which opens the command palette (⌘K / Ctrl K, the same one, which finds work too; K4, K7). **Inbox** and
   **Mentions** sit at the rail's foot whichever module is open, as the core's **Updates** does where chat does not run (K3).
   The open module is the one whose screen is open; on a core screen (Settings) the first door's group is open and no door is
   marked. A door is current only on its module's screens.
2. **The manifest says it, the shell names no module (D-250).** A rail entry is a door (`door`), a place under it, a shared
   place at the foot (`shared`) or the palette (`opens: 'palette'`). A place may stand for other routes (`alsoOn`) and carry a
   count its module hands up: `railCounts` loads the module's count source, which `counter` and `counterSpoken` name.
   `paletteElsewhere` is gone. Which group is open and which place is current is one pure rule, `rail-model.ts`.
3. **Projects' sidebar drops the three rows (K5).** It holds the Projects and Archived sections, the Projects section heading
   the column a short step under the workspace's band. On a Projects screen exactly one place is `aria-current="page"`: the
   rail's. My work's and No project's counts are a small neutral chip at the place's corner (`work-nav-count` with `nav-ink`,
   ringed by the tray's ground) and are said as what they count (*4 open items*, *12 items*); none at 0, none while loading
   or after a failed read, never a stale number; a count that changes lifts by a hair and settles, as it did in the sidebar
   (MW4).
4. **One navigation family in both modules (K1).** The rail and the sidebar are chat's `nav-*` tokens in chat and in
   Projects: `work-nav-surface`, `work-nav-selected`, `work-nav-hover` and `work-nav-border` are retired. One value is new,
   `nav-rail-hover` (light `#dbe1f2`, the retired `work-nav-hover`'s own; dark `#1a1a1f`; midnight `#272745`), the rail's hover
   (K10). `work-nav-count` keeps its name: `nav-count` is already the counts' type token (`text-nav-count`), and one name for a
   colour and a type would collide. `pairs.ts`: the left menu's tone off the page (`MENU_FROM_PAGE`, 1.09:1) is held in light
   alone, since one family is 1.01:1 in dark, where the hairline parts them as it does in chat.
5. **Names under the places only on a phone (K8).** Beside a pointer a place draws its glyph, and its tip names it; below
   900 px the name stands under the glyph, where no tip opens under a finger. One name, clipped or drawn, so a screen reader
   hears it once (the `rail-place-name-on-a-phone` exception). On a phone the rail and the sidebar are one overlay, as before: a
   door keeps it open, a place closes it.
6. **The rail is one Tab stop (K9).** Tab enters on the current place (or the open door); ↑ ↓ walk the doors, the places, the
   foot and the person's menu, Home and End jump, and an arrow on the person's button walks on rather than opening its menu.
   A door says `aria-expanded` and `aria-controls`; its places are a group named for it. Focus on a place whose group folds
   away goes to its door. In the phone's drawer a door pressed keeps the drawer up and focus on that door, whether it opens
   its module's first page or the page the module was left on: the door is one element either way.
7. **Motion, 300 ms in the token lengths (K2).** When the open module changes, a copy of the old places and their tray, out
   of reach (`inert`, `aria-hidden`), lifts out over `duration-exit`; after `duration-page-delay` the doors slide to their new
   places (`duration-layout`), the tint from the door it was on (`duration-module`) and the new tray fades in on its door;
   once the old places are gone the new ones drop in (`duration-arrive`, `easing-enter`). A change that interrupts another
   starts from where things are drawn. Under reduced motion the old and new places fade over `duration-calm` (100 ms) and
   nothing slides.

**Rejected.**
- **Projects' family for both, or the two families kept** (K1): the owner asked for chat's; keeping two left the fork that
  made Projects' rail and menu one block.
- **Every module's places always open** (K2): with two modules the rail would hold ten places at once; the accordion keeps it
  at eight at most, the module the person is in at hand.
- **Inbox and Mentions under Chat's door** (K3): Projects' updates arrive there too, and they would be hidden in Projects.
- **The three rows kept in the sidebar as well** (K5): two current places for one page, and the same page listed twice.
- **A search page for Projects** (K7): `/find` has no cursor per source and no filters for work; the palette already finds
  work. A page is its own work, when the owner asks for it.
- **Names everywhere** (K8), **a stop per place** (K9), **the rail's hover left as it was** (K10).

**Cost of reversing.** The manifests' rail entries go back to one flat list and `paletteElsewhere`, the rail to one draw
without groups, tray or motion, and Projects' sidebar takes its `places` section and its counts back; the four tokens return
in `tokens.json` with their pairs, and `nav-rail-hover` goes. About a day, most of it the tests and the e2e pictures.
