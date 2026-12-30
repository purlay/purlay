# Purlay Projects — design

Date: 2026-11-29, amended 2026-11-30 · Status: decisions 1–9 were taken with the owner on 2026-11-29 and are recorded in
D-364; decisions 10–16 were taken with the owner on 2026-11-30 (tasks and projects are built together: three levels, blocking
dependencies, time and estimates, views) and are proposed as a second record amending D-364 (§13). Every other choice is
marked **Call:**. Where a 2026-11-30 decision changes an earlier sentence, the sentence is rewritten and the new rule lives in
§6.11–§6.25. **Amended 2026-12-01:** the owner approved the screens as built and required the approved design's interface **and
functions** whole ("extras are allowed, nothing may be missing"), and took seven decisions (§3, rows 17–23); what they add is
§6.27–§6.36, and each earlier sentence they change says so where it stands.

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
- Work inside a project is deep enough to run the project on (decision 10): items nest three levels, an item can block
  another and cannot finish while its blocker is open, and every item carries a start, a due date, an estimate and the time
  logged against it, rolled up to its parent, its stage and its project.
- The overview says not only *that* a project is late but *what holds it*: "Stage Trial missed 21 Nov · Install waits on
  Supplier sign-off, 5 days late" (§6.15).

### Non-goals (first cut)

