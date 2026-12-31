# D-457. Project fields: typed fields a project defines, each value a row of its own — amends D-364, D-366, D-431

*Amended by D-523: two shipped templates carry fields, and a template's field names are held to the `name` format (point 14).*
*Amended by D-527: an item is made with its fields' values too (`fieldValues` on the create request); on a Board by a field, Move to and the digits are its columns.*
*Amended by D-545: the Fields popover lists the fields among the columns, in the view's order, not apart; the "+" offers hidden columns before a new field.*
*Amended by D-543: a field's column moves among the List's own and takes a width, by the one column menu.*
*Amended by D-542: a date field's quick ranges are `past`, `today`, `this_week`, `next_week` and `this_month`, and `calcs` also names built-in columns.*

**Decided (the owner, 2026-12-20: the customisation road map's first wave).** The projects plan left custom fields out (the
spec's decision 16 and §6.22, D-366's point 9): every field a team adds is a column every view, filter, export and template
must carry. Comparing Purlay with the tools teams leave for it, the owner found the product's own shape too narrow to run a
team's work on (a customer, a contract value, a review date, "needs legal" have no place but the title or a label), and lifted
that rule: a project defines its own fields in the first wave. Automation stays a permanent non-goal (§6.22, `PRD.md` §6). This
is the data model, the limits, the rights and the contract; the API comes in the pull request after the migration, the web
after it.

**What changed.**

1. **A field is a project's**, as its labels are (D-439): a name of 1 to 40 characters, unique in the project by the one folding
   of a project's names (`savedViewNameKey`: Turkish İ, I and ı are one letter), a kind, and a place in the project's order.
   Workspace-wide fields are not in this wave (rejected below).
