# D-489. A list page's parts are tabs, and what narrows a part is the lists' filter — amends D-158, D-247, D-347

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2348, part of #2218).** Chat's list pages drew a page's
parts (the inbox's kinds, Saved's shelves) and a part's filter (All, Unread) as the same row of pills, one over the other;
Projects draws parts as underlined tabs. Open questions had two native selects for what every other list has a filter for. On a
phone the inbox's last kinds were cut off with nothing to say there were more.

**What changed.**

1. **Parts are tabs** (`ui/page-tabs`): inbox, Drafts and sent, Saved and Shared. Words on one line, the chosen one underlined, as a
   project's views. They are a `tablist` with one stop of Tab; ← → Home and End choose the tab they reach. Choosing one adds no
   step to go back over, and the focus stays on the chosen tab.
2. **What narrows a part is the filter** (`ListFilter`), at the right end of the tabs' line. Where both do not fit it goes
   under the line, and on a narrow window it always does.
3. **No name is cut short.** On a phone the tabs slide, and so does any filter wider than the column. The chosen one is brought
   into view, from the address on, and an edge with more past it fades over the last name in view (40px, wider than the room
   between two names). What a key reaches is slid clear of that fade, sideways only. A tab is pressed 44 high and at least 44 wide; its glyph is not drawn there. The sliding is one hook with
   Projects' views bar (`ui/sliding-strip`).
4. **Open questions' Show and Order are the filter** too (D-247's native select stays for a form's field), and an empty list says
   what was asked for.
5. **A question's quiet line** says its replies or *Unanswered*, the last reply, how long it has waited and its owner. On a phone
   it takes a second line where the owner's name needs one; the last reply is not drawn there, and a screen reader still hears it.
6. **Replies are not a warning.** The count of open questions and a thread's replies are muted ink; the warning colour is left
   for the question nobody has answered. A thread's `T` cap shows with the pointer or the focus on it.

**Amended 2026-12-29 (#2456).** Ideas' three views take the same component in place of a copy of its look. There each view is an
address worth a step back, so the page gives `PageTabs` a `link` and the tabs are a navigation of links with `aria-current`: each a
stop of Tab, opened in a new tab of the browser as any link, no `tablist`, the page drawing the view itself. The line, the look,
the sliding and the fade are one code. On a phone Ideas' glyphs go, as in Chat, and no name breaks over two lines.

**Rejected.** One component with Projects' views bar: its tabs are links to saved views, with menus, *N more*, dragging and
changes not yet saved, none of which a page's parts have; the two share the sliding and the look. The filter always on its own line: at a desk it moved every list down by its height. Wrapping the tabs on a
phone: two lines of underlined words, and the list lower still.

**Known limits.** All unreads and Followed conversations have no parts, so no tabs; Followed's All and Unread was this filter
already.

**Cost of reversing.** `ui/page-tabs`, the four screens that wrap their list in it, and Ideas' tabs.
