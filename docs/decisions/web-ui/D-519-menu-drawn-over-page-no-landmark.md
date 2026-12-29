# D-519. A menu is drawn over the page, in no landmark

**Decided (#2078).** Every menu is drawn in a layer at the end of `body`, so axe's `region` rule, a best practice outside the
WCAG tags, reports each open one. It stays there, and the rule is not asked of a page with a menu open.

**Why.** A landmark is a part of the page a screen reader's user goes to by its name. A menu is not one: it takes the focus as it
opens, Tab does not leave it, it is gone once the focus or a press goes elsewhere, and it is named by its button or its column.
Nobody reaches it by landmarks, and nobody can overlook it, which is what the WAI-ARIA practices give as the reason to keep
content in a landmark. axe itself leaves dialogs out of the rule (`regionMatcher: 'dialog, [role=dialog], [role=alertdialog],
svg'`, axe-core 4.14) and has no such line for `role="menu"`. Measured on the List: the status, the row's context menu and the
toolbar's menus, one `region` finding each, the focus in the menu each time.

**Rejected.** *Drawing each layer in the landmark of what opened it:* one status menu opens from a cell and from a pill, and a
menu of the sidebar would land in a `<main>` that a narrow window hides while the sidebar is open. *A landmark round every
layer:* a region that comes and goes in the list of landmarks, leading to what already has the focus. *Turning `region` off
everywhere:* it holds the page itself, where the rule is right.

**Cost of reversing.** A container for each menu, chosen at every place one is opened from.
