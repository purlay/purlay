# D-487. One page head for Chat's list pages and Projects' — amends D-158, D-177, D-404

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2353, part of #2218).** A page named itself in two
ways. Chat's list pages had a 56px bar with a glyph, a 16px name, its line beside it, a hairline and a ground a step below the
cards; Projects' had a 24px name on the page itself. And on a phone Ideas and My work said their name twice, in the bar and
right under it.

**What changed.**

1. **One head** (`ui/page-head`): the name at 24 on 32 on the page, what it lists on its own line under it, what the page can do
   on the right. No bar, no hairline, no glyph. Inbox, Open questions, Drafts and sent, Followed, Saved, Search, Shared,
   All unreads and the core's Updates take it through `ListPage`; Ideas, My work and the Overview through `PageHead` and
   `PageTitle`; a new module's screen from its template.
2. **One place and one ground.** A list page starts 32 from the left and 28 from the top, on `table-page`, as Projects' pages
   do (D-404 left Chat's inset at 24). A channel keeps its own header and its 24px gutter: it is a conversation, not a list page.
3. **Open questions stands on the channel's line.** It is one of a channel's two views, and choosing a view must not move the
   choice. Both heads are laid out by one set of classes (`viewsLineClasses`), so the track has the same x and y in both; the
   name is centred on that line, 16px above the other pages' names, and the head holds still while the list scrolls.
4. **On a narrow window the bar says the name, once.** Chat's head becomes the bar and keeps its actions in it. A Projects page
   has the bar over it, so its heading stays for a screen reader and is not drawn, and the bar's words are hidden from one.
   There is one `h1` at every width, and on paper, which has no bar, it is drawn. The clipped heading is a named exception of the design gate (`page-title-under-the-bar`).
5. **What waits has the bar that comes.** While a screen's code loads on a narrow window, the stand-in draws the bar the screen
   will have, with the menu button in its place: a page's (`narrowBarClasses`), or a conversation's header for the routes a
   module names in `conversations`. Before, one 56px bar stood in for all of Chat's screens and Projects' and Updates had none,
   so the page moved when it came. This takes the place of the manifest's `waiting`; a page of Chat's now waits as three lines,
   as every other page does.

**Known limits.** On a narrower window a channel's own actions are wider than half the line, so its track stands left of Open
questions': with the sample channel, below 971px in Turkish (35px at 901) and below 998px in English (49px at 901). Open
questions for every channel counts them all: a count with more digits than the channel's makes its track wider.

**Rejected.**

- **Open questions' name at the others' 28 with the track alone lifted**: the name and the views are one line, and they
  would stand 16px apart on it.
- **Every page's name on the channel's line**: it moves Projects' pages, which were approved where they are.
- **The tinted ground under Chat's lists**: the white one is Projects', and the cards have their edge to stand by.
- **Ideas' and My work's actions inside a phone's bar**: two labelled buttons beside a name do not fit 360px in Turkish.

**Cost of reversing.** `ui/page-head` and `ListPage`; no stored value or contract depends on them.
