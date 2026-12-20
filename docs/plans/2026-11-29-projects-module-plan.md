# Purlay Projects Implementation Plan

**Goal:** A workspace can run Purlay Projects (module `projects`): projects with stages and typed work items nested three
levels, blocking dependencies, start and due dates, estimates and logged time rolled up through the tree, one overview that
says which projects are late, at risk, on track or done, why, and what holds them, views to plan with (List, Board, Timeline,
Calendar, saved views, My work, Workload), copied templates, and a small link to chat, while every existing issue lives on as
a work item with no project.

**Status (2026-11-30):** M1 and M2 are done. From M3 the plan is rewritten for the owner's decisions of 2026-11-30 (design §3,
decisions 10–16): project and task capabilities advance together, one vertical slice per milestone, each ending on the
preview. "From M3 on" below says how, and maps every task of the first draft to its new place.

**Status (2026-12-01):** M1, M2 and M3 are done and the owner approved the look. The owner now requires the approved design's
interface **and functions** whole — "extras are allowed, nothing may be missing" — and took seven decisions (design §3, rows
17–23). The first draft's M4–M8 are replaced by **G0–G9**: a polish round and the Overview as a dashboard on the current build
(G0), the approved design whole (G1–G6), the planning views beyond it (G7), the rest of the chat link and Projects-only
settings (G8), release readiness (G9). "From G0 on" below says how, and maps every task of M4–M8 to its new place, so nothing
is lost.

**Architecture:** One new module, `projects`, made with `bun run module:new projects`, absorbs `issues` (design approach C):
the `issues` table is renamed in place to `work_items` and widened, the module id `issues` is retired (read as `projects` for
one release, then refused, reserved for good), and the core's stored values that name it are rewritten once. The health rule
is one pure function in `packages/types`, used by the API to build the overview and by the web only to mark a row overdue.
The web shell learns two manifest slots (`door` on a rail link, `sidebar` on a module) so the rail chooses the product and the
sidebar is the module's. Chat lists `projects` as `optional`; projects knows nothing of chat.

**Tech Stack:** Bun, TypeScript, Elysia (module routes), Kysely + PostgreSQL (module migration set), TypeBox contract in
`@purlay/types`, React with TanStack Query (`apps/web`), Playwright and axe for the browser, `bun:test`. No new dependency.

**Spec:** `docs/specs/2026-11-29-projects-module-design.md` (decisions 1–9 approved and recorded in D-364; decisions 10–16 taken
on 2026-11-30, their record written in Task 3.2; its **Call:** lines are the requirements; "design §N" below means a section
of it).

**Out of this plan, by name:**

- **Work item zero — make chat a grant module** (design §8.2). Its own decision and its own plan. It is unlocked by the
  owner answering open question 1 with "Projects-only must be sold on the shared cloud", and it needs: chat's socket topics,
  frames and events closed per workspace, the registry's rule (`entitlementProblems`,
  `apps/api/src/platform/module-kit/registry.ts`) changed for that case, and the entitlement change excused in
  `apps/api/src/released-manifests.json`. Until it lands, Projects-only runs as an instance started with `MODULES=projects`
  (proven in M2).
- **A separate project dashboard screen** (charts, burn-down, a per-project summary page): **later**, not in this plan.
  The project header and the overview row are the only per-project summaries this plan builds.
- **A public API with tokens and outgoing webhooks for Projects** (design §9), **files on items** (`AttachmentOwner`
  undecided), private projects, guests per project, item keys, custom fields, a rule engine or workflow scripting, automatic
  scheduling, timesheet approval, live updates over the socket: non-goals of the design (§2, §6.22), each a follow-up
  decision of its own. Custom fields were taken in by such a decision on 2026-12-20 (D-457).

## Global Constraints

- Module id `projects`, Turkish product name *Projeler*; product names *Purlay Projects*, *Purlay Chat*. Nothing names a
  company, an industry, a standard or another business system (design §1, anti-goals).
