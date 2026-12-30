# D-389. Plus View lists every view type, the ones not built disabled with their release — amends D-377
*Amended by D-528: the Board groups by label too.*
*Amended by D-527: on a Board grouped by priority or a field, a card's Move to and the digits are its columns, not the statuses.*
*Amended by D-397: Timeline and Calendar are stored when the API is asked for them (`BUILT_PROJECT_VIEW_KINDS`); they stay disabled in the menu and out of the bar until the web ships them (`SHIPPED_VIEW_KINDS`).*

**Decided (the owner, 2026-12-10, on the coordinator's recommended defaults, decisions O1, O2, O3 and O5 of the views gap
report: points 2 and 5 below; the rest are the builder's choices within them, made with the views gap plan V0–V2 and an
expert review, for the owner to confirm).** The owner found views missing: no visible way to add, choose or make a view, Board not addable, and a "Calendar
Soon" tab on My work. On a project the views existed (D-377, D-379), but "+" was a bare 28px plus at the bar's end with its
name only in a tooltip, it opened a form rather than the types, and a project with no saved view read as a two-way List |
Board switch. D-377 and the views spec held that nothing says "soon": a type appears the day it ships. The only place
Calendar appeared was My work's disabled tab with "Soon", which broke that rule and promised no date.

**What changed.**

1. **+ View** is a labelled button, its plus and the word View, at the bar's end, as tall as a tab (48px to the touch on a phone). It opens a
   menu of the view types in the bar's order. List and Board make a view at once: personal, plain, named for the type so it
   never reads as the standard tab beside it ("My board", then "My board 2"; Turkish "Panom"), opened and put in rename,
   and the toast says only the person sees it, with Share, and says it again under the name the rename gives. New view…
   opens the form (name, type, who sees it, start from the current state), as "+" did.
2. **Types not built yet** (Timeline, Calendar; `UPCOMING_VIEWS` in `views/project-views.ts`) are listed in that menu only,
   disabled, with "Coming in 0.11" under the name. They stay reachable by the arrow keys, say `aria-disabled` and do nothing
   when chosen (the shared menu item with its reason, D-388). They are never tabs, never in the New view form and never stored: the API still
   takes only `BUILT_PROJECT_VIEW_KINDS`. The release is said in one constant, `UPCOMING_VIEWS_RELEASE`.
3. **A view's menu shows what is not the person's to do, disabled, with why**, instead of leaving it out: Rename and Delete
   of a shared view the person neither shared nor leads ("Only the person who shared it, the project lead or an admin can change it"), Move of a
   shared view ("The project lead or an admin orders shared views"; a view alone in its part offers no Move at all), Set as project default ("The project lead or an admin
   sets it"). The rules are the server's (D-377), unchanged. A guest and an archived project's readers keep the menu they had
   (Copy link), with no actions to explain.
4. **A project with only its standard views** says under the bar how a view is made ("Make a view of your own with + View…"), to whoever
   may make one, until the project has a saved view. It stays while a view is changed, so the controls never move under the
   pointer, and the once-only first-use note is not shown beside it. Demo projects get no seeded views: a seeded view would be
   data nobody made.
5. **My work** drops its disabled Calendar tab (O2). With one view it draws no tab row at all; Calendar's tab comes with
   Calendar. Board and saved views on My work stay a later step (O3). No standard view can be hidden per person (O5).
6. **The Board** (the plan's V2 named assignee and priority swimlanes for later; columns by person were chosen instead, as
   Linear's board groups, with no contract change) groups its columns by status or by assignee (`views/board-lanes.ts`) and has Sort, both in the address and
   a saved Board view's definition through the existing `group` and `sort` fields (v1, no contract change). A Board view
   that keeps a List's stage grouping opens by status. By person, Card options offers the status colour for a card's edge;
   how to move a card is said at the foot of Card options, as the toolbar has no room for it beside Group and Sort.
   **By priority** (2026-12-22, #2209, no contract change): `group=priority`, the grouping the List already keeps, draws a
   column per priority in the List's group order (Urgent, High, Medium, Low), No priority last, each head the List's
   priority group pill. A card carried to a column takes that priority through the item's one change (the settle, the
   conflict note, Undo); a card does not repeat its priority there, and Card options offers no priority colour for its
   edge, as it offers no status colour on columns of statuses. Hidden columns (D-464) are kept by the priority's own key.
   A Board link or saved Board view that already held `group=priority` opened by status before, and opens by priority now.

**Rejected.** Seeding example views on every demo project: data nobody made, and a reader cannot tell it from their team's.
Timeline and Calendar as disabled tabs in the bar: the bar's tabs open things, and a tab that never opens is the "Soon" tab
the owner objected to. Hiding the menu's unavailable actions (D-377's bar): a member then cannot tell a missing feature from a
right they lack. A new `boardGroup` definition field: the v1 `group` already holds `assignee`, and a field the API does not
know would be refused by every server not yet upgraded.

**Cost of reversing.** Take the upcoming entries and their reason line out of the menu and the reason items out of a view's
menu; the button keeps working with the built types. No data, address or server contract depends on any of it.
