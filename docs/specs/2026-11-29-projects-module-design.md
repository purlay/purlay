# Purlay Projects — design

Date: 2026-11-29 · Status: proposed; decisions 1–9 below were taken with the owner, every other choice is marked **Call:**
· Decision record: one new decision, its number allocated when it is written (`bun run decision:new`, or the skeleton
`bun run module:new` writes, §14), amending D-254.

## 1. Intent and why

Purlay gains a second product beside **Purlay Chat**: **Purlay Projects** (module id `projects`, Turkish *Projeler*), for
projects, their stages, and the work items inside them, with one overview across all projects.

The need comes from two shapes of small team: an internal software team that keeps a list of work and plans it in
milestones, and a customer-projects team that runs long staged projects, each passing formal approval gates. Its execution
lives in another business system; what it lacks is **one view of where every project stands** and **conversation tied to
the work**.

The defining moment is the weekly meeting: the manager opens one screen beforehand and sees which projects are late,
which are at risk, and why. Tools the teams tried before failed in three ways: chat that was expensive and heavy, an
ecosystem that needed constant administration, and an issue tracker that felt too complicated for what it was asked.

Purlay is public and generic. **Nothing specific to one company or one industry goes into the product.** A team's own
process (its stage names, its approval steps, its documents) is user data: a template the team writes, or the generic
interface. Company-specific code, if any, stays in a private fork. There is no out-of-tree module system
(`MODULES.md` §1), and this design does not assume one.

## 2. Goals, non-goals, anti-goals

### Goals

- A manager answers "which projects are late, at risk, on track, done — and why" from one screen, without anyone having
  set a status by hand.
- A project is created from a template in under a minute, with its types, statuses and (optionally) stages and items.
- A team that runs only Projects has a complete product: sign-in, people, notices and search. Files on items are a later
  decision (§4.4).
- A team that runs Chat and Projects can turn a message into an item, discuss any item in a thread, and see status
  changes in that thread.
- Today's Issues users lose nothing: every issue becomes a work item, with its id, words, state, assignee and history.

### Non-goals (first cut)

Gantt charts; dependencies between items; custom fields of any kind; an automation or workflow builder (a permanent
non-goal, `PRD.md` §6); transition rules between statuses; resource or capacity planning; time tracking; any AI feature
(`PRD.md` §6); a connector to another business system; **a public API with tokens and outgoing webhooks for Projects**
(a follow-up, §9); files attached to items (a separate decision: `AttachmentOwner` has no design, §4.4); private projects; guests invited into a project; human-readable item keys; manual ordering by drag;
roadmap and idea views (later views or types inside Projects, never new products, decision 9); live updates over the
socket (§4.2).

### Anti-goals (a failure even if it works)

- A status a person must remember to update for the overview to be right.
- A template change that alters a project already made from it.
- Anything in the product that names a company, an industry, a standard or another business system.
- A Projects-only workspace that shows a chat word, asks a chat route, or dead-ends where a chat screen would be.
- A second copy of a rule (the health rule, a limit, a role rule) that can drift from the first.

## 3. Decisions taken with the owner

| # | Decision | Why |
|---|---|---|
| 1 | One module `projects` that **replaces and absorbs `issues`**. Existing issues become work items with no project. | Two modules over one idea (a thing to do) would split lists, search and notices, and force a link between them on day one. |
| 2 | **One work-item model.** An item has a type from its project; types differ only by name, icon and "may contain other items". No per-type fields. | One table, one list, one search source; custom fields are a non-goal. |
| 3 | **Templates are copied into the project at creation, never linked.** A template holds types, an ordered status list (no transition rules), and optionally stages and items. Workspaces write their own; the product ships a small generic set. | A shared scheme that changes under existing projects is the administrative weight the teams left behind. |
| 4 | **A stage (gate)** is a container item with a due date that cannot be closed until its contained items are done. | Approval gates are the customer-projects team's core; making them items keeps one model. |
| 5 | **The overview** is the heart: health derived from dates and item state, never hand-set. | The meeting must trust the screen without a ritual of updating it. |
| 6 | **Small chat integration**: a message becomes an item; projects and items have a conversation; status changes post a short line when chat runs; clean degradation without chat. | The second need of §1: conversation tied to work. |
| 7 | **The owner's requirement — sellable per workspace**: chat-only sees no Projects, Projects-only sees no chat, both see both. Today's code meets chat-only and both, not Projects-only on a shared instance (§8). | D-250 rule 9, D-289. |
| 8 | **UI**: the rail chooses the product; the 264 px sidebar is the module's; List / Board / Calendar tabs inside a project switch views, never products. | One spatial model: rail = where, sidebar = what, tabs = how. |
| 9 | Name **Purlay Projects**; roadmap and ideas are later views or types inside it. | No product sprawl. |

## 4. Constraints, and what the code says today (verified)

Read in full: D-250, D-254, D-289, D-291, D-292, `MODULES.md` §1–§7 and §9–§12, `SCHEMA.md` §7.12, `ARCHITECTURE.md` §10, and
the code named below; in part: the other documents cited. A claim marked *builder to verify* was not read.

**Rules followed throughout:** D-7, D-250 rules 4, 5 and 10, D-283, D-291, D-254 §4 (hooks held whether or not the module
runs), D-222 (audit by id), keyset pagination, named limits with a `409 <NAME>_LIMIT` code, one owning document per fact.

**What the code says, and where it bends the decisions:**

1. **Chat cannot be taken from one workspace.** Chat is `entitlement: 'always'` and a grant module may not declare `frames` or
   `events` (`entitlementProblems`, `platform/module-kit/registry.ts`; D-289 §3). Consequences in §8.
2. **Projects is a grant and so has no frames or events.** No live board; a client reads again after its writes and on focus,
   as issues does (`MODULES.md` §11).
3. **The web shell assumes chat** (rail, sidebar, front door, inbox and search screens): each, with its file, is a row of §8.1.
   `CORE_IMPORTS_OF_MODULES` (`scripts/web-fences.mjs`) may only shrink.
4. **A module other than chat cannot own a file.** `AttachmentOwner` is "not built and not decided" (`MODULES.md` §4); chat's
   claim of an upload is one of the four listed `CORE_WRITES`, a list that only shrinks.
5. **No module posts into a chat channel.** "A system message from a module into a chat channel … not built", with the trigger
   "the product feature that wants it" (`MODULES.md` §4). Chat already writes messages nobody typed (`message_type` other than
   `text`, `sender_id` NULL, `metadata.kind` in a list the `messages_event_known` check enumerates, `SCHEMA.md` §6).
6. **Who may know whom.** Mutual `optional` partners are a cycle the registry refuses (`registry.ts`); a module may consume a
   fact only from a module in its `requires` or `optional` (D-353); a `uses` needs the provider in `requires` or `optional`.
   `CapabilityPorts` is typed for `<id>.records` resolvers only, handed a database and a scope (`platform/ports/`).
7. **No token-based API exists.** The core authenticates sessions; there is no API-token table (`SCHEMA.md`). Chat's
   incoming and outgoing webhooks are chat's (`features/chat/integrations/`).
8. **The repository expected approach B.** D-291 §5 names "the module that links first (`tasks`)", and entitlement tests use a
   `tasks` module that requires `issues` as a fixture (`platform/module-kit/entitlement.test.ts`). `issues.records` was built
   for that link. Approach C removes the reason for it; the fixtures stay fixtures.