Custom fields of any kind (a later item, §6.22; amended by D-457 on 2026-12-20: a project's typed fields are in); an automation or rule engine, or workflow scripting (a permanent non-goal,
`PRD.md` §6); transition rules between statuses; automatic scheduling or levelling of resources; timesheet approval, billing
rates and invoices; any AI feature (`PRD.md` §6); a connector to another business system; **a public API with tokens and
outgoing webhooks for Projects** (a follow-up, §9); files attached to items (a separate decision: `AttachmentOwner` has no
design, §4.4); private projects; guests invited into a project; roadmap
and idea views (later views or types inside Projects, never new products, decision 9); live updates over the socket (§4.2).
Why each of the larger ones stays out is §6.22. Gantt (the Timeline view), dependencies, time tracking and a per-person
workload view were non-goals of the first draft and are goals since decision 10. Human-readable item keys (§6.26, built
2026-11-30) and a manual order kept per item and changed by drag (decision 18, §6.28) were non-goals of the first draft too.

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
| 2 | **One work-item model.** An item has a type from its project; types differ only by name, icon and "may contain other items". No per-type fields. *Amended by D-457 (2026-12-20): a project defines its own typed fields, the same for every type of it.* | One table, one list, one search source; custom fields were a non-goal until D-457. |
| 3 | **Templates are copied into the project at creation, never linked.** A template holds types, an ordered status list (no transition rules), and optionally stages and items. Workspaces write their own; the product ships a small generic set. | A shared scheme that changes under existing projects is the administrative weight the teams left behind. |
| 4 | **A stage (gate)** is a container item with a due date that cannot be closed until its contained items are done. | Approval gates are the customer-projects team's core; making them items keeps one model. |
| 5 | **The overview** is the heart: health derived from dates and item state, never hand-set. | The meeting must trust the screen without a ritual of updating it. |
| 6 | **Small chat integration**: a message becomes an item; projects and items have a conversation; status changes post a short line when chat runs; clean degradation without chat. | The second need of §1: conversation tied to work. |
| 7 | **The owner's requirement — sellable per workspace**: chat-only sees no Projects, Projects-only sees no chat, both see both. Today's code meets chat-only and both, not Projects-only on a shared instance (§8). | D-250 rule 9, D-289. |
| 8 | **UI**: the rail chooses the product; the 264 px sidebar is the module's; List / Board / Calendar tabs inside a project switch views, never products. | One spatial model: rail = where, sidebar = what, tabs = how. |
| 9 | Name **Purlay Projects**; roadmap and ideas are later views or types inside it. | No product sprawl. |
| 10 | (2026-11-30) **Tasks and projects are built together**, not tasks shallow first: each milestone advances both. | A project whose items cannot be planned, blocked or timed is a list, and a list is what the teams already had. |
| 11 | (2026-11-30) **Three levels**, e.g. epic → task → sub-task, held by the contract and the database, with parent rollups of progress, dates, estimate and time; a move keeps the limit and the lock order (§6.11, §6.14). | The work the teams plan has one more level than a stage and its items. |
| 12 | (2026-11-30) **Blocking dependencies**, both directions (*blocks* / *blocked by*) and a plain *related* link; a blocked item cannot reach a done status while a blocker is open; no cycles; links may cross projects within a workspace (§6.12). | A plan whose order lives only in people's heads is the plan the overview cannot explain. |
| 13 | (2026-11-30) **Time and estimates are first-class**: start, due, estimate, logged time (entries and a timer), remaining, rollups; time is for planning, not surveillance (§6.13). | "Late" means little without how much work is left. |
| 14 | (2026-11-30) **Health stays derived by one pure function**, with blocked work and remaining estimate among its inputs (§6.15). | Decision 5 still holds: nobody sets a health. |
| 15 | (2026-11-30) **Views are a pluggable registry**: List, Board, Timeline (per project, then the portfolio on the Overview), Calendar; saved views; grouping and sorting; My work and a workload per person (§6.17). | One spatial model (decision 8) with as many ways of seeing as the work needs. |
| 16 | (2026-11-30) **No rule engine, no workflow scripting, no custom-field builder** in this plan (§6.22). Chat stays its own product on the rail; the chat link (§6.9) is a milestone of its own. *Amended by D-457 (2026-12-20): the custom-field builder is in — a project's own typed fields; no rule engine or scripting still.* | The weight the teams left behind (§1). |
| 17 | (2026-12-01) **Who sees another person's time entries is a permission of the workspace's role management**, adjustable per role, not a fixed rule. Default: **team-transparent**, as the approved design draws it — a member sees the entries on the items of the projects they can open; per-person reports and exports are a separate permission, the lead's (in their project) and admins'. Time is for planning, not surveillance (§6.30). | The approved panel shows colleagues' entries; a team that wants less can say so without a release. |
| 18 | (2026-12-01) **"Manual order" is a real order**: a rank stored per item, changed by dragging rows (and by a menu and the keyboard), safe under concurrency within the one lock order (§6.28). | The design's default sort is Manual order; a label over creation order would be a lie. |
| 19 | (2026-12-01) **The left menu is the owner's reference drawing**: the workspace mark, Chat, Projects, a rule, Inbox with its count, Search, Mentions, Saved; the sidebar Overview, My work with its count, No project with its count, Projects with health marks, the open project's pages beneath it (List, Board, Timeline "Soon", Calendar "Soon"), Archived (§6.34). | One spatial model, drawn once. |
| 20 | (2026-12-01) **No byte budgets.** The web's sizes are reported, never a gate (D-370); **performance is the gate**: every milestone measures frame time, interaction and load times (D-369's lines) and fixes what is slow. | What a person feels is time, not bytes. |
| 21 | (2026-12-01) **Guests are read-only on items** (§6.7's Call of the same day stands; time included, §6.30). | Least privilege for people outside the team. |
| 22 | (2026-12-01) **A project key's old values are not kept for now**; an alias table may come later if needed (§6.26). | YAGNI until a renamed key's old links are missed. |
| 23 | (2026-12-01) **Every new string is translated into Turkish** in the task that adds it, and every new term is a glossary row in English and Turkish (§6.10's words). | Turkish is a first language of the product, not a later pass. |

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
- A **work item** ("item") has a title, a body, a state (`open` or `done`), an assignee, an optional start and due date, an
  optional estimate, the time logged against it, and — when it is in a project — a type, a status and optionally a parent
  (§6.11), and links to other items (§6.12).
- A **status** belongs to one project, has a name, a position and a **category**, `open` or `done`. The category is what every
  derived rule reads; the name is what a person sees. Item *status* is hand-set; project *health* is derived. The two
  words are never used for each other.
- A **container** is an item whose type is marked `contains` (a stage, an epic, a milestone). **Every container is a gate**: it cannot reach a
  `done` status while any child is open. A **stage** is what the overview calls a container; templates name container types
  *Stage*, *Milestone* or *Phase*. Since decision 11 an item that is not a container may hold sub-items too (§6.11); the
  flag keeps one meaning, *this is a gate*.
- A **template** is a definition (types, statuses, optional containers and items with due offsets) that is copied, never
  referenced.
- **Call:** a project has an optional **start date** besides its due date, and a template's ready-made items carry due dates as
  offsets in days from it. A template cannot hold calendar dates that mean anything for the next project; offsets from a start
  can. Since decision 13 an item also has an optional start date, and a template item a start offset (§6.13).
- **Call:** every container is a gate, rather than a second flag "is a gate". Decision 2 allows types to differ by one rule only,
  and a container that can close with open children is false in any template.
- **Call (amended 2026-11-30, decision 11):** nesting is at most **three** levels; the rules are §6.11. The first draft's two
  levels (a container and its children) are the first two of them.
- **Call:** items without a project (every migrated issue, and new ones made from "My work" or from a message without choosing a
  project) have no type, no status row and no parent: only the state `open`/`done`, shown as *Open* and *Done*. This keeps
  decision 1's "no project" honest without inventing a hidden project.
- **Call:** an item may move into, out of, or between projects. Its type becomes the destination's first non-container type, its
  status the destination's first status of the same category, its parent is cleared, and an item moves to another project
  only with no children (amended 2026-11-30: any parent, not only a container; §6.11). Types are project-local (decision 3),
  so the mapping is by category and position, never by name. Its links and logged time go with it (§6.12, §6.13).
- **Call:** no manual ordering and no item keys in the first cut. Items sort by due date then creation; statuses and types by
  their position. A drag on the board changes status, never rank. **Amended:** item keys came with the approved screens
  (§6.26, 2026-11-30); a manual order stored per item came with decision 18 (§6.28, 2026-12-01). A drag on the board still
  changes status, never rank.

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

This is the shape M1 built (`projects/0001`–`0005`). What decisions 11–15 add — depth, dates, estimates, links, time,
comments, followers, saved views — is §6.18, in later files of the same set, every one additive.

Invariants the service holds (tested, not expressible as checks): `state` equals the category of `status_id` whenever
`status_id` is set; a container sits at the first level only and holds no container (§6.11); a parent that is `done` has no
open child.
- **Call:** `state` is stored on the item beside `status_id`, not derived by a join. Items without a project need it anyway,
  the overview's aggregate reads one table, and the rename keeps `issues.status` as this column.
- **Call:** a template is one validated JSONB document, not four tables. It is only ever read whole and copied whole; a
  TypeBox schema in `packages/types` validates it at the boundary (`definition` version 1: `types[]` with a local key, name,
  glyph and `contains`; `statuses[]` with key, name, category; `items[]` with key, type key, title, optional body, optional
  parent key, optional `dueOffsetDays` from the project's start date). **Version 2** (2026-11-30) adds three levels of
  parent keys, `startOffsetDays`, `estimateMinutes` and `links[]` (`blocks` or `relates` between two item keys); version 1
  is still read, as version 2 without them.
- **Call:** the shipped templates are constants in code, not rows, named in both catalogues. When a project is made from one,
  its type and status names are copied in the creator's language and are data from then on. The set (generic by design):

| Template | Types (container marked ●) | Statuses (category) | Ready-made |
|---|---|---|---|
| **Simple list** | Task | To do (open), Done (done) | nothing — the shape of today's Issues |
| **Software team** | Epic ●, Milestone ●, Task, Bug | Backlog, To do, In progress, In review (open); Done, Won't do (done) | nothing |
| **Staged delivery** | Stage ●, Task, Document | Not started, In progress, Waiting (open); Done, Not needed (done) | five stages — Plan, Prepare, Trial, Approval, Handover — due at +14, +42, +70, +84 and +98 days from the start |

Software team also carries the field Environment, and Staged delivery the fields Waiting for and Document link (D-523).

A team's own process (its approval steps, its documents) is made by building one project by hand and saving it as a template.
- **Call:** templates are made by **Save as template** on a project (types, statuses, containers and their items, due dates turned
  into offsets from the project's start), then renamed or deleted. No template editor in the first cut: the editor is a project.

### 6.3 Limits (named constants in `packages/types/src/projects.ts`, each with its code)

| Constant | Value | Answer | Why this size |
|---|---|---|---|
| `PROJECTS_PER_WORKSPACE_MAX` | 500 | `409 PROJECTS_LIMIT` | bounds the overview, which is not paginated (§6.5) |
| `WORK_ITEMS_PER_WORKSPACE_MAX` | 50 000 | `409 WORK_ITEMS_LIMIT` | replaces `ISSUES_PER_WORKSPACE_MAX`; a count, not bytes, for D-254 §5's reason; quota kind `projects:items` |
| `WORK_ITEMS_PER_PROJECT_MAX` | 2 000, **5 000** from 2026-11-30 (§6.19) | `409 PROJECT_ITEMS_LIMIT` | bounds a board, a timeline, a project's snapshot and a gate's child count |
| `TEMPLATES_PER_WORKSPACE_MAX` | 50 | `409 TEMPLATES_LIMIT` | |
| `TYPES_PER_PROJECT_MAX`, `STATUSES_PER_PROJECT_MAX` | 12 each | `409 PROJECT_SHAPE_LIMIT` | a board of more than twelve columns is not a board |
| `TEMPLATE_ITEMS_MAX` | 300 | `400 VALIDATION_FAILED` | a template copied in one transaction |

Counts are taken under the workspace row locked (`requireRoom`, as issues), overrides through `workspace_quotas`; formats are
D-254 §5's. **Call:** every value here is mine, one constant each; the item cap rises from 10 000 to 50 000 because items now
include every task of every project. The limits of depth, links, time, comments and saved views are §6.19.

### 6.4 Derived health (decision 5)

The rule is one pure function in `packages/types/src/projects-health.ts`, used by the API to build the overview and by the
web only to mark an item row overdue. Nothing stores health. It reuses the idea of the 2026-11-18 derived-status spec
(the claim-and-derived-status design of 2026-11-18): a table of stages, first match wins, computed from
facts already recorded by one pure function, so nobody moves a card to keep the picture true.

**Call:** it lives in `packages/types` so server and client cannot disagree, pure, with `today` an argument.
**Call: "today"** is the viewer's local date (due dates are `DATE`s), sent as `today=YYYY-MM-DD` and refused (`400`) more than a
day from the server's UTC date. There is no workspace time zone (§4.12); a project may flip a few hours apart for two people.

This section is the rule M1 built. **Decision 14 widens it** with blocked work and remaining estimate; the widened inputs, the
two rules it adds and the blocker chain in the "Why" are §6.15, which keeps every rule below, in its place.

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
| snapshot, links, time, timer, comments, follow, saved views, workload | §6.20 | added by decisions 11–15 |

- **Gate rules (decision 4).** **Call: blocking, not a warning.** Moving a container to a `done` status while a child is open
  answers `409 STAGE_HAS_OPEN_ITEMS` with the open count; adding an item under a done container, or reopening a child of one,
  answers `409 CONTAINER_DONE` ("Reopen the stage first"). Reasons: a gate that can close with open work is a checkbox, and
  the overview would call a project on track whose stage was closed over open items. A team that deliberately drops work
  moves it to a `done`-category status such as *Not needed*, which is visible and audited. Concurrency: a child's write locks its
  parent row `FOR KEY SHARE` and checks it is open; a container's close locks its own row `FOR UPDATE` and counts open
  children, so the two serialise and a race cannot leave a closed gate over an open child. Key share and not share, so a
  sweep that changes no key of the container (a member who left, an erasure) is never waited on by the child's write.
  **Amended 2026-11-30:** the rule "no `done` while a child is open" holds for every parent at every level; only a container's
  close is a sign-off restricted to the lead (§6.11). A blocked item has a second check after the gate (§6.12).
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
| Create a project, edit any project's fields (but its lead, its key and its archive mark), types and statuses; create and edit items | any member | D-254 §2 |
| Change a project's lead | the current lead, or an admin or owner (`projects.close-any-stage`) | **Call:** otherwise any member could make themselves lead and pass a gate; at creation the creator names the lead |
| Make a container (a stage, an epic, a milestone) | the project's lead, or whoever holds `projects.close-any-stage` (admin and owner); with no lead, only the latter | **Call (decision 4, 2026-12-01):** a container shapes the plan its gates are passed on; there is no change of an item's type, so making one is the only door |
| Close or reopen a container (pass a gate) | the project's lead, or whoever holds `projects.close-any-stage` (admin and owner); with no lead, only the latter | **Call:** a gate is a sign-off, so it is restricted; reopening is symmetrical |
| Delete an item | its creator, or `projects.delete-any` (admin); one whose branch holds open work back, only as the row "Delete an item that holds open work back" below says too | D-254 §2, renamed from `issues.delete-any` |
| Delete a project | its creator or lead, or `projects.delete-any`; one whose items hold open work back in another project, only as the row "Delete an item that holds open work back" below says too | |
| Change a project's key; archive or restore it | its creator or lead, or `projects.delete-any` (admin and owner); anyone else `403 FORBIDDEN`, a save of the same value `200` | **Call (owner, 2026-12-02, D-373):** the key is what every item's key and every link to one is made of, and an archive freezes the project for everybody (D-371); reverses this table's earlier "any member" for these two. The web offers Archive, Restore and Delete only to them |
| Save, rename and delete templates | `projects.manage-templates` (admin) | **Call:** templates shape every future project; members use them, admins curate them |

Added by decisions 11–15 (each declared in the manifest where it is first asked, `permission-emissions.test.ts`):

| Action | Who | How |
|---|---|---|
| Close a parent that is not a container (a task with sub-tasks) | any member, once its children are done | **Call:** only a container is a sign-off; a task's own sub-tasks are the assignee's to finish |
| Add or remove a link (but the row below) | any member who can see both items | **Call:** a link states a fact about the work, as a status does; removing one is audited |
| Remove a `blocks` link, whatever its ends and wherever they are | the lead of each project it joins (one, when both ends are in it), or `projects.override-block` (admin and owner); with an end in no project or in a project with no lead, only the latter | **Call (owner, 2026-12-05, D-378):** taking the link away would finish the dependant over the lead the override is for; with a done end too (2026-12-05, inside one project since P0.3c), else finish, unlink, reopen, finish undoes it; a related link stays any member's |
| Finish a blocked item while a blocker is open ("Finish anyway") | the lead of the item's project, or `projects.override-block` (admin and owner); with no lead, only the latter | **Call:** an override is a judgement over somebody else's work; it needs a reason, posted as a comment, and is audited (§6.12) |
| Move an open item with an open blocker out of its project (to another or to none) | the same people as "Finish anyway", for the project it is in; with no project, only `projects.override-block` | **Call (D-378, audit F1):** the say stays where the item is; otherwise the lead of the project it lands in could finish it over its own lead |
| Reopen an item that a done item waits on | the lead of each such done item's project, or `projects.override-block` (admin and owner); a done item in no project or in a project with no lead leaves it to the latter; with no done item waiting on it, any member | **Call (owner's delegated ruling, 2026-12-05, D-378, audit P0.6 A):** otherwise any member undoes a block in three requests (finish the blocker, finish the dependant, reopen the blocker); `403 BLOCKING_LEAD_REQUIRED` |
| Move an item at either end of a `blocks` link (done or open) out of its project | the same people as "Finish anyway", for the project it is in; with no project, only `projects.override-block` | **Call (D-378, audit P0.6 item 1, widened to done items, owner to confirm):** otherwise the lead of the dependant's project takes the blocker in and removes the link as lead of both, or a member moves a done dependant into a project they lead and reopens its blocker there; `403 BLOCKING_LEAD_REQUIRED` |
| Delete an item that holds open work back (an open item of its branch blocking an open item outside it), or a project whose items hold open work back in another project | whoever may delete it and may also remove those links: the lead of each project they join, or `projects.override-block` | **Call (D-378, audit P0.6 item 2):** otherwise a blocker's maker deletes it and unblocks another lead's work; `403 BLOCKING_LEAD_REQUIRED` |
| Log, edit and delete one's own time | any member, on any item they can see | §6.13 |
| Log, edit or delete another person's time | the lead of the item's project, or `projects.manage-time` (admin and owner) | **Call:** a lead corrects the plan's numbers; nobody else writes in a colleague's name |
| See another person's time entries, one by one | **amended 2026-12-01 (decision 17):** whoever holds `projects.read-time-entries` — by default every member (team-transparent), adjustable per role — and the lead of the item's project always | totals per item are every member's; §6.30 |
| See per-person totals across items, a person's days, and export them | `projects.report-time` — by default admins and owners; the lead of a project for that project | **Call (2026-12-01):** a report about a person is a different act from reading an item's entries; §6.30 |
| Edit or delete a comment | its author; delete also `projects.delete-any`; an override's reason never alone | as items; §6.12 |
| Delete an item whose branch holds another person's time | the project's lead, or `projects.delete-any` | **Call (after review):** a creator does not erase a colleague's record (§6.13) |
| Share a saved view with a project, or delete a shared one | its owner; deleting also the project's lead or an admin | §6.17 |

**Call (2026-12-01, owner):** a guest whose access names `projects` sees and changes nothing in this release: every make,
change and delete of an item, a comment or a project is `403 FORBIDDEN` (`requireWriter`); following an item stays theirs,
as it changes nothing of it. A guest may still be an item's assignee or a project's lead. The web asks `useCanEditProjects`
and hides what would be refused. A guest's members list holds only the people of their conversations, so a project's answers
name the members it names (`ProjectDetail.people`, `ProjectOverview.people`).

**Call (owner, 2026-12-02, D-373, upholding D-371):** an archived project stays frozen whole: none of its items is moved out
of it or given back to nobody while it is archived; it is restored first, by one of its governors above.

**Call:** no private projects in the first cut (every member sees every project, as with issues today). Open question 2.

Permissions are manifest declarations asked through `permissions.holds` (D-265); each is tested through its route, per role.

### 6.8 What the module tells the build

| Channel | Projects |
|---|---|
| Manifest | `id: 'projects'`, `requires: []`, `optional: []`, `degrades: {}`, `provides: ['projects.records']`, `entitlement` left out (a grant), `frames`/`events`/`jobs` empty. **Call:** `budget` a third of the pool and `deadline: { ms: 8_000 }`, issues' numbers (`features/issues/budget.ts`), since the module takes issues' place and chat's measured share (D-269) assumed them |
| Facts | publishes `projects.item-status-changed` (item id, project id or none, actor id, the two status names ≤ 40 characters, the two states), **Call:** `absent: 'drop'` (§6.9 item 5); consumes `core.member-left` |
| Member left | open items assigned to the person lose the assignee; projects they lead lose the lead (**Call:** a lead who left is a lead nobody can ask); done items keep theirs (D-355) |
| Notices | **Call:** one kind (the meeting reads the overview; reminders waited for a worker of the module's own and came with D-522), `work_item_assigned` (`needsYou`, `pushed`, not `mailed`), written in the assignment's transaction through the `NotificationSink`, words in `notice-words.ts` without the title, as issues |
| Search | **Call:** two sources, `projects` (project names, one more trigram index) and `work_items` (item title and body, the two trigram indexes, renamed), each with its own `more`, so newer items never push a project out; an item's hit names its project in `within`; members read everything, so the workspace is the only narrowing |
| Ports | `projects.records` resolves `project` and `work_item` to their name or title (a read, as `issues.records` is today) |
| Audit (`PROJECTS_AUDIT_ACTIONS`, read by `audit.read`) | `project.created`, `project.deleted` (**amended 2026-12-02, D-373:** with `name`, `key`, `items` and `open`, since its id then names nothing), `project.renamed`, `project.key_changed`, `project.statuses_changed`, `project.types_changed` (D-373: `from`/`to`, the names, a list's joined by `, `), `project.archived` (from/to), `project.lead_changed` (from/to ids), `work_item.created` (a template's ready-made items are recorded by their project's `project.created`, not one entry each), `work_item.status_changed` (from/to status ids and states), `work_item.assigned` (from/to ids), `work_item.moved` (from/to project and parent ids), `work_item.deleted` (with `children` count), `template.created`, `template.deleted`; targets `project`, `work_item`, `template` in `modules/audit/audit.ts` |
| Erasure | the person leaves every assignment and every lead; what they made stays under the anonymised account (D-254 §5 stands) |
| Purge | `work_items`, `project_statuses`, `project_types`, `projects`, `project_templates`, by name |
| Export | all five tables in the workspace export; the personal export holds the items the person made or is assigned and the projects they lead |
| Retention | none: a project is the workspace's record, kept like a message |
| Lifecycle | each table in `TABLE_LIFECYCLE` and `TABLE_OWNERS`; hooks ask `tableExists` (D-254 §4) |
| Added by decisions 11–15 | the notices, audit actions and hooks of links, time, comments, followers and saved views are §6.21; the "one kind" Call above is amended there |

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

**Amended 2026-11-30 — comments.** An item now has comments of its own (§6.16), so a Projects-only workspace can discuss work.
**Call:** the chat thread stays what this section says, an optional conversation in chat where chat runs; the two are not
mirrored into each other (a sync of two places to talk is the weight decision 16 refuses). The item panel shows the comments
always and, where chat runs, **Discuss in chat** beside them.

### 6.10 Web

- **Rail (decision 8).** The rail's top group holds one **product door** per module that has one, in registry order: **Chat**
  (chat's existing front-door entry) and **Projects**. A hairline divides them from the places that follow (chat's inbox,
  questions, search, shared, saved, drafts, and the core's Updates where chat is absent). A door is drawn only where the
  workspace has the module (`useModules`). **Call:** the web manifest's `ModuleLink` gains `door: true` for at most one entry
  per module (held by `registry.test.tsx`); the rail draws doors first. Chat's door is relabelled *Chat* / *Sohbet* (a new key,
  the old `sidebar.channels` stays for the sidebar's heading). A workspace with one product still shows its door, so the shape
  does not change when a second is granted. **Amended 2026-12-01 (decision 19):** the places under the hairline are Inbox with
  its count, Search, Mentions and Saved; chat's other places are rows of chat's sidebar (§6.34).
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
| `/w/:slug/projects/p/:projectId?view=list\|board\|timeline\|calendar` | A project, with its views (amended 2026-11-30: the view is a query parameter of the registry M2 built, `ITEM_VIEWS`, not a route per view) |
| `/w/:slug/projects/workload` | Workload per person (§6.17) |
| `/w/:slug/projects/i/:itemId` | An item, as the project's right panel (deep link) |
| `/w/:slug/issues` | redirects to `/w/:slug/projects/none` (**Call:** keeps bookmarks for one cheap route) |

**A project** has a header (name, health, lead, dates, current stage, progress, "Conversation: #channel" where chat runs, a
menu with Edit, Save as template, Archive, Delete) and its **views** inside it, an ARIA tablist, its choice in the address.
The first draft's three tabs follow; decisions 11–15 add the tree, the Timeline and saved views (§6.17):

- **List**: containers as headings with their children beneath, then items with no parent; each row shows type glyph, title,
  status, assignee, due date (overdue marked by the shared rule). Keyset pages.
- **Board**: one column per status in position order, cards sorted by due date, drawn in windows (§6.25). A card moves by drag
  **or** by its status menu, so no action is drag-only. A drop that the gate refuses moves back with the server's words.
- **Calendar**: a month of items by due date, containers marked; a day with more than three shows "+N". Items without a date
  are listed beside the month.
- The **item panel** (the thread panel's 440 px place, `UX.md` §2): title, body as text (markdown rendering is chat's), type,
  status, assignee, due date, parent, project, and **Conversation** ("Open thread" or "Discuss") where chat runs. **Amended
  2026-11-30:** an edit is shown at once and confirmed, or moved back, by the server's answer (optimistic, §6.25); the
  first draft painted only from the answer, as issues' screen did. Since decisions 11–15 it also holds the item's place in the
  tree (breadcrumb and children), start, estimate, remaining and logged time with the timer, its links (§6.12), and its
  comments with Follow (§6.16).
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
| Lead, due date | Lead, Due | Proje sorumlusu, Son tarih | *Sorumlu* only inside a sentence (G0b fix, 2026-12-02) |
| Status (of an item) | Status | Durum | Hand-set |
| Health (of a project) | Health | Gidişat | Derived; never *Durum* |
| Late / At risk / On track / Done | Late, At risk, On track, Done | Gecikmiş, Riskte, Yolunda, Bitti | *Bitti* as D-348 has it for issues |
| Board / List / Calendar | Board, List, Calendar | Pano, Liste, Takvim | |
| Discuss, Archive | Discuss, Archive | Konuş, Arşivle | *Konuş* opens or starts the item's thread |
| Sub-item | Sub-item | Alt iş | An item under an item; the template's type name is shown when it has one |
| Blocks / Blocked by / Related | Blocks, Blocked by, Related | Engelliyor, Engelleniyor, İlişkili | *Engellendi* as the state word; never *Engelli* (disabled) |
| Finish anyway | Finish anyway | Yine de bitir | The override of §6.12 |
| Start, Estimate, Logged, Remaining | Start, Estimate, Logged, Remaining | Başlangıç, Tahmin, Harcanan, Kalan | Hours and minutes as *3 sa 30 dk* |
| Timer | Timer | Sayaç | *Sayacı başlat / durdur* |
| Progress | Progress | İlerleme | Of a parent, a stage, a project |
| Comment, Follow | Comment, Follow | Yorum, Takip et | |
| Timeline, Workload, Saved view | Timeline, Workload, Saved view | Zaman çizelgesi, İş yükü, Kayıtlı görünüm | |
| Manual order (2026-12-01) | Manual order | Elle sıralama | The sort a person sets by dragging rows (§6.28) |
| Blocked (state of an item) | Blocked | Engellendi | The chip on a row, a card, a sub-item; *Engellenen işler* for a count of them |
| Log time, Time entry | Log time, Time entry | Süre gir, Süre kaydı | *Kaydedilen süre* in sentences |
| Logged / estimate | Logged / est. | Harcanan / tahmin | The List's column head |
| Mentions | Mentions | Bahsedilenler | The rail's place (§6.34) |
| Activity (of an item) | Activity | Etkinlik | Comments and events together (§6.32) |
| Conversation (of a project) | Conversation | Sohbet kanalı | "Open conversation / Sohbeti aç" |
| Blank, Event (templates) | Blank, Event | Boş, Etkinlik | Template names; *Etkinlik* also names an item's activity, told apart by place |
| Waiting on a late item, Short of time | Waiting on a late item, Short of time | Geciken bir işi bekliyor, Süre yetmiyor | Health reasons (§6.31) |
| Request ID | Request ID | İstek kimliği | Beside Retry in an error state |

The Turkish words of the rows added on 2026-12-01 are proposals the glossary task confirms (decision 23); a collision is
settled there, not in a component.

`Issues / Sorunlar` leaves the glossary with the module.

### 6.11 Hierarchy: three levels (decision 11)

**The rule.** An item in a project has a **depth**: 1 with no parent, its parent's depth plus one otherwise, never more than
`WORK_ITEM_DEPTH_MAX = 3`. Depth is structure, not type: an *epic → task → sub-task* is three levels whatever the template
calls them. Items with no project have depth 1 and no parent, as before.

- **Call: a container sits at depth 1 only, and holds no container.** A stage, an epic or a milestone is the top of its branch;
  the overview's "current stage" stays a read of depth 1, and a gate inside a gate is a process nobody asked for.
- **Call:** the *Epic* type of *Software team* has a glyph of its own, `epic`: `WORK_ITEM_GLYPHS` and the
  `project_types_glyph_known` check gain it (§6.18).
- **Call: any item that is not a container may hold items**, at depth 2 or 3, so a task under a stage can have sub-tasks, and a
  task with no stage can have sub-tasks and they sub-tasks. The type's `contains` flag keeps one meaning: *this is a gate*.
- **Call: no `done` over an open child, at every level.** A parent with an open child cannot reach a `done` status
  (`409 STAGE_HAS_OPEN_ITEMS`, `details: { open, container }`); nothing is added under, or reopened under, a `done` parent
  (`409 CONTAINER_DONE`). One pair of codes, not one per level: the web's words differ by `container` ("Finish its items or
  mark them not needed" for a stage, "Finish its sub-items first" for a task). A progress of 100 % over open work would be false
  at any level.
- **Call: only a container's close is a sign-off** (lead or `projects.close-any-stage`, §6.7). A task's sub-tasks are the
  assignee's to finish; requiring the lead for every parent would stop people closing their own work.
- Because a `done` parent never has an open child, an item's write checks **its parent only**: the grandparent is open
  whenever the parent is (by induction), so the gate stays a one-row lock however deep the tree.

**Held by the database, not only the service** (§6.18): `work_items.depth SMALLINT NOT NULL CHECK (depth BETWEEN 1 AND 3)`;
`CHECK ((parent_id IS NULL) = (depth = 1))`; a column `parent_depth` written beside `parent_id`, with
`CHECK ((parent_id IS NULL) = (parent_depth IS NULL))` and `CHECK (parent_depth IS NULL OR parent_depth = depth - 1)`; and a key
`(project_id, parent_id, parent_depth) REFERENCES work_items (project_id, id, depth)`, `DEFERRABLE INITIALLY DEFERRED`, so a
child's depth is always its parent's plus one and no row can be at depth 4. Deferred so a move that rewrites a branch's depths
in one statement is checked at commit, not row by row. **Call:** a plain column with two checks, not a generated one: adding a
stored generated column rewrites the table, and the service writes the parent's depth anyway. The contract refuses first (`409 DEPTH_LIMIT`, `details: { depth, height }`), so the key
is a backstop that a correct service never trips; a trip is a bug, answered `500` with the request id.

**Moves.** A move within a project may change the parent of an item that has children: the whole branch moves.
- **Call:** refused when `new parent's depth + height of the branch > 3` (`409 DEPTH_LIMIT`, the height said), when the new
  parent is the item or one of its descendants (`400 VALIDATION_FAILED` on `parentId`), when the new parent is a container and
  the item is one, or when the new parent is `done` (`409 CONTAINER_DONE`). The branch's depths are rewritten in the same
  statement.
- **Call:** a move to **another project** keeps the first draft's rule widened: only an item with no children moves (refused
  `400 VALIDATION_FAILED` on `projectId`, as the move answers today); it lands at depth 1 (§6.1). Carrying a branch across would map every type and status of every descendant at once, which the person
  cannot review in one dialog.
- A parent change is checked against the dependency graph as well (§6.12): moving a child under a parent can close a cycle
  through "a child must finish before its parent"; and a `blocks` link between the moved branch and its new ancestors, which
  §6.12 forbids, is refused the same way (`400 VALIDATION_FAILED` on `parentId`, naming the link).
- **Deleting a parent deletes its branch** (both levels below), whatever its type; the web's confirmation names how many items
  and sub-items, and the trail's `work_item.deleted` records `children` (all descendants), `links` and the time it held.
  **Call:** the delete locks the whole branch, deepest first, before it removes anything (`lockItems` with the branch, not
  only the children: a grandchild's write holds its own row and waits for its parent's key share, so a delete that locked only
  two levels and let the cascade reach the third would wait on it in a circle).

**Lock order, restated for three levels** (`apps/api/src/features/projects/lock-order.ts`, its comment and `lockItems`):

1. the workspace's row (a make, a move, a project's delete, **a link's write, a parent change**);
2. projects, by id;
3. work items, **deepest first** (depth 3, then 2, then 1), each depth by id. "Those that hold no others before the stages"
   was this rule for two levels;
4. rows that hang off an item — links, time entries, timers, comments, followers — after the items they hang off, by id.
   They are never locked on their own but by the statement that writes them, after the item rows above.

A single item's write still takes its own row `FOR UPDATE` and asks for its parent under `FOR KEY SHARE`; a branch move takes
the workspace row, then the branch with `lockItems` (deepest first), then the new parent under key share.

### 6.12 Dependencies (decision 12)

**The links.** Two kinds, in one table (§6.18):

| Kind | Stored | Read as | Rule |
|---|---|---|---|
| `blocks` | `source_id` blocks `target_id` | on the source: *Blocks* target; on the target: *Blocked by* source | the target cannot reach a `done` status while the source is open |
| `relates` | the two ids, smaller first | *Related* on both | none: a pointer for people |

- **Call:** one link per pair of items, whatever the kind and direction: a unique index on `(least(source_id, target_id),
  greatest(source_id, target_id))`. "A blocks B" and "B blocks A" together are a cycle anyway, and a pair that is both related
  and blocking says the same thing twice. Answer: `409 LINK_EXISTS` with the existing link.
- **Call:** an item cannot link to itself (`CHECK (source_id <> target_id)`), nor block or be blocked by its own ancestor or
  descendant (`400 VALIDATION_FAILED`): the parent waits for the child already (§6.11), so such a link is either redundant or a
  deadlock.
- An item is **blocked** while it is open and at least one of its blockers is open. Blocked is derived on read, never stored.
- **Call:** a link may be added to or from a `done` item; it blocks nothing until the item reopens.
- Adding a link and removing one both need both items in sight (§6.7); today every member sees both.

**Finishing a blocked item.** Moving an item to a `done`-category status (or `state: done`) while a blocker is open answers
`409 BLOCKED_BY_OPEN_ITEM` with `details: { blockers: [{ id, title, projectId }] (the first three by due date), count }`. The web
names them: "Blocked by Supplier sign-off and 1 more: finish them first, or remove the link". The gate of §6.11 is checked first,
then this.
- **Call: an override exists and is narrow.** "Finish anyway" is offered to the lead of the item's project and to
  `projects.override-block` (admin and owner); with no lead, only the latter. It needs a reason (1..500 characters), which is
  posted on the item as a comment of **kind `override_reason`** by the actor, so it is read where the work is and audit stays
  by id (D-222): `work_item.block_overridden` records the blocker ids and the comment id. **Call (after review):** such a
  comment cannot be edited or deleted on its own (only with its item), and does not count against `COMMENTS_PER_ITEM_MAX`, so
  the reason the owner required stays as written. The link stays: the item is done, its blocker still
  open, and both say so. A member without the right is told who has it.
- **Call:** a team dropping blocked work uses a `done`-category status such as *Won't do* through the same rule: dropping is a
  judgement too. Removing the link is open to every member and audited (`work_item.link_removed`).
- **Call: the check takes no lock on the blockers.** A blocker reopened after its dependant was finished is allowed (the work
  was done when it was done), so a blocker reopening at the same moment is the same history in another order. The gate of §6.11
  needs its lock because its invariant is permanent; this one is a check at the moment of finishing.

**No cycles.** Adding a `blocks` link from A to B is refused (`409 LINK_CYCLE`, `details: { path: [ids] }`, at most ten) when B
already reaches A through the **wait graph**: the `blocks` edges plus an implicit edge from every child to its parent (a parent
waits for its children, §6.11). Without the implicit edges "P blocks A, A blocks B, B is P's child" passes and nothing in it can
ever finish.
- **Call: the check is serialised on the workspace's row** (`lockWorkspace`, level 1 of the lock order). Locking only the two
  items is not enough: two links written at once over four different items can each see no cycle and close one together. The
  workspace row is already taken by makes and moves, link writes are rare, and the walk is short (§6.23).
- A **parent change** (§6.11) runs the same walk for the new child→parent edge, under the same lock, since it adds an edge to
  the wait graph.
- **The walk (amended after review).** One recursive statement over `work_item_links` (`blocks`) and `work_items.parent_id`
  that carries **only the node's id** and de-duplicates with `UNION`, so each item is visited once whatever the number of
  paths to it; it stops when it reaches the link's source, and otherwise when the reachable set is exhausted or it has visited
  `WAIT_GRAPH_VISIT_MAX = 20 000` items (§6.19). Carrying the path in the recursion would make a diamond-shaped graph
  exponential. The path for `LINK_CYCLE`'s details is rebuilt only when a cycle is found, by a second bounded walk back from
  the source keeping each node's predecessor. A walk that reaches the visit bound is refused `409 WAIT_GRAPH_TOO_LARGE` ("too
  many dependencies to check; remove some first") rather than run long under the workspace's row; measured from the task
  that writes it (§6.23).
- **Why the wait graph's being acyclic matters to locks as well:** a single item's write locks its own row and then its parent
  under key share; nothing else in a single write follows an edge. With no cycle in the wait graph no two single writes can
  wait on each other in a circle.

**Across projects.** **Call: links may cross projects within a workspace**, and an item with no project may be linked. The work
the teams described waits across projects (a delivery waiting on a shared team's task); every member sees every project today
(§6.7), so a link reveals nothing a member could not open. A link never leaves a workspace: its keys are `(workspace_id, id)`
pairs, so a cross-workspace link is unrepresentable.
- **A blocker in an archived project** is named like any other, with "(archived project)" beside it: every member can open
  archived projects (the sidebar's folded section, §6.10), so nothing is hidden. **Once private projects exist** (open question 2), a blocker in a project the
  reader is not in is still listed and still blocks, drawn as "An item you cannot open" with its state and due date but no
  title. **Call:** blocking is a fact about the work, not about who may read it; hiding a blocker would let an item close over
  it unseen. Creating a link needs both items in sight: an item
  the caller cannot see answers `404 WORK_ITEM_NOT_FOUND`.

**When a linked item changes.**

| Event | Effect |
|---|---|
| A blocker is **deleted** | its links go with it (cascade); the trail's `work_item.deleted` records `links: n`; the items it blocked are unblocked, and each assignee and follower is told (`work_item_unblocked`) |
| A blocker is **finished** | the items it alone blocked are unblocked and told likewise; nothing else changes |
| A blocker's project is **archived** | the link stays and still blocks (above); the refusal and the dependant's panel name it with "(archived project)" so somebody acts |
| A linked item **moves** to another project | the link moves with it; only the workspace bounds it |
| A blocker **reopens** | the items it blocks are blocked again if open; a finished dependant stays finished |

**Health and the overview** (§6.15). Blocked work feeds the health in two ways: an at-risk rule when a project's open item waits on
a blocker that is overdue in another project, and, on every row whatever its health, the **blocker chain** in the "Why": the
open item of the project whose chain ends in the most-late open item, said as "Install waits on Supplier sign-off (Customer B),
5 days late". The chain and the pick are §6.15.

**Gates.** A container can be blocked like any item ("Approval blocked by Trial"): closing it checks its children (the gate),
then its blockers. Stage-to-stage links are how a team states that stages follow each other; the product never infers order
from dates.

### 6.13 Time: dates, estimates, logged time, remaining (decision 13)

**On the item** (columns, §6.18):

| Field | Type | Rule |
|---|---|---|
| Start | `starts_on DATE` | optional; `due_on >= starts_on` when both are set (a check) |
| Due | `due_on DATE` | as before |
| Estimate | `estimate_minutes INTEGER` | optional, `0..ESTIMATE_MAX_MINUTES` (999 hours) |
| Remaining | `remaining_minutes INTEGER` | optional; **Call:** `NULL` means derived, `max(estimate − logged, 0)`; a person may set it by hand when they know better, and setting the estimate again clears it; a `done` item's remaining is 0 whatever the column says |
| Logged | `logged_minutes INTEGER NOT NULL DEFAULT 0` | **Call (amended after review):** the sum of the item's own entries, **kept on the item's row** and changed in the same transaction as every entry write, under the item's row lock `FOR NO KEY UPDATE` that the write takes anyway (§6.19). Summing entries on every read would make every list row, rollup, health and sort pay for up to a thousand entries per item; this is the item's own number, not an ancestor's, so it adds no hot row and no lock path (§6.14 still stores nothing upward). A test compares it with `sum(minutes)` after every kind of write |
| Finished at | `completed_at TIMESTAMPTZ` | set when the item reaches `done`, cleared when it reopens; the meeting view's "done since" and My work's "done lately" (§6.17). **Call:** an instant, compared with instants the client sends (the start of the viewer's chosen day in the viewer's zone), so no server zone is involved. Items done before the upgrade carry their `updated_at`, which the meeting view says ("finished before the upgrade: approximate") |

- **Call: units are whole minutes** on the wire and in the database; the web reads and writes hours and minutes ("1h 30m",
  "1.5h", "90m", and in Turkish "1 sa 30 dk") and shows "3h 30m" / "3 sa 30 dk". Rollups are sums of minutes and are shown
  rounded to the minute, never to a decimal of hours, so a column of numbers adds up as seen.
- **Call: estimates are time, not points.** One unit for the overview's arithmetic (§6.15); points are a team ritual the
  product would have to translate.

**Time entries** (`time_entries`, §6.18): an item, a person (whose time it is), a **day** (`worked_on DATE`), minutes
(`1..1440`), an optional note (≤ 500 characters, plain text), a source (`manual` or `timer`), who wrote it and when.
- **Call: an entry is a day and a duration, not a start and an end.** Planning needs how much and when, not which minutes; a
  start and end per entry is the shape surveillance tools have. The timer keeps its start only while it runs.
- **Call:** a person's entries on one day add to at most 24 hours (`400 VALIDATION_FAILED` on `minutes`), on a write and on an
  edit. Checked without a lock: two entries written at the same instant can pass it together, which is a typing guard, not an
  invariant anybody relies on. `workedOn` may be any past day and at most one day after the server's UTC date.
- **Call:** a `done` item takes time (work noticed after closing is real); an item of an archived project takes none
  (`400 VALIDATION_FAILED` on `itemId`, as assignment refuses, §6.8).
- **Edit and delete.** One's own entries: any time, no window (there is no approval to protect, §6.22). Another person's: the
  lead of the item's project, or `projects.manage-time`. **Logging on someone's behalf** is the same right; the entry names the
  person whose time it is and, apart, who wrote it.
- An entry follows its item: a moved item keeps its entries; a deleted item deletes them (counted in `work_item.deleted`).
  **Call (after review):** an item whose branch holds time logged by somebody other than the person deleting it is deleted only
  by the project's lead or `projects.delete-any` (`403`, saying whose time it holds), and the trail records the minutes per
  person; a creator does not erase a colleague's record by deleting their own item.

**The timer** (`work_item_timers`, §6.18): at most one running timer per person per workspace, on one item.
- Start: `PUT timer { itemId, startedOn }`. `startedOn` is the person's local date, refused more than a day from the server's
  UTC date, as `today` is (§6.4). **Call:** starting while another timer runs stops that one first, in the same transaction,
  and the answer carries the entry it made.
- Stop: `POST timer/stop` writes an entry of the elapsed time rounded to the nearest minute (**Call:** under 30 seconds nothing
  is written and the answer says so; from 30 seconds it is at least one minute), on the day the timer started. **Call:** a timer that crosses midnight
  logs on the day it started; splitting it is a person's edit afterwards, not a rule.
- **A forgotten timer.** Projects is a grant module with no jobs (§4.2), so nothing sweeps timers in the night. **Call:** a timer
  running longer than `TIMER_MAX_HOURS = 12` is never turned into an entry by itself: the stop answers `409 TIMER_TOO_LONG` with
  the start, and the web asks the person for the minutes (prefilled with 12 h, editable). The check is made at stop and at every
  read of the timer, so the person sees "Running for 14 h — did you forget it?" the next time they open Projects.
- Discard: `DELETE timer` drops it with no entry. A person who leaves the workspace, or is erased, loses a running timer and
  nothing is logged.
- **Call: starting over a forgotten timer** answers `409 TIMER_TOO_LONG` for the old one first; it is settled before another
  starts. **A stop the rules refuse** (the day's 24 hours, the item's thousand entries, an archived project) leaves the timer
  stopped and the minutes asked of the person with the reason, so no time is lost in silence.
- **Locks.** A timer write reads the person's timer row without a lock to learn its item, locks the item rows it will touch in
  the item order (§6.11, by id; starting over another timer touches two), then locks the timer row and reads it again; if it
  changed meanwhile, the write is answered from the row as it now is. A stop and the item's delete thus take the item first,
  as every other writer does, and cannot wait on each other in a circle.

**Who sees what — time is for planning, not surveillance.** **Amended 2026-12-01 (decision 17):** the third row was "the lead of
the item's project and `projects.manage-time`"; it is now a permission adjustable per role, team-transparent by default, and
per-person reports are a separate permission. The rules in full are §6.30.

| What | Who sees it |
|---|---|
| An item's estimate, remaining, total logged, rollups | every member, as the item |
| One's own entries, with notes, and one's own timer | the person |
| Another person's entries on an item, one by one, with notes | `projects.read-time-entries` (by default every member) and the lead of the item's project (§6.30) |
| Per-person totals across items, a person's days, and their export | `projects.report-time` (by default admins and owners) and a project's lead for that project (§6.30) |
| Whether somebody's timer is running | **nobody else** |
| Workload (§6.17) | every member; it reads assignments and remaining (which uses an item's total logged, as every member sees it), never anyone's entries or logged time per person |
| The workspace export | its existing audience (owner and admins), every entry; the personal export holds the person's own |

**Call:** no notice is ever sent because time was logged or not logged; no "hours this week" ranking of people; no activity
timeline per person. The trail records entry writes by id and minutes (§6.21), so a correction made in someone's name is
visible, not their working day.

**Time zone.** **Call: still no workspace time zone** (§4.12). Every date here is a calendar day chosen in the writer's own day
(start, due, `worked_on`, `startedOn`), and "today" is the viewer's (§6.4), so no rule needs a zone the server would apply. A
workspace zone is a column of the core's `workspaces` and a decision of its own; it would settle only the few hours around
midnight in which two people of a distributed team read a project differently, which §6.4 already accepts.

### 6.14 Rollups

**What a parent shows**, computed from its descendants (two levels below at most):

| Rollup | Rule |
|---|---|
| Progress | **Call:** by estimate when any leaf below has one: Σ estimate of done leaves ÷ Σ estimate of leaves that have one, with "n without estimate" said beside it; otherwise by count: done leaves ÷ leaves. Always shown with its basis ("by estimate", "by count") |
| Span | earliest start and latest due among its descendants and itself; **"ends after its due"** when the latest descendant due is after the parent's own |
| Estimate | Σ of descendants' estimates, beside the parent's own (both shown: a parent's own estimate is the person's top-down guess, the sum is the bottom-up one) |
| Logged | Σ of `logged_minutes` of the parent and its descendants |
| Remaining | **Call (after review):** Σ of the remaining of the open **leaves** below; the parent's own remaining counts only when no leaf below has an estimate or a set remaining. A parent's own estimate is the top-down guess beside the bottom-up sum, never added to it: a 40 h task over 38 h of sub-tasks has 38 h left, not 78 |

A stage's rollup is a parent's; a project's is the sum over its depth-1 items, done the same way.

- **Call: derived on read, never stored.** A stored rollup would make every child's write update one to two ancestor rows, a hot
  row under every stage and a second lock path through the tree. Read cost is bounded by the project (≤ 5 000 items, §6.19):
  the web holds the project's snapshot (§6.25), every item with its own estimate, remaining and `logged_minutes`, and derives
  every rollup from it; the server needs the same sums only for the overview (§6.15), one grouped statement over
  `work_items` joined to its parent (`unnest(array[parent_id, grandparent_id])`). Measured in §6.23.
- **Call:** the rule is one pure function in `packages/types/src/projects-rollup.ts` (`rollup(nodes)`), as health is, used by the
  web on the snapshot and by the server's tests as the oracle. Rounding happens once, in the web, when minutes become words.

### 6.15 Health inputs, widened (decision 14)

**Amended 2026-12-08 (D-382, plan G5):** the two cross-project inputs below became one, `firstCrossProjectBlocker` (the overdue
blocker of another project due first, with the item it holds; tasks and sub-tasks only); `cause` is given whenever an open item
waits on open work, on any health; the chains are read a step a statement; the rule of §6.14 is `workLeft` in
`projects-health.ts`. D-382 has the reasons.

The function stays one, pure, in `packages/types/src/projects-health.ts`, with `today` an argument; nothing stores health. It
gains inputs and two rules; every rule of §6.4 stays and stays in its place.

**Inputs per project** (all aggregate-shaped, one grouped read per kind of fact, §6.23):

| Input | Meaning |
|---|---|
| §6.4's | due date; item counts; open non-container due dates counted per date; open stages with their due date and open children |
| `remainingMinutes`, `unestimatedOpen`, `peopleWithWork` | per open stage and for the project: Σ remaining of open **leaves** with an estimate or a set remaining, by §6.14's rule (no parent's own guess added to its children's); how many open leaves have neither; how many distinct assignees hold open leaves with remaining > 0 (at least 1) |
| `crossProjectBlockerDueDates` | open items of the project blocked by an open item of **another** project, counted per the blocker's due date (as `openTaskDueDates` counts per date, so "overdue" is compared in the function, not in SQL); complete, never truncated. **Call:** a blocker with no project, or in an archived project, is "another project" and is counted; this read is its own statement, not the overview's tallies, which leave archived projects out |
| `latestCrossProjectBlocker` | for each project, the one open cross-project blocker due earliest, with its title, its project's name and the title of the item it blocks (one `DISTINCT ON (project)` read), so `blocked_by_late`'s words always have a name, whatever the cut of `blockedBy` |
| `blockedBy` | the chains of §6.12 for at most `BLOCKED_ITEMS_READ_MAX = 20` open blocked items per project, **the twenty whose first blocker is due earliest** (undated last, ties by id), so the most-late chains are the ones read: each chain followed through open blockers, each step the open blocker with the earliest due date (ties by id), at most `BLOCKER_CHAIN_MAX = 5` steps, each step `{ id, title, projectId, projectName, dueOn }`. Only the "Why" reads it; no rule depends on the cut |

**Health, first match wins** (rows added in bold):

| Health | Rule | Reason code |
|---|---|---|
| Done | as §6.4 | `all_done` |
| Late | as §6.4 | `stage_overdue`, `project_overdue` |
| At risk | as §6.4: an open non-container item is overdue | `items_overdue` |
| **At risk** | **an open item of the project is blocked by an open item of another project that is overdue** | **`blocked_by_late`** `{ item, blocker, project, days }` |
| **At risk** | **the current stage (else the project) has more remaining work than working time before its due date**: `remainingMinutes > workingDays(today, due) × WORKDAY_MINUTES × peopleWithWork` | **`short_of_time`** `{ scope, needMinutes, haveMinutes }` |
| At risk | as §6.4: due within `AT_RISK_WINDOW_DAYS` and still open | `stage_due_soon`, `project_due_soon` |
| On track | otherwise | none |

- **Call: "late by remaining estimate" is an at-risk rule, never *Late*.** *Late* stays a missed date, which is a fact; "not
  enough time" rests on estimates and an assumed working day, which are guesses. A guess may warn; it may not convict.
- **Call:** `WORKDAY_MINUTES = 480` and `workingDays` counts Monday to Friday from today to the due date, both inclusive, with no
  holidays. Both are constants beside `AT_RISK_WINDOW_DAYS`, both are the owner's to confirm (§12), and the reason's words say
  the assumption ("needs 62 h, 40 h of working time left").
- **Call:** the rule applies only when at least one open item in scope has an estimate; unestimated items are said
  ("4 items without estimate") and never counted as zero work silently.
- **Call:** a stage's "*m* open" in `stage_due_soon` counts its open descendants at both levels below, not only its children.
- **Call: the in-project overdue blocker is not a second rule**: it is already an overdue item and `items_overdue` fires first;
  the chain below tells which.

**The blocker chain in "Why".** Besides its reason, every row may carry `cause` (**Call:** on an *On track* row too, said in
the muted ink as "Waiting on …", never coloured as a warning: the rule did not fire, the chain is information): the chain, from the given `blockedBy`, whose
**last** step is the most days late (ties: the blocked item due first, then by id); absent when no open item is blocked by
anything overdue. Words: "Install waits on Supplier sign-off (Customer B), 5 days late", and "… via 2 more" when the chain is
longer than one step. The pick is in the pure function; the server's choice of which chains to send (the twenty whose first
blocker is due earliest) is a bound on the words, and `blocked_by_late` reads the complete count above, so the health never
changes with the cut.

**Call (after review): two depths of one route.** The sidebar's glyphs and a project's header read `project-overview` for health
and reason only — the §6.4 reads plus the two complete cross-project reads above; the Overview screen asks
`?detail=cause`, which adds the chains. Both are timed (§6.23) from the task that writes them, with the volume world, not at the
end. A read on focus is conditional (§6.25), so an unchanged workspace answers `304`.

**Call: the critical path is the Timeline's, not the overview's.** The overview names one chain per row, read by one bounded
walk; the longest path through a whole project needs every item and link, which the Timeline already loads (§6.17).
`criticalPath(items, links)` is a pure function in `packages/types`, linear in items and links.

### 6.16 Comments, mentions and following

**Call (amends the first draft's "comments stay out", D-364):** an item has comments of its own. A Projects-only workspace has
no other place to discuss work, and an override's reason (§6.12) needs a place to be read.

- A comment: a kind (`comment`, or `override_reason` for §6.12's reason, which is never edited or deleted alone), author,
  body (plain text, `1..10 000`, `format: 'plain-text'`), created and edited times; edited by its author, deleted by its
  author or `projects.delete-any`. **Call:** a deleted comment is removed, not tombstoned, as items are (D-254
  §2's real deletes); the trail keeps `comment.deleted` by id when somebody else deletes it.
- **Mentions** are written `@` + a person picked from the workspace's members; the body stores `<@uuid>` tokens and the server
  checks each id is a member who can see the item (unknown ids are refused `400` on `body`). Rendering is the web's: a chip with
  the name, or "a former member".
- **Following.** The creator, the assignee, everyone who comments and everyone mentioned follow an item; anyone may follow or
  unfollow any item, up to `FOLLOWERS_PER_ITEM_MAX` (an automatic follow past it is skipped, a chosen one refused). A comment
  mentions at most `MENTIONS_PER_COMMENT_MAX` people. **Call:** followers are told of comments and of a status change **that
  changes the category** (finished, reopened) — not of every move between open statuses, which a board makes by the dozen
  (§6.21); the assignee is told of being assigned (as today), a mentioned person as needing them. Following a project is not in
  this cut.
- **Call:** comments are not searched in this cut; the find stays the two sources of §6.8.
- Markdown stays chat's (§6.10); a comment is text with mention chips and links made clickable.

### 6.17 Views (decision 15)

The registry M2 built (`apps/web/src/features/projects/views/item-views.ts`, `ITEM_VIEWS`) is the only way a view joins: one
file, one entry, loaded the first time it is chosen, its choice in `?view=`. Each view has its own chunk.

| View | Where | What |
|---|---|---|
| **List** | project, My work, No project | rows as a **tree** (parents with their children, collapsible, indented), or **grouped** by status, assignee, stage or none; sorted by due, start, created, title or remaining; the rollups of §6.14 on parent rows; blocked marked as a word. In a project, tree, groups, sorts and rollups are derived in the browser from the project's snapshot (§6.25) and drawn in windows; My work and No project page by keyset as today |
| **Board** | project | a column per status in position order; cards by due date, from the snapshot, each column drawn in windows; a card moves by drag or by its status menu; a refusal of §6.11 or §6.12 returns the card with the server's words; **Call:** sub-items are cards like any item, with their parent named on the card |
| **Timeline** | project, then the Overview | bars from start to due (an item with a due date and no start: a bar of its estimate's working days ending on the due date, drawn hatched as "assumed"; no dates: listed apart); parents as summary bars of their span; `blocks` links as arrows; the critical path marked; a blocked item that starts before its blocker is due flagged. Dates change by dragging a bar or its ends **or** by the date fields of the item (the keyboard's way). **Call:** the drag is pointer events with pointer capture, moved by `transform` each animation frame and written once on release (the browser's drag-and-drop cannot drag within an element or animate its ghost); rows windowed vertically and days horizontally (§6.25) |
| **Calendar** | project, My work | a month of items by due date, containers marked, "+N" past three a day, the undated beside the month; first weekday from the person's language |
| **Portfolio timeline** | Overview | a bar per project (start to due) with its stages as segments, coloured by health, the health a word as well |

- **Call: the critical path, defined** where nothing is scheduled automatically: the chain of `blocks` and child→parent edges
  whose items' dated spans (start to due, or the assumed span above), laid end to end, end latest; it is the chain whose slip
  moves the project's last date first. An item with neither dates nor estimate has no span and is never on it.
- **Call: no automatic rescheduling.** Moving a bar never moves another; a dependency the dates contradict is shown, not fixed.
  Moving dependents for the person is the scheduling engine §6.22 leaves out.
- **Saved views** (`saved_views`, §6.18): a name, the view, its filters, grouping and sorting, as one validated JSON document
  (≤ 4 KiB). **Call:** personal by default; its owner may share it with the project, where every member sees it beside the
  built-in views; shared ones are deleted by their owner, the lead or an admin. A saved view whose filter names a status or a
  person that no longer exists drops that clause and says so.
- **My work** (`/w/:slug/projects/mine`): my open items across projects, grouped *Overdue*, *Today*, *This week*, *Later*,
  *No date*, then my done items of the last 14 days (since the start of the viewer's day 14 days ago, sent as an instant); each row shows blocked, remaining and a start/stop timer.
- **Workload** (`/w/:slug/projects/workload`): per member, per week (**Call:** weeks start on Monday here, whatever the
  calendar's first weekday, since the working week is Monday to Friday) for the next six weeks from today, the remaining minutes of
  their open assigned items, spread evenly over each item's working days between start (else today) and due; against a week's
  `5 × WORKDAY_MINUTES`. Items without a due date or remaining are counted apart, "unscheduled". **Call:** every member sees it
  (it is the plan, not the person, §6.13); it never shows anyone's logged time or entries.
- **The weekly meeting view**: the Overview with a **since** day (default seven days ago), sent as the instant the viewer's day
  began (§6.13): per project, items finished since (`completed_at`), items due in the next seven days, blocked items, and the projects whose health is *Late* or *At risk*,
  expanded. **Call:** no health history is stored; "newly late" is a project whose row date fell between *since* and today,
  which the function already knows.

### 6.18 Data: what decisions 11–15 add (projects' set, after `0005`)

Every addition is additive, in files of `packages/db/migrations/projects/` numbered after `0005_projects_keys`, written as M1's
were: tables and nullable columns in a transaction; indexes on large tables `CONCURRENTLY` in a `-- purlay: no-transaction`
file; keys on existing tables `NOT VALID` then `VALIDATE`; backfills idempotent and batched (`DATA.md` §5). Each new table keys
to `workspaces` (cascade), is in `TABLE_LIFECYCLE` and `TABLE_OWNERS`, and is emptied by name in the purge. **Call:** the files
are grouped by the milestone that first reads them, so no table ships before its route (`migration-cells`, `modules:smoke`).

```sql
-- Hierarchy, dates and finishing (with the item tree). In this order (amended after review): a NOT VALID check is still
-- applied to every later UPDATE of an old row, so a check added before the backfill would refuse any write to a child row
-- not yet backfilled.
ALTER TABLE work_items
    ADD COLUMN depth SMALLINT NOT NULL DEFAULT 1,             -- a constant default: no rewrite
    ADD COLUMN parent_depth SMALLINT,                         -- written beside parent_id (§6.11)
    ADD COLUMN completed_at TIMESTAMPTZ,
    ADD COLUMN starts_on DATE,                                -- here, not with time: templates copy start offsets in M3
    ADD COLUMN estimate_minutes INTEGER, ADD COLUMN remaining_minutes INTEGER;
-- 1. backfill, batched and idempotent: depth = 2, parent_depth = 1 where parent_id IS NOT NULL (the first draft had two
--    levels); completed_at = updated_at where state = 'done' (approximate, said in DATA.md and on the meeting view)
-- 2. checks added NOT VALID: depth BETWEEN 1 AND 3; (parent_id IS NULL) = (depth = 1);
--    (parent_id IS NULL) = (parent_depth IS NULL); parent_depth IS NULL OR parent_depth = depth - 1;
--    due_on >= starts_on when both; 0 <= estimate_minutes <= 59940; 0 <= remaining_minutes <= 59940
-- 3. VALIDATE each
-- 4. project_types_glyph_known widened with 'epic' (drop and add NOT VALID, then VALIDATE; existing values all pass)
-- no-transaction: UNIQUE (project_id, id, depth); UNIQUE (workspace_id, id) (the old (workspace_id, id DESC) stays: the
--   no-project list pages by it); (project_id, status_id, due_on, id) for the board, all CONCURRENTLY
-- then: FOREIGN KEY (project_id, parent_id, parent_depth) REFERENCES work_items (project_id, id, depth)
--       DEFERRABLE INITIALLY DEFERRED, NOT VALID then VALIDATE

CREATE TYPE work_item_comment_kind AS ENUM ('comment', 'override_reason');
CREATE TABLE work_item_comments (
    id UUID PRIMARY KEY, workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    item_id UUID NOT NULL, kind work_item_comment_kind NOT NULL DEFAULT 'comment',
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), edited_at TIMESTAMPTZ,
    FOREIGN KEY (workspace_id, item_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- (item_id, id); (workspace_id)
CREATE TABLE work_item_followers (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, item_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (item_id, user_id),
    FOREIGN KEY (workspace_id, item_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- (user_id); (workspace_id)

-- Dependencies and time
ALTER TABLE work_items ADD COLUMN logged_minutes INTEGER NOT NULL DEFAULT 0;   -- a constant default: no rewrite
-- check NOT VALID then validated: logged_minutes >= 0
-- no-transaction: (workspace_id, assignee_id, state, starts_on) for workload, CONCURRENTLY

CREATE TYPE work_item_link_kind AS ENUM ('blocks', 'relates');
CREATE TABLE work_item_links (
    id UUID PRIMARY KEY, workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind work_item_link_kind NOT NULL, source_id UUID NOT NULL, target_id UUID NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (source_id <> target_id),
    CHECK (kind = 'blocks' OR source_id < target_id),       -- a related pair is stored one way
    FOREIGN KEY (workspace_id, source_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, target_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- UNIQUE (least(source_id, target_id), greatest(source_id, target_id)); (target_id, kind); (source_id, kind);
    -- (workspace_id): the per-workspace count under the workspace's row (§6.19) and the purge

CREATE TYPE time_entry_source AS ENUM ('manual', 'timer');
CREATE TABLE time_entries (
    id UUID PRIMARY KEY, workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    item_id UUID NOT NULL, user_id UUID REFERENCES users(id) ON DELETE SET NULL,  -- whose time; SET NULL as items' people keys
    worked_on DATE NOT NULL, minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500), source time_entry_source NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (workspace_id, item_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- (item_id) INCLUDE (minutes); (workspace_id, user_id, worked_on)
CREATE TABLE work_item_timers (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, item_id UUID NOT NULL,
    started_at TIMESTAMPTZ NOT NULL, started_on DATE NOT NULL,
    PRIMARY KEY (workspace_id, user_id),
    FOREIGN KEY (workspace_id, item_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- (item_id): an item's delete reaches its timers by it

-- Saved views (with the timeline and calendar)
CREATE TABLE saved_views (
    id UUID PRIMARY KEY, workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,   -- NULL: My work or the Overview
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL, shared BOOLEAN NOT NULL DEFAULT false,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    definition JSONB NOT NULL CHECK (octet_length(definition::text) <= 4096),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (NOT shared OR project_id IS NOT NULL)
);  -- (owner_id); (project_id), for a project's delete and its shared views; (workspace_id)
```

- **Call:** `time_entries.user_id` is `SET NULL` like every people key of the module, but erasure does not reach it that way:
  the account is anonymised, not deleted (D-254 §5), so the entries stay under it, as an erased author's items do.
- **Call:** a timer's and a follower's person keys cascade: neither is a record of work, both are a person's live state.
- **Call:** `work_items (workspace_id, id)` gains a unique index so every row hanging off an item names the item's workspace by
  key, and a cross-workspace link, entry or comment is unrepresentable, as `(project_id, id)` does for projects (§6.2).
- **Rollback (corrected after review).** Every file here is additive, but not every one is safe for an older image to **write**
  against: after the depth checks, an image that does not write `depth` and `parent_depth` cannot make a sub-item. These files
  ship in the same release as `0138` (the last release, v0.9.1, carries no `projects`), whose way back is already the backup
  (§7, D-364); none adds an exception of its own.

### 6.19 Limits added (named constants in `packages/types/src/projects.ts`)

| Constant | Value | Answer | Why this size |
|---|---|---|---|
| `WORK_ITEM_DEPTH_MAX` | 3 | `409 DEPTH_LIMIT` | decision 11 |
| `WORK_ITEMS_PER_PROJECT_MAX` | 5 000 (was 2 000; the owner agreed on 2026-11-30) | `409 PROJECT_ITEMS_LIMIT` | the scale the owner names; every per-project read is held to it in §6.23 |
| `WORK_ITEM_LINKS_PER_ITEM_MAX` | 50, both directions and kinds | `409 LINKS_LIMIT` | bounds an item's panel and one step of the walk |
| `WORK_ITEM_LINKS_PER_WORKSPACE_MAX` | 100 000 | `409 LINKS_LIMIT` | bounds the cycle walk (§6.23); counted under the workspace lock the link write already takes |
| `BLOCKER_CHAIN_MAX`, `BLOCKED_ITEMS_READ_MAX` | 5 steps, 20 items | — (a bound of the read) | the overview's "Why" (§6.15) |
| `WAIT_GRAPH_VISIT_MAX` | 20 000 items visited | `409 WAIT_GRAPH_TOO_LARGE` | bounds the cycle walk under the workspace's row (§6.12) |
| `FOLLOWERS_PER_ITEM_MAX`, `MENTIONS_PER_COMMENT_MAX` | 200, 20 | `409 FOLLOWERS_LIMIT` / `400 VALIDATION_FAILED` | bounds the notices one write makes (§6.21) |
| `ESTIMATE_MAX_MINUTES` | 59 940 (999 h) | `400 VALIDATION_FAILED` | an item larger than that is a project |
| `TIME_ENTRY_MAX_MINUTES` | 1 440, and 1 440 per person per day | `400 VALIDATION_FAILED` | a day |
| `TIME_ENTRIES_PER_ITEM_MAX` | 1 000 | `409 TIME_ENTRIES_LIMIT` | bounds an item's entries list; counted under the item's row locked `FOR NO KEY UPDATE`, which no child's key share waits on, and under which `logged_minutes` changes |
| `TIMER_MAX_HOURS` | 12 | `409 TIMER_TOO_LONG` | §6.13 |
| `WORK_ITEM_COMMENT_MAX`, `COMMENTS_PER_ITEM_MAX` | 10 000 characters, 1 000 (override reasons not counted) | `400` / `409 COMMENTS_LIMIT` | as a body; an item with a thousand comments is a conversation for chat |
| `SAVED_VIEWS_PER_PERSON_MAX`, `SHARED_VIEWS_PER_PROJECT_MAX` | 50, 20 | `409 SAVED_VIEWS_LIMIT` | a list somebody scans; counted under the workspace's row, as a make is (views are written rarely) |
| `WORKDAY_MINUTES`, `WORKLOAD_WEEKS` | 480, 6 | — | §6.15, §6.17 |

**Call:** every value is mine, one constant each. A workspace cap on time entries is left out: entries are bounded per item and
by the 24-hour day, and a count of every entry under the workspace lock on each log would serialise the most frequent write of
the module for a bound nothing needs.

### 6.20 API added (contract in `packages/types/src/projects.ts`, table in `API.md`)

Under `/api/workspaces/:workspaceId/`, as §6.6: membership guard, `atomicallyOn`, tenancy tested.

| Resource | Verbs | Rules |
|---|---|---|
| `work-items` | `POST`, `PATCH :itemId` gain `startsOn`, `estimateMinutes`, `remainingMinutes` (`null` to derive), `parentId` at any allowed depth, and on `PATCH` `override: { reason }` | §6.11–§6.13; `override` only on a finishing change of a blocked item, by the rights of §6.7 |
| `work-items` | `GET` rows gain `depth`, `startsOn`, `estimateMinutes`, `remainingMinutes`, `loggedMinutes`, `childCount`, `blocked`, `completedAt`; filters `depth`, `blocked=true`, `starts_from`/`starts_to`; `order=start` | for the keyset lists (My work, No project, a calendar month); `childCount` and `blocked` from two grouped reads over the page's ids, never per row |
| `projects/:projectId/items` | `GET` | **(after review, from M3)** the project's **snapshot**: every item in the compact shape (`id, parentId, depth, typeId, title, state, statusId, assigneeId, startsOn, dueOn, estimateMinutes, remainingMinutes, loggedMinutes, completedAt, updatedAt, updatedBy`; no body), one answer, not paged, bounded by the per-project cap; with a weak `ETag` that is a hash of exactly the columns sent, of every row, read in the same database snapshot as the rows, so a read on focus of an unchanged project is `304` (§6.25) and any change that reaches a row is `200`. **Amended 2026-11-30 (owner):** first written as the latest `updated_at` and the item count, which answers `304` over a changed project: the erasure hook clears an assignee without touching `updated_at`, a departure's fact stamps the moment it was delivered, a write can commit after a later-stamped one, and one item deleted with another made at an older time keeps the count. `updatedBy` (who made the change `updatedAt` dates, `null` for nobody known) was added with `projects/0010`; `number`, `priority` and `commentCount` with `projects/0011`–`0013` (§6.26). Answered `Cache-Control: private, no-cache`: the browser keeps it in its private cache and asks before each use. From M4 it carries `blocked` per item and the project's `blocks` links |
| `work-items/:itemId` | `GET` adds `links` (`blocks`, `blockedBy`, `related`, each `{ linkId, item: { id, title, state, dueOn, projectId, archived } }`; the `{ hidden: true, state, dueOn }` shape is reserved for private projects), `rollup`, `myLoggedMinutes` | §6.12, §6.14. **Amended 2026-11-30 (owner):** `following` is not on the item but on `GET work-items/:itemId/follow` below, so `WorkItem`, which every list carries, does not gain a field only the item's panel reads |
| `work-items/:itemId/links` | `POST { kind: 'blocks' \| 'blocked_by' \| 'relates', otherId }` | `LINK_EXISTS`, `LINK_CYCLE`, `LINKS_LIMIT`, `404` for an item out of sight |
| `work-item-links/:linkId` | `DELETE` | any member who sees both sides (§6.7); a `blocks` link holding open work back, only as the table of §6.7 says (D-378) |
| `projects/:projectId/timeline` | — | **(after review)** not a route of its own: the Timeline reads the snapshot above, which already holds every item, its dates and the `blocks` links; links to items of other projects come with those items' dates. Rollups are derived from the snapshot, so `projects/:projectId/rollups` is not built either. An archived project's snapshot is readable as its screen is |
| `project-timeline` | `GET ?today=` | every non-archived project's start, due, health and its depth-1 containers' dates, for the portfolio timeline |
| `work-items/:itemId/time-entries` | `GET` (own, or everyone's for the rights of §6.13), `POST { minutes, workedOn, note, userId? }` | `userId` other than the caller needs the right |
| `time-entries` | `GET ?user=me\|<id>&from=&to=` (a person's days; another person's needs the right), `PATCH`/`DELETE :entryId` | |
| `timer` | `GET`, `PUT { itemId, startedOn }`, `POST timer/stop { minutes? }`, `DELETE` | one per person per workspace; `TIMER_TOO_LONG` asks for `minutes` |
| `work-items/:itemId/comments` | `GET` (keyset), `POST { body }` | mentions checked; followers added |
| `work-item-comments/:commentId` | `PATCH { body }`, `DELETE` | |
| `work-items/:itemId/follow` | `GET` (`{ following }`, the caller's), `PUT`, `DELETE` | idempotent; the item's panel reads `GET` |
| `saved-views` | `GET ?project=<id>\|none`, `POST`; `PATCH`/`DELETE :viewId` | §6.17 |
| `workload` | `GET ?today=` | §6.17 |
| `project-overview` | `GET ?today=&detail=cause&since=` | rows gain the new reasons; `cause` only with `detail=cause` (§6.15); with `since` (an instant, at most 400 days back, not after now), `finishedSince`, `dueNextWeek`, `blockedCount`; conditional by `ETag` |

**Errors added:** `LINK_NOT_FOUND`, `TIME_ENTRY_NOT_FOUND`, `COMMENT_NOT_FOUND`, `SAVED_VIEW_NOT_FOUND` (404);
`DEPTH_LIMIT`, `LINK_EXISTS`, `LINK_CYCLE`, `WAIT_GRAPH_TOO_LARGE`, `LINKS_LIMIT`, `FOLLOWERS_LIMIT`, `BLOCKED_BY_OPEN_ITEM`, `TIMER_TOO_LONG`, `TIME_ENTRIES_LIMIT`, `COMMENTS_LIMIT`, `SAVED_VIEWS_LIMIT` (409). Each joins the contract in the
task that first answers it, with its words in `data/failure.ts` and the exhaustive switch (§6.6).

**Backward compatibility.** Every field is added; no field changes meaning. `WORK_ITEMS_PER_PROJECT_MAX` rising is a relaxation.
The one change a client sees is `STAGE_HAS_OPEN_ITEMS` and `CONTAINER_DONE` answered for a task's sub-items as well, with
`details.container` saying which.

### 6.21 Notices, audit and data hooks added

| Channel | Added |
|---|---|
| Notices (**amends** §6.8's one kind) | `work_item_mentioned` (`needsYou`, `pushed`, not `mailed`); `work_item_commented` and `work_item_status_changed` to followers but the actor (neither `needsYou` nor `pushed`: an inbox line); `work_item_unblocked` to the assignee and followers of an item whose last open blocker finished or went (not `pushed`). **Call (after review):** every recipient is filtered when the notice is written by whether they still reach the module (`membershipReachesModule`, as `isAssignable` does for an assignment, D-300), so a guest whose access no longer names `projects` is told nothing; the delete of a project or of a branch tells nobody "unblocked" (the work went, it was not finished); two blockers finishing at the same instant may each see the other open and tell nobody, which is accepted and said in §6.24. **Call:** the "one kind" Call held while assignment was the only event anyone waited on; comments and blockers are events people wait on, and the meeting does not read them. No reminders in this version: they came with D-522, once the module had workers. Words in `notice-words.ts` without the titles, as today |
| Notices, added 2026-12-02 (D-373) | `project_due_changed` to the project's lead when somebody else moves its due date (an inbox line: not `needsYou`, not `pushed`, not `mailed`), its subject the project, its params the name (`title`) and the two days; nobody when the lead moved it, there is none, or the lead no longer reaches projects. It opens the Overview with the project marked |
| Audit | `work_item.deleted` gains `links` and the minutes of time per person it held; `work_item.link_added`, `work_item.link_removed` (kind, the other id), `work_item.block_overridden` (blocker ids, comment id), `time_entry.created`, `time_entry.updated`, `time_entry.deleted` (item, person, minutes from/to; never the note), `comment.deleted` (when not by its author), `saved_view.deleted` (when not by its owner); targets `work_item`, `time_entry`, `comment`, `saved_view` |
| Facts | none added; chat's status line (§6.9) reads the existing `projects.item-status-changed` |
| Member left | open assignments and leads as today; their follows and running timer go; their entries, comments and saved views stay |
| Erasure | as member left in every workspace; what they wrote (comments, entries, shared views) stays under the anonymised account (D-254 §5) |
| Purge | `work_item_followers`, `work_item_timers`, `time_entries`, `work_item_comments`, `work_item_links`, `saved_views`, then the five tables of §6.8, by name |
| Export | every new table in the workspace export; the personal export adds the person's entries, comments, follows and saved views |
| Lifecycle | each table in `TABLE_LIFECYCLE` and `TABLE_OWNERS`; hooks ask `tableExists` |

### 6.22 What this plan leaves out, and why

| Left out | Why |
|---|---|
| A rule or automation engine ("when X, do Y") | A permanent non-goal (`PRD.md` §6): rules nobody remembers writing are the administration the teams left (§1). Blocking and gates are the two rules the product holds, written in code and tested |
| Workflow scripting, transition rules between statuses | Same reason; a status list with categories is the whole workflow (decision 3) |
| A custom-field builder | Every field a team adds is a column every view, filter, export and template must carry. **Later, only if cheap to justify:** a few typed fields per project (text, number, date, one of a list; at most eight), stored as one validated JSON document on the item, filterable in List. Not in this plan. *Amended by D-457 (2026-12-20): in — up to 8 fields a project (the owner, 2026-12-21) of nine kinds (text, number with plain, percent or currency format, date, select, multi-select, person, checkbox, URL, e-mail), each value a row of its own rather than one JSON document* |
| Automatic scheduling, levelling, baselines | A scheduler that moves people's dates is a second source of truth beside what they typed (§6.17) |
| Timesheet approval, billing rates, invoices | Time is for planning (§6.13); approval turns it into payroll, which is another business system's (§1) |
| Activity monitoring of any kind | §6.13's stance |
| Story points, velocity charts | §6.13; a burn chart is the later project dashboard |
| More than three levels | Decision 11 |
| Chat inside Projects | Chat stays its own product on the rail (decision 8); the link is §6.9 |

**Not in this release (the owner, 2026-12-02, after the four persona reports).** Said to buyers as such; each would be a
decision of its own after release:

| Left out of this release | Why, for now |
|---|---|
| Budgets and cost tracking | Another business system's (§1); time is for planning (§6.13) |
| RAID logs (risks, assumptions, issues, decisions) | A register beside the work is a second place to keep up; health says why from the work itself (§6.31) |
| Baselines | Above: one source of truth for dates |
| Custom fields | Above: every field is a column every view, filter, export and template must carry. *Amended by D-457 (2026-12-20): in the customisation road map's first wave* |
| Outgoing webhooks for projects | A public contract to keep; scoped API tokens come first (plan, before G9) |
| Live updates over sockets | The snapshot is read again when the window takes the focus back (`304` while nothing changed, G0c) |
| Recurring items | A scheduler of its own, and the first job beside the daily line (plan, before G9). *Amended by D-521 (2026-12-29): projects has workers of its own by now, and items repeat on the calendar* |
| Swimlanes on the Board | The Board's columns are statuses; grouping is the List's (§6.17) |
| Private projects | Every member sees every project (§6.7, open question 2) |
| Guests per project | A guest's access names the module, not a project (§6.7) |

### 6.23 Performance budgets

Two scales: **a typical project of 300 items** (everything instant, nothing windowed) and **a large one of 5 000** (the cap,
still within budget). Server times are p95 on the `budget:latency` reference run with chat busy; the web's on the
`performance.e2e.ts` laptop profile. **Call:** each number is mine and becomes a measured baseline the first time its line
runs; a number that cannot be met is a design change brought to the owner, not a raised baseline.

| Read or write | 300 items | 5 000 items | How |
|---|---|---|---|
| Project snapshot (`projects/:projectId/items`) | ≤ 80 ms, ≤ 60 KB gzipped | ≤ 400 ms, ≤ 600 KB gzipped; `304` on an unchanged project ≤ 20 ms | one indexed read by `project_id`; the `ETag` from the sum of each row's hash of the columns sent, and the count, in the rows' own database snapshot (§6.20; measured 2.9 ms median at 5 000 items, against 2.3 ms for `max(updated_at)` and the count, which misses changes) |
| My work / No project / calendar month page | ≤ 60 ms | — | keyset on `(workspace_id, assignee_id, state, due_on, id)` and `(project_id, due_on, id)` |
| Overview health (sidebar, header), 500 projects, 50 000 items | ≤ 150 ms | — | §6.4's grouped reads and the two complete cross-project reads |
| Overview with `detail=cause` | ≤ 250 ms | — | plus the chains for at most 20 blocked items per project, each ≤ 5 indexed steps |
| Link write with its cycle walk | ≤ 50 ms with no cycle on a layered, diamond-shaped graph of 50 000 items and 100 000 links | | node-only recursion with `UNION`, `(source_id, kind)`, bounded by `WAIT_GRAPH_VISIT_MAX` |
| Time entry write, timer stop | ≤ 40 ms | | one row, one sum by `(workspace_id, user_id, worked_on)`, `logged_minutes` on the locked item |
| Deleting a project at the cap (5 000 items with their entries, comments and links) | within the module's statement timeout | | measured from the milestone that raises the cap; beyond it a batched delete is a design change |

**In the browser** (the performance profile of `performance.e2e.ts`, a mid-range laptop with the CPU slowed four times, the
5 000-item seeded project; p95 over a scripted run; each written as JSON and held against main's last run by
`budget:browser`, the house's rule for hosted runners, D-49):

| Interaction | Budget |
|---|---|
| Scrolling List, a Board column, the Timeline (rows and days) | frame time p95 ≤ 16.7 ms, no long task over 50 ms |
| Opening or closing a tree branch | ≤ 100 ms to the next painted frame |
| A status, assignee or date change | the row repainted in the next frame (optimistic), the answer reconciled without a visible jump |
| Dragging a card or a timeline bar | frame time p95 ≤ 16.7 ms while dragging; the settle animation on the compositor |
| Switching views with the view's chunk cached | ≤ 150 ms; first switch ≤ 400 ms |
| Opening the item panel | ≤ 100 ms to its first frame, its body as it arrives |
| Timeline first paint | ≤ 1 s at 300 items, ≤ 2.5 s at 5 000 |
| Layout shift when data arrives behind a skeleton | 0 for the view's frame (CLS ≤ 0.01) |

**Amended 2026-12-01 (D-369, for the owner's confirmation).** The table above is held at two speeds, each from a fresh page:
scrolling and a dragged card p95 ≤ 16.7 ms with no long task over 50 ms at the CPU's own speed, ≤ 33.4 ms with none over
100 ms at 4×; the scroll driven at a stated 3 000 px a second; a frame line read within 0.5 ms of vsync jitter. The first
opening of the item panel and of the Board ≤ 500 ms at 1× replaces "first switch ≤ 400 ms". The other lines stay, at 4×.

### 6.24 Failure modes

| What goes wrong | What the person sees | What holds |
|---|---|---|
| Two links written at once close a cycle | one is refused `LINK_CYCLE` with the path | the workspace row serialises them (§6.12); a concurrency test of fifty rounds |
| A blocker is finished while its dependant's "Finish" is in flight | the dependant finishes or is refused, by the order they commit; either is a true history | no lock needed (§6.12) |
| A blocker is deleted on its own | the dependant is unblocked and its people told | cascade, counted in the trail |
| A project or a branch holding blockers is deleted | the dependants are unblocked; nobody is told (the work went, it was not done) | §6.21 |
| Two blockers of one item finish at the same instant | each saw the other open; the item is unblocked and nobody is told | accepted: a notice missed, never a wrong state |
| A grandchild is written while its grandparent's branch is deleted | the write waits and then finds its item gone (`404`) | the delete locks the branch deepest first (§6.11) |
| A stop races the item's delete | one of them first; never a deadlock | the timer's lock order (§6.13) |
| A dependency graph past `WAIT_GRAPH_VISIT_MAX` | `409 WAIT_GRAPH_TOO_LARGE` with what to do | the walk's bound (§6.12) |
| An optimistic change the server refuses, or a network failure | the change moves back with the reason, in place | §6.25 |
| An optimistic change that another person's write overtook | the server's answer wins; the row shows it, with "changed by Ayşe" when the field differs from what was sent (the name from the change's answer, `previousUpdatedBy`, §6.25 as amended) | §6.25 |
| A move would make depth 4 | `409 DEPTH_LIMIT` naming the branch's height | the contract; the deferred key as a backstop |
| A browser closed with a timer running | "Running for 14 h — did you forget it?" next time | no entry without the person (§6.13) |
| Stop pressed twice, or in two tabs | one entry; the second stop answers `200` with no entry | the timer row is deleted in the stop's transaction |
| A double click on **Log time** or **Comment** | the control is disabled while pending; two requests make two rows, as two item creates do | stated and tested |
| The lead left, a blocked item must close | "Finish anyway" is offered to admins only, with who to ask | §6.7 |
| A clock far from the server's | `startedOn` and `today` refused beyond a day | §6.4 |
| The cycle walk or a rollup read exceeds the module's statement timeout | the module's busy answer; nothing written | the budget pool (§6.8) |
| The deferred depth key fails at commit | `500` with the request id; nothing written | a bug, never a person's error: the contract refuses first |
| A 5 000-item timeline on a slow machine | rows and days drawn as they scroll; the header and the critical path at once | windowing (§6.25) |

### 6.25 The web: motion, optimism and scale (the owner's requirement of 2026-11-30)

The owner requires the interface to be **animated, smooth and fluid, dark first, and fast with thousands of items and a large
timeline — advanced, not a toy**. This replaces `UX.md` §9's "Motion: quiet", which `UX.md` now states as a motion system; this
section is how Projects meets it. It is a requirement on every screen of the plan from the project screen on, not a polish
milestone.

**One snapshot per project** (resolves the review's first blocker). A project's views — the List tree, its groups and sorts,
the Board, the Timeline, rollups, "has overdue sub-items" on a collapsed parent — are derived in the browser from the project's
snapshot (`projects/:projectId/items`, §6.20), at most 5 000 compact rows (≤ 600 KB gzipped), held in the client's cache and
read again conditionally on focus (`ETag`, `304` when nothing changed: the validator of §6.20, a hash of what is sent, and the browser's own private cache doing the conditional read). The derivations are pure functions in `packages/types`
(`projects-tree.ts`: tree, flatten with expansion, group, sort, overdue descendants; `projects-rollup.ts`; critical path), tested
case by case and shared with the server's tests. Keyset paging stays for the lists that cross projects (My work, No project).
**Call:** the snapshot rather than paged trees: a tree, a cross-level grouping and sorting by remaining cannot be paged by any
keyset, and the cap makes the whole project small enough to hold.
**As built (D-374):** a change that replaces a row in place is drawn in that row at once, which reads its item by id beside the
cache; the screen follows in the same turn, and what the change moves is worked out from the changed rows, not by a walk.

**Windowing.** **Call:** one primitive of our own, `apps/web/src/ui/windowed-rows.tsx` (and its horizontal twin for the
Timeline's days): fixed row heights per view, an overscan, `aria-rowcount` and `aria-rowindex`/`aria-setsize` so a screen reader
knows the size, keyboard focus kept when its row scrolls out (the row stays mounted while focused), `contain: strict` on the
viewport. List, each Board column, the Timeline and My work use it; under 200 rows it draws everything. A library is a
candidate only as below.

**Optimistic changes with rollback.** A status, assignee, date, estimate, parent or board move is shown at once from the
snapshot, then sent. One mutation helper does every one: it keeps the row as it was, applies the change, and on the answer
**replaces the row with the server's** (the authority); on a refusal (`STAGE_HAS_OPEN_ITEMS`, `BLOCKED_BY_OPEN_ITEM`,
`DEPTH_LIMIT`, `403`, …) or a network failure it moves the row back, animated, and says why beside it. Two quick changes to one
item are sent in order and the last answer wins; a change whose answer differs from what was sent in a field the person did not
touch (somebody else's write landed between) shows the server's value with "changed by *name*". Creates and deletes are not
optimistic beyond a pending row: an id is the server's. **Call:** this replaces "painted from the server's answer" (§6.10) for
edits; a refusal is now a visible move back rather than a change that never appeared. **Amended 2026-11-30:** an item
carries `updatedBy`, who made its last change (§6.20, `projects/0010`), so a row read from the snapshot names who last changed it.
The answer to one's own change names oneself, though, so **amended again 2026-11-30 (owner, M3 Part B):** a change's answer
(`ChangedWorkItem`) also carries `previousUpdatedBy`, who had last changed the item before this change, read from the row the
change locked; when the answer differs in a field the person did not send, the helper names the fields (`changedElsewhere`)
and that person (`changedBy`), and the screen says "changed by *name*".

**Motion.** By `UX.md` §9's system: tokens for durations (feedback 80–120 ms, opening 150 ms, panels 200–240 ms, layout moves
200–280 ms) and easings (standard, enter, exit, and a spring as a CSS `linear()` curve); `transform` and `opacity` only; layout
moves by FLIP (a card dropped in a column, rows re-sorted or filtered, a branch opening, a bar settling), limited to the rows in
the window; the item panel slides from its edge; a refused change moves back on the same curve; skeletons in each view's shape.
Every duration is 0 under `prefers-reduced-motion`, and a test per moving component says so. **Call:** the token gate rises
from 200 ms to 300 ms for layout moves (the celebration stays the one exception); that is a token rule changed in the task
that brings the tokens, with its test.

**Dragging.** The Board uses the browser's own drag and drop with the status menu beside it (the owner's choice): the ghost the
browser draws cannot be animated, so the motion is the drop, played by FLIP from where the card was let go; on touch, the
status menu is the way. The Timeline cannot use drag and drop (a bar's ends move inside one element): pointer events with
`setPointerCapture`, the bar moved by `transform` in an animation frame, the dates written once on release and reconciled as
any optimistic change, Escape cancelling the drag.

**A dependency only with a measured case.** No new runtime dependency is assumed (`CONTRIBUTING.md` §1.12). The specialist who
builds the motion and windowing primitives may propose one — the candidates are a small animation library for springs and
layout moves, and a list virtualiser — only with its gzipped size measured in the projects chunk, a frame-time comparison
against the own primitive on the 5 000-item project, and the no-dependency alternative written beside it (CSS transitions,
the Web Animations API and `linear()` springs; the own windowing primitive). **Amended 2026-12-01 (decision 20, D-370):** first
written "the budget is hard: the motion and windowing primitives together at most 6 KB gzipped"; there is no byte budget now,
the size is reported, and the choice is judged by its measured frame time and load time.

**Light is the reference** (amended 2026-12-01, D-368; first written "dark first … checked in all three"). The approved design
of 2026-11-30 (`docs/specs/2026-11-30-projects-approved-design.md`) is drawn in light and dark, with light as the reference the
owner judges in; midnight is not drawn. Each screen is checked in light and dark with computed contrast for every new pair
(health colours, the hatched "assumed" bar, the critical path, the blocked mark, selection during a drag) and a visual snapshot
per theme, from the milestone that builds each screen. Midnight takes dark's values for the Projects tokens; the token gate
computes its pairs, but no Projects screen is photographed or audited in it, so it is unverified for Projects (D-368).

**Web budgets.** The shell stays under its bound (projects' client and primitives load with the module, plan Task 3.1); each
view is its own lazy chunk with its own bound in `scripts/budget-web.ts` from the task that adds it, so a view cannot grow
unseen until release. **Amended 2026-12-01 (decision 20, D-370):** sizes are reported per chunk, never a gate; what holds a view
is §6.23's frame, interaction and load lines (D-369), measured in every milestone, and anything slow is fixed in it.

### 6.26 What the approved screens add to the data (2026-11-30)

The owner approved the screens' design on 2026-11-30 and asked that the data they draw exist before they are built. Each
addition below is additive, in files numbered after `0010` (`0011`–`0014`); the plan's later files moved up by four (Task
3.20). Dependencies, time, rollups by estimate and the health reasons that read them stay in M4 and M6 (§6.12–§6.15).

- **Keys.** A project has a key (`IZM`): capitals and digits, a letter first, two to ten long, one in its workspace (archived
  projects included). ASCII on purpose: a key is read aloud, typed into the find and written in an address, where a Turkish
  İ and an I would be two keys nobody can tell apart, and a lower-case i becomes İ in Turkish capitals. Made from the name
  unless given (`projectKeyFrom`, `packages/types/src/projects-keys.ts`): accents off, the dotless ı an i, what is no Latin
  letter or digit a space; the first letters of up to three words that start with a letter, else the first three letters of
  the one, else `PRJ`; a key another project holds takes the smallest number from 2 (`ISA2`), shortened to ten. Given on a
  make or changed later by any member: one another project holds is `400 VALIDATION_FAILED` on `key`, not a new code. An
  item in a project has a number there, so it reads `IZM-14`: counted up per project and never given twice, a deleted
  item's included; an item moved into a project takes that project's next; one in no project has none. The number is taken
  under the project's row locked for no key update, which a make and a move into the project take before any item (level 2
  of `lock-order.ts`), in the write's own transaction, so a refused write leaves no gap. A changed key changes every item's
  key with it; a key written down before names nothing after (old keys are not kept; **the owner, 2026-12-01, decision 22:**
  an alias table of old keys may come later if needed, not in this plan). The snapshot carries each item's
  `number`, the project its `key`; the find finds an item by its key (any case) first and says each item hit's key; the list
  takes `?key=IZM-14`, archived project or not, which an address can resolve.
- **Priority.** `none`, `low`, `medium`, `high`, `urgent`, lowest first in the database's type: the four the design draws
  (urgent a red mark, three, two and one bars) and none, every item's until a person sets one, so a list is not made of
  guesses. Given on a make, changed by any member, a save of the same changes nothing; a change is on the trail as
  `work_item.priority_changed` (`from`, `to`); the list narrows by `?priority=`; the snapshot carries it.
- **Counts and the finish.** A project's detail answers `itemCounts` (total, open, done) and the overview's row `totalItems`
  and `doneItems`, so an empty project is told from a finished one. **Call:** a project's finish is derived, not stored, as
  its health is: once it has items and none is open, `finishedAt` is its last item's `completedAt`. A stored mark would need a
  write of the project's row from every finish, reopen, make, delete and move of an item, the item-then-project order the
  lock order forbids. The one difference: a project that became done because its last open item was deleted or moved out
  says the finish of its last item done, not that moment.
- **Comments counted.** An item carries `commentCount`, the comments people wrote (finishing reasons not counted), on its
  row: the snapshot's validator hashes its rows' own columns (§6.20), so a count joined in at read time would answer `304`
  over a new comment. Written by every comment made or deleted, under the item's row the comment's write holds already; it
  is no change of the item, whose time and author of change stay.
- **What a status looks like.** A status has a tone of a fixed palette (`neutral`, `blue`, `violet`, `green`, `amber`,
  `red`, the design's pill hues) and a glyph (`dashed`, `half`, `three_quarters`, `check`: not started, under way, nearly
  there, finished), the project's own as the name is. The shipped templates name theirs; a template that does not, a new
  status of a PUT without one, and every status made before looks take the one their place gives (`statusLooks`): done is
  green with a check, the first open neutral and dashed, the last of three open or more violet at three quarters, any other
  open blue at half. A PUT that leaves a kept status's look out keeps it.
- **Why, in words a person reads.** `items_overdue` says the earliest missed date and the title of the open item due then
  (`null` only when the facts cannot say it), beside how many are overdue; `stage_overdue` says how many items are open in the
  late stage, at both levels below it. The facts carry the open dated item due first in each project, whatever day it is,
  so `projectHealth` stays pure and the overview reads it in one more statement (seven, whatever the number of projects).

### 6.27 The approved design, whole (the owner, 2026-12-01)

The owner approved the built screens' look and required the approved design's interface **and its functions** in full: an
extra in the product is allowed, nothing the design draws or does may be missing. An element-by-element reading of the design
against the product (2026-12-01) found 131 elements: 78 present and faithful, 13 deviating, 40 missing in whole or part (20 in
the web only, 1 in the server only, 19 in both). Everything missing is placed in the plan's milestones G1–G6; what the design
does not draw (the Timeline and Calendar it marks "Soon", saved views, the critical path, the meeting view, workload, the
portfolio timeline) keeps its place after them. Sections §6.28–§6.36 are the contracts the missing functions need.

- **Call:** an element the prototype draws without a handler (an inert button) is still a requirement; its function is the one
  its label and §5/§7 of the design's own specification say, and where neither says, the Call below names it and the owner
  confirms (§12).
- **Call:** every screen a milestone touches is compared with the design side by side and **measured** (sizes, gaps, type,
  colours, states), light first and then dark; midnight is not drawn for Projects and not audited in it (D-368).
- **Call: UI work is never one round.** After each milestone's build and its quality audit, an independent polish audit (not the
  builder) reads the running product in light and then dark for clearer buttons (primary and secondary weight, hit areas,
  hover, pressed, focus, disabled), spacing rhythm and alignment (grid, baselines, columns), type hierarchy, and a crisper
  finish (no washed-out low-contrast grey, firmer selected and active states, sharper icons and borders, density). Its findings
  are measured; fixes are designed first as a new numbered version in the design archive (an earlier version is never
  overwritten), approved by the owner, applied and measured again. The owner found the approved look liked but soft on
  2026-12-01, so the first such round runs on the current build before any new function (the plan's G0a).
- **Call:** a deviation that only adds (the product's composer with a type chooser, a Group by Assignee that works, Sort by
  Start and Title, Move to project) stays; a deviation that replaces what the design does is changed to the design or brought
  to the owner (§12).

### 6.28 Manual order (decision 18)

**The order.** An item in a project has a **rank** among its **siblings** — the items of the same project with the same parent
(no parent for depth 1). The tree shows each sibling set by rank; a flat or grouped list under *Manual order* reads the tree's
order (a parent's place, then its children's). Ties are broken by id, which is UUIDv7, so equal ranks fall back to creation
order. Items with no project have no rank and no manual order (their lists page by keyset, §6.6).

**Data** (`projects/0017`, `0018`, §6.35): `work_items.rank TEXT COLLATE "C"`, a fractional key of base-62 digits compared byte
by byte. In this order, as §6.18 warns (a `NOT VALID` check still applies to every later write of an old row): the nullable
column; the backfill, giving each sibling set evenly spaced keys in creation order, batched and idempotent (`WHERE rank IS NULL
AND project_id IS NOT NULL`), with the service already writing `rank` on every make and move; then `CHECK ((project_id IS NULL) =
(rank IS NULL))` and `CHECK (rank ~ '^[0-9A-Za-z]{1,48}$')` added `NOT VALID` and validated; an index `(project_id, parent_id,
rank, id)` made `CONCURRENTLY` in its own file.
- **Call: a fractional key, not an integer with gaps.** A move writes one row, the moved one; an integer order renumbers its
  neighbours, which is a write per sibling under the lock. The key is computed by one pure function in
  `packages/types/src/projects-rank.ts` (`rankBetween(before, after)`, `rankAfter(last)`), tested case by case and used by the
  web for the optimistic row. A key grows only when two keys are adjacent; at `RANK_LENGTH_MAX = 48` characters the sibling set
  is given evenly spaced keys again. **Call: the renumber is a transaction of its own shape**, never the reorder's: holding the
  head and then writing siblings would wait on a sibling whose own reorder holds its row and waits on the head — a cycle. The
  reorder that hits the bound rolls back and is run again as a renumber that takes the head the lock order allows first — the
  project's row for depth 1 (level 2, before any item) — then **every sibling by id** `FOR NO KEY UPDATE`, then, at depth 2 or
  3, the parent last (items deepest first), and rewrites the set's keys; the change is then run again from its start, and lands in
the room the renumber made (as built, G1.6: the renumber is the set's alone, so one shape serves a reorder and a move into the
set; a set still full after two rounds answers `409 WORK_ITEM_CHANGED`). Two neighbours that tie on one key (two makes at once)
are renumbered the same way. A plain reorder holds one sibling
  and the head; a renumber that needs that sibling waits for it while not yet holding the head (depth 2 and 3), or holds the
  project row the reorder waits on before taking any item (depth 1), so neither order closes a circle. Rare by construction: a
  key reaches 48 characters only after some forty moves into the same gap.

**Writes.**
- A make places the item **last** among its siblings (after the largest key, read without a stronger lock; as built, the key one
  step above the largest at its fourth digit, so keys made one after another stay four digits for some fourteen million makes); two makes at once
  may draw the same key, and the tie falls to the id, which is the order they were made in.
- A move to another parent or another project places it last there; a template's items are ranked in the template's order.
- **A reorder** is a field of the existing change: `PATCH work-items/:itemId { after: <siblingId> | null }` (`null`: first),
  which may come with `parentId` (a row dragged under another parent is a move and a place in one write, refused by the rules
  of §6.11 as any move). `after` that is not a sibling under the target parent, or no longer exists, is `400 VALIDATION_FAILED`
  on `after`; the web reads the snapshot again and puts the row back.
- **Lock order.** A reorder of a depth-1 item takes the project's row `FOR NO KEY UPDATE` (level 2, before any item, as a make
  does for its number), then the item; the project is known only once the item is read, so the item's project and parent are read
  first without a lock and checked again under the item's lock, and an item moved between the two reads is `409
  WORK_ITEM_CHANGED` (as built, G1.6). **As built after the independent review (G1):** every reorder, at any depth, takes the
  project's row before any item, and the renumber takes it first too; the parent is no longer a head. One row per project is
  simpler and closes the path where a reorder naming a new parent waited on a renumber of that parent's set. A make or a move
  whose key after the last would pass the bound renumbers the set first, as a reorder does. A reorder at depth 2 or 3 takes the item `FOR UPDATE` and then its parent `FOR NO KEY
  UPDATE` — deepest first, as level 3 requires — in place of the key share every child's write takes. Under that head lock it
  reads the neighbours' keys, so two reorders in one sibling set serialise and never draw the same key. `FOR NO KEY UPDATE`
  does not wait on a sibling's key share, so a reorder does not stop people writing the parent's other children; a stage's
  close (`FOR UPDATE` on the stage) and a reorder of its children serialise, in the same direction. A branch move keeps §6.11's
  order (workspace row, the branch deepest first, the new parent) and ranks under the new parent while it holds it.
- **Call:** a reorder is the item's place, not its content: `updated_at`, `updatedBy`, the trail, the item's history (§6.32)
  and notices are untouched. The snapshot carries `rank` and its validator hashes it (§6.20), so a reorder is seen on the next
  read on focus.

**Web.** *Manual order* is the List's default sort (`sort` absent; an old address's `sort=created` is still read). A row is
dragged by pointer events (the reason of §6.25 for the Timeline: the move is inside one list and animated), with a placeholder
line, FLIP for the rows that make way, and the settle on the spring; Escape cancels. Dragging is offered only under *Manual
order* grouped by stage (the tree); otherwise the grip is not drawn and the sort menu says "Sort by Manual order to drag".
**No action is drag-only** (§6.10): the item menu has **Move up** and **Move down**, and Alt+↑ / Alt+↓ (Option on macOS) move the
focused row among its siblings. **The Board** draws a column's cards in the List's chosen order (Manual by default); a card's
drop changes its status only (§6.25, the owner's native drag), never its rank.

### 6.29 Dependencies, as the approved screens draw them

§6.12 stands whole; this is what the screens add to it.

- **On the item.** The panel's Dependencies: *Blocked by* (status glyph, key, title, due) or "Nothing blocks this item.";
  *Blocks*, an item of another project named with its project; "This item blocks nothing."; *Related*; **Add link** (kind, then
  an item found by key or title across projects with the find, §6.8); remove. An item of another project opens there, and a toast
  says where it went with the way back.
- **Blocked**, the chip (lock and "Blocked", the danger hue) on a row, a card and a sub-item line, with a tooltip naming the
  first open blocker by key and title and "and *n* more". **Call: derived in the browser** from the snapshot by one pure function
  in `packages/types` (`blockedIds(items, links)`), the same the server's tests use, so finishing a blocker unblocks at once,
  optimistically. The snapshot (§6.20) therefore carries, from G2, the project's links that have an end in it
  (`{ id, kind, sourceId, targetId }`) and the items of other projects at their far ends (`{ id, key, title, state, dueOn,
  projectId, projectName, archived }`); its validator hashes both, read in the same database snapshot as the rows.
- **Refused finish.** The status moves back, and the person reads it **both** as an error toast ("*key* can't be done yet. It
  moved back to *status*." / "Blocked by *key* *title*.") and in place (the List's line under the row, the panel's banner "Finish
  it first, or remove the link."). **Call:** both, since the design draws the toast and the List's line already says more.
  The lead (or `projects.override-block`) is offered **Finish anyway** with a reason, as §6.12.
- **Filter → Blocked** with its count, beside Assigned to me and Overdue.
- **Who.** Any member who sees both items adds or removes a link; a guest none (decision 21). An override as §6.7, and so the removal of a `blocks` link whose two ends are open (§6.7, D-378).
- **Across projects, in lists.** The keyset lists (My work, No project) carry per row `blocked` and the first open blocker's
  `{ id, key, title }` with the count, from one grouped read over the page's ids (§6.20's rule: never per row), so My work says by
  what an item is blocked without the snapshot.
- **Deleted and archived blockers**, cycles, cross-project links and the override's audited comment kind are §6.12 as written.
- **Lock order, restated with links.** (1) the workspace's row — a make, a move, a project's delete, a link's write, a parent
  change; (2) projects by id — a make's number, a depth-1 reorder; (3) items, deepest first, each depth by id — a link's write
  takes its two items `FOR KEY SHARE` in this order after the workspace row; (4) rows that hang off an item — links, time
  entries, timers, comments, followers, events — after the items, by the statement that writes them. The blocker check of a
  finish takes no lock on the blockers (§6.12).

### 6.30 Time, as a permission (decision 17)

**The permissions** (manifest declarations, D-265; asked through `permissions.holds`):

| Permission | Default | What it allows |
|---|---|---|
| `projects.read-time-entries` | **member** (team-transparent) | another person's entries on an item, one by one, with notes |
| `projects.report-time` | admin | a person's days across items (`time-entries?user=<id>`), per-person totals, and their export |
| `projects.manage-time` | admin | logging, editing or deleting time in another person's name (§6.13, unchanged) |

- **The situation rule.** The lead of a project holds all three for that project's items, whatever the role's setting: a lead
  plans with the numbers of their project. A guest holds none (decision 21) and sees an item's totals only; a guest logs no
  time and starts no timer.
- **Call: adjustable per workspace and role, in the role management that exists.** A manifest permission may be declared
  `adjustable`, with its default lowest role. A workspace's owner or admin sets the lowest role that holds it — member, admin
  or owner — on Settings → Access → Roles, a row per adjustable permission in the module's words; the setting is a row of a
  core table `workspace_permission_settings (workspace_id, permission, minimum_role, updated_by, updated_at)` (main set, the
  number after `0138`), read by the permission table with the workspace (`holds(role, name, workspace)`), audited as
  `workspace.permission_changed`, and erased, exported and purged with the workspace. This amends D-265 (a permission's lowest
  role was fixed in code) and is its own decision. **Delegating** an adjustable permission to a custom access role (D-311's
  closed list of capabilities) is not built until the owner asks for it (§12): the lowest role and the lead's rule answer the
  cases named so far.
- **Call: "the projects they belong to".** No project has members yet (every member opens every project, §6.7; private projects
  are open question 2), so a member who holds `projects.read-time-entries` sees the entries on every item they can open. When
  private projects come, the same permission reads "in the projects one is in".
- **The panel's Time** (as drawn): a timer box `00:00:00` "Your timer" with **Start timer**; running, the box in the accent's
  soft fill, a pulsing dot (the one ambient loop, 1.6 s, stopped under reduced motion), "Running, logs to today" and **Stop and
  log**; then Logged / Estimate / Remaining, the entries (day, face, note, duration) and **Log time**. A viewer without the
  permission sees their own entries and one line "*n* h logged by others". Remaining is derived until a person sets it, which
  the field says.
- **Stops, as drawn:** under 30 seconds nothing is logged ("Timer stopped. Under 30 seconds, so nothing was logged."); from 30
  seconds the nearest minute, at least one ("Logged *n* m on *key* for today", with **Edit**, which opens the entry). Over
  `TIMER_MAX_HOURS` the stop asks for the minutes (§6.13). A timer crossing midnight logs on the day it started.
- **Rollups and rounding** are §6.14: the project's head reads "*n* % by estimate" (and "*m* without estimate") from `rollup()`
  over the snapshot, which carries `loggedMinutes` from G3; with no estimate below, "by items done". The head, the stage
  headings and a parent row read the one function, so they never disagree. The List's column **Logged / est.** shows a leaf's
  own numbers and a parent's rollup; "—" when there are neither. Minutes are summed and shown rounded to the minute.
- **Reports.** The design draws no report screen. **Call:** in this plan `projects.report-time` guards the routes §6.20 already
  lists for a person's days and per-person totals; a report screen or file waits for the owner (§12).
- **Where a running timer is seen and stopped** (the design draws it only in the panel). **Call:** on its item's row and panel,
  on My work, and — an extra, so a timer on another project is never out of reach — one line at the foot of the Projects sidebar
  ("*key* 00:12:40", Stop); the forgotten timer's question opens as a dialog the first time Projects is opened while it runs
  past `TIMER_MAX_HOURS`. The owner confirms the sidebar line (§12).
- Unchanged: whether somebody's timer runs is nobody else's to see; no notice or ranking about time; no activity timeline of a
  person (§6.13).

### 6.31 Health says why, as drawn

§6.15 stands; the screens add only words and places. An *At risk* row by `blocked_by_late` reads **"Waiting on a late item"** on
its pill and, in Why, "*item* waits on *blocker* (*its project*), *n* days late"; by `short_of_time` **"Short of time"** and "Stage
“*name*” needs *n* h of work and has *m* h of working time left" (the assumption said, §6.15). An *On track* row with a chain
says it in the muted ink, "Waiting on *blocker* (*its project*), due *day*". The sidebar's mark and the project's head read the
health without the chain (§6.15's first depth). **Call:** the overview's volume timing of §6.23 (500 projects, 50 000 items,
blocked chains) runs in the milestone that writes the rules, before the screen shows them.

### 6.32 My work, and an item's history

**My work** is §6.17's, built in two steps: first from what the data has (the person's open items by the viewer's date in
*Overdue*, *Today*, *This week*, *Later*, *No date*, from `work-items?assignee=me&state=open&order=due`, and the sidebar's count
from the overview's `myOpenCount`); then, once dependencies and time exist, each row's Blocked chip, remaining and timer, and
the person's items done in the last 14 days.

**An item's history.** The panel's Activity shows events between the comments ("*name* moved this to *status* · *day*").
**Call: a table of its own**, `work_item_events`, not a kind of comment and not a read of the audit trail. The comment count
(`projects/0013`), the thousand-comment limit, the export and a comment's edit and delete rules all read
`work_item_comments`, and each would need an exception; the audit trail is the workspace's, read by `audit.read` only, with its
own filters.

```sql
CREATE TYPE work_item_event_kind AS ENUM ('status_changed', 'assigned', 'due_changed', 'priority_changed', 'moved');
CREATE TABLE work_item_events (
    id UUID PRIMARY KEY, workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    item_id UUID NOT NULL, actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    kind work_item_event_kind NOT NULL,
    detail JSONB NOT NULL CHECK (octet_length(detail::text) <= 1024),  -- from/to ids, and a status's name at the time
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (workspace_id, item_id) REFERENCES work_items (workspace_id, id) ON DELETE CASCADE
);  -- (item_id, created_at, id); (workspace_id)
```

- Written in the change's own transaction, by the code that writes its trail entry, so the two cannot disagree. Not written for
  a make (the "created" line reads the item), a comment, a reorder, a template's ready-made items or time. A bulk change is
  one event per item, as it is one change per item.
- **Call:** a status event keeps the status's name at the time beside its id, so a status removed later still reads.
- Read through `GET work-items/:itemId/activity?before=` (comments and events interleaved by `(created_at, id)`, keyset, fifty a
  page); the comments route stays. No limit per item: rows are small and read by keyset; purged, exported (workspace export;
  the personal export holds the person's own) and kept under an erased actor's anonymised account like comments. Items have no
  events from before the upgrade, and the panel does not pretend otherwise.

### 6.33 The conversation link, and templates

**The conversation link** is §6.9 items 1, 2 and 6, brought before the rest of the chat link: chat names `projects` as an
optional partner, keeps `record_conversations`, and answers its routes in both worlds of degradation. The project's head shows
"# *channel*" where chat runs and the project has one; the project menu has **Open conversation** (chat's channel route, by
name, never importing chat) or, with none set, **Set conversation…**. The head reads it from chat:
`GET record-conversations?module=projects&recordType=project&recordId=` answers `{ channel: { id, name } }`, `{ hidden: true }`
or `null`, and `404 ROUTE_NOT_FOUND` where chat does not run (§6.9 item 6); projects stores nothing of it. **Call:** any member who belongs to the channel sets or
clears it, a guest never; a private channel the viewer is not in reads "a private channel", not its name, and opens nothing.
That says a project has a conversation the viewer cannot open — never which — which is accepted: hiding it would make two members
of one project read two different heads.
The item's thread, **Create item…** from a message and status lines stay in the later chat milestone.

**Templates, version 3.** A definition gains `dates: 'from_start' | 'spread' | 'before_due'` (one mode per template; versions
1 and 2 read as `from_start`):
- `from_start`: offsets in days from the project's start, as version 2.
- `spread`: offsets are places on the template's own span (`spanDays`); the project's start-to-due maps onto it in proportion,
  rounded to whole days; without a due date it is `from_start`. *Staged delivery* becomes `spread`, so its sentence "Stage
  dates are spread between start and due" is true.
- `before_due`: offsets are days **before** the project's due date (0 is the day itself); the dialog needs a due date and says
  so; a date that would fall before the start is set on the start, and the dialog's preview says which. `templateDefinitionProblems`
  accepts a negative offset only here.
- **Shipped, added:** *Blank* — one type Task, four statuses To do, In progress, In review (open), Done (done), nothing else;
  *Event* — "Stages counted back from the event day", `before_due`, four stages Venue, Invitations, Programme, Event day
  (Mekân, Davetler, Program, Etkinlik günü) at 56, 28 and 7 days before and on the day (**Call**, the days are mine). The dialog
  shows four cards (two by two at ≤ 1180 px).
- **Save as template** (§6.2's Call): the project's types, statuses, three levels of items, estimates and links inside the
  project; dates as `spread` when the project has a start and a due date, else `from_start`; links to other projects left out
  and said. Only `projects.manage-templates` (admins) saves; the menu item is not drawn for others.
- **After Create** the design returns to the Overview with "Created *name*" / "*n* stages from *start* to the due date" and
  **Open**; the product today opens the project (§12).

### 6.34 What the screens do with the data they have

- **One item menu** for a row, a card and the panel: Open (↵), Assign to me (I), Change due date (D), Start timer (T, from G3),
  Copy link, Add sub-item, Move to stage…, Move up / Move down (§6.28), Add link (from G2), Delete. **Call:** one component,
  so a later entry is added once.
- **Single-letter keys** I, D, T and C act on the focused row or card or the open panel (C anywhere in Projects), never while a
  field has focus, never on a key chat binds (one key layer for the module, checked against `global-keys`), and are shown in
  the menus, the tooltips and the shortcuts sheet. C makes an item: inside a project, the add line of the current stage;
  elsewhere a small New item dialog with a project picker (or *No project*). The sidebar's head has the same **New item**
  button, tooltip "New item  C".
- **Sorts:** Manual order (default, §6.28), Due date, Priority (urgent first, none last, ties in manual order); Start, Title and
  Created stay as extras.
- **More filters…**: status, assignee, priority, type, due (before, between, none) and, from G2, blocked; all from the
  snapshot, kept in the address, counted on the Filter button.
- **The bulk bar** adds **Due date** (one date for the chosen items) and **Move** (to a stage or under an item); each is one
  change per item, the refused ones listed with their reason, the rest kept, and one Undo puts the moved back. The changes go
  together, five hundred in a request (D-511).
- **Toasts as drawn:** a status changed from the List's pill or the panel says "Moved *key* to *status*" with **Undo**, as the
  Board does; Follow and Unfollow say what they do ("You'll be told about comments and when this item finishes" / "You won't be
  told about this item any more"); Close on a closed stage says "*stage* is already closed".
- **The request id.** An error state and an error toast for a failed request show "Request ID *id*", the first nine characters
  of the `x-request-id` the API already answers, which the web's error keeps; selecting it copies the whole id.
- **An error keeps the frame**: a project that fails to load keeps the head's place and the view switch, the error and Retry in
  the view.
- **The Board's column menu** ("…" in each column's head): **Call** (the design gives it no items): Add item here, and Collapse
  column (kept on this device); the owner confirms (§12).
- **The left menu** (decision 19): the rail as built on 2026-12-01 — the workspace's mark, Chat, Projects, a rule, Inbox with its
  count, Search (tooltip "Search  ⌘K", Ctrl K elsewhere), Mentions (the inbox on its mentions), Saved, the person's face; chat's
  Open questions, Shared, and Drafts and sent are rows at the top of chat's sidebar. The sidebar: the workspace's name with its
  menu and **New item**, Overview, **My work** with its count, No project with its count, Projects with health marks and `+`,
  the open project's List, Board, Timeline "Soon" and Calendar "Soon" beneath it, Archived with its count.

### 6.35 Data added on 2026-12-01, in order

| File | What | Milestone |
|---|---|---|
| `projects/0015_projects_search_bare.sql` | `-- purlay: no-transaction`: `purlay_fold_bare` and the find's three trigram indexes with the marks folded away (G0a B4, 2026-12-02; **approved by the owner 2026-12-02**, its upgrade cost included: three trigram indexes built `CONCURRENTLY` over every title, body and project name) | G0a |
| `projects/0016_projects_search_drop_folded.sql` | `-- purlay: no-transaction`: drops the three trigram indexes of `purlay_fold` that `0002` and `0004` made, which no query reads since `0015` (architecture audit, 2026-12-03); the numbers below moved up by one | G0 |
| `projects/0017_projects_item_rank.sql` | `work_items.rank`, its backfill and its two checks (§6.28) | G1 |
| `projects/0018_projects_item_rank_index.sql` | `-- purlay: no-transaction`: `(project_id, parent_id, rank, id)` `CONCURRENTLY` | G1 |
| `projects/0019_projects_links.sql` | `work_item_link_kind`, `work_item_links` and indexes (§6.18) | G2 |
| `projects/0020_projects_time.sql` | `logged_minutes` and its check, `time_entry_source`, `time_entries`, `work_item_timers` (§6.18) | G3 |
| main set, the number after `0138` | `workspace_permission_settings` (§6.30) | G3 |
| `projects/0021_projects_workload_index.sql` | `-- purlay: no-transaction`: §6.18's workload index, with the dashboard's workload (§6.36) | G3 |
| `projects/0022_projects_item_events.sql` | `work_item_event_kind`, `work_item_events` (§6.32) | G4 |
| `chat/0023_record_conversations.sql` | as §6.9 and the plan's chat migration | G6 |
| `projects/0023_projects_saved_views.sql` | `saved_views` (§6.18) | G7 |

Each is additive, carries its data hooks in the task that writes it, and is rehearsed with a backup, a restore and a compare; the
numbers are taken one at a time and rechecked at each rebase. **The snapshot's contract grows three times** — `rank` (G1),
links and the far items (G2), `loggedMinutes` (G3) — each a field added, never a meaning changed, each hashed into the
validator, and each followed by the performance gate run again (§6.23).

### 6.36 The Overview as a dashboard (the owner, 2026-12-01)

The owner asked that the Overview be a **dashboard** the weekly meeting is run from, not only a table. Its design and its
specification (the widgets and what each reads) are drawn in the design archive and approved by the owner before it is built;
the grouped table of §6.5 stays as its **Table** view, one switch away (*Dashboard | Table*, kept in the address).

- **Call: no widget without its data.** The dashboard ships with what the data says today — counts and filters, Needs attention
  with the Why in a plain sentence (§6.4, §6.26), the health distribution, what is due in the next 14 days, the stage pipeline,
  and a Weekly review mode with an export (§6.17's meeting view: finished since, due next week, newly late) — and gains each
  other widget in the milestone that provides its data: blocked items with dependencies (G2) and their chains with health's
  reasons (G5), workload per person with time (G3, §6.17's spreading), recent activity with item events (G4, §6.32). A widget
  is never drawn empty or with invented numbers.
- The dashboard reads `project-overview?detail=dashboard` (one bounded answer, grouped reads, conditional by `ETag`), timed on
  §6.23's volume world from the task that writes it.
- This brings forward the first draft's "portfolio" work: the meeting view becomes the Weekly review, workload's numbers a
  widget; the Workload screen and the portfolio timeline stay with the planning views.

**Amended 2026-12-02: G0b as built** (approved design v1.5, its G0b mode; the fix pass after its audits).

- **The read.** Not `project-overview?detail=dashboard`: a read of its own, `GET project-dashboard?today=&zone=` (`ProjectDashboard`,
  weak content `ETag`, `304` with no body), beside the overview's rows the screen already holds, and `GET project-dashboard/items`
  for the lists behind its numbers, keyset pages of 200. Each project names its shipped template by key (`templateId`), so the
  Type filter is one entry a template in either language. No migration. Timed by `budget-latency` and on §6.23's volume world.
- **The widgets, and what G0b draws in each (dashboard v1.6, approved 2026-12-03).** Portfolio health first: a ring of the
  active projects (late, at risk, on track and no work yet, which add up to its centre; whole-percent shares that add up to
  100), its legend as the health filter, Done this month beside it, and three figures that follow every filter — Overdue items
  (opens its drill list), Due in the next 7 days, Finished in the last 7 days; "No history yet" said once under it. Needs
  attention (worst first; the number always days — late, overdue since the oldest item, left — and Today for zero; one sentence
  of Why; Start with; five rows, three on a phone). This week in one column (finished, every move the dates explain — became
  late, became at risk, finished — with its date and reason; who has overdue items, neutral bars, none when all are equal; what
  is due next). Items done against scope (approximate from creation and finish dates; the pace is the median of the last six
  weeks whatever range is drawn; no projection when one week holds more than half, and a sentence names that week; "not enough
  history" until two weeks have finished work). Open items by status. Due in the next 7/14 days. Items due, next 6 weeks
  (shades on the window's own busiest day; one tab stop), with Overdue now and No due date above Plan checks. Stage progress
  (late and at-risk first). Blocked (G2), workload (G3) and the activity feed (G4) are one Coming later line. When the counts
  fail, every widget that needs them says so with Retry and shows no digit; health and its reasons stay. A drill list behind
  every number, a step in the history, whose per-project counts come from the answer, never from the pages read. Export is a
  dialog (CSV with ISO dates, a separator choice that defaults to `;` in Turkish, a column picker, the filter in its first line;
  Markdown; Copy summary; Print). A row's cards end on one line, and a stretched card shares its room out (taller rows, taller
  calendar weeks) rather than leaving a blank band under its content (owner, 2026-12-03: no card more than about 32px empty).
  "Last 7 days" is seven calendar days with today; a move is never dated before the project held work; This week's next
  dates say they are dates beside the hero's items. Printed, every list is expanded, no control is printed, nothing is cut with
  an ellipsis, and the page is light whatever the theme. Keyboard focus is Projects' one ring, 2px and 2px outside the control
  (owner, 2026-12-03, as UX §7 now says).
- **Freshness.** Both reads are asked again whenever the window takes the focus back (a `304` while nothing changed).
- **Motion.** One load moment (≤ 1 s, UX §9's exception), once a session, never on a return from the Table, a filter or a
  refetch; a change of the trend range redraws the burn-up alone.
- **Table.** §6.5's table, one switch away: Project, Progress, Health and why, Lead and Due by default, Open items in a Columns
  menu kept per person; comfortable rows, Compact that works; group heads that show each project's progress. The drill list's
  "Open in the table" opens it on "With overdue items", without making it the remembered view.
- **Kept on the device for now:** the Weekly review's notes and Discussed, said as such on the screen; on the server is the owner's
  call (a task of its own).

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
7. Limits (the 501st project, the 5 001st item of a project, a 64 KiB template) each with its code; the quota override; Turkish and Unicode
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

**Added by decisions 11–15** (unit tests of each pure rule — depth and branch height, the wait-graph walk, `rollup`, the
widened health with every new reason, `criticalPath`, the workload spread, time parsing in both languages — and these on a
started server and a browser):

14. Three levels: a sub-task under a task under a stage; a fourth level refused with the height; a branch moved under another
    stage keeps its depths (`select depth … from work_items` agrees); a task with an open sub-task cannot finish, by any member;
    a stage still needs its lead.
15. "A blocks B": B's "Done" is refused naming A; the lead's "Finish anyway" with a reason posts the comment and the trail entry;
    a member's is refused with who may; "B blocks A" is `LINK_EXISTS`; "P blocks A, A blocks B, B under P" is `LINK_CYCLE`;
    fifty rounds of two links racing to close a cycle never leave one (a recursive check over the table after).
16. A blocker in another project, overdue: the dependant's project is *At risk*, its "Why" names the chain; the blocker deleted:
    the dependant's assignee is told.
17. Time: an entry of "1 sa 30 dk" stores 90; the timer started at 23:50 and stopped at 00:20 logs 30 minutes on the first day;
    a timer of 14 h asks for the minutes; a member cannot read a colleague's entries (`403`) but sees the item's total; the
    lead can, and can correct one, which the trail shows; the personal export holds one's own entries only.
18. Rollups: a stage's progress by estimate and by count, its span flagged "ends after its due", its remaining the sum of its
    open items' — each compared with a `psql` sum of the same rows.
19. `short_of_time`: 62 h remaining for one person with 5 working days left is *At risk*, with the assumption in the words.
20. Timeline at 300 and 5 000 items within §6.23's budgets; the critical path equals a hand-computed one on a ten-item fixture.
21. Comments: a mention notifies, a follower sees a comment in Updates, the author edits, an admin deletes and the trail says so.
22. Saved views: one saved and shared, opened by another member; a status it filtered on deleted, the view says so.
23. The 5 000-item project in a real browser: §6.23's interaction budgets measured and reported; a status change refused by
    the gate moves back with its words; another person's write between two of one's own shows "changed by" with the fields and the name (§6.25); every motion
    absent under reduced motion; each new screen in light and dark with axe clean (midnight unverified, D-368).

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
- **Scope pull** (custom fields, automation, scheduling): non-goals with their reasons (§6.22); templates and the generic
  interface (§9) answer them. Dependencies, time and the Timeline moved in on purpose (decisions 11–15), and a project's own
  typed fields on 2026-12-20 (D-457).
- **A deadlock through the new edges.** Links and a third level add lock paths. Held by the restated lock order (§6.11), the
  workspace row on every link and parent write, the wait graph kept acyclic (§6.12), and a concurrency suite per path.
- **Time read as surveillance.** Mitigated by the visibility table of §6.13, the absence of any notice or ranking about time,
  and saying so in `UX.md` and the help words.
- **The health's guesses.** `short_of_time` rests on estimates and a working-day constant; it is an at-risk rule only and its
  words say the assumption (§6.15).
- **5 000-item projects in the browser.** Measured from the milestone that builds each view (§6.23), windowed above 500 rows.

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

The owner approved the design with its defaults on 2026-11-29 (D-364), which answers questions 1–7 as written unless the owner
reopens one. Decisions 10–16 raised these; **the owner answered all of them on 2026-11-30 with the default given** (questions
8–14 below, and the working week, estimates in time only, no workspace time zone, the board's native drag and the shell's
bound raised by a dated decision if moving the client is not enough). They are kept for the record:

8. **Who may finish a blocked item over an open blocker?** Default: the project's lead and admins, with a reason posted as a
   comment and audited (§6.12). The alternative is nobody: the link must be removed first, which is also audited.
9. **Who sees another person's time entries?** (Superseded on 2026-12-01 by decision 17 and §6.30.) Default: the project's lead and admins, one by one; every member sees totals
   per item; nobody sees a running timer (§6.13).
10. **The working week behind `short_of_time` and Workload**: Monday to Friday, eight hours, the same for everybody, no
    holidays (§6.15)? A per-person capacity is a later column.
11. **Is an epic a gate?** Default: every container type (stage, epic, milestone) closes only by its lead or an admin; a task
    with sub-tasks closes by anyone once they are done (§6.11).
12. **Raise the per-project cap to 5 000 items** (§6.19), the large scale the budgets are written for?
13. **Should a blocker in an archived project keep blocking?** Default: yes, shown as such (§6.12).
14. **Comments in Projects as well as threads in chat** where both run (§6.9, §6.16)? Default: yes, not mirrored.

The owner decided seven more on 2026-12-01 (§3, rows 17–23). These remain open from them, most important first; each has a
default the plan builds if unanswered:

15. **How is the time permission adjusted?** Default (§6.30): per workspace, the lowest role that holds each of the two
    permissions, and the lead always for their project. Alternatives: also delegate it to a custom access role (D-311), or
    adjust it per project.
16. **"The projects they belong to"** has no data while every member opens every project. Default: team-transparent means
    every member, on every item they can open; narrowed only when private projects exist.
17. **Do the views the design marks "Soon" and the planning extras (Timeline, Calendar, saved views, critical path, meeting
    view, workload, portfolio timeline) ship in this release?** Default: they follow G1–G6 as their own milestone, before the
    chat milestone and the release, as the plan orders them; the owner may move them after the release.
18. **The Board's column menu**: Add item here and Collapse column (§6.34)?
19. **After New project's Create**: back on the Overview with "Created … Open", as drawn (default), or open the project, as
    today?
20. **A per-person time report screen or file** for `projects.report-time`? Default: not in this plan (§6.30).
21. **Words the product already says differently**: Software team's six statuses against the design's four, Staged delivery's
    stage names, New item's composer on the List and the Board. Default: keep the product's (they add, §6.27).
22. **Event's stage days** (56, 28 and 7 days before, and the day): confirm or give others.
23. **A running timer's line at the foot of the Projects sidebar** (§6.30), an extra beside the panel, the row and My work?
    Default: yes.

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

The record above was written as D-364. Decisions 10–16 are proposed as a second record, numbered when it is written
(`bun run decision:new`), which amends D-364 (and so gives D-364 a note pointing back, as `check:docs` requires):

> **D-NNN. Projects and their work grow together: three levels, blocking dependencies, time, and views — amends D-364.**
>
> **Context.** D-364 built projects with two levels and left dependencies, the Gantt and time tracking out of its cut. The owner judged that
> items which cannot be nested, ordered or timed make a project a list, and set that tasks and projects are built together.
>
> **Decision.** (1) Items nest at most three levels, held by a check and a key on `work_items.depth`; containers only at the
> first level; no `done` over an open child at any level; only a container's close is the lead's sign-off. (2) Items link as
> *blocks* or *related*, across projects within a workspace; a blocked item cannot reach `done` while a blocker is open, but by
> the lead or an admin with a reason posted as a comment and audited; the wait graph (links and child-to-parent) has no cycle,
> checked under the workspace's row. (3) Items have a start, a due date, an estimate, a remaining and time entries (a day and
> minutes) written by hand or by one timer per person; a person reads their own entries, the lead and admins everyone's,
> every member the totals; no notice or ranking about time. (4) Rollups and health are derived on read by pure functions in
> `packages/types`; health gains `blocked_by_late`, `short_of_time` and a blocker chain in its reason; *Late* stays a missed
> date. (5) Items have comments, mentions and followers of their own; chat's thread stays an optional, unmirrored conversation.
> (6) Views are the registry's: List (tree or grouped), Board, Timeline, Calendar, saved views, My work, Workload; a project's
> views derive from one snapshot of its items in the browser, windowed, with optimistic changes reconciled by the server's
> answer, a motion system on compositor properties honouring reduced motion, dark first, and frame budgets measured in a real
> browser (this changes `UX.md` §9's "Motion: quiet").
> (7) No rule engine, workflow scripting, custom-field builder, scheduler, timesheet approval or activity monitoring.
>
> **What stands of D-364.** Everything not named here: the absorption of issues, copied templates, gates, the derived
> overview, chat optional, Projects a grant.
>
> **What is amended.** D-364 (2) "nesting is two levels" → three; (7) "no dependencies, Gantt, time tracking" → built as above;
> its "comments stay out" of D-254 §1 → comments in. Per-project cap 2 000 → 5 000.
>
> **Rejected.** Stored rollups (a hot row per stage and a second lock path; an item's own `logged_minutes` is kept, being no
> ancestor's); paged trees for a project (no keyset orders a tree); locking only the two items of a new link (a cycle
> closes across four items); a workspace time zone in this decision (a core decision of its own); estimates in points; an
> automatic scheduler.
>
> **Cost of reversing.** Every migration is additive; before release, reverting commits. After, the columns and tables stay inert
> under an older image (`MODULES.md` §5); removing the features is a data migration of their rows.

That record was written as D-366. The owner's decisions of 2026-12-01 (§3, rows 17–23) are proposed as a third record, numbered
when it is written, which amends D-366 (its point 3, who reads another person's entries) and D-265 (a module permission's lowest
role becomes adjustable per workspace, §6.30), and gives each a note pointing back:

> **D-NNN. The approved Projects design is built whole: time entries readable by permission, a stored manual order, and
> performance rather than bytes as the gate — amends D-366 and D-265.**
>
> **Decision.** (1) Reading another person's time entries is `projects.read-time-entries`, held by every member by default and
> adjustable per workspace to a higher role; per-person reports are `projects.report-time`, admins' by default; a project's lead
> holds both in their project; guests neither. (2) Items carry a rank among their siblings, changed by drag, menu or keyboard,
> written under the sibling set's head row in the one lock order. (3) The left menu is the owner's reference drawing. (4) Web
> sizes are reported, not limited (D-370); every milestone measures and fixes frame, interaction and load times (D-369).
> (5) Guests change nothing in Projects. (6) Old project keys are not kept. (7) Every string is translated into Turkish in the
> task that adds it.
>
> **Rejected.** A fixed rule for time visibility (a team cannot ask for less without a release); "Manual order" as creation
> order relabelled; an integer order with gaps (a write per sibling); item history as a kind of comment or a read of the audit
> trail (§6.32).
>
> **Cost of reversing.** The rank and the events are additive columns and tables; the permission setting is a core table whose
> rows can be dropped, returning every workspace to the declared default.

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

**Amended 2026-11-30.** Steps 1–3 and 6, and the doors, sidebar and Overview of step 4, are built (the plan's M1 and M2). From
there the order follows decision 10, project and task capabilities together in vertical slices, each ending on the preview:
work inside a project (three levels, the item, comments, List and Board); dependencies and time (links, blocking, estimates,
time, rollups, My work); planning (stages in the screen, Timeline, Calendar, saved views, templates); the portfolio (health
widened, the meeting view, workload, the portfolio timeline); the chat link (step 5); release readiness. The plan holds the
tasks.

**Amended 2026-12-01.** Work inside a project (M3) is built and its look approved. The order from here is the plan's: a polish
round on the current build (G0a) and the Overview as a dashboard (G0b, §6.36); then the approved design whole — what the data already allows (G1), dependencies (G2), time
(G3), My work and an item's history (G4), health that says why (G5), the conversation link and templates (G6); then the
planning views beyond the design (G7), the rest of the chat link and Projects-only settings (G8), release readiness (G9). Each
milestone ends with a polish round (§6.27) and a performance pass.

**Left to the builder:** wire field names and TypeBox shapes; the item glyph list; index names; the core rewrite's batch
size; how a consumer's posted message reaches open sockets (*builder to verify*); each screen's layout within the tokens;
shortcut keys clear of chat's; copy within `GLOSSARY.md` and D-348; `module:new`'s decision skeleton or `decision:new`, not
both; the order inside step 6; `MODULE_BYTES` and the `HOT_PATHS` baseline, measured.