2. **Nine kinds**, fixed when the field is made (a kind is never changed: a value of one kind means nothing in another; a field
   is deleted and made again instead):
   - `text`: one line, 1–200 characters (an item's title's bound; long writing is the description), no control characters.
   - `number`: a value of at most 11 digits before the point and 4 after (`NUMERIC(15,4)`, so every value a JSON number
     carries comes back as it was sent: 15 significant digits). How it is shown is the field's: `plain`, `percent` (the value
     is the number shown, 45 is 45 %) or `currency` with an ISO 4217 code of three capital letters, and 0–4 decimals shown.
     The code is one the server's runtime names (`Intl.supportedValuesOf('currency')`), asked where it is written; browsers
     offer no code outside it and may offer fewer, so the contract's schema asks the shape alone and a code stored before is
     read and kept. The format and the decimals may change; the values do not.
   - `date`: a day, `YYYY-MM-DD`, as an item's due day (no time, no zone).
   - `select`: one option; `multi_select`: options in an order, each once. Options are the field's: a name of 1 to 40
     characters unique in the field by the same folding, a tone of the eight a status has (`STATUS_TONES`, as labels), a place;
     at most 50 a field.
   - `person`: a member of the workspace who may be given work (`isAssignable`), checked when it is written.
   - `checkbox`: ticked or not.
   - `url`: an absolute `http` or `https` address of at most 500 characters, with nothing a name may not hold.
   - `email`: an address of at most 254 characters (RFC 5321's bound), of the shape the contract's `email` format checks.
3. **Limits.** At most **8 fields a project** (`FIELDS_PER_PROJECT_MAX`, the owner's answer of 2026-12-21), counted under
   the project's row. Eight because the snapshot carries every value of every item (point 7). On the volume project of 5 000
   items, every item holding a value in each field: eight fields of mixed kinds with texts of about forty characters stay
   within its 600 KB gzipped ceiling (about 390 KB, with labels and links); with every text at its 200 characters, eight mixed
   fields are about 670 KB and eight texts about 1.9 MB, where twenty mixed fields were about 1.5 MB and twenty texts 4.3 MB.
   So: about 392 KB with realistic data, about 1.9 MB at the worst. The worst is accepted and measured (the volume test prints
   it), not refused by the server (the owner and the coordinator, 2026-12-21). Loading the values of only the fields a view
   shows, when it shows them, comes with the web's field screens in v0.20 or right after (#2102), and raises the limit with
   it. Eight also fits every saved view (32 columns, D-431's `SAVED_VIEW_COLUMNS_MAX`, the List having eleven of its own with
   Labels). 50 options a field (`FIELD_OPTIONS_MAX`); a multi-select item may tick every one.
4. **The data model: a definition table, an option table, and a value a row** (option B of the road map; A and C rejected
   below). `projects/0031`:
   - `project_fields` (`name`, `name_key`, `kind`, the number's `number_format`, `currency`, `decimals` as columns of their
     own, held by CHECKs to the number kind, `position`, `created_by`), under the project by `(workspace_id, project_id)`.
   - `project_field_options` (`kind`, `name`, `name_key`, `tone`, `position`), under its field by
     `(field_id, workspace_id, kind)`, so only a select or a multi-select of the same workspace has options.
   - `work_item_field_values`: one row an item and a field for the kinds with one value (`text`, `url`, `email` in
     `text_value`; `number_value`; `date_value`; `user_id`; a `checkbox` row is "ticked", with no value column, and no row is
     "not ticked"). The row carries its field's `kind`, and its key to the field is `(field_id, project_id, kind)`, so a CHECK
     holds which column a kind fills: a number in a date field, or two values in one row, cannot be stored whatever the code
     does.
   - `work_item_field_choices`: the options an item ticks of a `select` or `multi_select` field, one row each, in order
     (`position`), keyed to the field by kind and to the option by `(option_id, field_id)`, so an option of another field is
     unrepresentable; a `select`'s only place is 0, so the database holds it to one option.
   - Every value row names its item three ways, as an item's labels do: by the item's workspace, by the item's project
     (`(work_item_id, project_id)`), and by its field's project, so a field of another project or workspace cannot hold a value
     of this item, and an item cannot leave its project with that project's values. Every key leads with a column an index
     leads with (the `0009` rule).
   - An empty value is no row: `null` clears a field, an empty string is refused, `[]` clears a multi-select.
5. **Rights**, the server's. Making, renaming, re-formatting, reordering and deleting a field, and its options, is the project's
   lead's, or an owner's or an admin's (`projects.delete-any`): a field and its options change every item at once, as a
   label's rename does. A value is set by whoever may change the item (any member; a guest reads, D-371), and nothing of an
   archived project changes.
6. **A value is part of its item.** It is given on the item's change (`fieldValues`, by field id, only the fields named; `null`
   clears) and checked there against its field's kind at the boundary: a number off its bounds or with more than four
   decimals, a day that does not exist, an address that is not one, an option of another field or a deleted one, a person who
   is not a member, a field of another project, each `400` on `fieldValues`. A change of a value moves the item's `updatedAt`
   and `updatedBy`, so a guarded change against an older reading is refused and the conflict names it; a value given as it
   already is changes nothing.
7. **Snapshot.** The project's fields with their options once, in order; on each item that has a value its `values`, keyed by
   the field's place in that list, each value compact: an option by its place among its field's options, a person by id, a day
   as text, a tick as `true`. Read in one statement each for values and choices (never one an item). The fields and options
   are hashed into the validator in the items' own statement, with when each was made and the transaction that wrote it, so a
   field or option made, renamed, reordered or deleted, or made again with a deleted one's id, answers `200`. The values are
   not hashed: a value changes only with its item's change (point 6), which writes the item's row, and each item's row is hashed
   with the transaction that last wrote it, so two changes in one millisecond are two. The one other way a value goes is the key
   to its person (`ON DELETE CASCADE`): an account is anonymised, never deleted (D-256), so nothing in the product deletes a
   `users` row; a path that ever did would have to stamp the items whose person values it removes. Hashing the values read every value of
   the project on each unchanged answer, about 9 ms of 22 at the volume project.
   Budget: the volume project of 5 000 items with labels, every item holding a value in each of the eight fields a project may
   have, stays within the snapshot's 600 KB gzipped ceiling with texts of about forty characters (measured in the API's pull
   request: about 390 KB); the longest texts in every item pass it (point 3).
8. **A move to another project, or out of every one, takes the item's values off in the move's transaction**, as its labels
   (D-439): a field is its project's, and the database would refuse the move otherwise. The same change may give the
   destination's values.
