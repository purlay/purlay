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
2. Only a **later** release, after the D-431 release is out, has the web write them: D-432 (sorts from the heads and
   multi-column sort) writes `sorts` and the keys status, assignee, estimate, edited and createdBy; D-433 (the column model
   and the Fields popover) writes `columns` on every List view it saves: the whole order and the changed widths.
3. **Once such a release is out, never roll the image back below the D-431 release** (v0.13.2 is the first that holds it).
   The release that contains D-433 is such a release, and D-432 ships in it too (it is not in v0.13.2): from it on, every List
   view saved holds `columns`, its whole order, even at the standard columns. Back to the D-431 release is safe: its web treats
   any view holding `columns` as one it cannot draw whole and opens it as the nearest view, with Save as new alone, so a List
   view the newer web saved is never saved over there, and nothing stored is lost or overwritten. Views no newer web saved
   (no `columns`) are read and saved there as before. Going back to any image from the D-431 release on is safe for the
   clauses D-431 added. The floor repeats at every extension of the contract: labels add a grouping (`label`) and a filter
   clause (`labels`), and once a web writes those, the floor is the release that let the API accept them.
4. A project's own fields (D-457) extend it again: a field is named `f:<field id>` in `columns`, `hidden`, a sort or the
   grouping, and filtered by the `fields` clause (an option, a person or none; Yes or No; Filled or Empty; a number's at
   least and at most; a day's past, this week, this month or none). The API that accepts them and the web that writes them
   (F6: the List sorted, grouped, filtered by a field and a field hidden, `hide=` and `field=` in the address) ship in **one
   release, v0.19.0**, so there is no release between them to fall back to. **From v0.19.0 on, the floor is v0.19.0**: an
   older API leaves every view that names a field out of the list, with the effects below. A view keeps a reference to a
   field deleted since, as it keeps one to a label: it is stored as written, the web passes it over without a word, and a
   Save there writes the view without it.
5. A Board's hidden columns (D-464) add the `lanes` clause: `hidden`, column keys, and `empty: 'hidden'`. **Its API and the
   web that writes it ship in the same release**, so that release is the floor from its first view saved with a column
   hidden: an older API leaves every view holding `lanes` out of the list, with the effects below. A key the view's grouping
   does not draw (a status removed since, a person's column under the status grouping) is stored as written and does nothing.
6. The List's calculations under its fields (D-457, F8) add the `calcs` clause: a field's `f:<field id>` to a calculation.
   **Its API and the web that writes it ship in the same release**, so that release is the floor from its first view saved
   with a calculation chosen: an older API leaves every view holding `calcs` out of the list, with the effects below. A
   currency field's sum is the default and is never written, so a view that only keeps it holds no `calcs`. A field deleted
   since, or one whose kind no longer offers the calculation, is stored as written: the List draws the field's default.
7. The wider filter, the second level of grouping and the calculations under built-in columns (D-542) extend it once for all of
   them: `any`, `start`, `makers` and `estimate` in the filter, a due day by a range's name, no label (`null` among the
   labels), today and next week of a date field, `subgroup`, and a built-in column's key in `calcs`. **The API that
   accepts them ships in v0.22.0, and no web before it writes one**, so from the first view saved with one **the floor is
   v0.22.0**: one set of clauses is written as the filter's own, never as `any`, so a view without an "or" does not need the floor for
   it. An older API leaves every other out of the list, with the effects below. A field's place and width among the List's
   columns (`f:<field id>` in `columns`) are no new clause: v0.19.0 and later read them, and open such a List view as the
   nearest one, with Save as new alone.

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
- **A rename or a duplicate of such a view answers `500 INTERNAL`.** Only a tab still open from the newer build can ask it, as
  that tab still shows the view. The older server rolls the change back, so nothing is changed, but it logs an error for each:
  expect them in the logs until the server is rolled forward or the tab is reloaded.
- A tab opened on the older build cannot read such a view: it is unreadable there and kept out of that tab's writes. A tab still
  open from the newer build reads it, but the older API no longer sends it.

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

Before choosing a target older than the release whose API accepts a project's own fields (D-457), the views that name one:

```sql
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition::text LIKE '%"f:%'
   OR definition -> 'filter' ? 'fields'
GROUP BY visibility;
```

The second query counts every shape of a field's clause, the number's bounds and the day's ranges too, as each is held
under `filter.fields`.

Before choosing a target older than the release with a Board's hidden columns (D-464), the views that hold them:

```sql
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition ? 'lanes'
GROUP BY visibility;
```

Before choosing a target older than the release with the List's calculations under its fields (F8), the views that hold
them:

```sql
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition ? 'calcs'
GROUP BY visibility;
```

Before choosing a target older than v0.22.0, the views that hold what D-542 let a view keep (a test runs this query against
each of them, `saved-views.integration.test.ts`):

```sql
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition ? 'subgroup'
   OR definition -> 'filter' ?| ARRAY['any', 'start', 'makers', 'estimate']
   OR definition #>> '{filter,due,kind}' = 'range'
   OR definition #> '{filter,labels}' @> '[null]'
   OR jsonb_path_exists(definition, '$.filter.fields[*].dates[*] ? (@ == "today" || @ == "next_week")')
   OR EXISTS (SELECT FROM jsonb_object_keys(definition -> 'calcs') AS key WHERE key NOT LIKE 'f:%')
GROUP BY visibility;
```

No rows: the rollback hides nothing. Any rows: roll back only to the release named above (the D-431 release for the first
query, v0.19.0 for the second, the D-464 release for the third, the F8 release for the fourth, v0.22.0 for the fifth) or later. If the older image
is unavoidable,
for example because a later release's migration must be undone by restoring a backup (ARCHITECTURE.md, step 6), expect the
effects above until the server is rolled forward. Do not edit the stored definitions by hand to make them readable; rolling
forward is the repair.
