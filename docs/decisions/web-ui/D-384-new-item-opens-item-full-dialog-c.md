# D-384. New item opens the item in full in a dialog, C stays the quick line — amends D-380

**Decided (asked by the owner after v0.10.0, 2026-12-08; to be confirmed on the screenshots before merge).** On a
project's screen the toolbar's New item opened an add row that takes a title only (D-380). The owner asked for New item to
open a detailed creation dialog instead, and for the quick ways of adding to stay as they are.

**What changed.**

1. **The toolbar's New item, and its menu's kinds, open the New item dialog** (`new-item-dialog.tsx`) on that project and
   that kind: Title, Description (written formatted, D-383), Project, Type, Status, Assignee, Due, Priority and, for work
   that is no container, its Place (the current stage unless another is chosen). The empty project's New item does the same.
   The split, its remembered kind and its one Tab stop are as D-380 has them; the kind chosen opens the dialog on it.
2. **Create**, the one primary, makes the item and closes after Created has shown, as before. **Create and add another**
   (secondary, ⌘/Ctrl Enter) makes it and keeps the dialog with its project, type and choices, emptying the title and the
   description.
3. **Only what the person chose is sent.** The project's first open status, nobody, no date and no priority are the
   server's own and are not sent; the start and the estimate are not in the dialog, because the create request has no field
   for them (adding one is an API change, not made here).
4. **The quick ways stay**: C on a project's screen, the palette's New item and a row's or a stage's add line open the add
   row as before, on the remembered kind.

**Rejected.**

- **Create, then a second request for the start and the estimate**: two writes for one press, and a half-made item when the
  second fails.
- **New item opening the add row and a separate "More fields" link**: the owner asked for the button itself.

**Cost of reversing.** Point the toolbar's New item back at the add row in `project-screen.tsx`; the dialog stays the
Overview's.
