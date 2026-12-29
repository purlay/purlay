# D-516. A project keeps item templates, and using one makes a copy

**Decided (the maintainer, 2026-12-29).** Work that comes back in the same form, a release, a new customer, a bug report, was typed again
each time, its sub-items one by one (#2277). `project_templates` (D-366) makes whole projects and nobody in a workspace can write one.
This records what an item template is and how it is kept; the API and the screens that make, use and arrange them follow in pull
requests of their own, each held to this.

**What changed.**

- **A template is a project's.** The types, statuses, labels and fields it names are that project's, so it is too. At most 50 a
  project, names unique within it by the one folding of a project's names (`savedViewNameKey`), in an order of the project's own.
  They are the project's lead's to make and change, or an owner's or an admin's, as its fields are; every member may use them, and a
  guest sees none.
- **What it holds** (`ItemTemplateDefinition`, `projects-item-templates.ts`): the item itself and at most 50 under it, on the three
  levels there are. Of each its title, type, open status, priority, estimate, description with its checklist, labels, field values,
  assignee, start and due. Not its comments, followers, links, GitHub issue or history. A done status is not kept: what is made is
  yet to be done.
- **Using it** makes the item and what is under it in one transaction, or nothing (`POST …/item-templates/:templateId/items`). What
  the person chose for the item itself is in the template's place. The client gives the item its id, so a request sent again
  finds what it made, with no table for it: the workspace's trail says of each item a use made which template and which use it was,
  and that id under any other item, the same person's own too, is refused. Somebody given several of the items is told once. A template whose item holds others is
  used by who may make such an item.
- **On the web** a template is saved from an item's own menu, by who may, in a window that names what this item gives it and what it
  does not. New item starts from one in its menu and in its window (`UX.md` §7, *New item starts from a template*). It is an item of
  the project like any other from then on, so what was filled is shown before it is made, never after. The project's own window arranges, edits and
  deletes them; a change deeper than fields and titles is made by replacing the template with an item.
- **A copy, never a link.** Changing or deleting a template changes no item made from it, and an item does not say which one it came
  from; the trail does.
- **A day is kept as days after the day it is used**, a day in a date field too, and is counted from the start of the item it was
  saved from, or from the day that was made when it has none. A day before that is left out.
- **Ids, not names.** A status that was renamed is still the one meant. What was deleted since is left out when the template is used,
  and said: a type becomes the project's first of the same kind (`contains`), a status the first open one, and a label or a value is
  dropped. A reference to an item deleted since stays in the words, drawn as its label as after an edit, and refers to nothing. It counts all the same towards the most a text may refer to, one limit for a make, a save and a use. A project with no type of that kind refuses the use, on `typeId`: making an epic a task instead would change
  what it is and who may make it.
- **People are ids too.** Only somebody who is a member when it is read or used is shown or assigned. An erasure leaves the ids in the
  definition, as it leaves those in a saved view's filter (D-377): they name the anonymised account alone (D-256), and no JSON is
  rewritten under the erasure's locks. Somebody who has left and is named only in a definition is a bare id in the workspace's
  export too, with no name beside it, as in a saved view. Whatever writes one of them into an item goes through the workspace's
  gate, as every write of a person's id does.
- **One JSON document in one table**, `project_item_templates` (`projects/0035`), versioned (`v: 1`), held to the contract on every
  write and to 56 KiB of compact JSON (`ITEM_TEMPLATE_DEFINITION_MAX_BYTES`). The API takes no JSON body over 64 KiB, so what is
  stored can always be sent back. Four or five descriptions at their longest fill it; saving is then refused with the reason. The
  table's own check, 128 KiB of jsonb's text, is a backstop that nothing the API takes can meet.
- **It goes** with its project, with the workspace's purge, or when somebody who may deletes it. It is in the workspace's export, and
  not in a person's: it is the project's, whoever made it.

**Rejected.**

- **Templates of a workspace.** Each project has its own types and fields, so most of what one holds would be lost on use. Copying a
  template to another project can be added later without changing what is stored.
- **A table for the items of a template.** They are read and written whole and never searched. Keys to the labels and statuses would
  forbid deleting one, or silently change the template when it goes.
- **An item marked as a template.** Every reader of items, and every count, would have to leave it out, as D-508 shows for the trash.
- **Names in place of ids.** They would survive a move to another project, and break at every rename.
- **Refusing to use a template that names something gone.** One deleted label would make it useless to a member who may not repair it.
- **A default template for a project, and a form for guests.** Nobody asked yet.

**Cost of reversing.** The table is dropped and every template with it; the items made from them stay as they are.
