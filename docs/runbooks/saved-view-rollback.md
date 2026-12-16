# Runbook: rolling back across the saved-view contract of the List table

What happens to saved views when a server goes back to an image older than the release that widened their definition
(D-431: `sorts`, `columns`, the stored sorts and groupings of their own), and the order releases must follow so that it never
matters. The general procedure stays in [ARCHITECTURE.md](../ARCHITECTURE.md#11-deployment) ("Upgrading and rolling back");
this page adds what is particular to saved views.

## Release order

API and web assets ship in **one image** ([DEPLOY.md](../DEPLOY.md)), so there is no "roll the web back first": going back
moves both together. The order is therefore by release, not by process:

1. The release with D-431 widens what the API accepts and what the web reads. Its web writes none of the new clauses, so a
   rollback below it changes nothing a person sees.
2. Only a **later** release, after the D-431 release is out, has the web write them (sorts from the heads and multi-column
   sort; the column model and the Fields popover).
3. **Once such a release is out, never roll the image back below the D-431 release.** Going back to any image from the D-431
   release on is safe for saved views: it reads every clause a later web writes.

## What a rollback below the D-431 release does, once views hold the new clauses

The release has no migration, so the older image starts on the same database. Nothing is deleted, and the stored definitions
are not touched. The older API does not read a definition it does not know, and the effects are:

- **The view is left out of the list** for everyone who could see it. A default that names it reads as none, so the project
  opens on the next default, or on List.
- **Reordering that part fails every time:** `409 SAVED_VIEW_CHANGED` for that person's own views, or for the project's shared
  views if a shared one is hidden. The order a person sends names only the views they see, and the server requires every row of
  the part.
- **Hidden views count toward the limit** of 50 per part (`409 SAVED_VIEWS_LIMIT` sooner than the bar suggests).
- **Their names are still taken** (`409 SAVED_VIEW_NAME_TAKEN` for a name nobody can see).
- A tab left open from the newer build reads such views as unreadable and keeps them out of its writes.

Rolling forward again to the D-431 release or later brings every hidden view back exactly as it was stored.

## How to see whether a rollback would hide views

On the database, before choosing a rollback target older than the D-431 release:

```sql
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition ? 'sorts'
   OR definition ? 'columns'
   OR definition ->> 'group' IN ('priority', 'due')
   OR definition ->> 'sort' IN ('status', 'assignee', 'estimate', 'edited', 'createdBy')
GROUP BY visibility;
```

No rows: the rollback hides nothing. Any rows: roll back only to the D-431 release or later. If the older image is unavoidable,
for example because a later release's migration must be undone by restoring a backup (ARCHITECTURE.md, step 6), expect the
effects above until the server is rolled forward. Do not edit the stored definitions by hand to make them readable; rolling
forward is the repair.
