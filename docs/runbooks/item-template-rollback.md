# Runbook: rolling back across a wider item template

What an item template holds is one versioned document (`ItemTemplateDefinition`, `v: 1`, D-516), and an API reads only what it
knows. v0.21.0 is the first release with templates: going back past it is [its own runbook's](migrations-0.21.0.md#going-back),
which deletes them. This page is for a later release that lets a template hold more, as
[saved-view-rollback.md](saved-view-rollback.md) is for saved views.

**The floor.** Once a release has written a template with a clause the one before does not know, that release is the floor. API and web
ship in one image, so a release may accept a clause first and a later one write it: then the floor is the first of the two. A
clause this version ignores cannot be added: the contract takes no property it does not name.

**Below the floor** nothing is deleted or changed in the database, and going forward again brings everything back. Until then a
template with the new clause:

- is still listed by its name, but opening, renaming or using it answers `409 ITEM_TEMPLATE_UNREADABLE`; it can be deleted;
- of another version (`v: 2`) is not listed either, while its name stays taken (`409 ITEM_TEMPLATE_NAME_TAKEN`), it counts
  toward the 50, and every new order is refused (`409 ITEM_TEMPLATE_CHANGED`), as it names only what is listed.

**Before going back**, count them; the release that adds a clause adds its query here:

```sql
SELECT count(*) FROM project_item_templates WHERE definition ->> 'v' <> '1';
```