9. **`issues` has shipped** (since v0.3.0; it is in `apps/api/src/released-manifests.json`). Its id is a stored value in core
   rows (grants, stops, guest access, quotas, inbox, push, outbox, the server's trail) and its words are in the wire
   (`ModuleId`, `FindTarget`, error codes, routes, search source, notice kind, `issue.*` actions). §7 lists each.
10. **A set that leaves the build does not break the migrator.** Recorded rows of an unregistered set are split off as
    `dormant` (`split`, `packages/db/src/migrator.ts`), not refused.
11. **`projects` is free.** It is not in `RESERVED_MODULE_IDS` (route segments, core words, core areas, core tables).
12. **There is no workspace time zone.** Only `users.time_zone` (`SCHEMA.md`).
13. **Degradation is tested in one world only.** `degradation.test.ts` composes the build without the partner; "a partner that
    runs but is not granted to the workspace" is not built, with the trigger "the first module whose `optional` partner is a
    grant" (`MODULES.md` §10). Chat's optional partner `projects` is a grant, so this design starts it.

## 5. Approaches considered

**A. Grow `issues` in place** (keep the id, add projects, types, stages). Cheapest migration: no id change, no rename of
wire names. But the module's name and its decision (D-254, "as small as it can be", built to prove seams) would describe
something it no longer is, every new table would hang off a module called *issues*, and the product would be sold as
"Issues" while it is a project tool. The wire words (`issue`, `ISSUES_LIMIT`) would mean "work item" forever.

**B. A second module on top of `issues`** (`projects` requires or links to `issues`), the shape the repository expected
(§4.8). It keeps D-254 untouched and exercises the record link (D-291). But a project's items would live in another module's
table behind a port: every overview row, every gate check and every board would cross a module boundary per item, the gate
rule ("cannot close while children are open") would be a read across modules with no transaction over both, and a team
would face two lists of "things to do" with two searches and two notice kinds. Selling them apart makes no sense; selling them
together makes the boundary pure cost.

**C. One new module `projects` that absorbs `issues`** — **chosen** (decision 1). One table of work items, one search
source, one notice kind, gates checked in one transaction, and a product named for what it does. It costs a one-time
retirement of the `issues` id (§7), a rename in the wire, and an amendment of D-254 (§13). Trade accepted: a migration
done once, against a boundary paid on every request forever.

## 6. The design

### 6.1 The model in words

- A **project** belongs to a workspace: a name, a description, a lead (one member or nobody), an optional start date and due
  date, its own **types** and **statuses** (copied from a template), and an archive mark.
- A **work item** ("item") has a title, a body, a state (`open` or `done`), an assignee, an optional due date, and — when it is
  in a project — a type, a status and optionally a parent.
- A **status** belongs to one project, has a name, a position and a **category**, `open` or `done`. The category is what every
  derived rule reads; the name is what a person sees. Item *status* is hand-set; project *health* is derived. The two
  words are never used for each other.
- A **container** is an item whose type says "may contain other items". **Every container is a gate**: it cannot reach a
  `done` status while any child is open. A **stage** is what the overview calls a container; templates name container types
  *Stage*, *Milestone* or *Phase*.
- A **template** is a definition (types, statuses, optional containers and items with due offsets) that is copied, never
  referenced.
- **Call:** a project has an optional **start date** besides its due date, and a template's ready-made items carry due dates as
  offsets in days from it. A template cannot hold calendar dates that mean anything for the next project; offsets from a start
  can. No item has a start date (no Gantt).
- **Call:** every container is a gate, rather than a second flag "is a gate". Decision 2 allows types to differ by one rule only,
  and a container that can close with open children is false in any template.
- **Call:** nesting is at most two levels — a container and its children; a container cannot sit inside a container. The gate
  check, the board and the overview stay one-level reads, as threads are two levels by the same reasoning (`SCHEMA.md`, `messages`).
- **Call:** items without a project (every migrated issue, and new ones made from "My work" or from a message without choosing a
  project) have no type, no status row and no parent: only the state `open`/`done`, shown as *Open* and *Done*. This keeps
  decision 1's "no project" honest without inventing a hidden project.
- **Call:** an item may move into, out of, or between projects. Its type becomes the destination's first non-container type, its
  status the destination's first status of the same category, its parent is cleared, and a container moves only with no
  children. Types are project-local (decision 3), so the mapping is by category and position, never by name.
- **Call:** no manual ordering and no item keys in the first cut. Items sort by due date then creation; statuses and types by
  their position. A drag on the board changes status, never rank.

### 6.2 Data (the module's own set, `packages/db/migrations/projects/`)

Every table keys to `workspaces` (cascade) and is emptied by name in the purge (a purged workspace is a tombstone); people keys
are `SET NULL`, as in `issues`; no key leaves the module but to the core; composite keys make a cross-project mismatch
unrepresentable.

```sql
CREATE TYPE work_item_state AS ENUM ('open', 'done');   -- renamed from issue_status on an upgraded database (§7)

CREATE TABLE projects (
    id UUID PRIMARY KEY,                                  -- UUIDv7, the keyset cursor
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
    lead_id UUID REFERENCES users(id) ON DELETE SET NULL,
    starts_on DATE, due_on DATE, archived_at TIMESTAMPTZ,
    template_name TEXT CHECK (char_length(template_name) <= 120),  -- the template's name when copied: words, not a key
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (starts_on IS NULL OR due_on IS NULL OR due_on >= starts_on)
);

-- project_types and project_statuses share one shape: id, workspace_id (cascade), project_id (cascade), name (1..40),
-- position SMALLINT, UNIQUE (project_id, id), UNIQUE (project_id, position); plus, for a type, glyph TEXT (one of the
-- contract's item glyphs) and contains BOOLEAN; for a status, category work_item_state.

CREATE TABLE work_items (                                 -- `issues`, renamed and widened on an upgraded database (§7)
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
    state work_item_state NOT NULL DEFAULT 'open',
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    project_id UUID, type_id UUID, status_id UUID, parent_id UUID, due_on DATE,      -- added by this module
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (project_id, type_id)   REFERENCES project_types(project_id, id),    -- default action, so a project's
    FOREIGN KEY (project_id, status_id) REFERENCES project_statuses(project_id, id), -- cascade passes; the service refuses
    FOREIGN KEY (project_id, parent_id) REFERENCES work_items(project_id, id) ON DELETE CASCADE,  -- removing a used one
    UNIQUE (project_id, id),
    CHECK ((project_id IS NULL AND type_id IS NULL AND status_id IS NULL AND parent_id IS NULL)
        OR (project_id IS NOT NULL AND type_id IS NOT NULL AND status_id IS NOT NULL))
);
-- kept from issues: (workspace_id, id DESC), assignee, created_by, the two trigram indexes of the find (§6.8); added:
-- (workspace_id, assignee_id, state, due_on, id) for My work, (project_id, state, due_on) for the overview and the board,
-- (project_id, due_on, id) for the calendar, and parent_id, type_id, status_id

CREATE TABLE project_templates (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    definition JSONB NOT NULL CHECK (octet_length(definition::text) <= 65536),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Invariants the service holds (tested, not expressible as checks): `state` equals the category of `status_id` whenever
`status_id` is set; a parent's type `contains` and a child's does not; a container that is `done` has no open child.
- **Call:** `state` is stored on the item beside `status_id`, not derived by a join. Items without a project need it anyway,
  the overview's aggregate reads one table, and the rename keeps `issues.status` as this column.
- **Call:** a template is one validated JSONB document, not four tables. It is only ever read whole and copied whole; a
  TypeBox schema in `packages/types` validates it at the boundary (`definition` version 1: `types[]` with a local key, name,
  glyph and `contains`; `statuses[]` with key, name, category; `items[]` with key, type key, title, optional body, optional
  parent key, optional `dueOffsetDays` from the project's start date).
- **Call:** the shipped templates are constants in code, not rows, named in both catalogues. When a project is made from one,
  its type and status names are copied in the creator's language and are data from then on. The set (generic by design):

| Template | Types (container marked ●) | Statuses (category) | Ready-made |
|---|---|---|---|
| **Simple list** | Task | To do (open), Done (done) | nothing — the shape of today's Issues |
| **Software team** | Milestone ●, Task, Bug | Backlog, To do, In progress, In review (open); Done, Won't do (done) | nothing |
| **Staged delivery** | Stage ●, Task, Document | Not started, In progress, Waiting (open); Done, Not needed (done) | five stages — Plan, Prepare, Trial, Approval, Handover — due at +14, +42, +70, +84 and +98 days from the start |

A team's own process (its approval steps, its documents) is made by building one project by hand and saving it as a template.
- **Call:** templates are made by **Save as template** on a project (types, statuses, containers and their items, due dates turned
  into offsets from the project's start), then renamed or deleted. No template editor in the first cut: the editor is a project.

### 6.3 Limits (named constants in `packages/types/src/projects.ts`, each with its code)

| Constant | Value | Answer | Why this size |
|---|---|---|---|
| `PROJECTS_PER_WORKSPACE_MAX` | 500 | `409 PROJECTS_LIMIT` | bounds the overview, which is not paginated (§6.5) |
| `WORK_ITEMS_PER_WORKSPACE_MAX` | 50 000 | `409 WORK_ITEMS_LIMIT` | replaces `ISSUES_PER_WORKSPACE_MAX`; a count, not bytes, for D-254 §5's reason; quota kind `projects:items` |
| `WORK_ITEMS_PER_PROJECT_MAX` | 2 000 | `409 PROJECT_ITEMS_LIMIT` | bounds a board and a gate's child count |
| `TEMPLATES_PER_WORKSPACE_MAX` | 50 | `409 TEMPLATES_LIMIT` | |
| `TYPES_PER_PROJECT_MAX`, `STATUSES_PER_PROJECT_MAX` | 12 each | `409 PROJECT_SHAPE_LIMIT` | a board of more than twelve columns is not a board |
| `TEMPLATE_ITEMS_MAX` | 300 | `400 VALIDATION_FAILED` | a template copied in one transaction |

Counts are taken under the workspace row locked (`requireRoom`, as issues), overrides through `workspace_quotas`; formats are
D-254 §5's. **Call:** every value here is mine, one constant each; the item cap rises from 10 000 to 50 000 because items now
include every task of every project.

### 6.4 Derived health (decision 5)

The rule is one pure function in `packages/types/src/projects-health.ts`, used by the API to build the overview and by the
web only to mark an item row overdue. Nothing stores health. It reuses the idea of the 2026-11-18 derived-status spec
(the claim-and-derived-status design of 2026-11-18): a table of stages, first match wins, computed from
facts already recorded by one pure function, so nobody moves a card to keep the picture true.

**Call:** it lives in `packages/types` so server and client cannot disagree, pure, with `today` an argument.
**Call: "today"** is the viewer's local date (due dates are `DATE`s), sent as `today=YYYY-MM-DD` and refused (`400`) more than a
day from the server's UTC date. There is no workspace time zone (§4.12); a project may flip a few hours apart for two people.

**Inputs per project:** its due date and, per item, `state`, `due_on`, container or not, parent.
**Call: the current stage** is the open container with the earliest due date (ties: earliest created); if no open container has a date,
the earliest-created open container; none if there is no open container.

**Call: health, first match wins** (the order and each rule are mine; the owner may tune the window, open question 5):

| Health | Rule |
|---|---|
| **Done** | the project has at least one item and every item is `done` |
| **Late** | an open container's due date is before today, or the project's due date is before today |
| **At risk** | an open non-container item's due date is before today; or the current stage (else the project, when it has no dated open container) has `today ≤ due ≤ today + AT_RISK_WINDOW_DAYS` and is still open |
| **On track** | otherwise — including a project with no dated stage, no due date and no items |

**Call:** `AT_RISK_WINDOW_DAYS = 7`, a week being the meeting's rhythm. **Call: the row's date** is the one that set its health:
for *Late*, the earliest missed date (an open container's or the project's), so a project late by its own date while its
stage is in the future shows the project's date; otherwise the current stage's date, else the project's. **Days over/under** is
`today − that date`; positive is late, negative is days left, absent when there is no date. **Open items** counts the project's open items; **overdue items** its open
items whose due date is before today.

**Call:** inside the window, "still open" counts the stage itself: an open stage with no children is at risk, not on track
today and late tomorrow; for the project, any open item or open stage counts.

**Call: each row carries a reason**, the rule that set its health, returned by the same function as a code with its values and
drawn as words in the "Why" column, so the meeting reads why and not only what:

| Code | Words (EN) | Example |
|---|---|---|
| `stage_overdue` | Stage *name* missed *date* | Stage Trial missed 21 Nov |
| `project_overdue` | Project due *date* missed | Project due 25 Nov missed |
| `items_overdue` | *n* items overdue | 3 items overdue |
| `stage_due_soon` | Stage *name* due in *n* days, *m* open | Stage Milestone 3 due in 4 days, 9 open |
| `project_due_soon` | Project due in *n* days, *m* open | |
| `all_done` / none | All items done / — | |

A row at risk only because of overdue items shows that reason, so "21 left" beside it is never the whole story.

**Call:** a single overdue task makes a project *at risk*, not *late*. *Late* is reserved for a missed stage or project date,
which is what the meeting acts on; one task past its date is a warning.
- **Call:** a project with no dated stage and no items is *on track*, shown with "No items", never *done*: done needs evidence.
  An empty project past its own due date is *late*: the table's order wins.
- **Call:** archiving hides a project from the overview and the sidebar list, and its items drop out of My work and every count;
  it is not a health and not a status.
- **Call: one source of health.** The sidebar's glyphs and a project's header read `project-overview`, which takes `today`;
  `GET projects` takes none and carries no health.

### 6.5 The overview (the screen the product is for)

```
 ┌────┬──────────────────────┬─────────────────────────────────────────────────────────────────────────────────┐
 │    │ AE Acme Team       ⌄ │ ☰ Overview                                  Fri 29 Nov · 9 projects  New project │
 │ ◫  │──────────────────────│─────────────────────────────────────────────────────────────────────────────────│
 │Chat│ ◎ Overview           │ Late · 2                                                                         │
 │ ▤  │ ◉ My work          4 │  Project            Stage        Due     Days     Lead Open  Why                 │
 │Proj│ ▢ No project       7 │  Customer A rollout Trial        21 Nov  8 late   DÖ    12  Stage Trial missed… │
 │────│ Projects           + │  Office move        —            25 Nov  4 late   SC     3  Project due 25 Nov… │
 │ ✉• │  ▲ Customer A ro…    │ At risk · 1                                                                      │
 │ ⌕  │  ▲ Office move       │  Customer C launch  Prepare      20 Dec  21 left  AK     9  3 items overdue     │
 │    │  ◆ Customer C la…    │ On track · 5                                                                     │
 │    │  ● Customer B on…    │  Customer B onboard Plan         13 Dec  14 left  DÖ    14  —                   │
 │    │ Archived             │ Done · 1                                                       (collapsed) ▸     │
 │ ⚙  │ (DÖ) you           ⌃ │                                                                                  │
 └────┴──────────────────────┴─────────────────────────────────────────────────────────────────────────────────┘
```

- Groups in the order Late, At risk, On track, Done; inside Late by most days over, inside At risk and On track by soonest due
  date (no date last), inside Done by name. Done is collapsed by default. A group with no project is not drawn.
- Each row is one link to the project. The health is a word and a glyph, coloured with the existing `danger`, `warning` and
  `success` token families and the muted ink; colour never carries the meaning alone.
- **Call:** the overview is **one bounded answer, not paginated.** It is sorted by derived values, which no keyset follows, and
  it is bounded by `PROJECTS_PER_WORKSPACE_MAX`; one aggregate statement groups items by project over
  `(project_id, state, due_on)`.
- Empty: "No projects yet" with **New project**. Loading: the shell's skeleton rows. Error: the shared error state with Retry.
  A workspace whose only items have no project sees the empty state and a line linking *No project (7)*.

### 6.6 API (resources and rules; the contract is `packages/types/src/projects.ts`, the table `API.md`)

All routes sit under `/api/workspaces/:workspaceId/`, are in the manifest's `routes`, pass `requireWorkspaceMembership`
(tenancy and grant), and answer a workspace the caller is not in with `WORKSPACE_NOT_FOUND`. Writes use `atomicallyOn`.

| Resource | Verbs | Rules |
|---|---|---|
| `projects` | `GET` (keyset by id, `archived=true|false`), `POST` (`templateId`, name, lead, start, due) | Creating copies the template's types, statuses and items in one transaction, checking every limit first |
| `projects/:projectId` | `GET` (with its types and statuses, each ≤ 12), `PATCH`, `DELETE` | Delete cascades its items; confirmed in the web with the counts |
| `projects/:projectId/types`, `…/statuses` | `PUT` (the whole ordered list; existing rows by id) | A type or status in use cannot be removed, and **Call:** neither can a used status's `category` or a used type's `contains` change: `409 TYPE_IN_USE` / `STATUS_IN_USE`; at least one status of each category stays |
| `projects/:projectId/template` | `POST` | Saves the project as a template (§6.2) |
| `project-overview` | `GET ?today=` | §6.4–§6.5 |
| `work-items` | `GET` (filters `project=<id>|none`, `state`, `status`, `assignee=me|<id>`, `parent`, `due_from`/`due_to`; keyset by id, or by `(due_on, id)` for My work and the calendar), `POST` | |
| `work-items/:itemId` | `GET`, `PATCH` (title, body, status or state, assignee, due date, parent, project), `DELETE` | Gate rules below; moving per §6.1 |
| `project-templates` | `GET` (shipped and the workspace's), `PATCH`/`DELETE` on `:templateId` | Shipped templates are read-only |

- **Gate rules (decision 4).** **Call: blocking, not a warning.** Moving a container to a `done` status while a child is open
  answers `409 STAGE_HAS_OPEN_ITEMS` with the open count; adding an item under a done container, or reopening a child of one,
  answers `409 CONTAINER_DONE` ("Reopen the stage first"). Reasons: a gate that can close with open work is a checkbox, and
  the overview would call a project on track whose stage was closed over open items. A team that deliberately drops work
  moves it to a `done`-category status such as *Not needed*, which is visible and audited. Concurrency: a child's write locks its
  parent row `FOR KEY SHARE` and checks it is open; a container's close locks its own row `FOR UPDATE` and counts open
  children, so the two serialise and a race cannot leave a closed gate over an open child. Key share and not share, so a
  sweep that changes no key of the container (a member who left, an erasure) is never waited on by the child's write.
- **Writes otherwise** follow D-254 §2: any member creates and edits, the last write wins, delete is real. **Call:** deleting a
  container deletes its children; the web's confirmation names how many, and the trail records the container with the count.
- **Errors added to `@purlay/types`:** `PROJECT_NOT_FOUND`, `WORK_ITEM_NOT_FOUND`, `TEMPLATE_NOT_FOUND` (404); the limits of
  §6.3; `STAGE_HAS_OPEN_ITEMS`, `CONTAINER_DONE`, `TYPE_IN_USE`, `STATUS_IN_USE` (409). `ISSUE_NOT_FOUND` and `ISSUES_LIMIT`
  leave the union (§7). Every new code gets its words in `data/failure.ts` and the exhaustive switch in
  `features/chat/composer/uploads.tsx` (`MODULES.md` §9 item 5).

### 6.7 Permissions and roles

| Action | Who | How |
|---|---|---|
| See every project and item | every member; a guest whose access names `projects` | the guard (`membershipReachesModule`) |
| Create a project, edit any project's fields (but its lead), types and statuses; create and edit items | any member | D-254 §2 |
| Change a project's lead | the current lead, or an admin or owner (`projects.close-any-stage`) | **Call:** otherwise any member could make themselves lead and pass a gate; at creation the creator names the lead |
| Close or reopen a container (pass a gate) | the project's lead, or whoever holds `projects.close-any-stage` (admin and owner); with no lead, only the latter | **Call:** a gate is a sign-off, so it is restricted; reopening is symmetrical |
| Delete an item | its creator, or `projects.delete-any` (admin) | D-254 §2, renamed from `issues.delete-any` |
| Delete a project | its creator or lead, or `projects.delete-any` | |
| Save, rename and delete templates | `projects.manage-templates` (admin) | **Call:** templates shape every future project; members use them, admins curate them |

**Call:** no private projects in the first cut (every member sees every project, as with issues today). Open question 2.

Permissions are manifest declarations asked through `permissions.holds` (D-265); each is tested through its route, per role.

### 6.8 What the module tells the build

| Channel | Projects |
|---|---|
| Manifest | `id: 'projects'`, `requires: []`, `optional: []`, `degrades: {}`, `provides: ['projects.records']`, `entitlement` left out (a grant), `frames`/`events`/`jobs` empty. **Call:** `budget` a third of the pool and `deadline: { ms: 8_000 }`, issues' numbers (`features/issues/budget.ts`), since the module takes issues' place and chat's measured share (D-269) assumed them |
| Facts | publishes `projects.item-status-changed` (item id, project id or none, actor id, the two status names ≤ 40 characters, the two states), **Call:** `absent: 'drop'` (§6.9 item 5); consumes `core.member-left` |
| Member left | open items assigned to the person lose the assignee; projects they lead lose the lead (**Call:** a lead who left is a lead nobody can ask); done items keep theirs (D-355) |
| Notices | **Call:** one kind (reminders would need a per-workspace job, `MODULE-GUIDE.md` §7, and the meeting reads the overview), `work_item_assigned` (`needsYou`, `pushed`, not `mailed`), written in the assignment's transaction through the `NotificationSink`, words in `notice-words.ts` without the title, as issues |
| Search | **Call:** two sources, `projects` (project names, one more trigram index) and `work_items` (item title and body, the two trigram indexes, renamed), each with its own `more`, so newer items never push a project out; an item's hit names its project in `within`; members read everything, so the workspace is the only narrowing |
| Ports | `projects.records` resolves `project` and `work_item` to their name or title (a read, as `issues.records` is today) |
| Audit (`PROJECTS_AUDIT_ACTIONS`, read by `audit.read`) | `project.created`, `project.deleted`, `project.archived` (from/to), `project.lead_changed` (from/to ids), `work_item.created`, `work_item.status_changed` (from/to status ids and states), `work_item.assigned` (from/to ids), `work_item.moved` (from/to project and parent ids), `work_item.deleted` (with `children` count), `template.created`, `template.deleted`; targets `project`, `work_item`, `template` in `modules/audit/audit.ts` |
| Erasure | the person leaves every assignment and every lead; what they made stays under the anonymised account (D-254 §5 stands) |
| Purge | `work_items`, `project_statuses`, `project_types`, `projects`, `project_templates`, by name |
| Export | all five tables in the workspace export; the personal export holds the items the person made or is assigned and the projects they lead |
| Retention | none: a project is the workspace's record, kept like a message |
| Lifecycle | each table in `TABLE_LIFECYCLE` and `TABLE_OWNERS`; hooks ask `tableExists` (D-254 §4) |

### 6.9 Chat integration (decision 6)

**Call: chat lists `projects` as `optional`; `projects` knows nothing of chat.** The registry allows one direction only (§4.6).
A status line must be posted in chat's own transaction and announced to chat's sockets, which is a fact chat consumes, and
chat may consume `projects.*` facts only if it lists `projects`. So the `optional`/`degrades` mechanism (D-291) sits on chat's
manifest, `degrades: { projects: 'no message becomes an item, nothing has a conversation, no status line is posted' }`, with
its scenario in `features/chat/degradation.testing.ts`. Projects' server has no chat case at all; its web hides the
conversation parts unless the workspace runs chat (`useRuns('chat')`, a core hook).

**Chat's additions** (in `features/chat/`, chat's set and chat's web folder):

1. A table `record_conversations` in chat's set: `workspace_id`, an opaque reference `(module, record_type, record_id)` with no
   key to projects (D-291 §3), `channel_id` (key to chat's `channels`, cascade), `root_message_id` (nullable; a project's link
   is a channel, an item's is a thread root), unique on the reference. **Call:** the mapping is chat's, so projects stores
   nothing of chat and a private channel's ids never sit in a table every member's routes read.
2. **A project's conversation** is a channel the caller belongs to, set from the project's header through `PUT`/`DELETE
   /api/workspaces/:workspaceId/record-conversations`.
3. **An item's conversation** is a thread, made lazily. **Call:** "Discuss" on an item calls chat's `POST` on the same resource;
   chat resolves the item's title through `projects.records`, posts a root event message ("Item: <title>") in the project's
   channel — or in a channel the person picks when the project has none — stores the mapping and answers the thread's place,
   which the web opens. A second "Discuss" finds the mapping. Making threads lazily keeps a 300-item template from posting 300
   messages.
4. **A message becomes an item.** A message's menu offers **Create item…** where the workspace runs projects. The web makes
   the item through projects' own `POST work-items`, then asks chat's `POST record-conversations` with the item's reference and
   the message as the thread root; chat checks the caller sees the message (its own visibility) and that the item exists
   (`projects.records`), then stores the mapping. **Call:** two calls, not a write port into projects. A port is handed only a
   database and a scope (§4.6), while a create needs the clock, the audit writer and projects' own notice sink; the cost is a
   moment where the item exists without its thread, which a retry of the second call closes and which loses nothing.
   **Call:** the title is prefilled with the message's first line and editable, the body starts empty, and when the channel
   is not public the dialog says "Everyone in the workspace can see items", because items are workspace-wide and a
   copied sentence leaves the channel's fence.
5. **Status lines.** Chat consumes `projects.item-status-changed`; where a thread is mapped for the item it posts an event reply
   (`metadata.kind = 'work_item_status'`, the actor id and the two status names), widening `messages_event_known` by expand and
   contract in chat's set. Without a mapping it does nothing. `absent: 'drop'` because a line nobody could post while chat was
   off is not worth holding.
6. **Without projects** (not run, stopped or not granted): `record-conversations` answers `404 ROUTE_NOT_FOUND`, the body a
   closed route gives, because the port is `undefined`; the menu entry and the header link are not drawn. **Call:** the same
   answer as an absent module, so nothing distinguishes "off" from "never existed". Both worlds are tested: projects not run,
   and projects run but not granted to the workspace (§4.13), which this design is the first to need.

Chat's manifest: `optional: ['projects']`, `uses: ['projects.records']`, `consumes: ['projects.item-status-changed']`, and the
`degrades` sentence above. `CapabilityPorts` does not change.

### 6.10 Web

- **Rail (decision 8).** The rail's top group holds one **product door** per module that has one, in registry order: **Chat**
  (chat's existing front-door entry) and **Projects**. A hairline divides them from the places that follow (chat's inbox,
  questions, search, shared, saved, drafts, and the core's Updates where chat is absent). A door is drawn only where the
  workspace has the module (`useModules`). **Call:** the web manifest's `ModuleLink` gains `door: true` for at most one entry
  per module (held by `registry.test.tsx`); the rail draws doors first. Chat's door is relabelled *Chat* / *Sohbet* (a new key,
  the old `sidebar.channels` stays for the sidebar's heading). A workspace with one product still shows its door, so the shape
  does not change when a second is granted.
- **Sidebar.** **Call:** the web manifest gains an optional `sidebar` with a `load` (as settings pages have, D-305). The shell
  draws the sidebar of the module that owns the current route. For a core route (Updates, the not-found screen; settings keep
  their own column) it draws chat's present sidebar where the workspace has chat, else the sidebar of the module of the first
  door. No chat file moves and `CORE_IMPORTS_OF_MODULES` does not grow. Projects' sidebar, under the workspace band and above
  the account row: **Overview**, **My work** (count of open items assigned to me), **No project** (count), the **Projects** heading
  with **New project** (`+`), the non-archived projects by name each with its health glyph, and a folded **Archived** section.

**Routes** (`features/projects/manifest.ts`, one chunk, marker `screen-of-the-projects-module`):

| Route | Screen |
|---|---|
| `/w/:slug/projects` | Overview |
| `/w/:slug/projects/mine` | My work: my open items across projects, by due date, then my done items |
| `/w/:slug/projects/none` | Items with no project |
| `/w/:slug/projects/p/:projectId` (and `/board`, `/calendar`) | A project, with its tabs |
| `/w/:slug/projects/i/:itemId` | An item, as the project's right panel (deep link) |
| `/w/:slug/issues` | redirects to `/w/:slug/projects/none` (**Call:** keeps bookmarks for one cheap route) |

**A project** has a header (name, health, lead, dates, current stage, "Conversation: #channel" where chat runs, a menu with
Edit, Save as template, Archive, Delete) and three **tabs** inside it, an ARIA tablist, its choice in the address:

- **List**: containers as headings with their children beneath, then items with no parent; each row shows type glyph, title,
  status, assignee, due date (overdue marked by the shared rule). Keyset pages.
- **Board**: one column per status in position order, cards sorted by due date, paged per column. A card moves by drag **or** by
  its status menu, so no action is drag-only. A drop that the gate refuses snaps back with the server's words.
- **Calendar**: a month of items by due date, containers marked; a day with more than three shows "+N". Items without a date
  are listed beside the month.
- The **item panel** (the thread panel's 440 px place, `UX.md` §2): title, body as text (markdown rendering is chat's), type,
  status, assignee, due date, parent, project, and **Conversation** ("Open thread" or "Discuss") where chat runs. Every edit
  is painted from the server's answer, as issues' screen does.
- **New project** is a dialog (name, template, lead, start and due dates); **Templates** are an admins' settings page.

- **Front door.** **Call:** `/w/:slug` opens chat's front door where the workspace has chat, else the first door of the
  registry (Projects' Overview), else today's core notice.
- **States** (`UX.md` §8, D-53), per view: loading (the shared list skeleton), empty (a sentence and the action that fills
  it), error (the shared error state with Retry; a failed sidebar list never takes the screen); gone or foreign is not-found.
- **Keyboard** (`UX.md` §7). Palette entries: Overview, My work, New project, New item, and each project by name. In lists,
  ↑/↓ move the focused row, Enter opens it, Escape closes the panel and returns focus to the row. Tabs follow the tablist's
  arrow keys. Board cards are focusable in reading order; the status menu is the keyboard's move. Shortcut rows join the
  manifest's `shortcuts`, without reusing a key chat binds.
- **Narrow (< 900 px, `size-narrow`).** Rail and sidebar are the existing overlay. The overview drops the Lead and Why
  columns into the row's second line. The board scrolls sideways inside its own region, never the page. The item panel covers
  the view, with Back.
- **Accessibility and tokens.** `axe` clean per screen; the overview is a table with header cells; health and overdue are words
  to a screen reader ("4 days late"), never only colour; every icon button has a name; focus returns where it came from. Only
  existing tokens (`packages/tokens/tokens.json`: `w-rail`, `w-sidebar`, surface, ink, `danger`, `warning`, `success`); a
  missing value is added to the tokens first, never written in a component.

**Words** (`GLOSSARY.md` gains these rows; catalogues `en.ts`, `tr.ts`; Turkish in *siz*, D-350):

| Concept | English | Turkish | Notes |
|---|---|---|---|
| Projects, Chat (rail doors) | Projects, Chat | Projeler, Sohbet | Product names stay *Purlay Projects*, *Purlay Chat* |
| Project, template | Project, Template | Proje, Şablon | *Şablon olarak kaydet* |
| Work item | Item | İş | *Yeni iş*. Never *görev* (a type name some templates use) |
| Stage | Stage | Aşama | The overview's word for a container; a template may name its type otherwise |
| Overview, My work, No project | Overview, My work, No project | Genel bakış, İşlerim, Projesiz | Sidebar entries |
| Lead, due date | Lead, Due | Sorumlu, Son tarih | |
| Status (of an item) | Status | Durum | Hand-set |
| Health (of a project) | Health | Gidişat | Derived; never *Durum* |
| Late / At risk / On track / Done | Late, At risk, On track, Done | Gecikmiş, Riskte, Yolunda, Bitti | *Bitti* as D-348 has it for issues |
| Board / List / Calendar | Board, List, Calendar | Pano, Liste, Takvim | |
| Discuss, Archive | Discuss, Archive | Konuş, Arşivle | *Konuş* opens or starts the item's thread |

`Issues / Sorunlar` leaves the glossary with the module.

## 7. Migration of existing issues

**Shape.** **Call: the `issues` table is renamed in place, not copied.** A copy would leave a second table of personal data
that, once `issues` leaves the build, no hook erases, purges or exports — the failure D-254 §4 closed. A rename keeps ids
(so inbox subjects, audit targets and find hits still point), costs a catalogue change, not a rewrite, and leaves one table.

1. **Core migration** (next core number, idempotent, batched to satisfy `migration-safety.test.ts`): rewrites the value
   `issues` to `projects` in `workspace_modules`, `suspended_modules`, both `guest_modules` arrays, `outbox.consumer` (rows not
   yet delivered) and `inbox_entries.module`. The kind `issue_assigned` → `work_item_assigned` in **every** table that pairs a
   module with a kind: `inbox_entries` (also `.subject_type` `issue` → `work_item`), `push_notice_budgets` (key `user_id,
   module, kind`: a row whose new key already exists is merged by keeping the later `next_at`) and `push_intents`
   (`0102_push_delivery.sql`), both columns each; `push_deliveries` likewise if the builder finds it keys by module or kind.
   `workspace_quotas.kind` `issues:rows` → `projects:items`.
   `server_audit_log` and `audit_log` rows are history and stay as written. Naming a module's id as a value is not naming its
   table; *builder to verify* `core-tables.test.ts` agrees.
2. **`projects/0001_projects`** (in projects' set): where `issues` exists and `work_items` does not, rename the table, its
   type (`issue_status` → `work_item_state`), the column `status` → `state`, its indexes and named constraints; otherwise
   create `work_items` in the shape `issues` had. Then, on both paths, the same `ADD COLUMN` statements (all nullable), the new
   tables, and the keys `NOT VALID` then validated. **`projects/0002_projects_search`** (no transaction) renames or creates the
   trigram indexes `CONCURRENTLY IF NOT EXISTS`, plus the project-name index.
3. **The retired set's successor is applied wherever the retired set was.** **Call:** the migrator applies `projects` on any
   database whose history holds rows of `issues/`, whatever `MODULES` says, so a `MODULES=chat` instance that once ran issues
   still renames its table and projects' hooks (held always) keep covering it. The `issues/` rows then sit `dormant` (§4.10).
   **Call:** the directory `packages/db/migrations/issues/` is **deleted**, not kept: `migration-sets.test.ts` requires every
   directory under `migrations/` to be a registered set that owns a table, and keeping a frozen set would need that test
   changed for history git already keeps. The recorded rows `issues/0001_issues` and `issues/0002_issues_search` then match no
   registered set and are `dormant` (`split`, §4.10), which the migrator accepts; `projects/0001` carries the fresh-path DDL
   the deleted files held. **This amends D-250 rule 5** ("a module's tables exist
   only while it is enabled") for one case: tables a retired module made are renamed into its successor's set even where the
   successor is off, inert as rule 5 already accepts of a disabled module's tables. `migration-cells.integration.test.ts`
   ("every cell adds only its own tables") needs that case written as a cell of its own; *builder to verify* how it reads.
4. **The id `issues`.** **Call:** for one release, `MODULES`, `db:migrate`, the edition file and `quota:set` read `issues` as
   `projects` and log one warning naming the decision; the release after refuses it with that sentence. The id joins
   `RESERVED_MODULE_IDS` permanently, so old rows and old settings can never mean a new module.
5. **`released-manifests.json`**: `module-compat.test.ts` will report "module 'issues' is no longer in the build". It is excused by
   a dated entry under `exceptions` (`{ change, on, reason }`, `platform/module-kit/compatibility.ts`) citing the new decision; the
   release that ships it rewrites the snapshot and clears the entry.
6. **Wire.** `ModuleId` swaps `issues` for `projects`; `FindTarget` swaps `issue` for `work_item`; the issues routes and error
   codes leave; notice kind and actions are renamed (§6.8). **Call:** old routes are removed, not aliased (the web ships with
   them). `issue.*` stays in `AUDIT_ACTIONS` as projects' historical actions, read, never written (an emission-test exception).
   The native client (D-360) must follow; *builder to verify* what it reads.

- **Reversible?** No, and not by a script. `MODULES.md` §5 keeps one release of rollback possible only "while module migrations
  are additive"; a table rename and a rewrite of stored values are not additive. There are no down migrations (D-86): per
  `ARCHITECTURE.md` §11 (upgrade steps 1, 5 and 6), **rolling back is restoring the backup taken before the migration**, and that
  backup is **required** for this release (the release notes say so in their first line). Restoring loses every write made
  after the upgrade. Being hard to reverse, it needs the owner's approval (open question 4).
- **Rolling deploys.** An image of the previous release already refuses to start on the newer schema (readiness reports the
  history it does not know). The only exposure is a node of the old release still serving while it drains: its issues requests
  fail against the renamed table. The release notes say to drain old nodes before migrating, or to accept those errors for the
  drain.

**Verified how.**

- Two databases — one with `issues/` applied and seeded, one fresh — migrated to head have byte-identical schemas for the
  module's tables (a dump of the schema compared), so the two paths of step 2 converge.
- On the seeded one: row count and a digest over `(id, title, body, state, assignee_id, created_by, created_at,
  updated_at)` equal before and after; every item has no project; every core row that named `issues` names `projects`.
- The find returns a migrated issue by a word of its body; an `issue_assigned` notice from before opens the item; a guest
  whose access named `issues` still reaches the items; a workspace whose grant was `issues: off` still does not.
- `module-upgrade.integration.test.ts` and `bun run modules:upgrade` from the last release tag with issues seeded, in every
  cell, including `MODULES=chat` on a database that had the issues set.
- The rollback is rehearsed: the pre-migration backup restored on a copy opens on the previous release.

## 8. Packaging, entitlement, and the chat-optional matrix (decision 7)

Decision 7 is the **owner's requirement**: per workspace, chat-only, projects-only and both. Today's code meets two of the
three. Projects is a grant (no frames, events or jobs), so the framework closes it per workspace: routes, rail door, search
source, notices, ports and facts (D-289 §4); chat-only and chat-plus-projects per workspace work as soon as Projects exists.
**Projects-only per workspace on a shared instance does not**: chat is `entitlement: 'always'` and a grant module may not
declare frames or events (`entitlementProblems`, `registry.ts`; D-289 §3), so chat cannot be withheld from one workspace. The
work that closes it is named in §8.2. Two axes:

| What the workspace has | By process (`MODULES`) | By grant on a shared instance |
|---|---|---|
| Chat and Projects | `MODULES` unset, or `chat,projects` — works | both granted — works |
| Chat only | `MODULES=chat` — works | Projects not granted — works today |
| Projects only | `MODULES=projects` — works once §8.1 is done | **does not work today**: chat cannot be withheld (§4.1); needs §8.2 |

### 8.1 What a Projects-only workspace needs (work, with the files that assume chat)

| Gap | Where | Work |
|---|---|---|
| No product door for anything but chat | `apps/web/src/features/shell/rail.tsx`, `apps/web/src/modules/manifest.ts` | the `door` flag (§6.10) |
| Sidebar is chat's lists | `apps/web/src/features/shell/sidebar.tsx`, `scripts/web-fences.mjs` | the manifest `sidebar` slot (§6.10) |
| Front door is chat or a settings notice | `apps/web/src/features/shell/workspace-home.tsx` | first door of the registry (§6.10) |
| Notices have no screen without chat | `apps/web/src/features/chat/inbox/` (Updates is a category of chat's inbox, D-286 §10) | **Call:** move the Updates view to the core, reached from the rail where chat is absent and from chat's inbox where it runs; one view of `inbox_entries`, not two |
| No search without chat | the palette (`features/palette/`), chat's search screen; the core's `find` (D-285) | build the web's find groups (`MODULES.md` §10 step 14m) in the palette |
| Files cannot belong to a module other than chat | `MODULES.md` §4 (`AttachmentOwner`) | none in this cut: **Call:** files on items are a separate decision |
| A push for an inbox notice with chat not run | composition's `pushNotices` is chat's message push (`composition.ts`); notice push is the core's 14i | *builder to verify* in a Projects-only cell that `work_item_assigned` is pushed |
| The core's other static imports of chat | `app/deferred.ts` (chat's overlays), `features/palette/match.ts` and `features/settings/pages/members.tsx` (`fold` from chat's mention code), `features/palette/command-palette.tsx` (search operators) | none expected: they are code, loaded lazily or gated at run time, not requests; the Projects-only frame test proves no chat route is asked |

### 8.2 Work item zero: make chat a grant module (its own decision)

A separate, named work item, designed in a decision of its own (D-289 §3 reserves it): chat's socket topics, frames and events
closed per workspace, the registry's rule changed for that case, and the entitlement change excused in
`released-manifests.json` (`module-compat.test.ts` treats it as a break). This design does not decide how.

**Default until then** (open question 1): the first release sells Chat and Chat + Projects on the shared cloud, and a
Projects-only workspace runs on an instance started with `MODULES=projects`. Whether the owner offers such instances
commercially is the owner's choice; nothing in the repository describes one.

**Editions.** An edition file gains `projects` (`issues` read as `projects` for one release, §7); pricing stays per workspace (D-43).

## 9. Generic interface for other business systems

**Call: not in the first cut; a follow-up with a decision of its own.** The core has no API tokens (§4.7); building them is an
identity decision (scopes, rotation, audit, rate limits) larger than Projects. Chat's webhooks are chat's and unusable in a
Projects-only workspace. The follow-up: personal API tokens in the core, read through the same routes, and an outgoing
webhook of Projects' facts. Nothing in this design blocks it: every write is already a route with a contract.

## 10. Testing (`ARCHITECTURE.md` §10, `MODULES.md` §9 item 6)

**Required by the repository:** unit tests of the health rule (every reason code), the gate rule, the move mapping and the
template schema; an integration test per endpoint; **tenant isolation** for every new endpoint (`testing/cross-tenant.ts`,
new `Ids` for `projectId`, `itemId`, `templateId`); **channel visibility** for `record-conversations` (a member not in the
channel gets `404`); **permissions** per role for lead changes, gates, delete-any and templates, through the routes; the
audit, permission and notification-kind emission tests; the modules-off, migration and lifecycle matrix cells, a real
process per `MODULES`, `modules:smoke`; the pool-share test; a `HOT_PATHS` line timing `GET project-overview` with chat busy;
`budget:web` with a `MODULE_BYTES` line; the case **"chat without projects"** in both worlds (§4.13); `axe`, keyboard path,
the three states and a visual snapshot per screen and theme; mutations for each rule only a test guards (the gate check, the
cap under lock, the health rule's order, the reserved id, the alias's expiry); `bun run verify`.

**Real-world scenarios the builder runs on a started server and a browser, and reports:**

1. A Staged delivery project, stages dated from its start; a Trial stage past its date shows *Late, 8 late, Stage Trial
   missed 21 Nov*, and the route and the database agree.
2. Closing a stage with one open task is refused with the count; *Not needed* lets it close; concurrent close and reopen
   never leave a closed stage over an open item; a member who is not lead cannot make themselves lead.
3. One overdue task gives *At risk, 3 items overdue*; a childless stage due in three days is *At risk*; an empty project with
   no dates is *On track*, and past its due date *Late*.
4. "Today" at 23:30 and 00:30 in a non-UTC zone; a `today` two days off is refused.
5. Save as template, then change the template: the first project is unchanged. Changing a used status's category is refused.
6. Move a migrated issue into a project; move a container with children (refused); archive a project and its items leave My work.
7. Limits (the 501st project, the 2 001st item, a 64 KiB template) each with its code; the quota override; Turkish and Unicode
   titles (`İş`, an emoji; a bidi override refused) searched and sorted.
8. A member who leaves loses open items and leads; an erased account's items stay under the anonymised name.
9. Chat and Projects: a message in a private channel becomes an item with the visibility warning; "Discuss" twice opens one
    thread; a status change posts one line; chat stopped by the administrator (D-296) — the item still changes, no line, no
    error; the fact is dropped and counted.
10. Projects-only process: sign in, rail shows only Projects, Overview is the front door, Updates and search work, an
    assignment notice arrives; the browser's network log shows no chat route asked.
11. Chat-only process, and a workspace not granted Projects: no door, no **Create item…**, `GET project-overview` and
    `record-conversations` are `404 ROUTE_NOT_FOUND`, the find reports the source `off`.
12. Upgrade from the last release with seeded issues (§7), and the backup-restore rehearsal.
13. Narrow window and keyboard only: overlay, board scrolling in its region, item panel with Back; create, move, close.

## 11. Risks

- **The rename migration** cannot be reversed but by restoring a backup (§7). Mitigated by two-path schema equality, the
  required backup, the restore rehearsal and the drain note.
- **"Projects-only" sold before §8.2.** A customer on a shared instance would still see chat. The edition must not be sold
  there until chat is a grant.
- **First module fact and first port read in the product.** `projects.item-status-changed` and chat's use of `projects.records` exercise paths
  proven so far by fake modules (`MODULES.md` §10: "a fact published by a module of the product" and "a scan holding a module
  to the ports its `uses` names" start here). Expect a fix in the framework.
- **Overview cost** with 500 projects and 50 000 items: one grouped statement on an index that starts with `project_id`;
  measured in `budget:latency`, and the cap is the fallback.
- **Wire breaks** for the native client and any script calling the issues routes; said in the changelog and `API.md`.
- **Scope pull** (custom fields, dependencies, automation): non-goals; templates and the generic interface (§9) answer them.

## 12. Open questions for the owner (most important first)

1. **Must a Projects-only package be sold on the shared cloud in the first release?** Default if unanswered: the first release
   sells Chat and Chat + Projects there, and Projects-only runs as `MODULES=projects` instances until chat is a grant (§8.2,
   work item zero). If yes, that work item comes first.
2. **Do the two teams need projects the other cannot see?** The design has every member seeing every project (§6.7). Private
   projects mean a membership list per project and visibility in every read, the search and the resolver.
3. **Should a customer be invited into a project as a guest?** Guest access can name `projects`, but there is no per-project
   guest scope; this is a larger feature than it looks.
4. **Approve the rename migration, its backup-only rollback and the drain note** (§7): it cannot be reversed by a script.
5. **Is seven days the right "at risk" window**, and should one overdue task alone mark a project at risk (§6.4)?
6. **Confirm the removal threshold.** **Call:** the `MODULES.md` §11 row says "decided by the owner at each release, against the
   measured use", as issues' does; the measurable rule required before Projects is sold as an edition (`MODULES.md` §10) is
   the owner's to set.
7. **Do people need short item keys** to say aloud in the meeting ("item 14")? Left out (§6.1); a counter and a column later.

## 13. Proposed decision record (number allocated by the builder)

> **D-NNN. Purlay Projects replaces Issues: projects, typed work items, copied templates, gates and a derived overview — builds on
> D-250, D-283, D-289, D-291; amends D-254.**
>
> **Context.** Issues (D-254) was built as the smallest module that exercises every seam, and has done that job. Teams need
> projects with stages, an overview of which are late, and conversation tied to work, and the repository's next step (a module
> linking to issues, D-291 §5) would have split one idea across two modules.
>
> **Decision.** (1) One module, `projects`, absorbs `issues`; issues become work items with no project, the table renamed in
> place (on every database that applied the issues set, whatever `MODULES` says, amending D-250 rule 5 for a retired
> module's tables), the id `issues` read as `projects` for one release and then refused, and reserved for good. (2) One work-item table;
> an item's type comes from its project and differs only by name, icon and "may contain items"; every container is a gate that
> cannot close while a child is open, and nesting is two levels. (3) Templates are copied into a project at creation and never
> linked; workspaces save their own from a project; the product ships three generic ones. (4) Project health — late, at risk, on
> track, done — is derived from due dates and item state by one pure function, against the viewer's date, and never stored or
> hand-set. (5) Chat lists `projects` as optional: it turns messages into items, keeps the thread of a project or item in a
> table of its own, and posts status lines on a fact; projects knows nothing of chat. (6) Projects is a grant; the owner requires Projects-only per
> workspace, which waits for chat to become a grant, a separate decision; until then it runs as `MODULES=projects`. (7) No custom fields, dependencies, automation, Gantt,
> capacity, time tracking, AI or token API in this cut.
>
> **What stands of D-254.** §2 (any member writes, last write wins, real deletes); §3's keys to the core only, with D-355;
> **§4 entirely** (hooks held whether or not the module runs); §5 (an erased author's text stays, assignments go; the formats;
> audit by id; a count under the workspace lock); §6's plain `404` for a module not run; §7's chunk and gate; the rejected list.
>
> **What is amended.** §1: the record gains a project, a type, a status, a parent and a due date; attachments stay out
> until `AttachmentOwner` is decided; comments stay out (the conversation is chat's thread); no link to an outside service. §3: the table
> is `work_items` in `projects`' set. §5: `ISSUES_PER_WORKSPACE_MAX` / `ISSUES_LIMIT` become `WORK_ITEMS_PER_WORKSPACE_MAX`
> (50 000) / `WORK_ITEMS_LIMIT`; actions become `work_item.*`, the old `issue.*` rows stay readable. §6: the routes are
> `projects`' (§6.6 of the design). §7: the screen is `/w/:slug/projects`, and `/w/:slug/issues` redirects.
>
> **Rejected.** Growing `issues` in place (a name and a decision that describe something else); a second module over issues
> (a boundary crossed by every overview row and every gate, with no transaction over both); live-linked schemes; hand-set
> project status; a warning-only gate; projects knowing chat (the registry allows one direction, and the posting is chat's).
>
> **Cost of reversing.** Before release, deleting a folder. After, restoring the backup taken before the upgrade (no down
> migrations, D-86), losing later writes; once projects hold items, going back to Issues is a data migration of its own.

## 14. Order of work, and what is left to the builder

Each step ships alone. **Work item zero**, separate and with its own decision: make chat a grant module (§8.2); it gates only
the Projects-only edition on a shared instance, not the steps below.

1. The decision (§13), `GLOSSARY.md` rows, `UX.md` section, `MODULES.md` §11 row and section — documents first.
2. `bun run module:new projects`; the manifest, set, tables, contract, limits, health function, routes, permissions, audit,
   notices, search, ports, facts, data hooks; issues' code moved into it, not copied.
3. The migration (§7), its alias, the core value rewrite, the compat exception, and the upgrade tests.
4. Web: manifest, `door` and `sidebar` slots, overview, project with tabs, item panel, My work, No project, templates page,
   front door, redirect.
5. Chat's side (§6.9) and the "chat without projects" case.
6. Projects-only: Updates in the core, the find in the palette.

**Left to the builder:** wire field names and TypeBox shapes; the item glyph list; index names; the core rewrite's batch
size; how a consumer's posted message reaches open sockets (*builder to verify*); each screen's layout within the tokens;
shortcut keys clear of chat's; copy within `GLOSSARY.md` and D-348; `module:new`'s decision skeleton or `decision:new`, not
both; the order inside step 6; `MODULE_BYTES` and the `HOT_PATHS` baseline, measured.