- `projects` manifest: `requires: []`, `optional: []`, `degrades: {}`, `provides: ['projects.records']`, no `entitlement`
  (a grant), `frames`/`events`/`jobs` empty, workers the fact consumer's and, from 2026-12-03, the daily date check (D-375), `budget: { poolShare }` a third of the pool and `deadline: { ms: 8_000 }`
  (issues' numbers, `apps/api/src/features/issues/budget.ts`).
- Limits, one named constant each in `packages/types/src/projects.ts`: `PROJECTS_PER_WORKSPACE_MAX = 500` →
  `409 PROJECTS_LIMIT`; `WORK_ITEMS_PER_WORKSPACE_MAX = 50_000` → `409 WORK_ITEMS_LIMIT` (quota kind `projects:items`);
  `WORK_ITEMS_PER_PROJECT_MAX = 2_000` (5 000 from Task 3.5, the owner's answer) → `409 PROJECT_ITEMS_LIMIT`; `TEMPLATES_PER_WORKSPACE_MAX = 50` →
  `409 TEMPLATES_LIMIT`; `TYPES_PER_PROJECT_MAX = 12`, `STATUSES_PER_PROJECT_MAX = 12` → `409 PROJECT_SHAPE_LIMIT`;
  `TEMPLATE_ITEMS_MAX = 300` → `400 VALIDATION_FAILED`; template definition at most 65 536 octets. Counts under the
  workspace row lock (`requireRoom`, as issues), overrides through `workspace_quotas`.
- Text bounds kept from issues: title 1..200 (`format: 'name'`: no newline, control or bidi override), body ≤ 10 000
  (`format: 'plain-text'`); project name 1..120, description ≤ 10 000; type and status names 1..40.
- `AT_RISK_WINDOW_DAYS = 7`. Health order, first match wins: Done → Late → At risk → On track (design §6.4). Nothing stores
  health but the recorded week, which keeps what a change moved it to (D-375, amended 2026-12-03). `today` is the viewer's local date sent as `today=YYYY-MM-DD`, refused `400` when more than one day from the
  server's UTC date.
- Errors added: `PROJECT_NOT_FOUND`, `WORK_ITEM_NOT_FOUND`, `TEMPLATE_NOT_FOUND` (404); the limit codes above;
  `STAGE_HAS_OPEN_ITEMS`, `CONTAINER_DONE`, `TYPE_IN_USE`, `STATUS_IN_USE` (409). `ISSUE_NOT_FOUND` and `ISSUES_LIMIT` leave
  the union. Every new code has its words in `apps/web/src/data/failure.ts` and a case in the exhaustive switch of
  `apps/web/src/features/chat/composer/uploads.tsx`.
- Permissions: `projects.delete-any` (admin, renamed from `issues.delete-any`), `projects.close-any-stage` (admin),
  `projects.manage-templates` (admin). Any member creates and edits otherwise; last write wins; delete is real (D-254 §2).
- Nesting three levels (`WORK_ITEM_DEPTH_MAX = 3`, design §6.11), held by the contract and a deferred key on `depth`;
  containers at the first level only; no parent reaches `done` over an open child at any level; only a container's close is
  the lead's sign-off.
- Links `blocks` and `relates`, one per pair, across projects within a workspace; the wait graph (links and child→parent) has no
  cycle, checked under the workspace's row; a blocked item cannot reach `done` while a blocker is open but by the lead's or an
  admin's override with a reason (design §6.12).
- Time in whole minutes; entries are a day and minutes; one timer per person per workspace, never logged past
  `TIMER_MAX_HOURS = 12` without the person; **another person's entries are read by whoever holds
  `projects.read-time-entries`** — every member by default, adjustable per workspace — and a project's lead; per-person reports
  by `projects.report-time` (admins by default, a lead in their project); guests neither (design §6.30, decision 17). Rollups and
  health are derived on read by pure functions in `packages/types`, never stored.
- Items in a project carry a **rank** among their siblings (design §6.28, decision 18), written under the sibling set's head row
  in the lock order below.
- The lock order of `lock-order.ts`, restated for three levels (design §6.11): workspace row, projects, items deepest first by
  id, then the rows that hang off items.
- The limits of design §6.19 beside those above (`WORK_ITEMS_PER_PROJECT_MAX` becomes 5 000 in Task 3.5, decided by the owner
  on 2026-11-30), and its errors, each added in the task that first answers it.
- The web of design §6.25 and `UX.md` §9: one snapshot per project, windowed views, optimistic changes the server's answer
  settles, a motion system on `transform` and `opacity` with every duration 0 under reduced motion, and the performance gate per
  milestone. **Amended 2026-12-01:** light is the reference and is checked first, then dark; midnight is not drawn or audited
  for Projects (D-368).
- **Every new string has its Turkish** in the task that adds it, and every new term its glossary row in English and Turkish
  (decision 23); a task with an English-only key is not done.
- Each new route root (`timer`, `time-entries`, `workload`, `saved-views`, `work-item-links`, `work-item-comments`,
  `project-timeline`, `project-templates`) is checked against `route-ownership.test.ts`, chat's paths and
  `RESERVED_MODULE_IDS` in the task that adds it.
- The migration is irreversible but by restoring a backup (D-86, `ARCHITECTURE.md` §11 steps 1, 5, 6). **Every task that
  adds or changes a migration includes a backup, a restore and a compare** (`scripts/backup.sh`, `scripts/restore.sh`,
  `scripts/compare-databases.sh`), and the release that ships it says so in its notes' first line.
- Only tokens (`packages/tokens/tokens.json`); a missing value is added there first (`bun run tokens:generate`); the motion
  tokens and the gate's 300 ms for layout moves arrive in Task 3.3.
  Turkish copy in *siz* (D-350), copy rules D-348; words from the glossary rows in design §6.10.
- No new runtime dependency (`CONTRIBUTING.md` §1.12) unless the measured case of design §6.25 is made in Task 3.3 (its size
  in the chunk, a frame-time comparison with our own primitive, the alternative beside it). **No byte budget** (decision 20,
  D-370): sizes are reported; frame, interaction and load times are the gate. The board's drag is the browser's own drag and drop (the owner's answer); the timeline's is pointer
  events.
- Commit messages: Conventional Commits in the repository's scopes (`feat(projects)`, `feat(db)`, `feat(web)`,
  `test(projects)`, `docs(modules)` …), present tense, what changed; no assistant or tool name, no co-author trailer, no
  task, milestone, ticket or issue-number words (`CONTRIBUTING.md` §8).
- No `TODO` without an issue number, no debug output, no hard-coded test data in product code, no mock left in a product
  path; seeds and fixtures live under `testing/` folders or in tests.
- The words *issue* and *issues* also name chat's GitHub features (`features/chat/integrations/github-issues.ts`,
  `packages/types/src/github-issues.ts`, the `issues` GitHub event kind in `0031_github_feeds.sql`, `0032_event_messages.sql`
  and `messages_event_known`). **No rename touches them**; every search-and-replace is reviewed file by file.

## Review Focus

- A database that ran `issues` and is upgraded with `MODULES=chat`: the table is still renamed and every hook (erasure,
  purge, export) still covers it; the `issues/` rows are reported dormant, not refused.
- Two people at once: one closes a stage while the other reopens or adds a child; the result is never a closed stage over an
  open item (`FOR KEY SHARE` on the parent, `FOR UPDATE` on the container).
- The viewer at 23:30 and 00:30 in a zone far from UTC (Istanbul, Honolulu, Auckland): the overview and the overdue mark
  follow the viewer's date, a `today` two days off is refused, and no screen shows two different healths for one project.
- Turkish and Unicode everywhere a person types: `İş`, `ışık`, `Iğdır`, an emoji title, a 200-character title, a bidi
  override refused on the field; found by the find (`purlay_fold`) and sorted by name in the sidebar.
- A cycle through the wait graph closed by two links written at once, or by a parent change; a deadlock between a branch move,
  a project's delete and a child's write; a parent finishing over open work at level 2.
- Time: the timer across midnight and past twelve hours; a colleague's entries read by a member with the permission and refused
  once the workspace raises it; a guest reading or logging time; anything about time that would read as monitoring a person.
- Manual order: two reorders in one sibling set at once, a reorder racing a stage's close or a branch move, a key at its length
  bound renumbering its set.
- Repeated and double requests: a double click on **New project** or **Create item…** makes one row (the web disables the
  control while pending; the server, like issues today, makes two for two requests, which the plan states and tests); a
  repeated `PATCH` changes nothing the second time; a retried `POST record-conversations` finds the existing mapping.

---

## M1 — Foundation

**Status:** done.

**Goal.** The `projects` module exists in the build and has absorbed `issues`: one migration set, one contract, the full API
for projects, types, statuses, work items and the overview, the pure health function, and the data hooks. The old issues
screen keeps working, now reading the new API.

**What the owner can try.** Start `bun run dev`; open the workspace: the rail entry that said *Issues* opens the same list
(now at `/w/:slug/projects/none`, `/w/:slug/issues` redirects there); every existing issue is there with its id, title,
body, state, assignee and history; assign, close and delete behave as before. `curl` the new routes (below) to create a
project from *Simple list* and read the overview.

### Task 1.1: Scaffold the module and write its decision

**Order:** Runs first; everything else waits on it.

**Files:**
- Create (by `bun run module:new projects`): `apps/api/src/features/projects/{module,budget,schema,items,export,personal-export,workers,facts,testing}.ts`,
  `apps/api/src/features/projects/http/{routes,handlers,budget.integration.test,projects.integration.test}.ts`,
  `packages/db/migrations/projects/0001_projects.sql`, `packages/types/src/projects.ts`,
  `apps/web/src/features/projects/{manifest.ts,projects-screen.tsx,projects-screen.test.tsx}`,
  `apps/web/src/data/endpoints/projects{.ts,.test.ts}`, `scripts/mutations/api-projects.ts`,
  `docs/decisions/architecture/D-<next>-projects-module.md` (the number `module:new` allocates; written D-NNN below)
- Modify (by `module:new`): the registries it lists in its dry run (`apps/api/src/composition.ts`,
  `packages/types/src/{modules,index,facts,endpoints}.ts`, `packages/db/src/{migrator,table-owners,table-lifecycle}.ts`,
  `apps/api/src/cli/budget-latency{.ts,.test.ts}`, `scripts/mutations/{areas,index}.ts`, `apps/api/src/testing/cross-tenant.ts`,
  `apps/web/src/modules/registry.ts`, `apps/web/src/data/{api,keys,access-change}.ts`, `apps/web/src/testing/fake-api.ts`,
  `apps/web/src/router/route-modules.test.ts`, `apps/web/src/i18n/catalogue/{en,tr}.ts`, `docs/{SCHEMA,ARCHITECTURE,CONFIG,DATA,API,MODULES}.md`, `README.md`)
- Modify by hand: the decision file (design §13's text, "amends D-254"), `docs/decisions/product/D-254-issues-second-module.md`
  (a note pointing at D-NNN, which `check:docs` requires of an amended decision), `docs/MODULES.md` §11 (row and section;
  **Removal threshold.** "Decided by the owner at each release, against the measured use", design open question 6)

- [ ] **Step 1:** `bun run module:new projects --dry-run`. Expected: the file list above, nothing written.
- [ ] **Step 2:** `bun run module:new projects`, then `git add -A`. Then
  `bun --no-env-file --env-file=.env.test test apps/api/src/testing/scaffold-leftovers.test.ts`. Expected: FAIL, listing
  the decision's, the threshold's and `tr.ts`'s placeholders.
- [ ] **Step 3:** Fill each placeholder: the decision is design §13 verbatim (Context, Decision, What stands of D-254,
  What is amended, Rejected, **Cost of reversing**); the Turkish words from the design's glossary table.
- [ ] **Step 4:** Run the same test, then `bun run check:docs && bun run typecheck`. Expected: PASS. (The scaffold's
  `projects` table with a title column is replaced in Task 1.4; it is in no release, so the branch may change it. If the
  local test template then reports `... was edited after it was applied`, follow `MODULES.md` §9's recovery: drop your own
  database and its `_template`, never `purlay`/`purlay_template` while another worktree uses them.)
- [ ] **Step 5: Commit** `feat(projects): add the projects module beside issues, with its decision`

### Task 1.2: The health function

**Order:** After Task 1.1 (both edit `packages/types/src/index.ts`); then parallel with Task 1.3.

**Files:**
- Create: `packages/types/src/projects-health.ts`, `packages/types/src/projects-health.test.ts`
- Modify: `packages/types/src/index.ts` (re-export)

**Interfaces (Produces):**
```ts
export const AT_RISK_WINDOW_DAYS = 7;
export type Health = 'late' | 'at_risk' | 'on_track' | 'done';
export interface StageFacts { readonly id: string; readonly title: string; readonly dueOn: string | null; readonly createdAt: string; readonly openChildren: number }
export interface DatedCount { readonly dueOn: string; readonly count: number }
export interface ProjectFacts {
  readonly dueOn: string | null;
  readonly items: number;                          // every item, containers included
  readonly openItems: number;                      // open items, containers included
  readonly openTaskDueDates: readonly DatedCount[]; // open non-container items with a date, counted per date
  readonly openStages: readonly StageFacts[];      // open containers
}
export type HealthReason =
  | { readonly code: 'stage_overdue'; readonly stage: string; readonly date: string }
  | { readonly code: 'project_overdue'; readonly date: string }
  | { readonly code: 'items_overdue'; readonly count: number }
  | { readonly code: 'stage_due_soon'; readonly stage: string; readonly days: number; readonly open: number }
  | { readonly code: 'project_due_soon'; readonly days: number; readonly open: number }
  | { readonly code: 'all_done' };
export interface ProjectHealth {
  readonly health: Health;
  readonly reason: HealthReason | null;
  readonly currentStage: StageFacts | null;
  readonly date: string | null;        // the date that set the health
  readonly daysOver: number | null;    // today − date; positive is late, negative is days left
  readonly openItems: number;
  readonly overdueItems: number;       // open non-container items due before today
}
export const isIsoDate: (value: string) => boolean;            // YYYY-MM-DD, a real calendar day
export const daysBetween: (from: string, to: string) => number; // whole days, UTC arithmetic
export const isOverdue: (item: { readonly state: 'open' | 'done'; readonly dueOn: string | null }, today: string) => boolean;
export const projectHealth: (facts: ProjectFacts, today: string) => ProjectHealth;
```
The input is aggregate-shaped on purpose: the overview reads one grouped statement (design §6.5), and the rule "overdue is
open and due before today" lives here once, not in SQL as well (counts per date, compared here).

- [ ] **Step 1: Write failing tests**, one `test` per line, `today = '2026-11-29'`, using a `facts({...})` builder:
  - *Late, stage*: open stage Trial due `2026-11-21` → `late`, reason `{ code: 'stage_overdue', stage: 'Trial', date: '2026-11-21' }`, `daysOver: 8`.
  - *Late, project date wins as the earliest missed*: project due `2026-11-25`, open stage due `2026-12-13` → `late`, `project_overdue`, `date: '2026-11-25'`, `daysOver: 4`; with two missed dates the earliest is the row's date.
  - *At risk by tasks*: three open tasks due `2026-11-20`, stage Prepare due `2026-12-20` → `at_risk`, `{ code: 'items_overdue', count: 3 }`, `date: '2026-12-20'`, `daysOver: -21`, `overdueItems: 3`.
  - *At risk by window*: childless open stage due `2026-12-02` → `at_risk`, `stage_due_soon` with `days: 3, open: 0`; due `2026-12-06` (today + 7) is at risk, `2026-12-07` is on track; due today is at risk with `days: 0`.
  - *Project window*: no dated open stage, project due `2026-12-03`, 5 open items → `project_due_soon` `{ days: 4, open: 5 }`; the same with 0 items → `on_track`.
  - *Done*: 4 items all done, project due `2026-11-01` → `done`, `all_done` (Done is checked first).
  - *Empty*: no items, no dates → `on_track`, reason `null`, `date: null`, `daysOver: null`; no items and project due `2026-11-28` → `late`, `project_overdue`.
  - *Current stage*: earliest-due open stage; ties by earliest `createdAt`; none dated → earliest-created open stage; no open stage → `null`.
  - *Reason order*: overdue tasks and a stage in the window → `items_overdue` (the table's order).
  - `daysBetween` across a month end, a year end and `2028-02-29`; `isIsoDate` refuses `2026-02-30`, `2026-1-1`, `''`.
  - `isOverdue`: open and due yesterday → true; due today → false; done and due last year → false; no date → false.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test packages/types/src/projects-health.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the signatures in `packages/types/src/projects-health.ts`: pure, no clock, dates as strings
  parsed with `Date.UTC`.
- [ ] **Step 4: Run** the test. Expected: PASS. Then `bun run typecheck`.
- [ ] **Step 5: Commit** `feat(types): derive a project's health from its dates and item state`

### Task 1.3: The work-item contract and the limits

**Order:** After Task 1.1; parallel with Task 1.2.

Each later shape joins the contract in the task that first serves it, so no declaration waits for its emitter
(`audit-emissions.test.ts`, `fact-owners.test.ts` and `core-claims.test.ts` hold a declared action, fact or kind to code
that writes it): project shapes and `project.*` actions in Task 1.8, an item's place in a project, `work_item.moved` and
the fact in Task 1.9, the overview in Task 1.11, `FindTarget`'s `project` in Task 1.13, the template validator in Task 5.1.
This task adds only plain shapes, **beside** the scaffold's exports (Task 1.4 deletes those with the scaffold's stand-ins),
so the tree stays green.

**Files:**
- Modify: `packages/types/src/projects.ts`, `packages/types/src/errors.ts`, `apps/web/src/data/failure.ts`,
  `apps/web/src/features/chat/composer/uploads.tsx` (its switch is exhaustive, so typecheck demands each new code)
- Test: `packages/types/src/projects.test.ts`, `packages/types/src/errors.test.ts`

**Interfaces (Produces):** every limit constant of Global Constraints (one home for the numbers); `WORK_ITEM_TITLE_MAX = 200`,
`WORK_ITEM_BODY_MAX = 10_000`; `WorkItemState` (`'open' | 'done'`); `WorkItem` (issues' `Issue` with `status` renamed
`state`); `WorkItemPage` (`data`, `nextCursor`); `WorkItemQuery` (`project: 'none'`, `state`, `before`, `limit`);
`CreateWorkItemRequest`, `UpdateWorkItemRequest` (`minProperties: 1`); the error codes of Global Constraints with their
statuses. `ISSUE_NOT_FOUND`, `ISSUES_LIMIT` and the issues shapes stay until Task 1.4.

- [ ] **Step 1: Write failing tests** in `projects.test.ts`: each limit constant has the Global Constraints value;
  `CreateWorkItemRequest` accepts `{ title: 'İş planı 🚀' }` and refuses `''`, a 201-character title, `'gpj‮exe'` and a
  title with a newline; `UpdateWorkItemRequest` refuses `{}`; `WorkItemQuery` accepts `project: 'none'` and refuses
  `project: 'some'`. In `errors.test.ts`: each new code maps to its status (404, 409 or 400).
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test packages/types`. Expected: FAIL (names not exported).
- [ ] **Step 3: Implement** the shapes and the codes; the failure words and the switch cases in the web.
- [ ] **Step 4: Run** `bun --no-env-file --env-file=.env.test test packages/types apps/web/src/data && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(types): describe a work item and the limits of projects in the contract`

### Task 1.4: Issues become work items of the projects module

**Order:** Not parallel with any other task (it moves code every later task builds on). The largest single change of the
plan, kept as one task because the tree is green only once both halves have moved.

**Files:**
- Move (`git mv`, so history follows): `apps/api/src/features/issues/issues.ts` → `apps/api/src/features/projects/work-items.ts`;
  `features/issues/{records,search,facts,notice-words,export,personal-export}.ts` → `features/projects/`, merged with the
  scaffold's files of the same role; `features/issues/http/{issues,assignment.concurrency,cap.concurrency,member-left,budget}.integration.test.ts`
  → `features/projects/http/` (`issues.integration.test.ts` becomes `work-items.integration.test.ts`); `features/issues/{records,search}.integration.test.ts`
  → `features/projects/`; `apps/web/src/features/issues/issues-screen{.tsx,.test.tsx}` → `apps/web/src/features/projects/no-project-screen{.tsx,.test.tsx}`;
  `apps/web/src/data/endpoints/issues.ts` merged into `apps/web/src/data/endpoints/projects.ts`
- Create: `packages/db/migrations/projects/0001_projects.sql` (replaces the scaffold), `packages/db/migrations/projects/0002_projects_search.sql`,
  `packages/db/src/testing/retired-issues-set/0001_issues.sql` and `0002_issues_search.sql` (exact copies of the files being
  deleted: the fixture a test applies to make a database "as the last release left it"), `packages/db/src/projects-migration.integration.test.ts`,
  `apps/web/src/features/projects/issues-redirect.tsx` (navigates to `projectsNone` with `replace`, as `LegacyServerRedirect` does)
- Delete: `packages/db/migrations/issues/`, `apps/api/src/features/issues/`, `apps/web/src/features/issues/`, `packages/types/src/issues.ts`,
  and the scaffold's stand-ins that the moved code replaces (`apps/api/src/features/projects/items.ts`,
  `apps/web/src/features/projects/projects-screen{.tsx,.test.tsx}`)
- Modify: `packages/db/src/migrator.ts` (`PRODUCT_MIGRATION_SETS` and `PRODUCT_MODULE_REQUIRES` lose `issues`; the successor
  rule below), `packages/db/src/table-owners.ts` and `table-lifecycle.ts` (`issues` → `work_items`, owner `projects`),
  `packages/db/src/schema.ts` (regenerated), `apps/api/src/composition.ts` (one line less), `apps/api/src/features/projects/module.ts`
  (issues' manifest fields under the new id: routes `/api/workspaces/:workspaceId/work-items` and `…/work-items/**` only —
  every other route joins the manifest in the task that serves it, 1.8, 1.11 and 5.2, or `modules:smoke` and
  `route-ownership.test.ts` fail for a claimed path nothing serves; permission
  `projects.delete-any`; notice kind `work_item_assigned`; search sources `projects` and `work_items` (an item's hit names its project in `within`); port `projects.records`; consumes
  `core.member-left`), `apps/api/src/modules/audit/audit.ts` (`targetType` gains `work_item`, `project`, `template`; `issue`
  stays for history), `packages/types/src/{modules,find,errors,api,projects}.ts` (`ModuleId` loses `issues`; `FindTarget`
  swaps `issue` for `{ type: 'work_item', itemId }`; `ISSUE_NOT_FOUND`, `ISSUES_LIMIT` and the scaffold's exports leave;
  `PROJECTS_NOTIFICATION_KINDS = [{ type: 'work_item_assigned', needsYou: true, pushed: true, mailed: false }]`;
  `PROJECTS_AUDIT_ACTIONS` holds the four the moved code records, `work_item.created`, `work_item.status_changed`,
  `work_item.assigned`, `work_item.deleted`; `issue.*` stays in `AUDIT_ACTIONS` as history, read and never written, which is
  an exception written with its reason in `apps/api/src/audit-emissions.test.ts` and `apps/api/src/core-claims.test.ts`),
  `apps/web/src/modules/registry.ts` (`MODULES = [chat, projects]`), `apps/web/src/features/projects/manifest.ts` (routes
  `projectsNone: '/w/:slug/projects/none'`, `issuesRedirect: '/w/:slug/issues'`; rail and palette `projectsNone` with glyph
  `projects` and label `projects.title`; notice `work_item_assigned` → path `projects/none`),
  `apps/web/src/components/icon.tsx` (glyph `projects`), `apps/web/src/data/{failure,keys,api,access-change}.ts`,
  `apps/web/src/features/settings/pages/audit.tsx` (sentences of the new actions), `apps/web/src/i18n/catalogue/{en,tr}.ts`,
  `apps/web/e2e/modules-none.e2e.ts` (the word `Issues` becomes `Projects`, the path `/w/${slug}/issues`),
  `scripts/budget-web.ts` (`MODULE_BYTES`: `projects` takes issues' 3 KB until measured in M8),
  `apps/api/src/cli/budget-latency.ts` (`HOT_PATHS.projects` = issues' list line, now `GET work-items?project=none`) and its
  baseline entry, `scripts/mutations/` (each `issues-*` entry retargeted to the moved file, same id prefix renamed `projects-*`),
  `apps/api/src/testing/cross-tenant.ts` (`Ids.issueId` → `itemId`; rows for each work-items endpoint),
  `apps/api/src/platform/module-kit/registry.test.ts` and `entitlement.test.ts` (fixture id `issues` → `tickets`: the id is
  reserved in Task 1.6), `docs/MODULES.md` (§11 loses the `issues` row and section; every `features/issues/…` path and every
  renamed `issues-*` mutation id named in §8–§10 points at its new name), `docs/MODULE-GUIDE.md` (its pointers at `features/issues/records.ts` and
  `features/issues/facts.ts` become `features/projects/…`; `module-guide.test.ts` holds them), `docs/SCHEMA.md` (§7.12
  becomes `work_items`; §12 lists `projects/0001_projects.sql`, `projects/0002_projects_search.sql`; the issues files leave),
  `docs/API.md` (the issues routes leave, work-items rows; `cross-tenant.test.ts` reads it), `docs/DATA.md`,
  `docs/CONFIG.md` and `docs/DEPLOY.md` (the `MODULES` values and runbook examples)
- Modify, found and not listed by hand: `git grep -l "issues" -- apps packages scripts .github docs` names about sixty test
  files besides the moved ones (most under `apps/api/src/ingress/http/`, `apps/api/src/` and `packages/db/src/`: the suites
  `MODULES.md` §9 says hard-code the module list — modules-off, export, personal export, upgrade, endpoint, cross-tenant —
  and `apps/api/src/platform/module-kit/`, `apps/api/src/cli/`, `apps/web/src/`). **Each hit is classified before it is
  edited:** the module (rename to `projects`, `work_items`, `work_item`) or GitHub's issues (leave: `features/chat/integrations/`,
  `packages/markdown/src/`, `.github/ISSUE_TEMPLATE/`, `.github/workflows/board.yml`, the board scripts). The classified list goes
  in the commit body.

**Schema of this task** (the rest of design §6.2 is Task 1.7): `projects/0001_projects` renames on the upgrade path
(`issues` exists and `work_items` does not): table `issues` → `work_items`, type `issue_status` → `work_item_state`, column
`status` → `state`, indexes `idx_issues_*` → `idx_work_items_*`, named constraints likewise; otherwise it creates
`work_items` in exactly the shape `issues` had. `projects/0002_projects_search` (`-- purlay: no-transaction`) renames or
creates the two trigram indexes (`DROP … IF EXISTS` then `CREATE INDEX CONCURRENTLY`, as `issues/0002` did).

**Successor rule** in `packages/db/src/migrator.ts`: `export const RETIRED_SETS: Readonly<Record<string, string>> = { issues: 'projects' }`.
In `migrateToLatest`, after `readRecorded`, a recorded row whose prefix is a key of `RETIRED_SETS` adds that successor's set to
the run when the run does not carry it (load it with `loadSets`), so a `MODULES=chat` database that once ran issues still
renames its table (design §7 step 3, which amends D-250 rule 5 for this case). Every other caller that decides "what is
pending" for a `MODULES` value (readiness, `db:migrate`, the upgrade check) must agree: find them with
`git grep -n "setsNamedBy\|migrateToLatest" apps packages scripts` and route each through the same rule.

- [ ] **Step 1: Back up first.** On the development database (the scripts read `LIVE_DB`, default `purlay`, inside the
  compose stack's database container, `scripts/ops-common.sh`):
  `COMPOSE_FILE=docker-compose.yml ENV_FILE=/dev/null scripts/backup.sh` → note the directory; then
  `COMPOSE_FILE=docker-compose.yml ENV_FILE=/dev/null scripts/restore.sh <dir> --no-bucket` and
  `COMPOSE_FILE=docker-compose.yml ENV_FILE=/dev/null scripts/compare-databases.sh purlay purlay_restore`. Expected: exit 0
  (the backup restores; it is the way back after Step 6).
- [ ] **Step 2: Write failing tests:**
  - `packages/db/src/projects-migration.integration.test.ts`, `describe('integration: issues become work items')`:
    (a) a database migrated with the core and the fixture issues set (rows recorded as `issues/0001_issues`,
    `issues/0002_issues_search`) and seeded with 10 000 issues generated in SQL (titles cycling `İş`, `ışık`, `Iğdır`, an
    emoji, a 200-character title; bodies empty and 10 000 characters; a third assigned, a tenth `done`) → migrated to head
    with `modules: [chat, projects]`: row count and `md5(string_agg(id || title || body || state || coalesce(assignee_id::text,'') || coalesce(created_by::text,'') || created_at || updated_at, '|' ORDER BY id))`
    equal before and after (status read as state); `issues` no longer exists;
    (b) the same database migrated with `modules: [chat]` only → `work_items` exists (successor rule) and `onDormant` was told
    `issues/0001_issues` and `issues/0002_issues_search`;
    (c) a fresh database migrated to head → the catalogue of `work_items` (columns from `information_schema.columns`,
    `pg_get_constraintdef` of each constraint, `pg_indexes.indexdef`, the enum's labels) equals (a)'s, ordered by name: the two
    paths converge;
    (d) a fresh database with `MODULES=chat` and no issues history → no `work_items`.
  - `features/projects/http/work-items.integration.test.ts`: the moved issues suite, every path now `/work-items`,
    `status` read as `state`, `ISSUE_NOT_FOUND` as `WORK_ITEM_NOT_FOUND`, the cap as `WORK_ITEMS_LIMIT` at 50 000 (seeded by
    SQL, not by 50 000 requests), the quota kind `projects:items`.
  - `apps/web/src/features/projects/no-project-screen.test.tsx`: the moved screen test against the new client (loading,
    error with Retry, empty, a list); a new test that `/w/acme/issues` lands on `/w/acme/projects/none` with `replace`.
- [ ] **Step 3: Run**
  `bun --no-env-file --env-file=.env.test test packages/db/src/projects-migration.integration.test.ts apps/api/src/features/projects apps/web/src/features/projects`.
  Expected: FAIL (no rename path; routes 404; module `issues` still registered).
- [ ] **Step 4: Implement** the moves, the two migration files, the successor rule, the removals and the document edits listed
  above; `bun run db:check` to regenerate `packages/db/src/schema.ts`.
- [ ] **Step 5: Run** the Step 3 command, then `bun run typecheck && bun run lint && bun run knip && bun run test && bun run check:docs`,
  then `bun --no-env-file --env-file=.env.test test apps/api/src/module-compat.test.ts packages/db/src/migration-sets.test.ts packages/db/src/migration-cells.integration.test.ts apps/api/src/module-listing.test.ts`.
  Expected: PASS, except `module-compat.test.ts` reporting `module 'issues' is no longer in the build` until Task 1.6 adds the
  dated exception, and `migration-cells` until its retired-set cell is written here: a cell "a database with the issues
  history, migrated without projects in `MODULES`" that expects exactly the projects set's tables beside the cell's own (the
  successor rule applies the whole set: `work_items` now, and the four tables of Task 1.7 once they exist).
- [ ] **Step 6: End to end.** `bun run dev`, sign in, open the old list: every issue present, an assignment notice opens it,
  `GET /api/workspaces/<id>/work-items?project=none` answers the same ids as the database (`psql -c "select count(*), max(updated_at) from work_items where workspace_id = '<id>'"`).
- [ ] **Step 7: Commit** `feat(projects): issues become work items of the projects module, the table renamed in place`

### Task 1.5: Rewrite the core's stored values that name `issues`

**Order:** Not parallel with any other migration task (one migration number at a time, `CONTRIBUTING.md` §7.2).

**Files:**
- Create: `packages/db/migrations/0138_projects_absorb_issues.sql` (the next core number today; renumber at rebase if taken)
- Modify: `packages/db/src/upgrade.integration.test.ts`, `docs/SCHEMA.md` §12, `docs/DATA.md`

**What it rewrites** (idempotent, batched as `DATA.md` §5 requires; `packages/db/src/migration-safety.test.ts` is the guard):
`workspace_modules.module`, `suspended_modules.module`, `workspace_members.guest_modules` and `workspace_invitations.guest_modules`
(array elements), `outbox.consumer` for rows not yet delivered, `inbox_entries.module` (`issues` → `projects`),
`inbox_entries.kind` (`issue_assigned` → `work_item_assigned`) and `.subject_type` (`issue` → `work_item`),
`push_intents.module` and `.kind`, `push_notice_budgets.module` and `.kind` (primary key `user_id, module, kind`: a row whose
new key exists already is merged by keeping the later `next_at`), `workspace_quotas.kind` (`issues:rows` → `projects:items`).
**Not touched:** `push_deliveries` (it has no module or kind column, verified in `0102_push_delivery.sql`), `server_audit_log`
and `audit_log` (history), and every GitHub `issues` value (feeds' `events`, `messages.metadata ->> 'kind'`).

- [ ] **Step 1: Back up, restore, compare** as in Task 1.4 Step 1.
- [ ] **Step 2: Write the failing test** `describe('integration: the core forgets the id issues')` in
  `upgrade.integration.test.ts`: a database at the previous head seeded with one row of each table above naming `issues`,
  one GitHub feed with `events` containing `'issues'`, one event message with `metadata.kind = 'issues'`, and two
  `push_notice_budgets` rows that collide after the rename (`next_at` 10:00 and 10:02) → after migrating: every listed value
  renamed; the colliding pair is one row with `next_at` 10:02; the feed and the message unchanged; running the file's body a
  second time changes nothing (an `md5(string_agg(row::text, '|' ORDER BY …))` digest of each touched table equal before
  and after the second run).
- [ ] **Step 3: Run** `bun --no-env-file --env-file=.env.test test packages/db/src/upgrade.integration.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** the migration; confirm `bun --no-env-file --env-file=.env.test test apps/api/src/core-tables.test.ts`
  still passes (a module's id as a value is not its table, design §7 step 1).
- [ ] **Step 5: Run** the Step 3 test and `bun --no-env-file --env-file=.env.test test packages/db`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(db): rewrite the stored module id issues as projects in the core's tables`

### Task 1.6: Retire the id `issues`

**Files:**
- Modify: `packages/db/src/modules-setting.ts` (`RETIRED_MODULE_IDS = { issues: { successor: 'projects', refusedFrom: '<the minor version after the one that ships Projects>' } }`),
  `apps/api/src/platform/module-kit/registry.ts` (`RESERVED_MODULE_IDS` includes every retired id),
  `apps/api/src/modules/entitlements/edition.ts`, `apps/api/src/cli/quota.ts` (`issues:rows` read as `projects:items`),
  `apps/api/src/released-manifests.json` (`exceptions`: one `{ change, on, reason }` per sentence `module-compat.test.ts`
  prints, the first being `module 'issues' is no longer in the build, or its id changed: operators name it in MODULES`
  (`apps/api/src/platform/module-kit/compatibility.ts`), each with `reason: 'D-NNN: projects absorbs issues'`),
  `docs/CONFIG.md` (the `MODULES` row), `docs/MODULES.md` (the reserved list as `registry.test.ts` holds it)
- Test: `packages/db/src/migration-sets.test.ts` (where `parseModulesSetting` is tested today), `apps/api/src/platform/module-kit/registry.test.ts`,
  `apps/api/src/modules/entitlements/edition.test.ts`, `apps/api/src/platform/quotas.test.ts`

The alias is judged against the build's version (`SERVER_VERSION`, `apps/api/src/platform/server-version.ts`; passed in, so
the parser stays pure): before `refusedFrom` it reads `issues` as `projects` and returns one warning naming D-NNN; from
`refusedFrom` it refuses with that sentence. The release that reaches `refusedFrom` needs no code change.

- [ ] **Step 1: Write failing tests:** `parseModulesSetting('chat,issues', ids, version)` → `chat,projects` and one warning;
  `'issues,projects'` → `MODULES names "projects" twice`; at `refusedFrom` → refused with the decision's sentence;
  `RESERVED_MODULE_IDS.has('issues')`; `module:new issues` refused; an edition naming `issues` grants `projects`;
  `bun run quota:set <slug> issues:rows 10 --reason "test"` writes `projects:items`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test packages/db/src/migration-sets.test.ts apps/api/src/platform/module-kit apps/api/src/modules/entitlements apps/api/src/platform/quotas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add mutations `retired-id-not-reserved` and `retired-alias-never-expires` in the area file
  `areaOf` names (`CONTRIBUTING.md` §5).
- [ ] **Step 4: Run** the Step 2 command, `bun --no-env-file --env-file=.env.test test apps/api/src/module-compat.test.ts`,
  `bun run mutate --changed=origin/main`. Expected: PASS, both mutations caught.
- [ ] **Step 5: Commit** `feat(modules): read the retired id issues as projects for one release, and reserve it`

### Task 1.7: Projects, types, statuses and the widened work item

**Order:** Not parallel with another migration task.

**Files:**
- Create: `packages/db/migrations/projects/0003_projects_tables.sql` (transactional: `projects`, `project_types`,
  `project_statuses`, `project_templates` as design §6.2; `work_items` gains `project_id`, `type_id`, `status_id`,
  `parent_id`, `due_on`, all nullable, and the shape `CHECK` added `NOT VALID` then validated),
  `packages/db/migrations/projects/0004_projects_indexes.sql` (`-- purlay: no-transaction`: the unique index on
  `work_items (project_id, id)`, the indexes of design §6.2 and the project-name trigram index, each `CONCURRENTLY`),
  `packages/db/migrations/projects/0005_projects_keys.sql` (the foreign keys from `work_items` to projects, types, statuses
  and its own parent, `NOT VALID` then `VALIDATE`; they need the unique index of `0004` first, which is why there are three
  files and not one)
- Modify: `packages/db/src/{table-owners,table-lifecycle}.ts` (four tables), `packages/db/src/schema.ts`, `apps/api/src/features/projects/schema.ts`,
  `docs/SCHEMA.md` (§7.12 and §12), `docs/DATA.md`, `packages/db/src/projects-migration.integration.test.ts`
- **Call made here:** `project_statuses` and `project_types` keep `UNIQUE (project_id, position)` **`DEFERRABLE INITIALLY DEFERRED`**,
  so a `PUT` that reorders the list in one transaction does not trip the unique check on the way (design §6.6 replaces the
  whole ordered list).

- [ ] **Step 1: Back up, restore, compare** as in Task 1.4 Step 1.
- [ ] **Step 2: Write failing tests** in `projects-migration.integration.test.ts`: (e) both paths of Task 1.4 still converge
  with the new files; (f) an item with a project and no type is refused by the check; an item whose status belongs to
  another project is refused by the key; a parent in another project is refused; deleting a project removes its items,
  types and statuses; swapping two statuses' positions in one transaction commits; (g) the 10 000 seeded rows keep their
  digest and have `project_id IS NULL`.
- [ ] **Step 3: Run** `bun --no-env-file --env-file=.env.test test packages/db/src/projects-migration.integration.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement**; `bun run db:check`; `bun --no-env-file --env-file=.env.test test packages/db/src/schema.integration.test.ts packages/db/src/query-columns.integration.test.ts packages/db/src/migration-safety.test.ts`.
- [ ] **Step 5: Run** the Step 3 test. Expected: PASS.
- [ ] **Step 6: Commit** `feat(db): add projects, their types and statuses, templates, and an item's place in a project`

### Task 1.8: Projects, types and statuses through the API

**Files:**
- Create: `apps/api/src/features/projects/projects.ts` (create, read, list, patch, archive, delete),
  `apps/api/src/features/projects/shape.ts` (pure: `shapeChange(current, wanted, used): ShapePlan | ShapeRefusal`),
  `apps/api/src/features/projects/shipped-templates.ts` (**Simple list only** in this milestone: type *Task*; statuses
  *To do* (open), *Done* (done); names per language `{ en, tr }`: *Görev*, *Yapılacak*, *Bitti*),
  `apps/api/src/features/projects/template-copy.ts` (pure: `rowsFromTemplate(definition, startsOn, language, newId)`),
  `apps/api/src/features/projects/http/projects.ts`
- Modify: `packages/types/src/projects.ts` (`Project`, `ProjectDetail` with `types` and `statuses`, `ProjectType`, `ProjectStatus`,
  `ProjectPage`, `CreateProjectRequest` (`templateId`, `name`, `leadId`, `startsOn`, `dueOn`), `UpdateProjectRequest`,
  `PutProjectTypesRequest`, `PutProjectStatusesRequest`, `TemplateDefinition` version 1 as design §6.2 — the schema only;
  its validator is Task 5.1's — and `WORK_ITEM_GLYPHS = ['item', 'task', 'bug', 'milestone', 'stage', 'document']`),
  `packages/types/src/api.ts` (`project.created`, `project.deleted`, `project.archived`, `project.lead_changed` join
  `PROJECTS_AUDIT_ACTIONS`), `apps/web/src/components/icon.tsx` (a glyph per item glyph),
  `apps/api/src/features/projects/http/routes.ts`, `module.ts` (routes `…/projects`, `…/projects/**`)
- Test: `apps/api/src/features/projects/shape.test.ts`, `template-copy.test.ts`, `http/projects.integration.test.ts`

- [ ] **Step 1: Write failing tests:**
  - `shape.test.ts`: reorder keeps ids; a removed status in use → `STATUS_IN_USE`; a used status's category changed →
    `STATUS_IN_USE`; a used type's `contains` changed → `TYPE_IN_USE`; leaving no `done` status → `VALIDATION_FAILED`;
    13 statuses → `PROJECT_SHAPE_LIMIT`.
  - `template-copy.test.ts`: Simple list in `tr` gives *Görev*, *Yapılacak*, *Bitti*; offsets become `startsOn + n` days;
    with no `startsOn`, items carry no date.
  - `projects.integration.test.ts`: `POST projects` with `templateId: 'simple-list'` → `201` with one type and two statuses;
    the 501st → `409 PROJECTS_LIMIT`; `GET projects` keyset pages of 1, a page, a page and one, `archived=true` lists only
    archived; `GET projects/:id` of another workspace → `404 PROJECT_NOT_FOUND` for a member of both; `PATCH` leadId by a
    member who is not lead → `403 FORBIDDEN`, by the lead or an admin → `200`; `PUT statuses` reorders; `DELETE` by a member
    who is neither creator nor lead → `403`, by the creator → `204` and its items are gone; a project name `Proje İşleri 🚀`
    round-trips; a name with a bidi override → `400` naming `name`; signed out → `401`; a stranger → `404 WORKSPACE_NOT_FOUND`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement** with `atomicallyOn`, the count under the workspace lock, audit `project.created`,
  `project.deleted`, `project.archived`, `project.lead_changed` by id (D-222).
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): make projects from a template copy, and edit their types and statuses`

### Task 1.9: Work items inside projects

**Order:** After Task 1.8.

**Files:**
- Create: `apps/api/src/features/projects/move.ts` (pure: `moveTarget(item, destination): MovePlan | MoveRefusal`)
- Modify: `apps/api/src/features/projects/work-items.ts`, `http/work-items.ts` (handlers moved in Task 1.4),
  `packages/types/src/projects.ts` (`WorkItem` gains `projectId`, `typeId`, `statusId`, `parentId`, `dueOn`; `WorkItemQuery`
  gains `project: uuid`, `status`, `assignee: 'me' | uuid`, `parent`, `due_from`, `due_to`; `UpdateWorkItemRequest` takes
  `status` **or** `state`, not both, and `parentId`, `projectId`, `dueOn`; `PROJECTS_FACTS` gets
  `PROJECTS_ITEM_STATUS_CHANGED`: `type: 'projects.item-status-changed'`, `owner: 'projects'`, `absent: 'drop'`, payload item
  id, project id or null, actor id, the two status names `maxLength: 40`, the two states), `packages/types/src/api.ts`
  (`work_item.moved`), `module.ts` (`publishes: [PROJECTS_ITEM_STATUS_CHANGED.type]`)
- Test: `apps/api/src/features/projects/move.test.ts`, `http/work-items.integration.test.ts`

- [ ] **Step 1: Write failing tests:**
  - `move.test.ts`: into a project → first non-container type, first status of the item's category, parent cleared; out of
    a project → no type, status or parent, state kept; between projects by category and position, never by name; a container
    with children → refused; a container without children → moves as a container only when the destination has a container
    type, else refused.
  - `work-items.integration.test.ts`: create in a project with a status → `state` equals the status's category; setting
    `state: 'done'` in a project → the first done status; filters `project=none`, `project=<id>`, `status`, `assignee=me`,
    `parent`, `due_from`/`due_to` (inclusive), each with keyset paging; My work order `(due_on, id)` with undated last; the
    2 001st item in one project → `409 PROJECT_ITEMS_LIMIT`; a parent whose type does not contain → `400`; a container under
    a container → `400`; a status of another project → `400`; `{ status, state }` together → `400`; `due_from: '2026-02-30'`
    → `400`; the moved issue keeps its id and its notice still opens it; a status change publishes one fact per granted
    consumer (`publishAndDeliver`, `apps/api/src/testing/fact-delivery.ts`, with a fake consumer module) and a retitle none.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement**; audit `work_item.moved` (from/to project and parent ids), `work_item.status_changed`; publish
  `PROJECTS_ITEM_STATUS_CHANGED` with `publishFact` inside the status change's transaction.
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): place work items in projects, with types, statuses, parents and due dates`

### Task 1.10: Gates

**Order:** After Task 1.9.

**Files:**
- Modify: `apps/api/src/features/projects/work-items.ts`, `module.ts` (permission `projects.close-any-stage`, minimum role
  admin: declared here, where it is first asked, as `permission-emissions.test.ts` requires)
- Create: `apps/api/src/features/projects/http/gate.concurrency.integration.test.ts`
- Test: `http/work-items.integration.test.ts`

- [ ] **Step 1: Write failing tests:** closing a container with one open child → `409 STAGE_HAS_OPEN_ITEMS` with
  `details.open = 1`; moving that child to *Not needed* (a done-category status) lets the container close; adding a child under
  a done container → `409 CONTAINER_DONE`; reopening a child of a done container → `409 CONTAINER_DONE`; a member who is not
  the lead closes or reopens a container → `403`; the lead → `200`; with no lead only an admin (`projects.close-any-stage`)
  may; deleting a container deletes its children and the trail records `work_item.deleted` with `children: n`. In the
  concurrency file, fifty rounds of one request closing a container while another reopens its only child, then
  `select count(*) from work_items c join work_items k on k.parent_id = c.id where c.state = 'done' and k.state = 'open'` is 0.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects/http`. Expected: FAIL.
- [ ] **Step 3: Implement:** a child's write locks its parent `FOR KEY SHARE` and checks it is open; a container's close locks
  its own row `FOR UPDATE` and counts open children. Mutations `projects-gate-skips-the-open-child-count` and
  `projects-child-write-skips-the-parent-lock`.
- [ ] **Step 4: Run** the Step 2 command and `bun run mutate --changed=origin/main`. Expected: PASS, both caught.
- [ ] **Step 5: Commit** `feat(projects): a stage cannot close while an item in it is open`

### Task 1.11: The overview route

**Order:** After Tasks 1.2 and 1.9.

**Files:**
- Create: `apps/api/src/features/projects/overview.ts` (`overviewOf(transaction, context, today)`: one grouped statement over
  `(project_id, state, due_on)` per kind of fact, then `projectHealth` per project; `orderOverview(rows)`: groups Late, At
  risk, On track, Done; Late by most days over, At risk and On track by soonest date with no date last, Done by name),
  `apps/api/src/features/projects/today.ts` (`parseToday(raw: unknown, now: Date): string` throwing `VALIDATION_FAILED`
  on field `today`), `apps/api/src/features/projects/http/overview.ts`
- Modify: `packages/types/src/projects.ts` (`OverviewQuery` with `today`; `OverviewRow`: project id, name, lead id,
  `health`, `reason`, current stage title, `date`, `daysOver`, `openItems`, `overdueItems`; `ProjectOverview`:
  `{ rows, noProjectCount, myOpenCount }` — the two counts are what the sidebar's My work and No project show, which the
  design names but gives no route), `module.ts` (route `…/project-overview`)
- Test: `today.test.ts`, `overview.test.ts` (ordering), `http/overview.integration.test.ts`

- [ ] **Step 1: Write failing tests:** `parseToday('2026-11-30', 2026-11-29T23:00Z)` passes, `'2026-12-01'` refused, `'2026-11-28'`
  passes, `'2026-11-27'` refused, `'2026-02-30'` and `'yesterday'` refused; ordering as stated above; the route answers
  rows whose health equals `projectHealth` of the same facts computed in the test from the database; an archived project is
  absent and its items count nowhere; a project with only migrated no-project items in the workspace answers `[]` plus a
  `noProjectCount`; 500 projects answer in one response.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement.** The sidebar and the project header read this route (design §6.4, "one source of health");
  `GET projects` carries no health.
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): answer the overview of every project's health, and why`

### Task 1.12: Data hooks for the new tables

**Order:** After Tasks 1.7–1.9; before Task 1.13 (both edit `module.ts`).

**Files:**
- Modify: `apps/api/src/features/projects/module.ts` (`userErased`: off every assignment and every lead;
  `workspacePurge.tables`: `work_items`, `project_statuses`, `project_types`, `projects`, `project_templates`, in that order),
  `export.ts` (all five tables), `personal-export.ts` (items the person made or is assigned, projects they lead),
  `facts.ts` (`core.member-left`: open items lose the assignee, projects they lead lose the lead; done items keep theirs,
  D-355), `testing.ts` (`seedLifecycle` seeds a row in each of the five tables)
- Test: `apps/api/src/module-lifecycle.integration.test.ts` (no edit expected: the seed is found by folder),
  `features/projects/http/member-left.integration.test.ts`, the export and personal-export integration tests that list files

- [ ] **Step 1: Write failing tests:** member-left takes the lead off a project and leaves a done item's assignee; erasure
  takes leads and assignments, keeps what the person made under the anonymised account; the purge empties all five tables
  of a purged workspace; the workspace export holds five files; the personal export holds exactly the person's items and led
  projects.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects apps/api/src/module-lifecycle.integration.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement;** each hook asks `tableExists` first (D-254 §4).
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): erase, purge and export projects, their shapes and templates`

### Task 1.13: Search and records reach projects

**Order:** After Task 1.12.

**Files:**
- Modify: `apps/api/src/features/projects/search.ts` (projects by name beside items by title and body, workspace the only
  narrowing), `packages/types/src/find.ts` (`FindTarget` gains `{ type: 'project', projectId }`: project names are searched,
  design §6.8, so a hit needs a target), `records.ts` (`project` → name beside `work_item` → title),
  `apps/web/src/features/settings/pages/audit.tsx` and the catalogues (a sentence for each action added in Tasks 1.8–1.10)
- Test: `features/projects/search.integration.test.ts`, `records.integration.test.ts`, `apps/web/src/features/settings/pages/audit.test.tsx`

- [ ] **Step 1: Write failing tests:** the find returns a migrated item by a word of its body and a project by `işlerİ`
  (folded), with targets `work_item` and `project`; it never returns another workspace's; `resolveRef({ module: 'projects',
  type: 'project', id })` → `available` with the name, a deleted one → `unavailable`; the audit page has a sentence for each
  `project.*` and `work_item.*` action.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects apps/web/src/features/settings/pages/audit.test.tsx apps/api/src/audit-emissions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): find projects by name and resolve them by id`

### Task 1.14: Wiring: tenancy rows, budget, hot path, mutations

**Order:** After Tasks 1.8–1.13.

**Files:**
- Modify: `apps/api/src/testing/cross-tenant.ts` (`Ids` gains `projectId`, `itemId`, `templateId`; a row per endpoint of
  design §6.6 except the template ones, which come in M5), `docs/API.md` (every route, its codes),
  `apps/api/src/features/projects/http/budget.integration.test.ts` (copied from issues': a lock on `work_items`, the share
  filled, the next request busy, chat answered), `scripts/mutations/api-projects.ts` (one entry per guard only a test
  holds: the cap under lock, the health order, the today window, the gate, the reserved id, the alias's expiry, the
  successor rule)
- Test: `apps/api/src/testing/cross-tenant.test.ts`, `apps/api/src/ingress/http/entitlement.integration.test.ts`,
  `apps/api/src/ingress/http/modules-off.integration.test.ts`

- [ ] **Step 1: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/testing/cross-tenant.test.ts`. Expected: FAIL
  naming each unclassified endpoint.
- [ ] **Step 2: Add** the rows, the `API.md` entries, the budget test and the mutations.
- [ ] **Step 3: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/testing apps/api/src/ingress/http/entitlement.integration.test.ts apps/api/src/ingress/http/modules-off.integration.test.ts apps/api/src/features/projects/http/budget.integration.test.ts`
  and `bun run mutate --changed=origin/main`. Expected: PASS, every new mutation caught.
- [ ] **Step 4: Commit** `test(projects): hold every projects route to its tenant, its grant and its share of the pool`

### Task 1.15: Rehearse the upgrade on realistic data, and verify M1 end to end

**Order:** Last task of the milestone.

**Files:** none committed but what a failure forces (each fix test-first, its own commit). The seeding script for the
rehearsal lives in the scratch directory, not in the repository.

- [ ] **Step 1: Make the "before" database.** Check out the last release tag in a separate worktree
  (`git worktree add ../purlay-release v0.9.1`), start its API against a database `purlay_rehearsal`, create through its real
  routes three workspaces with members, guests whose access names `issues`, a workspace whose grant is `issues: off`, a
  quota override `issues:rows`, and 10 000 issues (Turkish titles, emoji, empty and 10 000-character bodies, assignments
  that wrote notices and push budgets). If the owner supplied a production dump (M1 checkpoint), restore it into
  `purlay_rehearsal` instead and keep it on this machine only.
- [ ] **Step 2: Back up** that database (`LIVE_DB=purlay_rehearsal COMPOSE_FILE=docker-compose.yml ENV_FILE=/dev/null scripts/backup.sh`),
  **restore** it (`… scripts/restore.sh <dir> --no-bucket`, into `purlay_restore`), **compare** with
  `… scripts/compare-databases.sh purlay_rehearsal purlay_restore`, and take
  `… scripts/compare-databases.sh --snapshot purlay_rehearsal > before.txt` (the same three variables before each `…`).
- [ ] **Step 3: Upgrade:** `DATABASE_URL=<…/purlay_rehearsal> bun run db:migrate` from this branch, once with `MODULES` unset and,
  on a second copy, with `MODULES=chat`. Expected: exit 0 both; the second reports `issues/…` as dormant and has `work_items`.
- [ ] **Step 4: Cross-check API against database.** Start `bun run dev` on the upgraded copy. For each workspace:
  `GET work-items?project=none` page by page versus `select id, title, state, assignee_id from work_items where workspace_id = …`;
  a guest who had `issues` reaches the items; the workspace with `issues: off` answers `404 ROUTE_NOT_FOUND`; an old
  `issue_assigned` notice opens the item; the find returns an item by a word of its body; `quota:show` shows `projects:items`.
- [ ] **Step 5: Rehearse the rollback:** restore the Step 2 backup into a new database and start the release worktree's API on
  it. Expected: it opens; `compare-databases.sh --against before.txt` passes.
- [ ] **Step 6: Run** `bun run modules:upgrade` and `bun --no-env-file --env-file=.env.test test apps/api/src/testing/module-upgrade.integration.test.ts`.
  Expected: PASS in every cell, `MODULES=chat` included.
- [ ] **Step 7: Run the gates:** `bun run typecheck && bun run lint && bun run knip && bun run format:check && bun run test:all && bun run build:web:mapped && bun run budget:web && bun run check:docs`.
  Expected: all PASS; paste the output into the milestone's report.

### M1 end-to-end verification (report each with its command and result)

- **Happy path:** create a project from Simple list with `curl -b <cookie> -X POST …/projects -d '{"templateId":"simple-list","name":"Proje İşleri"}'`;
  add three items; read `GET …/project-overview?today=<local date>`; compare with `select state, due_on from work_items where project_id = …`.
- **Invalid, empty, oversized:** empty title, a 201-character title, a bidi override, a 10 001-character body, a template id
  that does not exist (`404 TEMPLATE_NOT_FOUND`), `today=2026-02-30`, an empty JSON body to `PATCH` (`400`).
- **Unauthorized:** signed out (`401`), a stranger (`404 WORKSPACE_NOT_FOUND`), a guest without `projects` (`404`), a member
  closing a stage they do not lead (`403`), a member deleting another's item (`403`).
- **Concurrent writes:** the gate concurrency suite; two `PATCH`es of one item at once (last write wins, both `200`);
  two creates racing the 500th project (exactly one `409`).
- **Turkish and Unicode:** `İş`, `ışık`, an emoji, found by the find and sorted by name; the same strings in an export file.
- **Timezone near midnight:** `today` one day ahead and behind UTC accepted, two refused (unit and route).
- **Repeated request:** the same `PATCH` twice gives the same body and one audit entry; a `DELETE` twice gives `204` then `404`.
- **DB failure or timeout:** the budget suite's lock answers the next request busy with its code while chat answers; with
  the database stopped (`bun run db:down`) a route answers `500` with a request id in the log and no half write after restart.

### Owner checkpoint (ask before M2)

1. **Approve the rename migration and its backup-only rollback** for the release that will carry it (design open question 4):
   the release notes' first line says a backup is required, and old nodes are drained before migrating. *Recommended:*
   approve; the rehearsal of Task 1.15 is the evidence.
2. **Rehearse once more on a copy of real data before release?** *Recommended:* yes, on a production dump restored on the
   owner's machine only, re-running Task 1.15 Steps 2–6; the synthetic 10 000 issues stay the repeatable check.
3. **Put the core Updates view and the palette's find groups in M2** (design §8.1: a Projects-only workspace has no notices
   screen and no search without them; the agreed order does not list them). *Recommended:* yes, in M2, because the
   Projects-only proof of M2 is not true without them.
4. **What `/w/:slug/projects` shows from M2 until M4 builds the overview.** *Recommended:* the overview's final empty state
   ("No projects yet", **New project** disabled until M3) with its "No project (n)" line, and the sidebar's list of projects;
   nothing temporary to delete later.

---

## M2 — Shell: the rail chooses the product

**Status:** done, with more than this section lists: the Overview's table with health and its reason, the view registry
(`apps/web/src/features/projects/views/item-views.ts`) with List, Updates in the core and the palette's find groups with
their two sources. The shell's bound is open with the owner ("The web budget", below).

**Goal.** The rail's top holds one product door per module (Chat, Projects), the 264 px sidebar is the module's, the front
door follows the rule of design §6.10, and the three packages — chat only, Projects only per process, both — are proven by
tests and by a real browser.

**What the owner can try.** `bun run demo` (both): the rail shows *Chat* and *Projects* above a hairline; clicking Projects
swaps the sidebar to Overview / My work / No project / Projects. `bun run demo -- --modules chat`: no Projects door, nothing of
projects asked. `bun run demo -- --modules projects`: sign in at `/__demo/login?as=dogancan`, the rail has only *Projects*,
`/w/<slug>` opens the Projects overview, Updates and the palette's search work, the browser's network tab shows no chat route.

### Task 2.1: Product doors on the rail

**Order:** Before Tasks 2.2–2.3.

**Files:**
- Modify: `apps/web/src/modules/manifest.ts` (`ModuleLink` gains `readonly door?: true`), `apps/web/src/features/chat/manifest.ts`
  (the `workspace` entry is the door, label key `rail.chat`), `apps/web/src/features/projects/manifest.ts` (route
  `projectsOverview: '/w/:slug/projects'`, its rail entry the door, label `projects.title`), `apps/web/src/features/shell/rail.tsx`
  (doors of the running modules first, in registry order, then a hairline, then the other places, then the core's Updates
  where chat is absent — Task 2.4), `apps/web/src/i18n/catalogue/{en,tr}.ts` (`rail.chat`: *Chat* / *Sohbet*; the old
  `sidebar.channels` stays for the sidebar's heading)
- Test: `apps/web/src/modules/registry.test.tsx`, `apps/web/src/features/shell/rail.test.tsx`

- [ ] **Step 1: Write failing tests:** `registry.test.tsx` fails a manifest with two `door` entries and a door whose route
  is not the module's; `rail.test.tsx`: with `['chat','projects']` the first two links are *Chat* and *Projects* and a
  separator follows; with `['projects']` one door and no chat place; with `['chat']` one door; `aria-current` on the door of
  the module owning the current route.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/modules apps/web/src/features/shell/rail.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** No chat file moves; `CORE_IMPORTS_OF_MODULES` (`scripts/web-fences.mjs`) does not grow.
- [ ] **Step 4: Run** the Step 2 command and `bun --no-env-file --env-file=.env.test test scripts/web-fences.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): the rail opens with a door for each product the workspace has`

### Task 2.2: The module's sidebar

**Order:** After Task 2.1.

**Files:**
- Modify: `apps/web/src/modules/manifest.ts` (`ModuleManifest.sidebar?: { readonly load: () => Promise<{ readonly default: React.ComponentType }> }`,
  as settings pages load, D-305), `apps/web/src/features/shell/sidebar.tsx` (the band and the account row stay the shell's;
  between them: the sidebar of the module owning the current route; for a core route chat's present lists where the
  workspace has chat, else the sidebar of the module of the first door)
- Create: `apps/web/src/features/projects/projects-sidebar.tsx` (Overview; My work with the count of my open items; No project
  with its count; heading **Projects** with **New project** `+` (disabled until M3); non-archived projects by name with the
  health glyph read from `project-overview`; a folded **Archived** section), `projects-sidebar.test.tsx`,
  `apps/web/src/features/projects/overview-screen.tsx` (in M2 only the final empty state and the "No project (n)" line, per
  the M1 checkpoint)
- Modify: `apps/web/src/data/endpoints/projects.ts`, `apps/web/src/data/keys.ts` (projects list, overview by `today`, counts)

- [ ] **Step 1: Write failing tests:** on `/w/acme/projects` with both modules the sidebar shows Overview, My work `4`, No
  project `7`, the projects sorted with `İ` and `ı` where the locale puts them (`Intl.Collator` of the person's language), and no
  channel list; on `/w/acme/c/<id>` chat's lists; on `/w/acme/settings` the settings column as today; the sidebar's
  failed request shows its own error with Retry and the screen stays; the three states of each list.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects apps/web/src/features/shell`. Expected: FAIL.
- [ ] **Step 3: Implement.** The `today` the client sends is the viewer's local date, one helper in
  `apps/web/src/features/projects/today.ts` (`localToday(clock)`), with the clock injected as the web's other time readers are.
- [ ] **Step 4: Run** the Step 2 command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): the sidebar belongs to the module of the open screen`

### Task 2.3: The front door

**Order:** After Task 2.1.

**Files:** Modify `apps/web/src/features/shell/workspace-home.tsx` (chat's front door where the workspace has chat; else the first
door of the registry; else today's core notice). Test: create `apps/web/src/features/shell/workspace-home.test.tsx`; extend `chatless-shell.test.tsx`.

- [ ] **Step 1: Write failing tests:** `/w/acme` with `['projects']` replaces the address with `/w/acme/projects`; with
  `['chat','projects']` opens the last channel as today; with `[]` the core notice (the existing case).
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/shell`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): a workspace without chat opens on its first product's door`

### Task 2.4: Updates in the core

**Order:** Parallel with Task 2.5.

**Files:**
- Move: `apps/web/src/features/chat/inbox/updates{.tsx,.test.tsx}` and `updates-lazy.tsx` → `apps/web/src/features/updates/`
  (a core folder: no manifest); chat's inbox imports it from there, which a module may (core to module is the fenced
  direction, not the reverse)
- Create: core route `updates: '/w/:slug/updates'` in `apps/web/src/router/routes.ts`, `apps/web/src/features/updates/updates-screen.tsx`
- Modify: `apps/web/src/features/shell/rail.tsx` (an Updates place with the unread dot where chat is absent), `scripts/web-fences.mjs`
  (only if an entry is removed: the list may only shrink), `apps/web/src/app/outlet.tsx`
- Test: `apps/web/src/features/updates/updates.test.tsx` (moved), `apps/web/src/features/shell/chatless-shell.test.tsx`

- [ ] **Step 1: Write failing tests:** with `['projects']`, the rail's Updates opens `/w/acme/updates` (beside it the
  projects sidebar, the core-route rule of Task 2.2) listing a
  `work_item_assigned` notice in the person's language, which opens the item; with chat running, Updates stays a category of
  chat's inbox and `/w/acme/updates` is the same view; nothing of chat is asked in the projects-only frame.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/updates apps/web/src/features/shell scripts/web-fences.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again and `bun run build:web:mapped && bun run budget:web`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): read a module's updates from the core, with or without chat`

### Task 2.5: The find in the palette

**Order:** Parallel with Task 2.4.

**Files:**
- Modify: `apps/web/src/data/endpoints/search.ts` (`find(workspaceId, q)` over `GET /api/workspaces/:id/find`),
  `apps/web/src/features/palette/use-palette-items.ts` and `command-palette.tsx` (a group per source with hits; `more` as
  "10+"; a source `off` is not drawn; `work_item` and `project` targets open their routes; `message` as chat opens it today),
  `docs/MODULES.md` §10 (step 14m built)
- Test: `apps/web/src/features/palette/command-palette.test.tsx`

- [ ] **Step 1: Write failing tests:** typing `işler` (three or more characters) shows a *Projects* group with an item and a
  project; two characters ask nothing; a source answered `off` draws nothing; the find failing shows the palette's error
  line and keeps the places; with projects only, no chat operator is read.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/palette`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): show the workspace find's groups in the palette`

### Task 2.6: The package matrix, proven

**Files:**
- Modify: `apps/web/playwright.config.ts` (`PURLAY_E2E_MODULES` accepts `none` or `projects`; `projects` passes
  `--modules projects` to `scripts/demo.ts`, runs `modules-projects.e2e.ts` alone on its own port, and the default run leaves
  that file out, as it does `modules-none.e2e.ts`), `.github/workflows/ci.yml` (a step "the browser with projects only" beside
  "the browser with no module"), `package.json`
  (`"test:modules-projects": "PURLAY_E2E_MODULES=projects bun --no-env-file --env-file=.env.test run --filter @purlay/web e2e"`)
- Create: `apps/web/e2e/modules-projects.e2e.ts` (Projects only: sign in, one door, Overview is the front door, Updates and
  search work, an assignment notice arrives, and the page's requests contain no path any chat manifest route claims)
- Modify: `apps/web/e2e/modules-none.e2e.ts` (the words), `apps/web/src/features/shell/chatless-shell.test.tsx`
  (projects-only frame asks nothing of chat), `apps/api/src/testing/module-smoke.ts` (no edit expected: cells come from the bundle)

- [ ] **Step 1: Write the failing spec** and the unit cases.
- [ ] **Step 2: Run** `bun run test:modules-projects`. Expected: FAIL (config refuses the value).
- [ ] **Step 3: Implement.** Confirm on the API side: `bun run modules:smoke` (cells `chat`, `projects`, `chat,projects`,
  `none`), and `bun --no-env-file --env-file=.env.test test apps/api/src/ingress/http/entitlement.integration.test.ts` (a
  workspace not granted projects gets `404 ROUTE_NOT_FOUND` byte for byte on every projects route). Check
  `work_item_assigned` is pushed in a Projects-only cell (design §8.1, "builder to verify").
- [ ] **Step 4: Run** `bun run test:modules-projects && bun run test:modules-none && bun run modules:smoke`. Expected: PASS.
- [ ] **Step 5: Commit** `test(web): prove chat only, projects only and both in a real browser`

### M2 end-to-end verification

- Three demos (`--modules chat`, `--modules projects`, both): click every rail door and sidebar entry; the network log of the
  Projects-only run has no `/channels`, `/messages`, `/search` or socket chat subscription.
- **Unauthorized:** a workspace not granted projects by `bun run entitlements:apply` (edition file) in the both-demo: no door,
  `/w/<slug>/projects` is not found, `GET …/project-overview` is `404 ROUTE_NOT_FOUND`.
- **Empty:** a fresh workspace with projects only: the overview's empty state, sidebar counts `0`.
- **Narrow (< 900 px):** rail and sidebar in the overlay; doors first; focus returns to the toggle on Escape.
- **Keyboard only:** Tab reaches the doors in order; Enter opens; the sidebar's entries are links in reading order.
- **Turkish:** switch the language to Türkçe: *Sohbet*, *Projeler*, *Genel bakış*, *İşlerim*, *Projesiz*.
- **DB failure:** stop the database while the sidebar is open: its list shows the error with Retry, the page does not blank.

- **Invalid or oversized:** the palette's find with two characters asks nothing; with a 201-character query the route's
  `400` is shown as the palette's error line, the places stay.
- **Concurrent:** the operator withdraws Projects from the workspace while a member has the overview open: the next read is
  `404 ROUTE_NOT_FOUND`, the door disappears on the next session read, nothing errors in the console.
- **Timezone near midnight:** the sidebar's health glyphs read `project-overview` with the viewer's date, so they change with
  the overview at local midnight (the M4 spec covers both), never at UTC midnight.
- **Repeated request:** clicking a door twice leaves one history entry and one request per query key (TanStack Query's
  deduplication), seen in the network log.

### Owner checkpoint (ask before M3)

1. **Private projects** (design open question 2)? *Recommended:* no in this cut, every member sees every project; M3's reads
   stay workspace-wide.
2. **A customer invited into one project as a guest** (open question 3)? *Recommended:* no; a guest whose access names
   `projects` sees every project, as today with issues.
3. **Short item keys** to say aloud ("item 14", open question 7)? *Recommended:* no; ids stay UUIDs, keys are a later column.

---

## From M3 on: how the work is cut, run and delivered

**Why the order changed (2026-11-30).** The owner's decision 10 (design §3): tasks that cannot be nested, ordered or timed are
of no use inside a project, so project and task capabilities advance **together**, one vertical slice per milestone, each
ending in something the owner clicks through on the preview with a rich seeded world. The same day the owner required the
interface to be **animated, smooth and fluid, dark first, and fast with thousands of items and a large timeline** (design
§6.25, `UX.md` §9): the motion system, the windowing primitive, optimistic changes and a performance gate are built at the
start of M3, before any screen that uses them. An independent review of this plan (2026-11-30) is applied throughout.

**The owner's answers (2026-11-30), binding.** Every container type (stage, epic, milestone) closes only by its lead or an
admin; a task with sub-tasks closes by anyone once they are done. Items have comments of their own and, where chat runs, a
chat thread, not mirrored. A project holds up to 5 000 items. The board's drag is the browser's own drag and drop plus the
status menu. A blocked item finishes over an open blocker only by the lead or an admin, with a mandatory reason, audited.
Another person's time entries are seen by the lead and admins; members see totals; nobody sees a running timer. **Superseded
2026-12-01 (decision 17):** entries are read by a permission, every member's by default (design §6.30); nobody else still sees a
running timer. Estimates are
time only. A blocker in an archived project keeps blocking. The working week is Monday to Friday, eight hours, no holidays.
No workspace time zone. The shell's bound is raised by a dated decision if moving the projects client out is not enough
(**superseded 2026-12-01**: sizes are reported, not bounded, D-370; performance is the gate).

**Where each task of the first draft went.**

| First draft | Now |
|---|---|
| 3.1 client | Task 3.1 (moved out of the shell) and Task 3.9 (the snapshot) |
| 3.2 new project and header | Task 3.11 |
| 3.3 List tab | built in M2 (the registry and List); the tree is Task 3.13 |
| 3.4 item panel | Task 3.12 |
| 3.5 edit a project's shape and lead | Task 3.11 |
| 3.6 My work, No project | No project built in M2; My work is Task 4.11, with time; **Move to project** is Task 3.12 |
| 3.7 palette entries and keys | Task 3.17 |
| 4.1 overview screen | built in M2; widened in Task 6.2 |
| 4.2 narrow layout and midnight | Task 6.2 |
| 4.3 overview hot path | Task 6.1 (timed where it is written) |
| 5.1 validator and shipped templates | Task 3.8 |
| 5.2, 5.3 save as template, the workspace's templates | Task 5.10 |
| 6.1–6.6 the chat link | Tasks 7.1–7.6, unchanged in substance, written out in M7 |
| 7.1 board | Task 3.14 |
| 7.2 calendar | Task 5.7 |
| 8.1–8.5 release readiness | Tasks 8.1–8.6; the volume work is spread over the tasks that make each read (3.5, 4.2, 6.1, 6.6) |

The kept text of M1 and M2 names first-draft tasks by their old numbers (the validator "in Task 5.1", "the M4 spec"); this
table is where each now lives.

### How each task runs

Every task is test-first in five steps, which the tasks below do not repeat: **(1)** write the failing tests it names;
**(2)** run them (`bun --no-env-file --env-file=.env.test test <the task's test files>`) and see each fail for the reason
expected; **(3)** implement; **(4)** run them green, then `bun run typecheck`; **(5)** commit with the message given. A task that
adds a migration first backs up, restores and compares as Task 1.4 Step 1 does, and runs `bun run db:check`. A task that adds
an audit action, a notice kind, a fact, a permission or an error code adds it to the contract **in that task**, beside the code
that first emits it (`audit-emissions.test.ts`, `permission-emissions.test.ts`, `fact-owners.test.ts`, `core-claims.test.ts`,
`scripts/enforcement.test.ts` hold this). A task that makes a table writes its data hooks (erasure, member left, purge,
export, personal export, `seedLifecycle`) in the same task, so `module-lifecycle` never sees a table without them. A task that
adds a route root checks it against `route-ownership.test.ts` and `RESERVED_MODULE_IDS` and adds its `cross-tenant.ts` row. A
guard only a test holds gets a mutation in `scripts/mutations/api-projects.ts`, named in the task.

### Test efficiency

- **Run what the task touches.** During a task: its own test files and its folder. `bun run test:all` once at the end of
  the milestone, and before a commit that changes shared ground (the contract, a migration, `lock-order.ts`, the shell).
- **Pure rules carry the cases; routes carry the contract.** Depth and branch height, the tree and its sorts, the wait-graph
  walk, `rollup`, health, `criticalPath`, workload spreading and duration parsing are unit-tested case by case. A route's
  integration test proves its shape, tenancy, permissions and one example per rule, not every case again.
- **Seed by SQL, in bulk.** Integration worlds — the 300-item and 5 000-item projects, 50 000 items, the layered 100 000-link
  graph — are built once per file with `generate_series` in one statement, never through requests; a test changes only its own
  rows. `apps/api/src/testing/projects-volume.ts` holds them from Task 3.5.
- **Browser per milestone, not at the end.** One functional path per milestone (`apps/web/e2e/projects-<slice>.e2e.ts`);
  **axe and a visual snapshot of every new screen in light, dark and midnight** in that milestone's verification task; the
  performance gate below. M8 adds only the cross-browser run and the whole set. **From G0 (2026-12-01): light and dark only,
  light first; midnight is not photographed or audited for Projects (D-368); G9 runs the cross-browser set.**
- **Concurrency suites** (fifty rounds each) run when lock code changes and at milestone end, not on every task.
- **Mutations** with `bun run mutate --changed=origin/main` at milestone end; each must be caught.
- **No sleeps.** Clocks are injected (`fixedClock`, Playwright's `page.clock`); a test that waits on time is a bug.

### The performance gate

`apps/web/e2e/projects-performance.e2e.ts`, begun in Task 3.19, measures design §6.23's browser budgets on the preview's
5 000-item project with the performance profile (CPU slowed four times): frame time p95 and long tasks while scrolling List,
a Board column and (from M5) the Timeline; tree open and close; an optimistic status change's next frame; a card drag and a bar
drag; a view switch; the item panel's first frame; layout shift behind skeletons. Every number is written as JSON and attached
to the report; locally the budget is the line, in CI a regression against main's last run blocks (`bun run budget:browser`,
D-49). **Each milestone's verification task runs it and adds its new screens' lines**; the tester's report quotes the numbers.
A budget not met is fixed in the milestone or brought to the owner as a design change, never by raising the line.
**From G0 every milestone has a performance pass** (decision 20): the lines above for what it touches, the load of each new
screen (first useful paint and the first opening at 1×, D-369), measured, quoted in the report, and what is slow fixed there.

### Delivery, per milestone

1. The screens are built by a specialist in UI and UX, against `UX.md` (its §9 motion system), the tokens and the design.
2. An independent quality review audits the milestone against the design and this plan before anyone else sees it, and its
   findings are fixed or answered.
3. A tester drives it end to end as a person would, on the running preview (`bun run preview`), with no shortcut through the
   API, and reports what was done and seen, with the performance gate's numbers, including what could not be tried.
4. Only then the owner sees it on the preview, in the dark theme first; the next milestone starts after the owner's word.

From G0 this list is replaced by the pipeline of "From G0 on" (a measured side-by-side comparison, a polish round, light
first).

**The preview's world** (`apps/api/src/testing/preview/`, `SEEDERS`) grows each milestone so the owner clicks through real
shapes, never empty screens. **From M3** it prints a sign-in for each role the checkpoints need — the owner's own account (the
lead of the seeded projects), a member, an admin and a guest whose access names `projects` — and seeds three projects from the
three templates, one of about 300 items over three levels, **and one of 5 000 items** (seeded with the task that raises the
cap, Task 3.5), Turkish and English titles, comments and mentions; **by M4** links across projects, a blocked chain, estimates,
a month of time entries for four people and a forgotten timer on the owner's own account started fourteen hours before the
seed runs; **by M5** dated stages and items for a timeline, saved views; **by M6** fourteen projects in every health. Every
date and time is relative to the seed's day. The preview is test code, refused in production (`refusal.ts`).

### The web budget

The shell's first page is over its bound since M2 (263.26 KB measured against `SHELL_BYTES = 262` KB, D-365). **Task 3.1**
moves the projects client and its schemas into the module's chunk; the M2 review estimated that at 0.4–0.6 KB, unmeasured, so
if the page stays over, the owner's answer applies: the bound is raised to the measured size plus the house's margin by a dated
decision, as D-365 did. From Task 3.1 `scripts/budget-web.ts` bounds **every lazy chunk** of the module, not only its entry:
each view (List, Board, Timeline, Calendar, Workload), the item panel and the motion and windowing primitives get a bound
when they are added, set from the measured size with a margin; Task 8.3 only tightens them. **Amended 2026-12-01 (decision
20, D-370):** the web build's sizes are reported, never a gate; no chunk has a byte bound, and performance is the gate.

---

## M3 — Work inside a project

**Goal.** A person makes a project from a template, opens it, and works in it at three levels: a stage, its tasks, their
sub-tasks; opens any item in its panel, comments and mentions, follows; sees the project as a tree in List and by status in
Board; a parent never finishes over open work. Everything moves as `UX.md` §9 says, changes show at once, and a 5 000-item
project scrolls and drags within the frame budget.

**What the owner can click on the preview** (dark theme, the owner's own account unless said). **New project** → *Staged
delivery* with a start date → five dated stages; add a task under *Trial* and two sub-tasks; close the task with a sub-task
open (refused, the status moves back with the words); sign in as the member and close *Trial* (refused: the lead's); open the
300-item project, expand and collapse branches, re-sort and watch rows move; switch to Board, drag a card and see it settle; open
an item, mention the member, sign in as the member and see it in Updates; move a branch under another stage; try a fourth level
(refused, naming the height); open the 5 000-item project and scroll the tree and a board column; switch to light and midnight.

**Size.** 19 tasks: 4 foundations for the web (budget, decision, motion, windowing), 4 API for depth and templates, 2 for the
snapshot and optimism, 6 screens, 1 comments API, 2 preview and verification. Three migration files for depth, one for
comments.

### Task 3.1: The projects client leaves the shell, and every chunk has a bound

**Order:** First of M3; nothing else in the web starts before it lands.

**Files:** Modify `apps/web/src/data/endpoints/projects.ts` (loaded with the module's chunk, not by the shell's `Api`),
`apps/web/src/data/api.ts`, `apps/web/src/data/keys.ts`, `apps/web/src/testing/fake-api.ts`, the projects screens that call it,
`scripts/budget-web.ts` (a bound per lazy chunk of a module, by the chunk's name, beside `MODULE_BYTES`; its comment on
projects' entry no longer says it shrinks with the project screen; `SHELL_BYTES` back under the bound or, if the page stays
over, raised by the dated decision the owner allowed, written in this task with the measured numbers). Test:
`apps/web/src/data/endpoints/projects.test.ts`, `scripts/budget-web.test.ts`, `apps/web/src/features/palette/command-palette.test.tsx`.

**Tests first:** every call hits its path and parses its shape as before; a `409` keeps `code` and `details`; the shell's first
page imports nothing from `features/projects` or `endpoints/projects` (a build-graph assertion beside `web-fences`); a lazy
chunk without a bound fails `budget-web`; `bun run build:web:mapped && bun run budget:web` green.

**Commit:** `perf(web): load the projects client with the module, and bound each of its chunks`

### Task 3.2: The decision for decisions 10–16 and the motion requirement

**Order:** Parallel with Task 3.1.

**Files:** Create the decision (`bun run decision:new`, design §13's proposed text with the owner's answers, "amends D-364"),
which also records that `UX.md` §9's motion system replaces "Motion: quiet"; modify
`docs/decisions/architecture/D-364-projects-module.md` (a note pointing at the new number), `docs/GLOSSARY.md` (the rows of
design §6.10, English and Turkish), `docs/UX.md` §9 (the decision's number where it says "the projects plan's Task 3.2"),
`README.md` (the count `check:docs` holds).

**Tests first:** `bun run check:docs` fails until the back-note and the count are written; then passes.

**Commit:** `docs(decisions): projects and their work grow together, and the interface moves`

### Task 3.3: Motion tokens and primitives

**Order:** After Task 3.2; before every screen task.

**Files:** Modify `packages/tokens/tokens.json` (durations: feedback, opening, panel, layout; easings `easing-enter`,
`easing-exit`, `easing-spring` as `linear()`; the family's note rewritten from "practically none" to `UX.md` §9's system),
`packages/tokens/src/model.ts` (the gate: 300 ms for layout moves, the celebration still the one exception; its comment cites
`UX.md` §9), `bun run tokens:generate`; create `apps/web/src/ui/flip.ts` (measure first, apply last, animate the difference by
`transform` with the Web Animations API; interruptible; a no-op under reduced motion), modify `apps/web/src/ui/motion.ts`
(movements `panel-in`, `panel-out`, `settle`, `move-back`), `index.css`. Test: `packages/tokens/src/model.test.ts`,
`apps/web/src/ui/flip.test.ts`, `motion.test.tsx`.

**Tests first:** a 301 ms layout token refused, 280 ms accepted; FLIP moves an element from its old box to its new one on
`transform` only and leaves no inline style after; an interrupted FLIP starts from where it is; under reduced motion nothing
is animated and no movement class is drawn; `bun run tokens:check`.

**A dependency** (design §6.25) is considered here only with its measured case: the gzipped size in the projects chunk, a
frame-time comparison on the 5 000-item project against `flip.ts`, and the alternative beside it; the hard budget is 6 KB
gzipped for the motion and windowing primitives together. The choice and its numbers go in the commit body.

**Commit:** `feat(web): a motion system of tokens and a layout-move primitive that honour reduced motion`

### Task 3.4: The windowing primitive

**Order:** Parallel with Task 3.3.

**Files:** Create `apps/web/src/ui/windowed-rows.tsx` (fixed row height per use, overscan, `aria-rowcount`/`aria-rowindex`,
the focused row kept mounted, scroll to a row by index, `contain: strict`; a horizontal variant for the Timeline's days), its
test. Test: `windowed-rows.test.tsx`.

**Tests first:** 5 000 rows mount at most the window and the overscan; ↓ past the window scrolls and keeps focus; a screen
reader's row count is 5 000; under 200 rows everything is drawn; a resize changes the window without losing the focused row.

**Commit:** `feat(web): draw long lists in windows, keeping focus and the row count`

### Task 3.5: Three levels in the database, and 5 000 items a project

**Order:** After Task 3.2. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0006_projects_depth.sql` (columns `depth`, `parent_depth`, `completed_at`,
`starts_on`, `estimate_minutes`, `remaining_minutes`; then the batched backfill; then the checks `NOT VALID`; then `VALIDATE`;
the glyph check widened with `epic`), `0007_projects_depth_indexes.sql` (`-- purlay: no-transaction`: `UNIQUE (project_id, id,
depth)`, `UNIQUE (workspace_id, id)`, `(project_id, status_id, due_on, id)`, `CONCURRENTLY`), `0008_projects_depth_key.sql`
(the deferred key, `NOT VALID` then `VALIDATE`), `apps/api/src/testing/projects-volume.ts` (the 300- and 5 000-item worlds by
SQL). Modify `packages/types/src/projects.ts` (`WORK_ITEMS_PER_PROJECT_MAX = 5_000`; `WORK_ITEM_GLYPHS` gains `epic`;
`WorkItem` gains `depth`, `completedAt`, `startsOn`, `estimateMinutes`, `remainingMinutes`; `DEPTH_LIMIT`),
`apps/web/src/components/icon.tsx` (the `epic` glyph), `apps/web/src/data/failure.ts` and the exhaustive switch,
`docs/SCHEMA.md` (§7.12, §12), `docs/DATA.md` (the approximate `completed_at`). Test: `packages/db/src/projects-migration.integration.test.ts`.

**Tests first:** both paths converge; depth backfilled; a child's title updated **while the backfill runs** succeeds; a depth-4
row and a child whose depth is not its parent's plus one refused at commit; an `epic` type accepted; the 5 001st item of a
project → `409 PROJECT_ITEMS_LIMIT`, the 5 000th made; deleting a 5 000-item project within the statement timeout (the volume
world).

**Commit:** `feat(db): give items a depth, a start, an estimate and a finish time, and projects room for 5 000 items`

### Task 3.6: Depth and gates in the service

**Order:** After Task 3.5.

**Files:** Split `apps/api/src/features/projects/work-items.ts` (1 032 lines) into `place.ts` (where an item goes, its depth),
`gate.ts` (the gate and, from Task 4.3, the blocker check) and `list.ts` (the keyset lists), without changing behaviour first,
then: every insert writes `depth` and `parent_depth` — `work-items.ts`, `projects.ts` (a project made from a template),
`testing.ts`; the gate at every level with `details.container`; only a container's close needs the gatekeeper; `completedAt` set
and cleared. Modify `apps/api/src/features/projects/overview.ts` (a stage's open count over both levels below). Test:
`http/work-items.integration.test.ts`, `http/gate.concurrency.integration.test.ts` (fifty rounds at level 2 as at level 1),
`overview.test.ts`.

**Tests first:** a task with an open sub-task cannot finish (`409 STAGE_HAS_OPEN_ITEMS`, `container: false`), by anyone; once
its sub-tasks are done any member finishes it; a stage still needs its lead; nothing is added under a done task
(`CONTAINER_DONE`); `completedAt` set on done and cleared on reopen; a project made from a template has depths right; the split
changes no answer (the suite green before the behaviour changes). Mutation `projects-gate-skips-level-two`.

**Commit:** `feat(projects): items nest three levels, and no parent finishes over open work`

### Task 3.7: Branch moves, branch deletes and the lock order

**Order:** After Task 3.6.

**Files:** Modify `apps/api/src/features/projects/lock-order.ts` (`lockItems` orders by depth descending then id, no join to
types; `withItemsOf` takes the whole branch; its comment states design §6.11's four levels), `place.ts` and `move.ts` (branch
height; own descendant; container below level 1; done parent; a `blocks` link to a new ancestor, once links exist, refused),
`work-items.ts` (`deleteWorkItem` locks the branch first; `childrenOf` counts every descendant; `work_item.deleted` records
`children`). Test: `move.test.ts`, `http/work-items.integration.test.ts`,
`http/lock-order.concurrency.integration.test.ts` (fifty rounds each: a grandchild written while its grandparent is deleted; a
branch moved while its project is deleted; a child written while its branch moves).

**Tests first:** the move refusals of design §6.11 each with its words; a move to another project of an item with children →
`400 VALIDATION_FAILED` on `projectId`, as today; deleting a task deletes its sub-tasks and the trail counts them; no deadlock
in the three races. Mutations `projects-lock-items-ignores-depth`, `projects-delete-locks-two-levels-only`,
`projects-depth-skips-the-branch-height`.

**Commit:** `feat(projects): move and delete whole branches in the one lock order`

### Task 3.8: Templates of version 2, and the two other shipped templates

**Order:** After Task 3.6 (it writes depths and start dates, whose columns `0006` made).

**Files:** Modify `packages/types/src/projects.ts` (`TemplateDefinition` version 2: three levels of parent keys,
`startOffsetDays`, `estimateMinutes`; `templateDefinitionProblems(definition)`: more than 12 types or statuses, more than 300
items, more than 65 536 octets, no `done` status, a container below level 1, a fourth level, a repeated key, a negative or
fractional offset, a start offset after the due offset), `apps/api/src/features/projects/shipped-templates.ts` (*Software
team*: Epic ● with the `epic` glyph, Milestone ●, Task, Bug; *Staged delivery* as design §6.2, each stage starting where the
one before is due), `template-copy.ts` (depths, start and due offsets, estimates; version 1 read as version 2 without them),
the catalogues. Test: `packages/types/src/projects.test.ts`, `template-copy.test.ts`, `shipped-templates.test.ts`.

**Tests first:** each refusal named by its problem; `[]` for the three shipped templates; Staged delivery started 2026-11-29
gives Plan 13 Dec … Handover 7 Mar with starts; Turkish names; a version-1 definition copies as before. `links` joins the
schema in Task 4.2.

**Commit:** `feat(projects): templates of three levels with start dates and estimates, and the two other shipped templates`

### Task 3.9: The project's snapshot, and the tree in pure functions

**Order:** After Task 3.6.

**Files:** Create `apps/api/src/features/projects/snapshot.ts`, `http/snapshot.ts` (`projects/:projectId/items`, the compact
shape of design §6.20, `ETag` and `304`; the validator a hash of the snapshot's own columns of every row, read in the same
database snapshot as the rows, as design §6.23 says), `packages/types/src/projects-tree.ts` (build the tree; flatten with an expansion set;
group by status, assignee or stage; sort by due, start, created, title, remaining; open overdue descendants of a parent),
`apps/web/src/features/projects/project-store.ts` (the snapshot in the query cache; conditional read on focus; a patch of one
row). Modify `module.ts` (route), `cross-tenant.ts`, `docs/API.md`, `apps/api/src/cli/budget-latency.ts` (a line for the
5 000-item snapshot). Test: `projects-tree.test.ts`, `http/snapshot.integration.test.ts`, `project-store.test.ts`.

**Tests first:** the snapshot of the 5 000-item world within design §6.23's time and size; `304` when nothing changed and `200`
after any item's write, a move out included; an archived project's snapshot readable; a foreign project `404`; the tree of three
levels, groups across levels, each sort stable by id, a collapsed parent reporting an overdue grandchild.

**Commit:** `feat(projects): answer a project's items as one snapshot, and derive its tree in the browser`

### Task 3.10: Optimistic changes with rollback

**Order:** After Tasks 3.3 and 3.9.

**Files:** Modify `apps/web/src/features/projects/item-change.ts` (one mutation helper: keep the row, apply, send; on the answer
replace with the server's; on a refusal or a network failure restore with `move-back` and say why beside the row; a second
change to one item queued after the first; the fields that changed elsewhere when the answer differs in a field not sent, and
"changed by *name*" from the change's answer, `previousUpdatedBy`, design §6.25), its callers in
`views/list-view.tsx`. Test: `item-change.test.ts`.

**Tests first:** the row changes in the same frame as the click; `STAGE_HAS_OPEN_ITEMS`, `BLOCKED_BY_OPEN_ITEM` (a fake answer),
`403` and a network failure each restore the row with the words; two quick changes end as the last answer; another person's
write between them shows "changed by" with the fields and the name (`previousUpdatedBy`, design §6.25); under reduced motion the restore is instant.

**Commit:** `feat(web): show a change at once and take it back with the reason when the server refuses it`

### Task 3.11: The project screen, new project, and its edit

**Order:** After Tasks 3.1, 3.3, 3.8 and 3.9.

**Files:** Create `apps/web/src/features/projects/project-screen.tsx` (route `project: '/w/:slug/projects/p/:projectId'`; header:
name, health word and glyph and reason from `project-overview`, lead, dates, current stage; the view switcher of
`views/view-tabs.tsx`; a menu with Edit, Archive, Delete with counts of items and sub-items; a skeleton in the screen's shape),
`new-project-dialog.tsx` (template, name, lead, start, due; disabled while pending), `edit-project-dialog.tsx` (name,
description, dates, lead for the lead and admins only; types and statuses with add, rename, reorder by buttons — rows moving by
FLIP —, remove; `STATUS_IN_USE`/`TYPE_IN_USE` said on the row). Modify `projects-sidebar.tsx` (rows become links; **New
project** `+`; **My work** is not drawn until Task 4.11), `overview-table.tsx` (rows link to the project), `manifest.ts`, the
catalogues, `scripts/budget-web.ts` (the screen's chunk). Test: their `.test.tsx`.

**Tests first:** the dialog refuses on the field the server names and keeps the typed values; one request for a double click;
the new project opens with the panel sliding in; Delete names its items and sub-items; Archive drops it from the sidebar; the
header says the health in words; a foreign id is not found; skeleton, error with Retry; a member who is not lead sees the lead
read-only; no movement class under reduced motion.

**Commit:** `feat(web): make a project from a template, open it, and edit its shape`

### Task 3.12: The item panel, the item's route, and moves

**Order:** After Tasks 3.7, 3.10 and 3.11.

**Files:** Create `apps/web/src/features/projects/item-panel.tsx` (route `workItem: '/w/:slug/projects/i/:itemId'` as the
project's right panel, the thread panel's 440 px place, sliding in and out: title, body as text, type, status, assignee, due,
breadcrumb of its ancestors, its children with **Add sub-item** where depth allows, parent picker offering only allowed places,
**Move to project**; every edit through the optimistic helper), modify `opened-item.tsx`, `palette/find.ts` (an item's hit
opens its panel), `scripts/budget-web.ts` (the panel's chunk). Test: `item-panel.test.tsx`.

**Tests first:** a status refused by the gate moves back with the words for a stage and for a task; the parent picker leaves out
places that would make depth 4 and the item's own descendants; a move to another project shows the mapped type and status
from the answer, and is refused for an item with children with the words; a deep link to a foreign item is not found; narrow:
the panel covers the view with Back; focus returns to the row on Escape.

**Commit:** `feat(web): open, edit and move an item at any of three levels`

### Task 3.13: List as a tree, grouping and sorting

**Order:** After Tasks 3.4, 3.10 and 3.12; parallel with Task 3.14.

**Files:** Modify `views/list-view.tsx` (rows from `projects-tree.ts`, indented by depth, in `windowed-rows`; a parent expands
and collapses, its state per project in local storage, wrapped in try/catch; group by none, status, assignee or stage; sort by
due, created, title, start or remaining, in `?group=` and `?sort=`; rows that change place move by FLIP within the window; a
skeleton of indented rows), `project-screen.tsx`, `scripts/budget-web.ts`. Test: `list-view.test.tsx`, `view-tabs.test.tsx`.

**Tests first:** three levels with `aria-level`; ↑/↓ walk visible rows, → expands, ← collapses or goes to the parent (the tree
pattern of `UX.md` §7); grouping and sorting come back from the address; a collapsed parent's overdue sub-item marks it in
words; 5 000 rows mount only the window; reduced motion: rows jump.

**Commit:** `feat(web): see a project's items as a tree, grouped and sorted, at any size`

### Task 3.14: Board

**Order:** Parallel with Task 3.13.

**Files:** Create `views/board-view.tsx` (a column per status in position order, cards by due date from the snapshot, each
column in `windowed-rows`; the browser's own drag and drop or the card's status menu; the drop played by FLIP from where the
card was let go, through the optimistic helper; a refused drop moves back with the words; a sub-item card names its parent; a
skeleton of columns), its entry in `ITEM_VIEWS`, `scripts/budget-web.ts`. Test: `board-view.test.tsx`,
`apps/web/e2e/projects-work.e2e.ts` (begun here).

**Tests first:** columns in order; a drop changes status, never rank; a refused drop at level 1 and 2 moves back; cards are
focusable in reading order and the status menu moves them; the board scrolls sideways inside its region on a narrow window; a
column of 3 000 cards mounts only its window.

**Commit:** `feat(web): see a project as a board and move items between statuses`

### Task 3.15: Comments, mentions and following in the API

**Order:** After Task 3.6. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0009_projects_comments.sql` (`work_item_comments` with its `kind`,
`work_item_followers`, their indexes, design §6.18), `apps/api/src/features/projects/comments.ts`, `followers.ts`,
`http/comments.ts`. Modify `module.ts` (routes; notice kinds `work_item_mentioned`, `work_item_commented`,
`work_item_status_changed`; audit `comment.deleted`; the hooks of both tables), `work-items.ts` (creator and assignee follow; a
change of category tells followers), `notice-words.ts`, `packages/types/src/{projects,api}.ts` (`COMMENT_NOT_FOUND`,
`COMMENTS_LIMIT`, `FOLLOWERS_LIMIT`, `MENTIONS_PER_COMMENT_MAX`, `FOLLOWERS_PER_ITEM_MAX`), `testing.ts` (`seedLifecycle`),
`export.ts`, `personal-export.ts`, `cross-tenant.ts`, `docs/{API,SCHEMA,DATA}.md`, `packages/db/src/{table-owners,table-lifecycle}.ts`.
Test: `comments.test.ts`, `http/comments.integration.test.ts`, `http/member-left.integration.test.ts`, the export suites.

**Tests first:** a mention of a member notifies once and makes them a follower; of a non-member → `400` on `body`; 21 mentions →
`400`; followers but the actor get `work_item_commented`, `pushed: false`; a move between open statuses tells nobody, finishing
tells followers; **a guest follower whose access no longer names `projects` is told nothing**; the author edits, another
member cannot (`403`), an admin deletes with the trail; the 1 001st comment → `409`; the 201st follower → `409`, an automatic
follow past it skipped; follow and unfollow idempotent; member left: follows go, comments stay; purge empties both tables.

**Commit:** `feat(projects): comment on an item, mention people in it, and follow it`

### Task 3.16: Comments and following in the web

**Order:** After Tasks 3.12 and 3.15.

**Files:** Create `apps/web/src/features/projects/item-comments.tsx` (the list, keyset; the composer with `@` suggestions;
edit and delete; mention chips; links made clickable; a sent comment rises into place), `follow-button.tsx`; modify
`item-panel.tsx`, the Updates words for the three kinds (`apps/web/src/features/updates/`), the catalogues. Test: their `.test.tsx`.

**Tests first:** `@ay` suggests *Ayşe*, inserts a chip, sends `<@id>`; a former member's chip reads "a former member"; Enter
sends, Shift+Enter breaks a line; disabled while pending; an edited comment says so; Updates shows a mention and opens the item.

**Commit:** `feat(web): discuss an item in its comments, and follow it`

### Task 3.17: Palette entries and keys

**Order:** After Task 3.12.

**Files:** Modify `manifest.ts` (`palette`: Overview, New project, New item; `shortcuts` that reuse no key chat binds),
`apps/web/src/features/palette/use-palette-items.ts` (each project by name). Test: `command-palette.test.tsx`,
`apps/web/src/features/shell/global-keys.test.tsx`.

**Tests first:** each entry opens its place; each project is an entry; no projects shortcut binds a key a chat row binds.

**Commit:** `feat(web): reach projects and items from the palette and the keyboard`

### Task 3.18: The preview's world, with every role

**Order:** After Tasks 3.5–3.16.

**Files:** Modify `apps/api/src/testing/preview/{people,projects,work-items,summary}.ts` (the owner's account as lead of the
seeded projects, a member, an admin and a guest, each with its sign-in line printed; three projects from the three templates,
one of about 300 items over three levels, one of 5 000 from `projects-volume.ts`, comments with mentions, follows; every date
relative to the seed's day). Test: `apps/api/src/testing/preview/projects.test.ts`.

**Tests first:** the world read back satisfies every invariant (depth, gate, followers of mentioned people); each role signs in;
`bun run preview` prints the places and the sign-ins.

**Commit:** `test(projects): seed a preview world of three levels, a large project and a sign-in per role`

### Task 3.18a: The chat feed moves

**Order:** After Tasks 3.3 (the motion tokens and primitives) and 3.10 (the optimistic helper), before Task 3.19, which
verifies it. Brought forward from M7 at the owner's request of 2026-11-30; independent of the rest of M3's screens.

**Files:** The message feed's rows and list in `apps/web/src/features/chat/` (arrival, send, reaction, edit, day separator,
unread line), through the motion primitives of Task 3.3 and the rules of `docs/UX.md` §9 ("The chat feed moves too"); the
feed's tests and the performance profile's channel of ten thousand messages.

**Tests first:** a message arriving while the feed follows the bottom carries the movement class, and does not when a history
page, a reconnect's catch-up, a just-opened channel or a person scrolled up is the cause; under reduced motion no row draws
a movement class; a sent message is in the feed at once and keeps its place when the server answers; scroll anchoring holds
when a message arrives above the viewport; in a real browser the frame budget (p95 ≤ 16.7ms, no long task over 50ms) holds
while thirty messages arrive in a second in a channel of ten thousand.

**Commit:** `feat(web): the chat feed's arrivals, sends, reactions and edits move, and a burst is drawn still`

### Task 3.19: Verify M3 end to end, with the performance gate

**Order:** Last. Fixes found here are their own test-first commits.

- `apps/web/e2e/projects-work.e2e.ts` finished: create from Staged delivery, three levels, a refused close at each level moving
  back, a comment with a mention seen by the member, Board drag and menu, a branch move.
- `apps/web/e2e/projects-performance.e2e.ts` begun: List and Board scroll, tree open and close, a status change's next frame, a
  card drag, view switch, panel open, layout shift — on the 5 000-item project; numbers in the report.
- axe and visual snapshots of the project screen, panel, List, Board, dialogs and comments in light, dark and midnight
  (`a11y.e2e.ts`, `visual.e2e.ts`).
- Concurrency: `gate.concurrency`, `lock-order.concurrency`; mutations `projects-gate-skips-level-two`,
  `projects-lock-items-ignores-depth`, `projects-delete-locks-two-levels-only`, `projects-depth-skips-the-branch-height`.
- The chat feed's motion of Task 3.18a: its tests, and the channel of ten thousand messages in the performance profile.
- `bun run test:all`, `bun run typecheck && bun run lint && bun run knip && bun run format:check && bun run check:docs`,
  `bun run build:web:mapped && bun run budget:web`, `bun run mutate --changed=origin/main`.

### Task 3.20: What the approved screens draw, in the data (done, 2026-11-30)

**Order:** Added after the owner approved the screens' design (2026-11-30), before the screens are built to it. Its four
migrations took `0011`–`0014`; the files this plan had numbered `0011`–`0013` (Tasks 4.1 and 5.8) moved up by four, none of
them written yet.

**Amended 2026-12-02 (G0a B4):** the find's marks-folded search took projects `0015` (`0015_projects_search_bare.sql`), so
every projects migration this plan numbered from `0015` moved up by one.

**Files:** Create `packages/db/migrations/projects/0011_projects_item_keys.sql` (a project's `key` and `last_item_number`, an
item's `number`, both backfilled, `-- purlay: no-transaction`), `0012_projects_priority.sql` (`work_item_priority`),
`0013_projects_comment_count.sql` (backfilled in batches), `0014_projects_status_looks.sql` (a status's `tone` and `glyph`),
`packages/types/src/projects-keys.ts`. Modify `packages/types/src/{projects,projects-health,find,api}.ts`, `projects.ts`,
`place.ts`, `work-items.ts`, `lock-order.ts`, `comments.ts`, `list.ts`, `search.ts`, `snapshot.ts`, `overview.ts`,
`template-copy.ts`, `shipped-templates.ts`, `export.ts`, `personal-export.ts`, the preview's projects, `docs/{API,DATA,SCHEMA}.md`,
design §6.26. Test: `projects-keys.test.ts`, `projects-health.test.ts`, `projects.test.ts`, `projects-migration.integration.test.ts`,
the projects HTTP suites, `lock-order.concurrency.integration.test.ts`.

**Tests first:** a name's key in Turkish, of one word, of no Latin word, taken twice; the migration's keys held to the same
names; numbers counting up per project, none given twice after a delete or a refused make, a move's next, twenty makes at once;
a make while the types change and a move while the departure sweep runs, never a deadlock; a priority set, the same again no
change, on the trail; a comment counted, a reason not, the snapshot `200` after it; a status's look kept, given and refused;
the Why's item and date, a late stage's open count, a finished project's day, an empty project's zero.

**Commits:** `6f5b06799` and `d4db1b41d` (the migrations), `2b4690d04` (contract, service, tests and mutations), `d766a5ab6` (the preview).

### M3 end-to-end verification (report each with what was done and seen)

- **Happy path** as "What the owner can click", with `select id, parent_id, depth, state from work_items where project_id = …`
  agreeing with the tree on screen.
- **Invalid:** a fourth level (`DEPTH_LIMIT`, height said), a parent among the item's descendants, a container under a task,
  an empty and a 10 001-character comment, a mention of a non-member, the 5 001st item.
- **Unauthorized:** the member closing a stage; editing another's comment; the guest without `projects`; a foreign item id.
- **Concurrent:** a stage closed while a sub-task is reopened two levels down; a grandparent deleted while a grandchild is written.
- **Repeated request:** a double click on **Create**, **Comment**, **Follow**; two quick status changes.
- **Turkish and Unicode:** *Onay Aşaması* › *İş 1* › *ışık testi* sorted and searched; an emoji comment.
- **Narrow and keyboard only:** the tree walked with arrows, the panel with Back, the board by menu.
- **Motion and performance:** the gate's numbers; reduced motion on, nothing moves; the three themes.
- **DB failure:** the database stopped while changing a status: the row moves back with the words, nothing half written.

### Owner decisions this milestone rests on (answered 2026-11-30)

Containers close by the lead or an admin; tasks with sub-tasks by anyone once done. Comments and chat threads both, not
mirrored. 5 000 items a project. Native drag and drop plus the status menu. The shell's bound raised by a dated decision only
if Task 3.1 is not enough. The shipped templates as written. **Nothing is asked before M4** but the owner's word on the
preview.

---

## From G0 on: the approved design, whole (2026-12-01)

**Why the plan changed again.** The owner approved M3's look ("the same as the design") and required the approved design's
interface **and its functions** in full: an extra is allowed, nothing the design draws or does may be missing (design §6.27).
An element-by-element reading of the design against the product (2026-12-01) counted 131 elements: 78 faithful, 13 deviating,
40 missing (20 in the web only, 1 in the server only, 19 in both). The same day the owner found the look liked but soft, asked
for clearer buttons, spacing and alignment, and asked that the Overview be a **dashboard**, not only a table. M4–M8 are
replaced by G0–G9 below; the table at the end of this section maps every old task to its new place.

**The owner's decisions of 2026-12-01, binding** (design §3, rows 17–23). (1) Another person's time entries are read by a
permission of the role management, `projects.read-time-entries`, every member's by default (team-transparent, as drawn) and
adjustable per workspace; per-person reports are `projects.report-time`, admins' by default; a project's lead holds both in their
project; time is for planning, not surveillance (design §6.30). (2) Manual order is a rank stored per item, changed by drag,
safe under concurrency in the one lock order (§6.28). (3) The left menu is the owner's reference drawing (§6.34). (4) No byte
budgets: sizes are reported (D-370), performance is the gate, measured in every milestone (D-369). (5) Guests are read-only on
items. (6) Old project keys are not kept; an alias table later if needed. (7) Every new string is translated into Turkish in
its task, every new term a glossary row in both languages.

### The pipeline, per milestone

1. **Build to the design exactly.** The screens are built by a specialist in UI and UX with the house's required design
   practices (design-faithful build, an interface with its own character, motion and material by the platform's standards, never
   by eye alone), against `UX.md`, the tokens and the approved design.
2. **Side by side, measured.** Every screen the milestone touches is put beside the design at 1440, 1280 and 390 px wide, and its
   boxes, gaps, type, colours and states are measured in a table (design value, product value, difference), light first, then
   dark. A difference is fixed or brought to the owner.
3. **Quality audit.** An independent review audits the milestone against the design and this plan; its findings are fixed or
   answered.
4. **Polish audit — never one round.** A different reviewer than the builder and the auditor, using the same required design
   practices, reads the running product in light and then dark: buttons (primary and secondary weight, hit areas, hover,
   pressed, focus, disabled), spacing rhythm and alignment (grid, baselines, columns), type hierarchy, a crisper finish (no
   washed-out low-contrast grey, firmer selected and active states, sharper icons and borders), density. Findings are measured;
   fixes are **designed first** as a new numbered version in the design archive (an earlier version is never overwritten),
   approved by the owner, applied and measured again. Recorded as the milestone's task **G*n*.polish**, with its owner
   checkpoint: *anything to sharpen?*
5. **Performance pass.** The gate of "The performance gate" for everything the milestone touches, plus each new screen's load
   (first useful paint and first opening at 1×); numbers measured and quoted; what is slow is fixed in the milestone.
6. **A real tester** drives it end to end on the running preview as a person would, no shortcut through the API, and reports
   what was done and seen, with the numbers, and what could not be tried.
7. **The owner** sees it on the preview, **light first, then dark**; the next milestone starts after the owner's word.

**Gating.** G0a comes first: its token and component fixes change every later screen. G0b waits for the owner's approval of the
dashboard's design; **G1 does not wait for it** — G1 starts once G0a's fixes are applied (G0a.3), and G0b runs beside G1 when
its design is approved (they share only the Overview and the catalogues). From G2 on, milestones follow each other.

Midnight is not drawn or audited for Projects (D-368). Every task is test-first as "How each task runs" says, with its Turkish
strings in the task (decision 7). Every milestone ends with a preview-world task, a verification task and its polish task.

### Size, honestly

| Milestone | Tasks | S / M / L | Migrations | Biggest risk |
|---|---|---|---|---|
| G0a Polish of the current build | 4 | 0 / 3 / 1 | — | fixes that are a matter of taste: designed and approved first |
| G0b The Overview as a dashboard | 6 | 2 / 2 / 2 | — | a widget drawn before its data exists: not drawn until it does |
| G1 Everything the data already allows | 17 | 5 / 10 / 2 | projects `0016`, `0017` | the rank's lock path; one menu touching three views |
| G2 Dependencies | 11 | 2 / 7 / 2 | projects `0024` | a cycle under concurrency; the snapshot's second change |
| G3 Time | 12 | 2 / 5 / 5 | projects `0019`, `0020`; main set, after `0138` | the adjustable permission is a core change with its own decision |
| G4 My work and an item's history | 8 | 1 / 6 / 1 | projects `0021` | events written in every change's transaction |
| G5 Health says why | 7 | 1 / 5 / 1 | — | the overview's volume timing |
| G6 The conversation link and templates | 12 | 2 / 7 / 3 | chat `0023` | chat's first optional partner that is a grant |
| G7 Planning views beyond the design | 16 | 2 / 11 / 3 | projects `0022` | a 5 000-row timeline |
| G8 The rest of the chat link, and Projects-only settings | 5 | 0 / 4 / 1 | — | a status line posted twice |
| G9 Release readiness | 7 | 2 / 4 / 1 | — | a cross-browser failure found late |

**105 tasks: 19 S, 64 M, 22 L.** M–L counts as L. S is under a day of one task, M a plan-sized task (tests first, both languages, both themes), L several days or a
migration with its API and screen. No calendar is promised: each milestone is done when its pipeline is, not on a date.
Migration numbers are taken one at a time and rechecked at each rebase (design §6.35).

### Where each task of M4–M8 went

| Old | New |
|---|---|
| 3.17 palette and keys (keys unfinished) | G1.3 |
| 4.1 links, time and their hooks | G2.1 (links), G3.1 (time); the workload index G3.8 |
| 4.2 links and the wait graph | G2.2 |
| 4.3 a blocked item cannot finish | G2.3 |
| 4.4 dates, estimates and rollups | G3.3 (start and estimate on items were built in M3) |
| 4.5 time entries | G3.4, with the permissions of G3.2 |
| 4.6 the timer | G3.5 |
| 4.7 links in the web | G2.5, G2.6 |
| 4.8 dates, estimates and rollups in the web | G3.3 (head, parent), G3.7 (List column) |
| 4.9 time and the timer in the web | G3.6, G3.7; its "my time" screen G7.12 |
| 4.10 tenancy, budgets, mutations | G2.8, G3.9 |
| 4.11 My work | G1.5 (first cut), G4.4 (whole) |
| 4.12 the preview's world | G2.9, G3.10 |
| 4.13 verify M4 | G2.10, G3.11 |
| 5.1 stages in the screen | G7.1 |
| 5.2 critical path | G7.2 |
| 5.3–5.6 the Timeline | G7.3–G7.6 |
| 5.7 Calendar | G7.7 |
| 5.8, 5.9 saved views | G7.8, G7.9 (migration now `0022`) |
| 5.10 save as template, the workspace's templates | G6.8, G6.9 |
| 5.11, 5.12 | G7.14, G7.15 |
| 6.1 health widened, timed | G5.1, G5.2 |
| 6.2 the Overview widened | G0b.3 (filters by lead and health in the address, regrouping by FLIP), G5.3 (reasons and cause) |
| 6.3 the meeting view | G0b.4, as the dashboard's Weekly review |
| 6.4 workload | G3.8 (spreading, route, dashboard widget), G7.10 (the Workload screen) |
| 6.5 portfolio timeline | G7.11 |
| 6.6 the volume at the limits | G7.13 |
| 6.7 the preview's portfolio | G0b.5, G5.5 |
| 6.8 verify M6 | G0b.6, G5.6, G7.15 |
| 7.1 chat names projects | G6.1 |
| 7.2 chat's table | G6.2 |
| 7.3 the conversation routes | G6.3 |
| 7.4 status lines | G8.1 |
| 7.5 the second world of degradation | G6.4 |
| 7.6 the chat link in the web | G6.5 (the head's link, Open conversation), G8.2 (Create item…, Discuss in chat) |
| 7.7 Projects-only settings | G8.3 |
| 7.8 verify M7 | G8.4 |
| 8.1–8.6 release readiness | G9.1–G9.6 |

Code comments that say "M4" or "M7" (`project-head.tsx`, `views/tree-view.tsx`) are read with this table and corrected by the
task that next touches them.

---

## G0a — Polish of the current build

**Goal.** The approved look, kept, made crisper: clearer buttons, a firmer spacing rhythm and alignment, a sharper finish, before
any new function is added on top of it.

**What the owner can click.** The Overview, a project's List and Board, the item panel and New project, light then dark, beside
the previous version: buttons that read their weight at a glance, columns and baselines that line up, selected rows and current
places that are unmistakable, no washed-out grey.

### Task G0a.1: The polish audit of the current build

**Files:** none in the product. A findings table per screen (Overview, List, Board, item panel, New project, sidebar, rail,
states) and per theme, light then dark: each finding with its measurement (contrast ratio, size, gap, weight, alignment offset),
the design's value and the product's, its category (buttons, spacing and alignment, type, crispness, density) and its severity.
Made by a reviewer who did not build the screens, with the house's required design practices. **Size:** M.

### Task G0a.2: The fixes, designed first

**Files:** a new numbered version of the design in the design archive (the approved one is never overwritten), its spec's changed
lines, and the token changes it implies written as a proposal. The owner approves it before anything is applied. **Size:** M.

### Task G0a.3: The fixes, applied

**Order:** After the owner's approval of G0a.2.

**Files:** `packages/tokens/tokens.json` first (`bun run tokens:generate`; ink and border contrast, selected and current states,
focus), then `apps/web/src/features/projects/parts/work-button.tsx` and the shared parts, then the screens' spacing and alignment;
the visual baselines, light and dark. **Tests first:** the token gate's contrast pairs for every changed pair; each button tier's
hover, pressed, focus and disabled states and hit area at least 32 by 32 (24 for icon buttons in dense rows, with spacing);
axe. **Size:** L.

**Commit:** `fix(web): the projects screens read crisper: firmer button tiers, states and borders, and an aligned rhythm`

### Task G0a.4: Measure again, and the owner's word

Side by side with the new version, measured, light then dark; the performance pass on the 5 000-item project (no line may move);
the tester's walk; the owner's checkpoint: *anything to sharpen?* **Size:** M.

### Task G0a.5: The persona round (G0c, 2026-12-02, done)

Four people used the build for a day (a UX designer, a project manager, an IT reviewer, a coordinator). Their MUST list was
fixed with a red test first, each in its own commit: the quick-add lines that lost what was typed while a save was on its way
(the panel's sub-item line, a Board column, New item); a description left unsaved; a phone's windowed rows drawn over each other;
the close-stage dialog's primary that had to fail (now: show the open items, mark the rest with the project's second done
status, or move them to the next stage, then close); Move under… and the panel's Stage as a searchable picker in the plan's
order with No stage first; the header's progress after a status change; New item and a Board column's card in the current stage;
an epic project's words; the stage-after-due warning in New project; What's new quiet in Projects, never over another dialog,
its confetti ending with it; the snapshot read again when the window takes the focus back. The owner's decisions of the day are
D-373 (a project's key and archive are its governors', the lead is told of a moved due date, the trail names what changed;
an archived project stays frozen whole), migration `projects/0015` approved, and the release scope below (G8b, design §6.22).

---

## G0b — The Overview as a dashboard

**Goal.** The Overview is a dashboard the weekly meeting is run from; the grouped table stays as its **Table** view
(*Dashboard | Table*). Every widget draws real data only: a widget whose data does not exist yet is not drawn, and arrives in the
milestone that provides it.

**The design comes first.** A dashboard design and its specification (the widget list and what each needs from the server) are
being drawn in the design archive. The pipeline: design → the owner's approval → build to it exactly → side by side, measured
→ quality audit → polish audit → tester → owner. G0b.1 starts only after the approval.

**Widgets and where their data comes from** (to be checked against the dashboard's specification in G0b.1):

| Widget | Data | Milestone |
|---|---|---|
| KPI strip with filters (projects by health, open, overdue, due this week) | the overview's facts | G0b |
| Needs attention, with the Why in a plain sentence | health and reason (design §6.4, §6.26) | G0b; "Waiting on a late item", "Short of time" G5 |
| Health distribution | health per project | G0b |
| Due in the next 14 days (stages, projects, items) | due dates | G0b |
| Stage pipeline (projects by their current stage) | the current stage (§6.4) | G0b |
| Weekly review mode, with export | finished since (`completedAt`), due next week, newly late (§6.17) | G0b; blocked counts G2 |
| Blocked items and blocker chains | links (G2); chains (§6.15) | G2, G5 |
| Workload per person | remaining spread over working days (§6.17) | G3 |
| Recent activity | item events (§6.32) | G4 |

### Task G0b.1: The approved dashboard, read into data

**Order:** After the owner approves the dashboard's design.

**Files:** this table, corrected against the dashboard's specification: each widget, the fields it reads, whether they exist,
and the milestone that provides each missing one; design §6.36 amended with the widget list.
**Size:** S.

### Task G0b.2: The dashboard's data

**Files:** `apps/api/src/features/projects/overview.ts` (`project-overview?detail=dashboard`: the KPI counts, health
distribution, the next 14 days' dated stages, projects and items, the stage pipeline, and with `since` the weekly review's
finished, due and newly late; all grouped reads, `ETag`, `304` when unchanged), `packages/types/src/projects.ts`,
`apps/api/src/cli/budget-latency.ts` (timed on 500 projects and 50 000 items with chat busy), `docs/API.md`. Test:
`overview.test.ts`, `http/overview.integration.test.ts`, `http/overview-volume.integration.test.ts`.

**Tests first:** each count against a hand-computed world; the 14-day window at the viewer's midnight in Istanbul, Honolulu and
Auckland; archived projects left out and said; `since` in the future or 401 days back → `400`; an item finished one minute after
the start of the viewer's day seven days ago counted, one minute before not; within design §6.23's overview lines. **Size:** L.

**Commit:** `feat(projects): the overview answers what a dashboard reads: counts, health, the next fortnight and the stages`

### Task G0b.3: The dashboard screen

**Files:** `apps/web/src/features/projects/overview-dashboard.tsx` and its widgets, `overview-screen.tsx` (*Dashboard | Table*
in the address; Table is today's grouped table), filters by lead and health in the address, groups regrouped by FLIP (old 6.2),
the catalogues in both languages. Test: their `.test.tsx`.

**Tests first:** each widget from the answer, in both languages; a widget without its data is absent, never drawn empty or
invented; a filter in the KPI strip narrows every widget and the Table; the switch kept in the address; the four states; ≤ 720 px
as the design draws it. **Size:** L.

**Commit:** `feat(web): the overview is a dashboard, with the table one switch away`

### Task G0b.4: Weekly review, with export

**Files:** `overview-dashboard.tsx` (Weekly review mode: since the viewer's day seven days ago; finished, due next week, newly
late, each Late and At risk project expanded), its export as the dashboard's specification says (a file made in the browser from
the answer, in the viewer's language). Test: its `.test.tsx`, `apps/web/e2e/projects-overview.e2e.ts`. **Size:** M.

**Commit:** `feat(web): run the weekly review from the dashboard, and take it away as a file`

### Task G0b.5: The preview's portfolio

**Files:** `apps/api/src/testing/preview/projects.ts` (fourteen projects in every health and reason the data allows today,
items finished during the last week, stages in every place of the pipeline). **Size:** S.

**Commit:** `test(projects): seed a portfolio for the dashboard`

### Task G0b.6: Verify, measure, and the polish round

Side by side with the approved dashboard, measured, light then dark; the performance pass (the dashboard's first paint and its
switch to Table on 500 projects); `projects-overview.e2e.ts`; axe and visual snapshots light and dark; the tester; **G0b.polish**
and the owner's checkpoint. **Size:** M.

---

## G1 — Everything the data already allows

**Goal.** Every element of the approved design that needs no dependency, time or history is there and does what it says.

**What the owner can click.** A row, a card and the panel open one menu (Open, Assign to me I, Change due date D, Copy link, Add
sub-item, Move to stage…, Move up, Move down, Delete); C makes an item anywhere, and the sidebar's head has its button; Sort
offers Manual order (the default) and Priority; drag a row into another place and see it settle, reload and see it kept, do the
same with the keyboard; the bulk bar sets a due date and moves; a status changed in the List says "Moved … Undo"; Follow says
what it did; Create returns to the Overview with "Created … Open"; an error shows its request id; a Board column has its menu;
New project shows Blank; Filter has More filters…; My work with its count opens the person's items by day.

**Closes** (the 2026-12-01 reading): A3 (first cut), A11, A17–A19, A21–A27, A29, A30, A32–A34, A39, A40; B4, B7, B13, B17,
B18, B22, B23. The rail's A12, B1 and B2 were built on 2026-12-01 and are checked in G1.14.

### Task G1.1: The decision for the owner's decisions of 2026-12-01

**Files:** a decision record (`bun run decision:new`) with design §13's third record, notes pointing back in D-366 and D-265;
`docs/GLOSSARY.md` rows of design §6.10 added on 2026-12-01, in English and Turkish. Test: `bun run check:docs`. **Size:** S.

**Commit:** `docs(decisions): the approved projects design built whole, time read by permission, and a stored manual order`

### Task G1.density: Air and overview in the List and the Board

**Files:** the project's List and Board take the Overview table's comfortable and compact densities (comfortable is the default,
remembered per person), taller rows with the v5.2 borders, group headers that say their count and progress, and a short summary above
the List. **Tests first:** row height and gaps measured in both densities, light and dark; the windowing still draws only what shows.
**Size:** M. (The owner: "lists are dense, glued, and give no overview", 2026-12-02.)

### Task G1.2: One item menu

**Files:** Create `apps/web/src/features/projects/parts/item-menu.tsx` (design §6.34's entries, each with its key shown; Change
due date opens the date picker the panel uses; Add sub-item opens the add line under the item; Move to stage… lists the stages
the move rules allow); use it in `views/tree-view.tsx`, `views/board-view.tsx` and `item-panel.tsx`; the catalogues. Test:
`item-menu.test.tsx` and the three views' tests.

**Tests first:** the same entries in the same order on a row, a card and the panel; an entry the person may not do is absent
(guest, stage for a member); each entry's change goes through the optimistic helper and moves back on refusal. **Size:** M.

**Commit:** `feat(web): one menu for an item wherever it is, with its keys`

### Task G1.3: Single-letter keys

**Files:** Create `apps/web/src/features/projects/keys.ts` (one layer: I, D, C now, T in G3.7; the target the focused row or card
or the open panel; never while a field, a menu or a dialog has focus), `manifest.ts` (`shortcuts`), `global-keys` checked;
the catalogues. Test: `keys.test.ts`, `apps/web/src/features/shell/global-keys.test.tsx`.

**Tests first:** I assigns the focused item to me; D opens its date; C makes an item; none fires while typing in a title or a
comment; no key chat binds; the 1–9 status keys of the row and the card read through the same layer. **Size:** M.

**Commit:** `feat(web): act on an item with a single key, never while typing`

### Task G1.4: New item, from anywhere

**Files:** `apps/web/src/features/shell/sidebar.tsx` and `projects-sidebar.tsx` (the head's **New item** button, tooltip "New
item  C"), Create `new-item-dialog.tsx` (title, project or *No project*, type; outside a project screen), the palette's New item
everywhere in Projects. Test: their `.test.tsx`.

**Tests first:** in a project C opens the current stage's add line; on the Overview, My work and No project it opens the dialog;
a double click makes one; a guest is offered neither. **Size:** M.

**Commit:** `feat(web): make an item from the sidebar or with C, wherever one is in Projects`

### Task G1.5: My work, first cut

**Files:** Create `apps/web/src/features/projects/my-work-screen.tsx` (route `projectsMine: '/w/:slug/projects/mine'`; open items
assigned to me grouped *Overdue*, *Today*, *This week*, *Later*, *No date* by the viewer's date, from `work-items?assignee=me&
state=open&order=due`, in `windowed-rows`), `projects-sidebar.tsx` (**My work** with `myOpenCount`), the catalogues. Test:
`my-work-screen.test.tsx`.

**Tests first:** groups at 23:30 and 00:30 local; archived projects' items absent; the count equals the overview's; the four
states; a row opens its item in its project. **Size:** M.

**Commit:** `feat(web): see my open items across projects, by day`

### Task G1.6: Manual order in the database and the API

**Order:** Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0017_projects_item_rank.sql`, `0018_projects_item_rank_index.sql`
(`-- purlay: no-transaction`), `packages/types/src/projects-rank.ts`. Modify `place.ts` (makes and moves rank last; `after` on
`PATCH`), `move.ts`, `lock-order.ts` (its comment: the sibling set's head), `snapshot.ts` (`rank`, hashed into the validator),
`template-copy.ts` (the template's order), `packages/types/src/{projects,projects-tree}.ts` (`after`; sort `manual`, `priority`),
`docs/{API,SCHEMA,DATA}.md`, `scripts/mutations/api-projects.ts`. Test: `projects-rank.test.ts`, `projects-tree.test.ts`,
`projects-migration.integration.test.ts`, `http/work-items.integration.test.ts`, `lock-order.concurrency.integration.test.ts`.

**Tests first:** design §6.28 case by case — between two keys, before the first, after the last, adjacent keys growing, the
length bound renumbering the set; the backfill in creation order and idempotent; a make last; a move last under its new parent;
`after` not a sibling → `400`; fifty rounds of two reorders in one set never drawing the same key; a renumber at the length
bound racing a plain reorder of a sibling, at depth 1 and at depth 2, never a deadlock (design §6.28's renumber shape); a reorder racing a stage's close
and a branch move, never a deadlock; `updated_at` untouched; the snapshot `200` after a reorder. Mutations
`projects-reorder-skips-the-head-lock`, `projects-rank-not-hashed`. Backup, restore and compare before the migration. **Size:** L.

**Commit:** `feat(projects): keep a manual order of items among their siblings, safe when two people reorder at once`

### Task G1.7: Manual order and Priority in the List, dragged and by key

**Order:** After G1.6.

**Files:** `views/project-views.ts` (`SORTS`: manual (default), due, priority, start, title, created), `views/tree-view.tsx`
(the grip, pointer drag with a placeholder line, FLIP, Escape cancels; Alt+↑ / Alt+↓), `parts/item-menu.tsx` (Move up, Move down),
`views/board-view.tsx` (cards in the chosen order), the catalogues. Test: `tree-view` and `board-view` tests,
`apps/web/e2e/projects-work.e2e.ts`.

**Tests first:** a drop reorders at once and holds after a reload; a refused drop (depth, container) moves back with the words;
Alt+↓ moves the focused row and keeps focus; the grip absent under another sort with the hint; Priority puts urgent first and
none last; an old address's `sort=created` still opens. **Size:** L.

**Commit:** `feat(web): order a project's items by hand, by dragging rows or by the keyboard, and sort by priority`

### Task G1.8: The bulk bar's Due date and Move

**Files:** `views/tree-view.tsx` (the bulk bar), the catalogues. Test: `tree-view` tests.

**Tests first:** a date on twelve items, one refused (a due before its start) listed, eleven kept; Move under a stage with one
refused for depth, said; one Undo puts the moved back. **Size:** M.

**Commit:** `feat(web): give many items a due date, or move them, at once`

### Task G1.9: The toasts the design draws

**Files:** `project-screen.tsx`, `item-panel.tsx`, `follow-button.tsx`, `new-project-dialog.tsx` (back on the Overview with
"Created *name*" / "*n* stages from *start* to the due date" and **Open**, the owner's answer pending: design §12 question 19),
`views/tree-view.tsx` (a refused finish as a toast as well as the line; "*stage* is already closed"), the catalogues. Test: their
`.test.tsx`.

**Tests first:** a status changed from the List's pill and from the panel says "Moved *key* to *status*" with Undo, which puts it
back; follow and unfollow each say their sentence; Create returns with the toast and Open opens the project. **Size:** M.

**Commit:** `feat(web): say what a change did, wherever it was made, with the way back`

### Task G1.10: States: the request id, the frame kept, the open row

**Files:** `apps/web/src/data/errors.ts` (the error keeps `x-request-id`), `parts/work-states.tsx` ("Request ID *id*", copyable),
`parts/work-toast.tsx`, `project-screen.tsx` (a project that fails to load keeps the head's place and the view switch),
`views/tree-view.tsx` (the open row's quick actions and checkbox as drawn). Test: their `.test.tsx`.

**Tests first:** a failed request's state shows the first nine characters and copies the whole id; the frame stays on a failed
project; the open row shows fill and bar only. **Size:** M.

**Commit:** `feat(web): an error names its request, and a failure keeps the screen's frame`

### Task G1.11: A Board column's menu

**Files:** `views/board-view.tsx` ("…" in each column's head: Add item here, Collapse column kept on this device, as design §6.34
until the owner says otherwise), the catalogues. Test: `board-view.test.tsx`. **Size:** S.

**Commit:** `feat(web): a board column has its menu`

### Task G1.12: The Blank template

**Files:** `apps/api/src/features/projects/shipped-templates.ts` (Blank, design §6.33), `new-project-dialog.tsx` (four slots: the
fourth filled by Event in G6.7; two by two at ≤ 1180 px), the catalogues. Test: `shipped-templates.test.ts`,
`new-project-dialog.test.tsx`. **Size:** S.

**Commit:** `feat(projects): a blank template of four statuses`

### Task G1.13: More filters…

**Files:** `project-head.tsx` (Filter → More filters…), Create `views/more-filters.tsx` (status, assignee, priority, type, due
before, between, none; in the address; the count on Filter), `packages/types/src/projects-tree.ts` (the filter, pure). Test:
`projects-tree.test.ts`, `more-filters.test.tsx`.

**Tests first:** each clause and their sum on the snapshot; an address naming a status that no longer exists drops it and says so;
5 000 items filtered within the next frame's budget. **Size:** M.

**Commit:** `feat(web): narrow a project's items by any of their fields`

### Task G1.14: The left menu against the reference

**Files:** `apps/web/src/features/shell/rail.tsx` (Search's tooltip "Search  ⌘K", Ctrl K elsewhere), the sidebar's order and
counts. Test: `rail` and `projects-sidebar` tests, the visual baselines. Checked place by place against the owner's reference
drawing (design §6.34), light then dark. **Size:** S.

**Commit:** `fix(web): the left menu as the owner's drawing, to the search key`

### Task G1.15: The preview's world for G1

**Files:** `apps/api/src/testing/preview/projects.ts` (a hand order in the 300-item project that is not creation order; a Blank
project; the owner's open items in every My work group). **Size:** S.

**Commit:** `test(projects): seed a hand order and a person's week for the preview`

### Task G1.16: Verify G1, measured

- Side by side with the design for the List, Board, panel, sidebar, New project and My work, light then dark.
- The performance pass: a row drag's frame time on the 5 000-item project, a reorder's next frame, My work's scroll, More
  filters' next frame; each new screen's first opening.
- `projects-work.e2e.ts` gains reorder, the menu and bulk; axe and visual snapshots light and dark; the concurrency suites
  (reorder); mutations; `bun run test:all`, typecheck, lint, knip, format, `check:docs`.
- **Edge cases reported:** two people reordering one stage; a Turkish title sorted by priority; a guest's menu; a double click
  on bulk Move; the database stopped during a reorder.

**Size:** M.

### Task G1.polish: The polish round, and the owner's word

As the pipeline's step 4, on G1's screens; the owner's checkpoint: *anything to sharpen?* **Size:** M.

---

## G1c — Decisions of the third review round (the owner, 2026-12-04)

Taken on the reviewers' and the consolidator's recommendations; each has a home so none is lost.

- **Left menu:** the twelve choices of the left-menu design v1 (project level in the sidebar, one navigation registry per module, roving tab stops, one dialog on a phone, animated transitions) are built as one task before G2. The G1 addendum (bulk Priority, Board column collapse, New item dialog outside a project, More filters, Hide finished, List drag, Alt+Up/Down) is built after it from the same design file.
- **Workspace time zone (built, core migration 0139, approved 2026-12-04):** one setting per workspace decides the day of an event and of "finished late". The API computes one effective zone (the setting, else UTC) and the web reads only that. A new workspace stores its creator's zone at creation; existing workspaces stay UTC and owners and admins see one dismissible notice until a zone is set (the notice's dismissal is kept per workspace in the browser).
- **Event log follow-up (built, projects migration 0021 after 0020; 0022, approved by the owner 2026-12-04, drops the kept title so a deleted item is named by its key alone, and ends the 13-month sweep):** an item's due-date move is logged even when it does not change health ("who, which item, from → to").
- **Bulk on the server (G8b, with the CSV import):** one request, one transaction, all or nothing, so a reload cannot drop the rest. Until then the browser warns before leaving a running change.
- **Weekly review "finished":** same rule as the screen (a reopened project does not count).
- **G5:** a project whose stages are open but have no open items reads "ready to close the stage", not "At risk, 0 open".
- **Keys:** single-letter shortcuts keep reading the typed character, so the Turkish keyboard keeps working; no Shift rule is added.
- **Table tabs:** a visible arrow to reach hidden tabs by mouse (with the next Overview polish).

## G1.V — The view bar and saved views (the owner, 2026-12-04)

The views leave the sidebar and sit above the tasks as a tab bar in the manner of Asana's project tabs (design views-v1, the 1701 set in the design archive, spec §1 V1–V16). All approved:

- **The bar:** standard views first (List, Board now; Timeline and Calendar in G7; Workload after G3; each appears only when its stage ships, no placeholders), a hairline, then saved views (the project's shared views first, then the person's own); the current tab has a menu (rename, duplicate, share, set as default, delete); "N more" takes what does not fit and labels stay; "+" adds a view; a changed view shows a dot with Modified · Reset · Save view; on a phone the bar is a sideways strip.
- **Saved view** = a base view type + filters + group + sort + visible fields; personal by default, shared by choice; standard views are fixed; shared views follow the lead's manual order (this replaces the alphabetical order in G7.9).
- **Sidebar:** the project level is dropped; the sidebar stays at the workspace level (a project list as in Asana, the open project's row marked current). The built project level of the left-menu design is reversed.
- **Data (migration after 0022, approved):** `project_saved_views`, `project_view_prefs` and two default columns on `projects`; API, audit, erasure and export inventory, ETag where the rest of the project API has one.
- **Stages:** G1.V.1 the data and API; G1.V.2 the bar, saved views and the sidebar reversal (red tests first, light and dark, 1440/1280/390, EN + TR, the focus rings as in UX §7, frame gates); the other standard views come with G7 and G3.

## G2 — Dependencies

**Goal.** Items block each other across projects and cannot finish over an open blocker but by the lead's recorded word; the
panel, the rows, the cards, the filter and the dashboard say it as drawn (design §6.12, §6.29).

**What the owner can click.** Open an item: Blocked by / Blocks, one of another project; **Add link**; the Blocked chip with its
tooltip on a row, a card and a sub-item; Filter → Blocked (3); finish a blocked item: it moves back with the blocker's name, as a
toast and inline; finish it anyway as the lead, with a reason; a link that would close a cycle, refused with the path; the
dashboard's blocked items.

**Closes:** A5, A6, A7, A16, A37.

### Task G2.1: Links and their data hooks

**Order:** First of G2. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0024_projects_links.sql` (`work_item_link_kind`, `work_item_links`, its
indexes, design §6.18). Modify `module.ts` (hooks: erasure, purge, export, personal export), `testing.ts` (`seedLifecycle`),
`export.ts`, `personal-export.ts`, `packages/db/src/{table-owners,table-lifecycle,schema}.ts`, `schema.ts`, `docs/SCHEMA.md`,
`docs/DATA.md`. Test: `projects-migration.integration.test.ts`, `module-lifecycle.integration.test.ts`, the export suites.

**Tests first:** both upgrade paths converge; a link to itself, a second link of a pair either way, a link across workspaces:
each refused by the database; deleting an item removes its links; the purge empties them. Backup, restore and compare first.
**Size:** M.

**Commit:** `feat(db): add links between items, with their data hooks`

### Task G2.2 (was 4.2): Links, and the wait graph without cycles

**Order:** After Task G2.1.

**Files:** Create `apps/api/src/features/projects/links.ts` (add and remove; the walk of design §6.12: node ids only, `UNION`,
`WAIT_GRAPH_VISIT_MAX`, the path rebuilt only when found; the workspace row locked first, then the pair under key share in the
item order), `http/links.ts`. Modify `place.ts` (a parent change runs the walk and refuses a `blocks` link to a new ancestor),
`snapshot.ts` (the project's `blocks` links), `work-items.ts` (`GET :itemId` answers `links`), `lock-order.ts` (its comment),
`module.ts` (routes; audit `work_item.link_added`, `work_item.link_removed`), `packages/types/src/projects.ts` (link shapes,
`LINK_NOT_FOUND`, `LINK_EXISTS`, `LINK_CYCLE`, `WAIT_GRAPH_TOO_LARGE`, `LINKS_LIMIT`, `TemplateDefinition.links`),
`template-copy.ts` (links copied), `shipped-templates.ts` (Staged delivery's stages each blocked by the one before),
`projects-volume.ts` (a layered, diamond-shaped graph of 50 000 items and 100 000 links), `cross-tenant.ts`,
`apps/api/src/cli/budget-latency.ts` (a link write on that graph), `docs/API.md`. Test: `links.test.ts`,
`http/links.integration.test.ts`, `http/links.concurrency.integration.test.ts`, `http/links-volume.integration.test.ts`.

**Tests first:** "B blocks A" after "A blocks B" → `LINK_EXISTS`; "P blocks A, A blocks B, B under P" → `LINK_CYCLE` with the
path; moving B under P after "P blocks A, A blocks B" → `LINK_CYCLE`; a link between an item and its ancestor → `400`; the 51st
link of an item → `LINKS_LIMIT`; a link to a done item allowed; a cross-project link allowed; a foreign item → `404`; a link
into an archived project allowed and listed with its title and "archived"; removing a link needs both sides in sight; on the
volume graph a link with no cycle within design §6.23, its `EXPLAIN` on `(source_id, kind)`, and a graph past the bound →
`WAIT_GRAPH_TOO_LARGE`. Concurrency: fifty rounds of two links over four items that together would close a cycle → none
afterwards. Mutations `projects-link-walk-skips-the-parent-edge`, `projects-link-write-skips-the-workspace-lock`,
`projects-link-walk-carries-paths`.

**Commit:** `feat(projects): link items as blocking or related, across projects, never in a cycle`

**Amended 2026-12-01:** the migration is G2.1's; no time table is touched here. **Size:** L. **Amended 2026-12-05:** G2.1's
migration landed as `0024_projects_links.sql`, after the event log's `0019`–`0022` and the saved views' `0023`.

### Task G2.3 (was 4.3): A blocked item cannot finish

**Order:** After Task G2.2.

**Files:** Modify `gate.ts` (after the gate, the blocker check without lock; `override: { reason }` for the lead of the project the item is in before the change, never
the one a move takes it to, or `projects.override-block`, and a blocked open item moved out of its project only by that same
caller (D-378, audit F1); in `links.ts` a `blocks` link whose two ends are open removed only by the lead of each project it joins or `projects.override-block` (D-378, 2026-12-05); writing a comment of kind `override_reason` and `work_item.block_overridden`; on a single item's
finish or delete, the items unblocked are told `work_item_unblocked`, recipients filtered by `membershipReachesModule`; a
project's or a branch's delete tells nobody), `comments.ts` (an override reason is neither edited nor deleted alone, nor
counted), `list.ts` (`blocked` and the first blocker on the keyset rows; the snapshot's links are G2.4), `module.ts` (permission `projects.override-block`, notice kind
`work_item_unblocked`), `packages/types/src/projects.ts` (`BLOCKED_BY_OPEN_ITEM`, `UpdateWorkItemRequest.override`),
`notice-words.ts`. Test: `http/blocking.integration.test.ts`, `http/link-removal.integration.test.ts`.

**Tests first:** finishing B while A is open → `409 BLOCKED_BY_OPEN_ITEM` naming A, with *Won't do* the same; a member's
override → `403` naming who may; the lead of the project a move would land it in → `403` for the move and finish in one change and for the move alone, the
lead of the project it is in, an owner or an admin → `200` for both in one; removing an open-over-open `blocks` link: lead X alone, lead Y alone, a member → `403` with the link kept and nothing recorded, a guest `403`, a stranger `404`, an archived end `409` first, the owner, an admin and whoever leads both → `204`, an end in no project or with no lead → owner or admin only, a related link → any member, a `blocks` link with a done end → its leads as above (D-378, P0.3c); the lead's → `200`, a reason comment that cannot be edited (`403`) or deleted alone, the trail
entry with blocker ids and comment id; an admin's with no lead → `200`; on an item with 1 000 comments the override still
works; finishing A tells B's assignee and followers once, a guest without `projects` nobody; deleting A tells them too and the
trail counts `links`; deleting A's project tells nobody; a stage blocked by another stage cannot close; the gate's refusal
comes before the blocker's.

**Commit:** `feat(projects): an item cannot finish while what blocks it is open, but by its lead's recorded word`

**Size:** M–L.

### Task G2.4: The snapshot carries the links

**Order:** After G2.2.

**Files:** `snapshot.ts` (the project's links with an end in it, the far items of other projects, design §6.29; hashed into the
validator in the same database snapshot), Create `blockedIds` in `packages/types/src/projects-tree.ts`, `list.ts` (`blocked` and
`blocked=true` for the keyset lists), `packages/types/src/projects.ts`, `docs/API.md`. Test: `projects-tree.test.ts`,
`http/snapshot.integration.test.ts`.

**Tests first:** blocked derived equals the server's on the seeded world; a blocker finished in another project changes the
validator; an archived far item named; 5 000 items with 2 000 links within design §6.23's snapshot lines. **Size:** M.

**Commit:** `feat(projects): a project's snapshot carries its links and the items at their far ends`

### Task G2.5: Dependencies in the panel

**Files:** Create `apps/web/src/features/projects/item-links.tsx` (design §6.29: Blocked by, Blocks, Related, the empty sentences,
Add link with the find across projects, remove; another project's item opens there with a toast and the way back; "(archived
project)"), `finish-anyway-dialog.tsx`; `item-panel.tsx`; `parts/item-menu.tsx` (Add link); the catalogues. Test: their
`.test.tsx`.

**Tests first:** add and remove at once and moved back on refusal; `LINK_CYCLE` shows the path's titles; Finish anyway for the
lead with a required reason shown afterwards without edit or delete; a member told who may; a guest sees and adds nothing.
**Size:** M.

**Commit:** `feat(web): link items in the panel, and finish over a blocker when the lead decides`

### Task G2.6: Blocked, on every row

**Files:** `views/tree-view.tsx`, `parts/board-card.tsx`, `item-panel.tsx` (sub-item lines), Create `parts/blocked-chip.tsx`
(tooltip: the first open blocker's key and title, "and *n* more"), `project-head.tsx` (Filter → Blocked with its count),
`views/more-filters.tsx` (blocked), `project-screen.tsx` (a refused finish: toast and inline banner, design §6.29), the
catalogues. Test: their `.test.tsx`.

**Tests first:** finishing a blocker unblocks its dependants at once; a refused finish moves back with both sentences; the filter
count equals the chips. **Size:** M.

**Commit:** `feat(web): see what is blocked wherever it is drawn, and why a finish was refused`

### Task G2.7: The dashboard's blocked items

**Files:** `overview.ts` (`detail=dashboard` gains the blocked counts per project and the blocked items due first),
`overview-dashboard.tsx` (the widget, without chains until G5.4; Weekly review's blocked count). Test: their tests. **Size:** S–M.

**Commit:** `feat(web): the dashboard shows what is blocked`

### Task G2.8 (was 4.10): Tenancy, budgets and mutations for the links' routes

**Order:** After Tasks G2.2–G2.6.

**Files:** `apps/api/src/testing/cross-tenant.ts` (every route of G2), `http/budget.integration.test.ts`,
`apps/api/src/cli/budget-latency.ts` (a link write on the volume graph), `scripts/mutations/api-projects.ts`. Test:
`cross-tenant.test.ts`, `entitlement.integration.test.ts`, `modules-off.integration.test.ts`.

**Tests first:** `cross-tenant.test.ts` fails naming each unclassified route; then green.

**Commit:** `test(projects): hold links to their tenant and their budget`

**Amended 2026-12-01:** links' routes only; time's are G3.9. **Size:** S.

### Task G2.9: The preview's world for dependencies

**Files:** `apps/api/src/testing/preview/projects.ts`, `work-items.ts`, `summary.ts` (links across projects, a chain of three, an
overdue blocker in another project, a blocked stage). Test: `preview/projects.test.ts` (no cycle in the seeded wait graph).
**Size:** S.

**Commit:** `test(projects): seed blocked chains across projects for the preview`

### Task G2.10: Verify G2, measured

- Side by side with the design's panel, rows, cards and refusals, light then dark.
- The performance pass: List and Board scroll with chips on 5 000 items; the panel with fifty links; a link write's cycle walk on
  the volume graph (design §6.23); the snapshot with links.
- A blocked-chain path in `projects-work.e2e.ts`; axe and visual light and dark; `links.concurrency` and the M3 suites; mutations
  `projects-link-walk-skips-the-parent-edge`, `projects-link-write-skips-the-workspace-lock`, `projects-link-walk-carries-paths`,
  `projects-blocked-check-skipped`.
- **Edge cases reported:** two links racing to close a cycle; a blocker finished while its dependant is finished; a cycle
  through a parent; the member overriding; a blocker in an archived project; Turkish refusals.

**Size:** M.

### Task G2.polish: The polish round, and the owner's word

As the pipeline's step 4, on G2's screens. **Size:** M.

---

## G3 — Time

**Goal.** Every item has its estimate, its logged time by hand or by timer, and its remaining; parents, stages and the project roll
them up; another person's entries are read as the workspace's permission says (design §6.13, §6.14, §6.30).

**What the owner can click.** The List's "Logged / est."; the panel's Time: start the timer (the pulsing dot), stop it (under 30
seconds nothing; else "Logged *n* m … Edit"), the entries with faces, Log time by hand, Logged / Estimate / Remaining; the row's
clock and T; the head's "41 % by estimate"; a parent's "sub-items add to 6h"; Settings → Access → Roles: raise who reads entries
to admins, sign in as a member and see only totals; a forgotten timer asking for its minutes; the dashboard's workload.

**Closes:** A1, A2, A4, A8, A20, A35, A38; B3, B15.

### Task G3.1: Time and its data hooks

**Order:** First of G3. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0020_projects_time.sql` (`logged_minutes` and its check, `time_entry_source`,
`time_entries`, `work_item_timers`, design §6.18). Modify `module.ts` (hooks; member left removes the timer), `testing.ts`,
`export.ts`, `personal-export.ts`, `packages/db/src/{table-owners,table-lifecycle,schema}.ts`, `schema.ts`, `docs/SCHEMA.md`,
`docs/DATA.md`. Test: as G2.1.

**Tests first:** an entry of 0 or 1 441 minutes, a second timer for one person: refused by the database; deleting an item removes
its entries and timer; the purge empties both; member left removes the timer. **Size:** M.

**Commit:** `feat(db): add time entries and timers, with their data hooks`

### Task G3.2: Permissions a workspace adjusts

**Order:** Parallel with G3.1; its own migration number in the main set, never at once with another migration.

**Files:** Create the main set's migration after `0138` (`workspace_permission_settings`, design §6.30), modify
`apps/api/src/platform/module-kit/{manifest,permissions}.ts` (`adjustable`; `holds(role, name, workspace)`), the projects manifest
(`projects.read-time-entries` member, adjustable; `projects.report-time` admin, adjustable; `projects.manage-time` admin),
Settings → Access → Roles (`apps/web/src/features/settings/access/roles.tsx`: a row per adjustable permission in the module's
words), audit `workspace.permission_changed`, the workspace's hooks, a decision amending D-265, `docs/MODULES.md` §2, the
catalogues. Test: `permissions.test.ts`, `permission-emissions.test.ts`, an integration suite per role, `access.test.tsx`.

**Tests first:** the declared default with no row; a raised lowest role refusing a member; a lead holding the permission in their
project only; a guest none; only owners and admins change it; the change on the trail; a module not run has no row to show.
**Size:** L (a core change). **The owner's answer to design §12 question 15 may widen it** (custom roles, per project).

**Commit:** `feat(api): a workspace sets who holds a module's adjustable permission`

### Task G3.3 (was 4.4): Dates, estimates and rollups

**Order:** After Task G2.4 (both touch `list.ts` and `snapshot.ts`).

**Files:** Create `packages/types/src/projects-rollup.ts` (`rollup(nodes)`: progress by estimate or count with its basis; span
and "ends after its due"; estimate beside the own guess; logged; remaining over leaves only, design §6.14),
`packages/types/src/projects-duration.ts` (parse and format minutes in English and Turkish). Modify `place.ts` (`startsOn`,
`estimateMinutes`, `remainingMinutes` on make and change; a new estimate clears a set remaining), `list.ts` (rows and filters
of design §6.20; `order=start`), `packages/types/src/projects.ts`, `docs/API.md`. Test: `projects-rollup.test.ts`,
`projects-duration.test.ts`, `http/work-items.integration.test.ts`.

**Tests first:** progress by estimate with two unestimated leaves said; by count with none estimated; a 40 h task over 38 h of
sub-tasks has 38 h remaining; a done leaf's remaining 0; span over three levels; "ends after its due"; `"1 sa 30 dk"`,
`"1.5h"`, `"90m"`, `"1h30"` → 90, `"abc"` and `"-1h"` refused; a due before a start → `400`.

**Commit:** `feat(projects): roll estimates, logged time and remaining up through the tree`

**Amended 2026-12-01:** start and estimate on items were built in M3 (`projects/0006`); the duration parser moves from
`apps/web/src/features/projects/estimate.ts` into `packages/types/src/projects-duration.ts`; the web part of old 4.8 joins here:
the head's "*n* % by estimate", the stage headings and a parent's "sub-items add to *n*h" read `rollup()` from the snapshot.
**Size:** M.

### Task G3.4 (was 4.5): Time entries

**Order:** After Tasks G3.1–G3.3.

**Files:** Create `apps/api/src/features/projects/time-entries.ts`, `http/time-entries.ts` (each write locks the item `FOR NO
KEY UPDATE`, then the entry; `logged_minutes` changed in the same transaction; the 24-hour day on writes and edits; an archived
project refused; `workedOn` at most a day ahead). Modify `module.ts` (routes; permission `projects.manage-time`; audit
`time_entry.created`, `.updated`, `.deleted`), `work-items.ts` (deleting an item whose branch holds another person's time needs
the lead or `projects.delete-any`; the trail records minutes per person), `snapshot.ts`, `packages/types/src/{projects,api}.ts`
(`TIME_ENTRY_NOT_FOUND`, `TIME_ENTRIES_LIMIT`), `cross-tenant.ts`, `docs/API.md`. Test: `http/time-entries.integration.test.ts`.

**Tests first:** log for oneself; for another as a member → `403`, as the lead → `201` naming both people; a day over 24 hours on
a write and on an edit → `400`; tomorrow allowed, the day after → `400`; an archived project's item → `400`; a done item takes
time; a member reading a colleague's entries → `403`, the item's total visible; `logged_minutes` equals `sum(minutes)` after
create, edit, delete and an item move; the 1 001st entry → `409`; the trail has minutes but never the note; deleting an item
holding a colleague's time as its creator → `403`, as the lead → `204`.

**Commit:** `feat(projects): log time on an item, and correct it, with the planning privacy of the design`

**Amended 2026-12-01 (decision 17):** reading another person's entries asks `projects.read-time-entries` (or the lead), a person's
days and per-person totals `projects.report-time` (or the lead for the project); a guest logs nothing and reads totals only; the
snapshot carries `loggedMinutes`, hashed. The test "a member reading a colleague's entries → `403`" becomes: allowed by default,
`403` once the workspace raises the permission. **Size:** L.

### Task G3.5 (was 4.6): The timer

**Order:** After Task G3.4.

**Files:** Create `apps/api/src/features/projects/timer.ts`, `http/timer.ts` (the lock order of design §6.13: timer row read
without a lock, items locked by id, timer row locked and re-read). Modify `module.ts`, `packages/types/src/projects.ts`
(`TIMER_TOO_LONG`). Test: `timer.test.ts` (rounding, the 12-hour bound, the day), `http/timer.integration.test.ts`,
`http/timer.concurrency.integration.test.ts`.

**Tests first:** stop after 29 seconds → no entry, said; after 31 seconds → 1 minute; after 29 min 40 s → 30; on the start day
across midnight; a start while another runs → the other's entry in the answer; a start over a 13-hour timer → `409
TIMER_TOO_LONG`; a stop refused by the day's 24 hours leaves the timer stopped and asks for minutes; stop twice → one entry;
`startedOn` two days off → `400`; `GET timer` is the caller's only. Concurrency: fifty rounds of a stop racing the item's delete,
no deadlock.

**Commit:** `feat(projects): time an item with a timer that never logs hours nobody confirmed`

**Size:** M–L.

### Task G3.6: Time in the panel

**Order:** After G3.4 and G3.5.

**Files:** Create `apps/web/src/features/projects/item-time.tsx` (design §6.30: the timer box, its running state and pulsing dot,
Stop and log, the stop's toasts with Edit, the forgotten timer's prompt prefilled with 12 h, Logged / Estimate / Remaining,
remaining editable, the entries as the permission allows, "*n* h logged by others", Log time), `item-panel.tsx`,
`projects-sidebar.tsx` (the running timer's line with Stop, and the forgotten timer's dialog, design §6.30), the catalogues.
Test: `item-time.test.tsx`, `apps/web/e2e/projects-time.e2e.ts`.

**Tests first:** log "1 sa 30 dk"; a stop at 29 s says nothing logged; at 31 s one minute; the timer survives a reload; 14 h
prompts; 23:50 to 00:20 in `Europe/Istanbul` with Playwright's clock logs on the first day; a member without the permission sees
the line, not the entries; the dot still under reduced motion. **Size:** L.

**Commit:** `feat(web): time an item and log by hand in its panel`

### Task G3.7: Time on the rows

**Files:** `views/tree-view.tsx` (the column "Logged / est.": a leaf's own, a parent's rollup, "—"; the quick action Start timer,
running drawn on its row), `parts/item-menu.tsx` (Start timer), `keys.ts` (T), the catalogues. Test: their tests. **Size:** M.

**Commit:** `feat(web): see logged time against the estimate on every row, and start a timer from it`

### Task G3.8: Workload, and the dashboard's widget

**Order:** After G3.4. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0021_projects_workload_index.sql` (`-- purlay: no-transaction`, design §6.18's
workload index), `packages/types/src/projects-workload.ts`, `apps/api/src/features/projects/workload.ts`, `http/workload.ts`
(old 6.4's API), `overview-dashboard.tsx` (workload per person, as the dashboard's specification draws it), `cross-tenant.ts`,
`docs/API.md`. Test: `projects-workload.test.ts`, `http/workload.integration.test.ts`, the widget's test.

**Tests first:** old 6.4's (16 h over two working weeks puts 8 h in each; a weekend-only span counts the next working day; weeks
from Monday in US English too; no `time_entries` row read); every member may open it; a guest sees it as a member does or not at
all, as design §6.30 says. **Size:** L.

**Commit:** `feat(projects): spread each person's remaining work over the coming weeks, and show it on the dashboard`

### Task G3.9: Tenancy, latency and mutations for time

**Files:** `cross-tenant.ts` (time entries, timer, workload), `http/budget.integration.test.ts`, `budget-latency.ts` (an entry write
and a timer stop), `scripts/mutations/api-projects.ts` (`projects-logged-minutes-not-updated`, `projects-time-permission-ignored`).
**Size:** S.

**Commit:** `test(projects): hold time and timers to their tenant and their latency`

### Task G3.10: The preview's world for time

**Files:** `apps/api/src/testing/preview/projects.ts`, `work-items.ts`, `summary.ts` (estimates on most leaves, a month of entries
for four people, a timer on the owner's own account started fourteen hours before the seed runs). Test: every day within its 24
hours; `logged_minutes` equal to the entries' sums. **Size:** S.

**Commit:** `test(projects): seed estimates, a month of time and a forgotten timer in the preview`

### Task G3.11: Verify G3, measured

- Side by side with the design's Time section, the List's column, the head's progress, light then dark.
- The performance pass: List scroll with the new column; the panel with a thousand entries; the timer's second-by-second redraw
  costing no long task; a stop's next frame; the dashboard with workload.
- `projects-time.e2e.ts`; axe and visual; `timer.concurrency`; mutations; the gates of G1.16.
- **Edge cases reported:** a 25-hour day; "abc" as a duration; `startedOn` two days off; Log time double-clicked; Start pressed
  twice; the database stopped during a stop (no entry, the timer still running); a member, a lead, an admin and a guest reading
  entries before and after the workspace raises the permission; Turkish durations.

**Size:** M.

### Task G3.polish: The polish round, and the owner's word

As the pipeline's step 4. **Size:** M.

---

## G4 — My work, and an item's history

**Goal.** My work is whole (blocked, remaining, timer, done lately), and an item's Activity shows what happened to it between its
comments (design §6.32).

**What the owner can click.** My work's rows with their Blocked chip, remaining and timer; *Done lately*; an item's Activity: "…
moved this to In review · Nov 27" between comments; the dashboard's recent activity.

**Closes:** A3 (whole), A28.

### Task G4.1: Item events

**Order:** First of G4. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0022_projects_item_events.sql` (design §6.32). Modify `place.ts`, `gate.ts`,
`move.ts` (each change writes its event beside its trail entry, in its transaction), the hooks (erasure, purge, export, personal
export, `seedLifecycle`), `packages/db/src/{table-owners,table-lifecycle,schema}.ts`, `docs/{SCHEMA,DATA}.md`. Test:
`projects-migration.integration.test.ts`, `http/work-items.integration.test.ts`, `module-lifecycle.integration.test.ts`.

**Tests first:** one event per status, assignee, due, priority and move change; none for a reorder, a comment or a make; a bulk
change one per item; a refused change none; a removed status still read by its stored name; the trail and the events agree.
Mutation `projects-event-not-written`. **Size:** M–L.

**Commit:** `feat(projects): keep an item's history of changes`

### Task G4.2: An item's activity

**Files:** `apps/api/src/features/projects/activity.ts`, `http/activity.ts` (`GET work-items/:itemId/activity?before=`, design
§6.32), `packages/types/src/projects.ts`, `cross-tenant.ts`, `docs/API.md`. Test: `http/activity.integration.test.ts`.

**Tests first:** comments and events interleaved by time and id; a page edge between two rows of one instant; a foreign item
`404`; a guest reads it. **Size:** M.

**Commit:** `feat(projects): read an item's comments and changes as one activity`

### Task G4.3: Activity in the panel

**Files:** `item-comments.tsx` (events between comments, as drawn: status glyph, name, what, day), the catalogues. Test:
`item-comments.test.tsx`. **Size:** M.

**Commit:** `feat(web): an item's activity shows what changed between its comments`

### Task G4.4: My work, whole

**Order:** After G2.6, G3.7 and G1.5.

**Files:** `my-work-screen.tsx` (each row's Blocked chip, remaining and timer; *Done lately*: my items finished since the start of
my day 14 days ago, sent as an instant), the catalogues. Test: `my-work-screen.test.tsx`.

**Tests first:** a blocked item says by what (the keyset rows' first blocker, design §6.29); the timer starts and stops from the row; an item finished 13 days 23 hours ago in the
viewer's zone listed, 14 days 1 hour not. **Size:** M.

**Commit:** `feat(web): see my work across projects with what blocks it and the time left`

### Task G4.5: The dashboard's recent activity

**Files:** `apps/api/src/features/projects/activity.ts` (the workspace's recent events, keyset, by `(workspace_id, created_at,
id)` — an index in G4.1's file if the measurement asks for it), `overview-dashboard.tsx` (the widget). Test: their tests. **Size:** M.

**Commit:** `feat(web): the dashboard shows what changed lately`

### Task G4.6: The preview's world for history

**Files:** the preview's projects (a week of changes by four people). **Size:** S.

**Commit:** `test(projects): seed a week of changes for the preview`

### Task G4.7: Verify G4, measured

Side by side (panel Activity, My work, the dashboard's widget), light then dark; the performance pass (My work's scroll with
chips and timers; the panel's activity of a thousand rows); e2e; axe and visual; **edge cases reported:** My work's *Today* at
23:30 and 00:30 local; *Done lately* at its edge; an erased actor's events; a double click on a status change writing one event.

**Size:** M.

### Task G4.polish: The polish round, and the owner's word

**Size:** M.

---

## G5 — Health says why

**Goal.** The Overview, the dashboard, the sidebar and the head say "Waiting on a late item" and "Short of time" with their Why,
and an On-track row its muted "Waiting on …" (design §6.15, §6.31).

**What the owner can click.** The dashboard's Needs attention and the Table: a row *At risk* "Waiting on a late item" with
"*item* waits on *blocker* (*project*), 5 days late"; a row "Short of time" with the hours said; an *On track* row's muted
"Waiting on …"; the same health on the sidebar's mark and the project's head; the blocked widget following a chain; Turkish.

**Closes:** A9, A10, A36; B19.

### Task G5.1 (was 6.1): Health, widened, timed where it is written

**Order:** First of G5.

**Files:** Modify `packages/types/src/projects-health.ts` (inputs of design §6.15; rules `blocked_by_late` and `short_of_time`
in their places; `cause` by the pick rule; `WORKDAY_MINUTES`, `workingDays`), `apps/api/src/features/projects/overview.ts` (the
two depths: health and reason with the two complete cross-project reads — no-project and archived blockers counted —, and
`detail=cause` adding the chains for the twenty blocked items per project whose first blocker is due earliest; `ETag`),
`packages/types/src/projects.ts` (`OverviewRow.cause`, the new reason codes), `apps/web/src/features/projects/health.tsx`,
`apps/api/src/cli/budget-latency.ts` (`HOT_PATHS.projects` times both depths on the volume world with chat busy, and its
baseline), `apps/api/src/cli/budget-latency.test.ts`, `projects-volume.ts` (500 projects, 50 000 items, a third with stages,
blocked chains). Test: `projects-health.test.ts`, `overview.test.ts`, `http/overview.integration.test.ts`,
`http/overview-volume.integration.test.ts`.

**Tests first:** an in-project overdue blocker gives `items_overdue` with a `cause`, not `blocked_by_late`; a cross-project one
gives `blocked_by_late` with names; a no-project blocker and an archived project's blocker count; 62 h for one person with five
working days → `short_of_time`; a parent's own estimate never added to its leaves'; unestimated items never counted as zero;
*Late* never set by an estimate; thirty blocked items with the overdue cross-project one last by every other order is still
`blocked_by_late`; both depths within design §6.23 on the volume world with their `EXPLAIN`; `304` when nothing changed.
Mutation `projects-health-short-of-time-convicts`.

**Commit:** `feat(projects): health sees blocked work and the time left, and says what holds a project`

**Amended 2026-12-01:** split in two: G5.1 is the pure function (`projects-health.ts`, its inputs, the two rules, `cause`,
`WORKDAY_MINUTES`, `workingDays`) and its unit tests; G5.2 is the route and its volume timing. **Size:** M.

**Amended 2026-12-03 (owner, from the dashboard v1.6 review):** overdue *volume* makes a project Late. Today only a stage's or
the project's own missed date does; a project with 221 items 14 days late read At risk. G5.1 designs the rule (how many items, or
how many days late, turn At risk into Late, and the reason's words), with its tests first; nothing changes before then.

### Task G5.2: The overview's two depths, timed

**Order:** After G5.1.

**Files:** `overview.ts` (the two complete cross-project reads, `detail=cause` with the chains, `ETag`), `budget-latency.ts`,
`projects-volume.ts` (500 projects, 50 000 items, blocked chains), as old 6.1 lists. Test: `http/overview.integration.test.ts`,
`http/overview-volume.integration.test.ts`.

**Tests first:** old 6.1's route cases; both depths within design §6.23 on the volume world with their `EXPLAIN`; `304` when
nothing changed. **Size:** L.

**Commit:** `perf(projects): the overview reads blocked work and the time left within its budget`

### Task G5.3: The words, everywhere health is drawn

**Files:** `health.tsx`, `health-words.ts`, `overview-table.tsx`, `overview-dashboard.tsx` (Needs attention), `project-head.tsx`,
`projects-sidebar.tsx`, the catalogues (old 6.2's reasons and cause). Test: `health-words.test.ts`, `overview-screen.test.tsx`.

**Tests first:** each reason and cause in both languages; "via 2 more"; an archived blocker named; the muted cause on On track,
never a warning colour. **Size:** M.

**Commit:** `feat(web): health says what holds a project, in plain words`

### Task G5.4: The dashboard's blocker chains

**Files:** `overview-dashboard.tsx` (the chains in the blocked widget). **Size:** S–M.

**Commit:** `feat(web): the dashboard follows a blocked item to what holds it`

### Task G5.5: The preview's world for health

**Files:** the preview's projects (a project in each new reason, an On-track project with a chain). **Size:** S.

**Commit:** `test(projects): seed every reason of health for the preview`

### Task G5.6: Verify G5, measured

Side by side (Overview table and dashboard, sidebar, head), light then dark; the performance pass (the dashboard and the Table at
500 projects); `projects-overview.e2e.ts` (23:30 and 00:30 in Istanbul, Honolulu and Auckland); every row's health compared with
`projectHealth` run on `psql` rows; mutation `projects-health-short-of-time-convicts`.

**Size:** M.

### Task G5.polish: The polish round, and the owner's word

**Size:** M.

---

## G6 — The conversation link, and templates

**Goal.** A project shows its conversation and opens it; New project offers Event and Blank, Staged delivery spreads its stages
between start and due; a project is saved as a template (design §6.9, §6.33).

**What the owner can click.** A project's head "# *channel*" and its menu's Open conversation (Set conversation… where none);
New project's four cards — Event with a due date, its stages counted back; Staged delivery's stages spread to a due date three
months out; Blank — and **Save as template** as an admin, then a new project from it; chat stopped: no link, nothing broken.

**Closes:** A13, A14, A15, A31; B9, B12.

### Task G6.1 (was 7.1): Chat names projects as an optional partner

**Files:** Modify `apps/api/src/features/chat/module.ts` (`optional: ['projects']`, `uses: ['projects.records']`,
`consumes: ['projects.item-status-changed']`, `degrades: { projects: 'no message becomes an item, nothing has a conversation, no status line is posted' }`);
create `apps/api/src/features/chat/degradation.testing.ts` (the scenario: with projects out of the world,
`resolveRef` of a saved item reference is `unavailable` and `record-conversations` answers `404 ROUTE_NOT_FOUND`).
Test: `apps/api/src/degradation.test.ts`, `apps/api/src/platform/module-kit/registry.test.ts`.

- [ ] **Step 1:** Change chat's manifest.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/degradation.test.ts apps/api/src/platform/module-kit/registry.test.ts`. Expected: FAIL (an edge without a scenario).
- [ ] **Step 3: Write** the scenario.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chat): name projects as an optional partner and say what chat does without it`

**Size:** S.

### Task G6.2 (was 7.2): Chat's table of conversations

**Order:** Not parallel with another migration task.

**Files:** Create `packages/db/migrations/chat/0023_record_conversations.sql` (`record_conversations`: `workspace_id`, `module`,
`record_type`, `record_id` with no key to projects (D-291 §3), `channel_id` key to `channels` cascade, `root_message_id`
nullable, unique on `(workspace_id, module, record_type, record_id)`; and `messages_event_known` widened with
`work_item_status`, added `NOT VALID` then validated, the existing kinds kept), modify `packages/db/src/{table-owners,table-lifecycle}.ts`,
`apps/api/src/features/chat/schema.ts`, `docs/SCHEMA.md` (§6.4 metadata shapes and §12), `docs/DATA.md`. Test:
`packages/db/src/migration-cells.integration.test.ts`, a new case in `packages/db/src/upgrade.integration.test.ts`.

- [ ] **Step 1: Back up, restore, compare** as in Task 1.4 Step 1.
- [ ] **Step 2: Write failing tests:** a message with `metadata.kind = 'work_item_status'` is refused before and accepted
  after; an existing GitHub `issues` event message stays valid; the table is purged and exported with chat's.
- [ ] **Step 3: Run** `bun --no-env-file --env-file=.env.test test packages/db/src/upgrade.integration.test.ts packages/db/src/migration-cells.integration.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement**, `bun run db:check`, and run the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): keep which chat conversation belongs to a record of another module`

**Size:** M.

### Task G6.3 (was 7.3): The conversation routes

**Files:** Create `apps/api/src/features/chat/record-conversations.ts`, `apps/api/src/features/chat/http/record-conversations.ts`
(`PUT`/`DELETE /api/workspaces/:workspaceId/record-conversations` for a project's channel; `POST` for an item's thread, made
lazily with a root event message "Item: <title>" in the project's channel or the one the person picks, or with an existing
message as root); modify chat's routes and manifest `routes`, `apps/api/src/testing/cross-tenant.ts`, `docs/API.md`.
Test: `apps/api/src/features/chat/http/record-conversations.integration.test.ts`,
`apps/api/src/ingress/http/channel-visibility.integration.test.ts`.

- [ ] **Step 1: Write failing tests:** a member not in the channel → `404`; a second `POST` for the same item returns the
  same thread (no second root message); an item of another workspace → `404`; projects not run, stopped, or not granted →
  `404 ROUTE_NOT_FOUND`, the same body as an unknown path; a message the caller cannot see → `404`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/chat/http/record-conversations.integration.test.ts apps/api/src/ingress/http/channel-visibility.integration.test.ts apps/api/src/testing/cross-tenant.test.ts`. Expected: FAIL (routes not served).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chat): give a project a channel and an item a thread`
**Amended 2026-12-01:** the project's channel (`PUT`/`DELETE`) is what G6.5 uses; the item's thread (`POST`) is built and tested
here and drawn in G8.2. The head's read is `GET record-conversations?module=projects&recordType=project&recordId=`, answering
the channel, `{ hidden: true }` for one the caller is not in, or `null` (design §6.33); tested in both worlds.

**Size:** L.

### Task G6.4 (was 7.5): The second world of degradation

**Files:** Modify `apps/api/src/testing/degradation.ts` and `apps/api/src/degradation.test.ts` (each scenario runs twice: the
partner left out of the build, and the partner run but not granted to the workspace), `docs/MODULES.md` §8 and §10 (the row
"a partner that runs but is not granted" turns to built). Mutation `degradation-skips-the-ungranted-world`.

- [ ] **Step 1: Write the failing test:** chat's scenario run with projects in the build but not granted to the workspace.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/degradation.test.ts apps/api/src/testing/degradation.test.ts`. Expected: FAIL (one world only).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same and `bun run mutate --changed=origin/main`. Expected: PASS, the mutation caught.
- [ ] **Step 5: Commit** `test(modules): run each degradation scenario with the partner withheld from the workspace`

**Size:** M.

### Task G6.5: The conversation in the project's head

**Order:** After G6.3.

**Files:** `project-head.tsx` ("# *channel*", "a private channel"), `project-screen.tsx` (Open conversation; Set conversation…
with a channel picker read from chat's routes by name, never importing chat), the catalogues. Test: their `.test.tsx`,
`apps/web/e2e/projects-chat.e2e.ts`.

**Tests first:** the link absent where chat is not run; Open conversation opens chat's channel route; a private channel the viewer
is not in reads as such and opens nothing; a guest cannot set it. **Size:** M.

**Commit:** `feat(web): a project shows its conversation and opens it`

### Task G6.6: Templates of version 3

**Files:** `packages/types/src/projects.ts` (`dates`, `spanDays`), `template-copy.ts` (`spread`, `before_due`),
`shipped-templates.ts` (Staged delivery `spread`), `templateDefinitionProblems`, `new-project-dialog.tsx` (the footnote true; the
preview's dates). Test: `template-copy.test.ts`, `shipped-templates.test.ts`.

**Tests first:** spread over 30 and 300 days rounded to whole days; spread without a due date reads `from_start`; `before_due`
without a due date refused; a date before the start set on the start and said; versions 1 and 2 read as before. **Size:** M–L.

**Commit:** `feat(projects): template dates spread between start and due, or counted back from the day`

### Task G6.7: The Event template

**Files:** `shipped-templates.ts` (Event, design §6.33), `new-project-dialog.tsx` (the fourth card), the catalogues. Test:
`shipped-templates.test.ts`, `new-project-dialog.test.tsx`. **Size:** M.

**Commit:** `feat(projects): an event template whose stages count back from the day`

### Task G6.8 (was 5.10): Save as template, and the workspace's templates

**Order:** After Task G2.2 (templates carry links) and G6.6.

**Files:** Create `apps/api/src/features/projects/templates.ts`, `http/templates.ts` (save from a project: three levels, start
and due offsets, estimates, links inside the project; list; rename; delete), `apps/web/src/features/projects/templates-page.tsx`
(settings, admins); modify `module.ts` (permission `projects.manage-templates`; audit `template.created`, `template.deleted`;
routes), `new-project-dialog.tsx`, `project-screen.tsx` (**Save as template**), `cross-tenant.ts`, `docs/API.md`. Test:
`templates.test.ts`, `http/templates.integration.test.ts`, their `.test.tsx`.

**Tests first:** undated without a start; the 51st → `409 TEMPLATES_LIMIT`; 301 items → `400`; a member saving → `403`; a shipped
template cannot be renamed; editing the template leaves an earlier project's rows identical (a digest); a link to another
project's item left out and said.

**Commit:** `feat(projects): save a project as a template, and curate the workspace's templates`

**Amended 2026-12-01:** split: G6.8 is the API (save from a project, list, rename, delete; dates as design §6.33 says); G6.9 the
project menu's **Save as template** and the admins' templates page. **Size:** L.

### Task G6.9: Save as template, in the web

**Order:** After G6.8.

**Files:** `project-screen.tsx` (the menu item, for `projects.manage-templates` only), Create `save-template-dialog.tsx`,
`apps/web/src/features/projects/templates-page.tsx` (settings, admins), `new-project-dialog.tsx` (the workspace's templates), the
catalogues. Test: their `.test.tsx`. **Size:** M.

**Commit:** `feat(web): save a project as a template, and curate the workspace's templates`

### Task G6.10: The preview's world for G6

**Files:** the preview's projects (a project with its channel, an Event project, a workspace template). **Size:** S.

### Task G6.11: Verify G6, measured

Side by side (head, project menu, New project with four cards and the save dialog), light then dark; the performance pass (New
project's first opening); `projects-chat.e2e.ts` (link part); both worlds of degradation; **edge cases reported:** a private
channel; chat suspended (`bun run module:suspend chat --reason "test" --force`); a 64 KiB template; a member saving a template;
a Turkish template name; the event day before the start.

**Size:** M.

### Task G6.polish: The polish round, and the owner's word

**Size:** M.

---

## G7 — Planning views beyond the design

**Goal.** What the design marks "Soon" and the planning tools it does not draw: stages in the screen, the critical path, the
Timeline, the Calendar, saved views, the Workload screen, the portfolio timeline, a person's own days. **Whether G7 ships in
this release is the owner's** (design §12 question 17); unless the owner says otherwise it is built here, before G8 and G9. Its
screens go through the same pipeline, the design for each drawn and approved first.

**What the owner can click.** The seeded delivery project's **Timeline**: stages as summary bars, arrows, the critical path; drag
a bar and its ends; zoom; **Calendar**; save and share a view; the **Workload** screen with one person at 140 %; the portfolio
timeline; one's own days; the 5 000-item project's Timeline scrolled and zoomed.

### Task G7.1 (was 5.1): Stages in the screen

**Order:** First of G7.

**Files:** Modify `project-screen.tsx` (the current stage, its progress and its dates in the header; a stage strip above the
views), `views/list-view.tsx` (a stage row shows its gate: "3 open, closes by Ayşe"), `item-panel.tsx` (**Close stage** for the
gatekeeper, its refusal with the open count and a link to them), the catalogues. Test: their `.test.tsx`.

**Tests first:** the strip marks the current stage by design §6.4's rule; a stage that ends after its due is flagged; the
gatekeeper sees **Close stage**, others see who closes it; a refusal moves back and lists the open items.

**Commit:** `feat(web): see a project's stages, their gates and their progress`

**Size:** M.

### Task G7.2 (was 5.2): The critical path

**Order:** Parallel with Task G7.1.

**Files:** Create `packages/types/src/projects-critical-path.ts` (`criticalPath(items, links)` as design §6.17 defines it,
linear; items without a span listed apart). Modify `snapshot.ts` (items of other projects that a link reaches, with their dates
only). Test: `projects-critical-path.test.ts` (a ten-item fixture computed by hand; ties by id; an isolated item; a chain through
a parent), `http/snapshot.integration.test.ts`.

**Commit:** `feat(projects): find a project's critical path from its dated chains`

**Size:** M.

### Task G7.3 (was 5.3): How the Timeline is drawn — a measured spike

**Order:** Before Tasks 5.4–5.6.

**Files:** Create `docs/spikes/timeline-rendering.md` (DOM rows with positioned bars, SVG, and canvas compared on the 5 000-item
project with its links: frame time while scrolling and zooming, memory, how arrows to rows outside the window are drawn, how a
screen reader reads bars, how a drag is hit-tested; the choice and why). Throwaway code stays in the scratch directory.

**Commit:** `docs(spikes): measure how a five-thousand-row timeline is drawn`

**Size:** M.

### Task G7.4 (was 5.4): The Timeline: grid and bars

**Order:** After Task G7.3.

**Files:** Create `views/timeline-view.tsx` and its grid (rows as the tree in `windowed-rows`; days, weeks or months windowed
horizontally; bars, summary bars of parents, hatched "assumed" bars; the today line; a skeleton of bar lanes; zoom animated
on `transform`), its entry in `ITEM_VIEWS`, `scripts/budget-web.ts`. Test: `timeline-view.test.tsx`.

**Tests first:** bars at their dates in three zones; an item with a due date and an estimate but no start drawn hatched; the
undated listed apart; bars have names for a screen reader ("Install, 2 Dec to 9 Dec"); 5 000 rows mount only the window in both
directions.

**Commit:** `feat(web): see a project's items on a timeline`

**Amended 2026-12-01:** no chunk bound in `scripts/budget-web.ts` (D-370); the size is reported.

**Size:** L.

### Task G7.5 (was 5.5): The Timeline: arrows, critical path and flags

**Order:** After Task G7.4.

**Files:** `views/timeline-arrows.tsx` (arrows for `blocks` links, including to rows outside the window as the spike chose; the
critical path marked and said in words above the chart; "starts before its blocker is due" flagged). Test: its `.test.tsx`.

**Tests first:** the critical path equals `criticalPath` on the seeded project; a flagged bar says why to a screen reader; arrows
redraw within the frame budget while scrolling.

**Commit:** `feat(web): draw a project's dependencies and critical path on its timeline`

**Size:** M.

### Task G7.6 (was 5.6): The Timeline: dragging bars

**Order:** After Task G7.5.

**Files:** `views/timeline-drag.ts` (pointer events with `setPointerCapture`; the bar or an end moved by `transform` each
animation frame; snapped to days; written once on release through the optimistic helper; Escape cancels; a refused write
moves back), `item-panel.tsx` (the keyboard's way: its date fields). Test: `timeline-drag.test.ts`,
`apps/web/e2e/projects-plan.e2e.ts`.

**Tests first:** dragging an end changes `dueOn` once on release; a due before the start moves back; Escape restores; touch and
mouse both; no layout read during the drag (a performance trace in the e2e).

**Commit:** `feat(web): plan dates by dragging bars on the timeline`

**Size:** L.

### Task G7.7 (was 5.7): Calendar

**Order:** Parallel with Tasks 5.4–5.6.

**Files:** Create `views/calendar-view.tsx` (a month by due date with `due_from`/`due_to` and `order=due` for My work and from
the snapshot for a project; containers marked; "+N" past three; the undated beside; first weekday by language; months slide),
its entry in `ITEM_VIEWS`, `scripts/budget-web.ts` (its size reported, D-370). Test: `calendar-view.test.tsx`.

**Tests first:** four items on a day show three and "+1"; month navigation by keyboard; 31 Dec → 1 Jan in `Europe/Istanbul` and
`Pacific/Auckland` on their own days; a month in the address that is not a month opens the current one.

**Commit:** `feat(web): see a project's items on a month calendar`

**Size:** M.

### Task G7.8 (was 5.8): Saved views in the API

**Order:** After Task G7.1. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0017_projects_saved_views.sql` (with its indexes and the hooks of the table),
`apps/api/src/features/projects/saved-views.ts`, `http/saved-views.ts`; `packages/types/src/projects.ts` (the definition's
schema, `SAVED_VIEW_NOT_FOUND`, `SAVED_VIEWS_LIMIT`); `module.ts` (routes; audit `saved_view.deleted`; hooks); `cross-tenant.ts`;
`docs/{API,SCHEMA,DATA}.md`. Test: `http/saved-views.integration.test.ts`.

**Tests first:** personal by default, invisible to others; shared appears for every member of the project; the 51st personal →
`409`, counted under the workspace's row; a member deletes another's shared view → `403`, the lead → `204` with the trail; a
definition over 4 KiB → `400`.

**Commit:** `feat(projects): save a view of a project's items, and share it with the project`

**Amended 2026-12-01:** the migration is `packages/db/migrations/projects/0023_projects_saved_views.sql`.

**Size:** M.

### Task G7.9 (was 5.9): Saved views in the web

**Order:** After Tasks 5.4 and 5.8.

**Files:** Create `apps/web/src/features/projects/saved-views-menu.tsx`, modify `views/view-tabs.tsx`. Test: their `.test.tsx`.

**Tests first:** a saved view opens the same address; a filter on a deleted status is dropped and said; a shared view's Turkish
name sorts as the locale does.

**Commit:** `feat(web): save, share and open views of a project`

**Size:** M.

### Task G7.10: The Workload screen

**Order:** After G3.8.

**Files:** `apps/web/src/features/projects/workload-screen.tsx` (old 6.4's screen: route `projectsWorkload`, a row per member in
`windowed-rows`, a cell per week, hours and a share of the week, over 100 % in words, unscheduled apart), the sidebar entry if the
design gives it one. Test: `workload-screen.test.tsx`.

**Commit:** `feat(web): see each person's planned load for the coming weeks`

**Size:** M.

### Task G7.11 (was 6.5): The portfolio timeline

**Order:** After Task G7.4.

**Files:** Create `apps/api/src/features/projects/portfolio-timeline.ts`, `http/portfolio-timeline.ts` (`project-timeline`),
`apps/web/src/features/projects/portfolio-timeline.tsx` (on the Timeline's grid), the catalogues, `scripts/budget-web.ts` (its size reported, D-370).
Test: `http/portfolio-timeline.integration.test.ts`, `portfolio-timeline.test.tsx`.

**Tests first:** a bar per non-archived project with its stages; health a word as well as a colour; a project with no dates
listed apart; 500 projects in one answer within budget.

**Commit:** `feat(web): see every project's span and stages on one timeline`

**Size:** L.

### Task G7.12: My time

**Files:** `my-time-screen.tsx` (old 4.9's route `projectsMyTime: '/w/:slug/projects/mine/time'`: one's own days, entries edited
and deleted). Test: its `.test.tsx`.

**Commit:** `feat(web): see and correct my own days`

**Size:** S.

### Task G7.13 (was 6.6): The volume at the limits

**Order:** After Tasks 6.1–6.5.

**Files:** `apps/api/src/features/projects/http/limits-volume.integration.test.ts` (deleting a project at the cap with its
entries, comments and links within the statement timeout; the purge of a workspace at its limits; the snapshot and the overview
together under chat's busy load).

**Commit:** `perf(projects): measure deletes and reads at the workspace limits`

**Size:** M.

### Task G7.14 (was 5.11): The preview's world for planning

**Files:** `apps/api/src/testing/preview/projects.ts` (dated items in every stage, links forming a visible critical path, two
saved views, a workspace template).

**Commit:** `test(projects): seed a planned project for the preview`

**Size:** S.

### Task G7.15: Verify G7, measured

Old 5.12's and 6.8's lists, with the pipeline of "From G0 on": side by side with each view's approved design, light then dark;
the performance pass (Timeline scroll, zoom and bar drag at 5 000 items, its first paint; Workload's scroll; the portfolio
timeline at 500 projects); `projects-plan.e2e.ts`; axe and visual light and dark.

**Size:** M.

### G7 end-to-end verification

- **Happy path** as "What the owner can click"; the critical path compared with a hand computation on the seeded project.
- **Invalid:** a bar dragged so its due falls before its start (moves back); a 64 KiB template.
- **Unauthorized:** the member saving a template; deleting a shared view.
- **Concurrent:** two people dragging one bar (the last answer wins; the other sees "changed by" and the name, design §6.25).
- **Timezone:** offsets add calendar days, the same in every zone; the calendar at month and year ends.
- **Performance:** design §6.23's timeline numbers at 300 and 5 000 items, measured and reported.
- **Narrow and keyboard only:** the timeline scrolls in its region; every date change by the panel's fields.

### Task G7.polish: The polish round, and the owner's word

**Size:** M.

---

## G7b — The dashboard's follow-ups (the owner, 2026-12-02)

**Goal.** What the dashboard's reviewers and four persona testers asked for beyond the first build, all scheduled by the owner. The
first four sit after G7 because they need the saved views and the workload read; the density task rides in G1.

### Task G7b.1: Review notes stored on the server

**Files:** a small `project_review_notes` table in projects' set (one note per project and week, written by who may edit the project),
read and written by two routes; the weekly review's box saves to it and no longer says "saved on this device only". **Tests first:**
the second person sees the first's note; a guest cannot write; an archived project refuses the write. **Size:** S.

### Task G7b.2: Health history and week-on-week change

**Files:** a daily health snapshot per project (one job, one row per project and day, kept 12 months), the KPI strip's "last week"
differences and the small charts the first build leaves as "No history yet". **Tests first:** a restart writes one row a day; a
project made today has no delta, not zero; the numbers equal a recount from the item history. **Size:** M.

### Task G7b.3: An assignee filter on the Overview and its Table

**Files:** a person filter beside Type and Health, in the URL, honoured by the dashboard's numbers, the drill sheet and the exports.
**Tests first:** every number moves together; the subtitle and export name the filter. **Size:** S.

### Task G7b.4: Quick actions in the drill sheet

**Files:** each row of the side list gets Assign to me, Change due date and Mark done, using the item menu of G1.2 and its optimistic
change with Undo. **Tests first:** a change made in the sheet moves the number behind it; a guest sees none. **Size:** M.

### Task G7b.5: An executive digest and a read-only link

**Files:** a weekly digest page of the review mode that a person can copy as text and share as a read-only link that expires (a
core feature, scoped to one project or the Overview, revocable, never listing more than the page shows). **Tests first:** the link
shows only what the page shows; revoked and expired links answer 404. **Size:** M–L. **Decision:** its own, before the work (a link
outside the workspace is new for the core).

---

## G8 — The rest of the chat link, and Projects-only settings

**Goal.** Where chat runs: a message becomes an item, an item has a thread, a status change posts a line in it; a Projects-only
workspace's settings say nothing of channels (design §6.9).

**What the owner can click.** In a channel, a message's menu → **Create item…** → the item opens with its thread; **Discuss in
chat** beside an item's comments; change the status → one line in the thread; stop chat in Administration → Modules: the item
still changes, no line, no error; in the Projects-only preview, every settings page.

### Task G8.1 (was 7.4): Status lines

**Files:** Modify `apps/api/src/features/chat/facts.ts` (or create it if chat has none: the consumer of
`projects.item-status-changed`: where a thread is mapped, post an event reply with `metadata.kind = 'work_item_status'`, the
actor id and the two status names; else `'skipped'`; key on `fact.factId`), chat's module slot `factConsumers`. How a
consumer's posted message reaches open sockets is to be read in `features/chat/integrations/incoming-webhooks.ts`, which
posts messages nobody typed today. Test: `apps/api/src/features/chat/record-conversations-facts.integration.test.ts` with
`publishAndDeliver`.

- [ ] **Step 1: Write failing tests:** one line per change; none without a mapping; a fact delivered twice posts once;
  chat stopped by the administrator → the fact is dropped and counted (design §10 scenario 9); the line reaches an open
  socket of a channel member and no other.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/chat/record-conversations-facts.integration.test.ts`. Expected: FAIL (no consumer of the fact).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chat): post a work item's status change in its thread`

**Size:** M.

### Task G8.2 (was 7.6): The chat link in the web

**Order:** After Tasks G6.3 and G8.1.

**Files:** Modify `apps/web/src/features/chat/messages/message-actions.tsx` (**Create item…** where `useRuns('projects')`, title prefilled with the message's first
line, body empty, the warning when the channel is not public; two calls: `POST work-items`, then `POST record-conversations`,
the second retried on failure with the item kept), `apps/web/src/features/projects/item-panel.tsx` (**Discuss in chat** / **Open thread**, beside the comments,
where `useRuns('chat')`, navigating by the router's route names, never importing chat), `project-screen.tsx`
("Conversation: #channel"). Test: their `.test.tsx` and `apps/web/e2e/projects-chat.e2e.ts`.

- [ ] **Step 1: Write failing tests:** **Create item…** absent where projects is not run; present, prefilled, warning on a
  private channel; one item for a double click; the second call retried keeps the item; **Discuss** absent where chat is
  not run; **Open thread** navigates to chat's thread route.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/chat/messages apps/web/src/features/projects` and `bun run test:e2e -- projects-chat.e2e.ts`. Expected: FAIL (no menu entry, no Discuss).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): turn a message into an item, and discuss an item in chat`
**Amended 2026-12-01:** the head's "Conversation: #channel" is G6.5; this task is **Create item…** and **Discuss in chat** /
**Open thread**.

**Size:** L.

### G8 end-to-end verification (chat link)

Design §10 scenarios 9 and 11 in a browser with the network log open: a private channel's message becomes an item with the
warning; **Discuss** twice opens one thread (`select count(*) from record_conversations` is 1); a status change posts one
line; chat stopped by `bun run module:suspend chat --reason "test" --force` → the item changes, no line, the outbox
ledger shows the fact dropped; resume; a chat-only process and a workspace not granted Projects: no **Create item…**,
`record-conversations` and `project-overview` are `404 ROUTE_NOT_FOUND`, the find reports the source `off`. A double click on
**Create item…** makes one item. The second call failing (database stopped for a moment) leaves the item, and Retry links it.

- **Invalid or oversized:** a message whose first line is longer than 200 characters prefills a title cut at 200 that the
  person can edit; an empty first line (an attachment only) prefills nothing and the field asks for a title.
- **Turkish and Unicode:** a message *Şirket içi İş takibi 🚀* becomes an item with that title; its status line names
  *Yapılıyor* → *Bitti* in the thread.
- **Timezone:** does not apply: status lines carry no date of their own, only the message's timestamp, which chat already
  draws in the viewer's zone.

### Task G8.3 (was 7.7): Settings pages in a Projects-only workspace

**Order:** Before G9; independent of the chat link's tasks.

**Files:** The pages of `apps/web/src/features/settings/pages/` whose words or cards assume chat, each checked in the
projects-only frame and either reworded to speak of work and items or not drawn where the workspace does not run chat:
`data.tsx` (the page's title "Data & retention" and its description "how long it keeps what is said"), `retention.tsx` (the
card, already hidden in M2: the hiding tested here), `export.tsx` and `delete-workspace.tsx` (what they say is exported or
deleted), `members.tsx` and `invitations.tsx` (guests as people given conversations), `notifications.tsx` (the urgent messages
and missed mail cards), `archived-channels.tsx`, `server-channels.tsx`, `integrations.tsx` and `github-issues.tsx` (not drawn
without chat), `audit.tsx` (the channel actions' sentences, still shown for history), and the access roles' channel actions
where they are listed; the catalogues. Setup's "#general" sentence is said in the report and left: setup runs before a session
and does not know the process's modules. Test: their `.test.tsx`, `apps/web/e2e/modules-projects.e2e.ts` (every settings page opened, no chat word, no chat
request).

**Tests first:** in the projects-only frame, `/settings/data` is titled without retention and says nothing of what is said;
the guest pages say nothing of channels; with chat running, each page is as today.

**Commit:** `fix(web): settings speak of work, not channels, where a workspace runs only projects`

**Size:** M.

### Task G8.4: Verify G8

**Order:** Last. The verification above and the Projects-only settings walk of G8.3 on both previews; the performance pass for
the message menu and the item's thread; side by side where a design exists, light then dark.

**Size:** M.

### Task G8.polish: The polish round, and the owner's word

**Size:** M.

### Owner checkpoint (ask before G8)

These were not among the questions answered on 2026-11-30; they shape only the chat link.

1. **Status lines in a chat thread: every status change, or only open↔done?** *Recommended:* every change in the thread (it is
   a thread people chose to open); followers' notices stay on category changes only (design §6.16).
2. **"Discuss in chat" on an item whose project has no channel:** pick a channel each time, or set the project's first?
   *Recommended:* pick a channel; the header offers to set one.
3. **The warning when a private channel's message becomes an item:** *Recommended:* keep the design's sentence.

---

## G8b — Before release: recovery, a daily line, tokens, import (the owner, 2026-12-02)

**Goal.** What three of the four persona reports and the IT reviewer's rollout blocker asked for, scheduled by the owner to land
before G9, each with its own decision first (they change the core or start its first job):

### Task G8b.1: Soft delete — a project trash for 30 days, and Undo for an item

**Files:** a `deleted_at` on `projects` and `work_items` in projects' set (a migration with its undo), the delete routes turning
into a mark, a `GET …/projects?deleted=true` page for the people who may delete, Restore, and the purge of what is older than 30
days by a job; the web's Trash under Archived and an Undo on every item delete's toast. **Tests first:** a deleted project and its
items are found by nobody but the trash; restore brings back items, numbers and keys; the 31st day purges; export and erasure
see the marked rows. **Size:** M–L. **Decision:** reverses D-254's "delete is real" for projects.

### Task G8b.2: A daily "due today / overdue" line in the inbox

**Files:** the first scheduled job of the module (`MODULE-GUIDE.md` §7), one inbox line a day per assignee with what is due today
and what is overdue, never pushed or mailed; its time is the workspace's morning in the person's zone. **Tests first:** one line
a day, none on a day with nothing due, none for a guest who no longer reaches projects; a restart does not send twice.
**Size:** M. **Decision:** amends design §6.21's "no reminders".

### Task G8b.3: Scoped API tokens

**Files:** a core feature: tokens a person or an admin makes, each with its scopes (`projects:read`, `projects:write`), shown
once, hashed at rest, revoked, listed with their last use; the routes asking a token's scope as they ask a session's. **Tests
first:** a token reaches only its scopes and only its workspace; revoked is refused at once; the audit trail names the token.
**Size:** L. **Decision:** its own, before the work; IT's rollout blocker (IT-Y1).

### Task G8b.4: Bulk create and CSV import

**Files:** a bulk create route (up to a page of items in one request, one transaction, inside the write budget) and an import
dialog in New project (a CSV of title, stage, assignee, due date, status) with a preview of what will be made and what is
refused, line by line. **Tests first:** a 500-line file makes 500 items in one call; a bad line is named and nothing is made;
Turkish characters and a byte-order mark read as written. **Size:** L.

### Owner checkpoint (ask before G9)

1. **Is a Projects-only package sold on the shared cloud in this release** (open question 1)? *Recommended:* no; Projects-only
   runs as `MODULES=projects`; a yes starts the work item zero plan first.
2. **Retention for items** in a Projects-only workspace: none (a project is the workspace's record), or a setting?
   *Recommended:* none, as design §6.8; the card stays hidden.
3. **The changelog's Featured card for Projects?** *Recommended:* yes, one card, with the Removed line for Issues.

---

## G9 — Release readiness

**Goal.** Projects is documented, measured, accessible and rehearsed, and `bun run verify` passes.

**What the owner can click.** The changelog entry, `UX.md`'s Projects section, the glossary in both languages; the release
rehearsal restoring a copy; the last polish round's findings and their fixes.

### Task G9.1 (was 8.1): The documents

**Files:** `docs/UX.md` (a Projects section: doors, sidebar, overview and meeting view, project views, the tree, the item
panel, links, time and its privacy, states, keyboard, narrow), `docs/API.md`, `docs/SCHEMA.md`, `docs/DATA.md`,
`docs/GLOSSARY.md` (final rows, English and Turkish; *Issues / Sorunlar* leaves), `docs/MODULES.md` (§8 rows held, §10 steps,
§11 section final), `docs/MODULE-GUIDE.md` if an example still names issues, the decisions (numbers re-checked at rebase,
`bun run decisions:index`), `README.md`.

**Tests first:** `bun run check:docs && bun --no-env-file --env-file=.env.test test scripts/check-docs.test.ts apps/api/src/module-listing.test.ts apps/api/src/testing/module-guide.test.ts`.

**Commit:** `docs(modules): describe Purlay Projects, its screens, its data and its words`

**Size:** M.

### Task G9.2 (was 8.2): The changelog and the deploy notes

**Files:** `docs/changelog/changes.md` (Featured *Projects*; Added; Removed *Issues* with the redirect; Changed: the rail's
doors; the first line of the release notes: **back up before upgrading**, and stop old nodes first, as D-364 says),
`docs/DEPLOY.md` (*Upgrading from a release that ran issues*, checked against what was built; the later migrations are additive
and need no exception). Test: `scripts/changelog.test.ts`.

**Commit:** `docs(changelog): announce Purlay Projects and how to upgrade to it`

**Size:** S.

### Task G9.3: Sizes reported, performance held

**Files:** `scripts/budget-web.ts` (the projects chunks' sizes reported, never a gate, D-370), the latency baselines if a line
moved, the browser gate's figures for every Projects screen (D-369).

**Tests first:** `bun run build:web:mapped && bun run budget:web && bun run budget:api && bun run budget:latency && bun run budget:workspace-cohort && bun run budget:browser`;
the numbers in the commit body.

**Commit:** `perf(projects): report the projects chunks and hold every screen to its frame and load lines`

**Size:** S.

### Task G9.4 (was 8.4): Accessibility and the keyboard

**Order:** Each milestone already ran axe and visual snapshots of its screens in three themes; this task runs the whole set
across the browsers CI runs and fills what is missing.

**Files:** `apps/web/e2e/a11y.e2e.ts` (overview and meeting view, List as tree, Board, Timeline, Calendar, item panel with
links, time and comments, My work, Workload, New project, templates page, sidebar; light, dark and midnight), `apps/web/e2e/visual.e2e.ts`,
`apps/web/e2e/projects-keyboard.e2e.ts` (keyboard only: make a project, three levels, link two items, log time, move a card by
menu, close a stage, change a date on the timeline by the panel, open from the palette).

**Tests first:** every violation fixed, none waived (`CONTRIBUTING.md` §5); new snapshots looked at before committing.

**Commit:** `test(web): hold the projects screens to axe and to a keyboard-only path`

**Amended 2026-12-01:** light and dark, not midnight (D-368).

**Size:** M.

### Task G9.5 (was 8.5): The release rehearsal and the whole gate

**Order:** Last but one.

- Repeat Task 1.15 Steps 1–6 from the tip of the branch (upgrade from the last release with seeded issues, both `MODULES`
  values, API versus database, the backup restored and opened on the previous release), now with every later migration.
- `bun run mutate --changed=origin/main` (all caught); `bun run verify` with the database; `bun run test:e2e`,
  `bun run test:modules-none`, `bun run test:modules-projects`.

**Size:** L.

### Task G9.6 (was 8.6): A reading by someone who did not write it

Hand the diff and the design (not this plan's account) to someone who did not write it, and ask for the failing case
(`CONTRIBUTING.md` §6.9). Each finding is fixed test-first or answered in writing.

**Size:** M.

### Task G9.polish: The last polish round, and the owner's word

**Size:** M.

### G9 end-to-end verification

The design's real-world scenarios (§10, 1–22) run once more on a started server and a browser, each reported with what was done
and what was seen; any that cannot be run is said so, not claimed.

### Owner checkpoint (ask before release)

1. **Go or no-go for the release that carries the rename migration**, with the backup line first in its notes.
   *Recommended:* go once Task G9.5 is green and the rollback rehearsal opened the previous release.
2. **Stop old nodes before migrating** (D-364's upgrading rule). *Recommended:* yes, as written in `DEPLOY.md`.

---

## Risks and rollback, per milestone

| Milestone | Main risk | Mitigation | Rollback |
|---|---|---|---|
| M1 | The rename or the core rewrite corrupts or loses rows; a `MODULES=chat` database misses the rename | two-path convergence test, the digest over 10 000 rows, the successor-rule tests, the rehearsal on a release-made database, `modules:upgrade` in every cell | before release: revert the branch's commits (nothing shipped). After release: restore the backup taken before the upgrade (`ARCHITECTURE.md` §11 step 6), losing later writes |
| M1 | A bulk rename touches chat's GitHub *issues* features | every replacement reviewed per file; the GitHub tests and the upgrade test's GitHub rows stay green | revert the commit |
| M2 | A core import of chat grows, or Projects-only asks a chat route | `web-fences.test.ts`, `chatless-shell.test.tsx`, `modules-projects.e2e.ts`'s network assertion | revert the shell commits; the manifest slots are additive |
| M3 | A deadlock through a branch move or delete, or a parent finishing over open work at level 2 | the restated lock order, its three concurrency suites and mutations; the deferred depth key as a backstop | revert; the depth files ship in the release whose way back is the backup (design §6.18) |
| M3 | A 5 000-item project that stutters, or motion that slows the work | the snapshot, the windowing primitive, compositor-only motion, the performance gate from Task 3.19 | fix in the milestone; a budget is never raised to pass |
| G0a | Polish by taste, redone every round | findings measured; fixes designed first as a numbered version and approved | revert the token and component commits; the approved version stays in the archive |
| G0b | A widget drawn on data that does not exist, or a slow dashboard | no widget without its data; the route timed on the volume world | the Table view stays one switch away |
| G1 | Two reorders drawing one key, or a reorder deadlocking with a close or a move | the head lock in the lock order, fifty-round suite, mutations | revert; `rank` is an additive column an older image ignores |
| G2 | A cycle closes under concurrency, or the walk runs long under the workspace's row | node-only walk with its bound, measured on the volume graph; fifty-round suite; mutations | `bun run module:suspend projects` stops writes; revert |
| G3 | Time read as surveillance; a core permission change that leaks across workspaces | the permission tested per role and per workspace; no notice or ranking about time | drop the settings rows (every workspace returns to the default); revert the screens, entries stay |
| G4 | An event missing or written twice beside its trail entry | written by the code that writes the trail, in one transaction; mutation | revert; the table is additive |
| G5 | Two people see two healths, a guess convicts a project, or the overview is slow | one pure function; `short_of_time` at risk only, its mutation; both depths timed | revert the words; the route stays |
| G6 | Chat breaks when projects is off, or a private channel's name leaks | both worlds of degradation; channel-visibility rows | `bun run module:suspend projects`; the chat migration is additive |
| G7 | A 5 000-item timeline too slow, or a drag-only action | the rendering spike, two-way windowing, pointer drag measured, the panel's date fields | revert the view; List stays |
| G8 | A status line posted twice or into a channel the actor cannot see | fact keyed on `factId`, channel-visibility rows | `bun run module:suspend projects` stops the link |
| G9 | A cross-browser failure found late | each milestone's light and dark axe, visual and performance runs | fix, never waive |

## Task dependency overview

```
M1  (done) 1.1 … 1.15
M2  (done) 2.1 … 2.6
M3  (done) 3.1 … 3.20, 3.18a
G0a 1 audit ── 2 design (owner) ── 3 apply ── 4 measure + owner
G0b (dashboard design approved) ── 1 data map ── 2 route ── 3 screen ── 4 weekly review ; 5 preview ── 6 verify
G1  1 decision ;  2 item menu ── 3 keys ── 4 new item anywhere ;  5 my work (first cut)
    6 rank (migration 0016, 0017) ── 7 manual sort + drag ;  8 bulk ║ 9 toasts ║ 10 states ║ 11 column menu ║ 12 blank ║ 13 filters ║ 14 rail
    15 preview ── 16 verify ── polish
G2  1 links migration (0017) ── 2 links API ── 3 blocking ── 4 snapshot ── 5 panel ── 6 chips ;  7 dashboard ;  8 tenancy ── 9 preview ── 10 verify ── polish
G3  1 time migration (0018) ║ 2 adjustable permissions (main set) ── 3 rollups ── 4 entries ── 5 timer ── 6 panel ── 7 rows
    8 workload (0019, after 4) ;  9 tenancy ── 10 preview ── 11 verify ── polish
G4  1 events (0020) ── 2 activity route ── 3 panel ;  4 my work whole (after G2.6, G3.7) ;  5 dashboard activity ;  6 ── 7 ── polish
G5  1 health function ── 2 route timed ── 3 words ── 4 chains ;  5 ── 6 ── polish
G6  1 chat optional ── 2 chat migration (chat 0023) ── 3 routes ── 4 second world ── 5 head link
    6 templates v3 ── 7 event ;  8 save as template API (after G2.2) ── 9 web ;  10 ── 11 ── polish
G7  1 stages ║ 2 critical path ;  3 spike ── 4 grid ── 5 arrows ── 6 drag ;  7 calendar ;  8 saved views (0021) ── 9 web
    10 workload screen ;  11 portfolio timeline (after 4) ;  12 my time ;  13 volume ── 14 preview ── 15 verify ── polish
G8  1 status lines ── 2 create item + discuss ;  3 settings ── 4 verify ── polish
G9  1 docs ║ 2 changelog ║ 3 sizes and performance ║ 4 cross-browser a11y ── 5 rehearsal + verify ── 6 independent reading ── polish
```

`║` marks tasks that may run at once. Their shared files are the catalogues (`en.ts`, `tr.ts`), `ITEM_VIEWS`, the projects
manifest, `parts/item-menu.tsx` and `views/tree-view.tsx`: each adds its own keys, entries and routes, and the second to land
rebases onto the first. G1's item menu (G1.2) lands before any task that adds a menu entry. Tasks that touch `work-items.ts` and
its split files (`place.ts`, `gate.ts`, `list.ts`, `snapshot.ts`, `move.ts`) run one after another. Migration tasks (G1.6, G2.1,
G3.1, G3.2, G3.8, G4.1, G6.2, G7.8) never run at once: one migration number at a time.