9. **A field or an option deleted** takes its values off every item by the key, and cannot be undone; the items' times stay
   (the field went, nobody changed the item). The trail records it. *Amended (#2179):* no change of a field is broadcast, so an
   open editor may still offer a deleted option. A choice the server refuses for that is said in one sentence and the choice
   opened again over what is left; a multi-select's other ticks are saved.
10. **A person's value** names the person, not the work: it stays when they leave the workspace and after their erasure, naming
    the anonymised account (D-256), as `createdBy` does. Only an assignment means "who does it" to the product (My work,
    notices); a field's meaning is the team's. *Amended (#2179):* a field's cell and the item panel name one who left, faded
    and said to be a former member (`ProjectDetail.formerPeople`: the public projection of those a field's value names, an
    erased account as the deleted user only). No picker offers them; elsewhere they stay "a former member". *Amended (#2189):*
    a sort by the field gives one who left the place their group has: after everyone still here and before nobody, whichever
    way it runs, each one's items together. Not last among the empty ones, where a row that names somebody read as unfilled.
11. **Saved views** (amends D-431, additive): a column, a hidden field, a sort key and a grouping may name a field as `f:<id>`,
    and a filter keeps clauses on fields. A view naming a field since deleted reads without it, as one naming a deleted label
    does; the server does not check that a view's fields exist. A List view also keeps the calculation under each field's
    column in its bottom row (`calcs`, F8: `none`, `sum`, `average`, `min`, `max` for a number, `filled`, `empty` for every
    other kind), only where it differs from the field's default (a currency field's sum, else none); the server checks the words
    and the key's form, not the field's kind, and the List draws one that does not fit the kind as the default. The
    calculation is over the work the List shows (the filter and the search applied, folded or not, stages left out), as
    its other totals are (D-445), counted on from the last count as items change, a sum exact to the field's four decimals.
    **On a Board** (F7, 2026-12-22, no contract change): `columns.order` (`cols=` in the address) names the fields its cards
    show, field references only and no widths, none until the view's owner shows one, so a field made later starts hidden on
    every card; a Board saved before fields shows none. `group` may name a single-select field, whose options are the columns
    in their order, Empty last; a card carried to a column sets the value, through the item's one change (a drop on Empty
    clears it). A field gone since, or no longer a single select, leaves the statuses' columns. A Board definition whose
    `columns` hold anything else is a later build's and is never saved over (D-431).
12. **Trail**: `project.fields_changed` for a field or an option made, renamed or deleted (their words, as
    `project.labels_changed`), a field's first options each, as an option made later is; a new format, tone or order is not recorded, nor an item's values (as its other fields are not).
13. **Exports and erasure.** The workspace's export holds all four tables; a person's own export holds none (the work's, not a
    person's, as labels). The workspace purge empties them by name.
14. **Templates** (the owner, 2026-12-21): a project template carries its fields' definitions and their options, in order; a
    project made from it starts with them. Values are never carried: they are the items', and a template's items are new.
    A stored definition with fields is **version 3** (`TemplateDefinition`; 1 and 2 read as 3 without fields), not an optional
    member of version 2, which a version-2 reader would pass over and copy a project without its fields (rejected below).
    The version changes nothing at run time today: only shipped templates exist, carrying no version and rolling back with the code,
    and nothing reads `project_templates`; the version is what its first writer stamps and its reader checks.
    `templateDefinitionProblems` holds the fields to the API's rules, so a wrong template fails the shipped set's test,
    never a project's making. The copy is two statements (fields, options) and is recorded as the making, `project.created`.
15. **Release** (the owner, 2026-12-21): `projects/0031` and this API ship in v0.19.0, with `0024` and `0030`, in one release
    (its migration is a section of the v0.19.0 migrations runbook). An earlier note that they would wait for a v0.20 with the
    web's screens is withdrawn.
16. **Not in this wave**: the workspace find does not read values, and My work and the Overview do not show them. Chat is not
    touched.

**Rejected.**

- **One JSON document on the item** (§6.22's own variant, option A): cheapest to read, but no key could refuse an option of
  another field or a person who is not there, a deleted option or field would stay in every item until the code rewrote them,
  an erasure or purge would rewrite every item row, and two people setting two fields of one item would overwrite each other
  unless every write merged inside the database. The snapshot reads the values in one statement as it reads the labels, so the
  one advantage is small.
- **A table for each kind** (option C): the strongest types, but nine tables, nine reads and nine exports for what one table
  with a kind-checked row holds; nothing in the product needs more.
- **A JSON `config` column for a field's settings**: only a number has settings, and three columns with CHECKs say them in a
  way the database holds.
- **Fields shared by the workspace**: one list for every project would let one project's lead change another's, as with
  labels (D-439); a workspace-wide set can be added later without changing a value row.
- **A field's kind changed in place**: a conversion of every value (text to number, select to person) has no single meaning;
  delete and make again is honest about the loss.
- **Values kept across a move by a field of the same name**: silent and surprising, as with labels; the move clears them.
- **A person's value taken off when they leave, as an assignment is**: the product does not know what a field means; a
  "Requested by" outlives the requester.
- **Twenty fields** (this record's first answer, 2026-12-20): with the longest texts the snapshot of a full project is
  2.5 to 7 times its ceiling, more than twice eight fields' share; it waits for values loaded by the fields a view shows. **150** (Asana) or **500** (Notion): a List of that many
  columns is not one a person reads.
- **Templates that carry values, or no fields**: a template's items are new, so values have nothing to belong to; a template
  without its fields would make a project that is not the one saved.
- **Any member defines a field**: one person's change would reshape every colleague's items.

**Cost of reversing.** A later migration drops the four tables (the reversing SQL is in `0031`'s header) and **deletes every
field, option and value**; the contract's new members are optional, so a client of this release reads an older server, and the
routes go with the code. Saved views that name fields would read without them.
