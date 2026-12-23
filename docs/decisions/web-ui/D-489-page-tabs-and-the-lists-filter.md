# D-489. A list page's parts are tabs, and what narrows a part is the lists' filter — amends D-158, D-247, D-347

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2348, part of #2218).** Chat's list pages drew a page's
parts (the inbox's kinds, Saved's shelves) and a part's filter (All, Unread) as the same row of pills, one over the other;
Projects draws parts as underlined tabs. Open questions had two native selects for what every other list has a filter for. On a
phone the inbox's last kinds were cut off with nothing to say there were more.

**What changed.**

1. **Parts are tabs** (`ui/page-tabs`): inbox, Drafts and sent, Saved, Shared and Updates. Words on one line, the chosen one
   underlined, as a project's views. They are a `tablist` with one stop of Tab; ← → Home and End choose the tab they reach.
2. **What narrows a part is the filter** (`ListFilter`), at the right end of the tabs' line. Where both do not fit it goes
   under the line, and on a narrow window it always does.
3. **On a phone the tabs slide.** No word is cut short but at the edge, where it fades; the chosen tab is brought into view, from
   the address on; each is pressed 44 high and at least 44 wide. The glyphs are not drawn there: with them the inbox's fourth tab
   ended at the edge and nothing said there was a fifth. The sliding is one hook with Projects' views bar (`ui/sliding-strip`).
4. **Open questions' Show and Order are the filter** too (D-247's native select stays for a form's field).
5. **A question's quiet line is one line**: its replies or *Unanswered*, the last reply, how long it has waited, its owner. On a
   phone the last reply is not drawn, and a screen reader still hears it.
6. **Replies are not a warning.** The count of open questions and a thread's replies are muted ink; the warning colour is left
   for the question nobody has answered. A thread's `T` cap shows with the pointer or the focus on it.

**Rejected.** The filter always on its own line: at a desk it moved every list down by its height. Wrapping the tabs on a
phone: two lines of underlined words, and the list lower still.

**Known limits.** All unreads and Followed conversations have no parts, so no tabs; Followed's All and Unread was this filter
already.

**Cost of reversing.** `ui/page-tabs` and the five screens that wrap their list in it.
