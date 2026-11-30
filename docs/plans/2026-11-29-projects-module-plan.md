# Purlay Projects Implementation Plan

**Goal:** A workspace can run Purlay Projects (module `projects`): projects with stages and typed work items nested three
levels, blocking dependencies, start and due dates, estimates and logged time rolled up through the tree, one overview that
says which projects are late, at risk, on track or done, why, and what holds them, views to plan with (List, Board, Timeline,
Calendar, saved views, My work, Workload), copied templates, and a small link to chat, while every existing issue lives on as
a work item with no project.

**Status (2026-11-30):** M1 and M2 are done. From M3 the plan is rewritten for the owner's decisions of 2026-11-30 (design §3,
decisions 10–16): project and task capabilities advance together, one vertical slice per milestone, each ending on the
preview. "From M3 on" below says how, and maps every task of the first draft to its new place.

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
  decision of its own.

## Global Constraints

- Module id `projects`, Turkish product name *Projeler*; product names *Purlay Projects*, *Purlay Chat*. Nothing names a
  company, an industry, a standard or another business system (design §1, anti-goals).
- `projects` manifest: `requires: []`, `optional: []`, `degrades: {}`, `provides: ['projects.records']`, no `entitlement`
  (a grant), `frames`/`events`/`jobs`/workers empty, `budget: { poolShare }` a third of the pool and `deadline: { ms: 8_000 }`
  (issues' numbers, `apps/api/src/features/issues/budget.ts`).
- Limits, one named constant each in `packages/types/src/projects.ts`: `PROJECTS_PER_WORKSPACE_MAX = 500` →
  `409 PROJECTS_LIMIT`; `WORK_ITEMS_PER_WORKSPACE_MAX = 50_000` → `409 WORK_ITEMS_LIMIT` (quota kind `projects:items`);
  `WORK_ITEMS_PER_PROJECT_MAX = 2_000` → `409 PROJECT_ITEMS_LIMIT`; `TEMPLATES_PER_WORKSPACE_MAX = 50` →
  `409 TEMPLATES_LIMIT`; `TYPES_PER_PROJECT_MAX = 12`, `STATUSES_PER_PROJECT_MAX = 12` → `409 PROJECT_SHAPE_LIMIT`;
  `TEMPLATE_ITEMS_MAX = 300` → `400 VALIDATION_FAILED`; template definition at most 65 536 octets. Counts under the
  workspace row lock (`requireRoom`, as issues), overrides through `workspace_quotas`.
- Text bounds kept from issues: title 1..200 (`format: 'name'`: no newline, control or bidi override), body ≤ 10 000
  (`format: 'plain-text'`); project name 1..120, description ≤ 10 000; type and status names 1..40.
- `AT_RISK_WINDOW_DAYS = 7`. Health order, first match wins: Done → Late → At risk → On track (design §6.4). Nothing stores
  health. `today` is the viewer's local date sent as `today=YYYY-MM-DD`, refused `400` when more than one day from the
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
  `TIMER_MAX_HOURS = 12` without the person; a member reads their own entries, the lead and admins everyone's, every member the
  totals (design §6.13). Rollups and health are derived on read by pure functions in `packages/types`, never stored.
- The lock order of `lock-order.ts`, restated for three levels (design §6.11): workspace row, projects, items deepest first by
  id, then the rows that hang off items.
- The limits of design §6.19 beside those above (`WORK_ITEMS_PER_PROJECT_MAX` becomes 5 000 in Task 3.4 if the owner agrees
  at the checkpoint before M3), and its errors, each added in the task that first answers it.
- The migration is irreversible but by restoring a backup (D-86, `ARCHITECTURE.md` §11 steps 1, 5, 6). **Every task that
  adds or changes a migration includes a backup, a restore and a compare** (`scripts/backup.sh`, `scripts/restore.sh`,
  `scripts/compare-databases.sh`), and the release that ships it says so in its notes' first line.
- Only existing tokens (`packages/tokens/tokens.json`); a missing value is added there first (`bun run tokens:generate`).
  Turkish copy in *siz* (D-350), copy rules D-348; words from the glossary rows in design §6.10.
- No new runtime dependency (`CONTRIBUTING.md` §1.12): the board's drag is the browser's own drag and drop.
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
- Time: the timer across midnight and past twelve hours; a colleague's entries read by a member; anything about time that would
  read as monitoring a person.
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
ending in something the owner clicks through on the preview with a rich seeded world. The first draft's M3–M8 (projects and
the list, the overview, templates, the chat link, board and calendar, release) are redistributed below; the overview table,
the view registry with List, Updates in the core and the palette's find were built in M2 ahead of that draft's order.

**Where each task of the first draft went.**

| First draft | Now |
|---|---|
| 3.1 client | Task 3.1 (first moved out of the shell) and Task 3.5 |
| 3.2 new project and header | Task 3.5 |
| 3.3 List tab | built in M2 (the registry and List); the tree is Task 3.7 |
| 3.4 item panel | Task 3.6 |
| 3.5 edit a project's shape and lead | Task 3.5 |
| 3.6 My work, No project | No project built in M2; My work is Task 4.11, with time; **Move to project** is Task 3.6 |
| 3.7 palette entries and keys | Task 3.11 |
| 4.1 overview screen | built in M2; widened in Task 6.2 |
| 4.2 narrow layout and midnight | Task 6.2 |
| 4.3 overview hot path | Task 6.6 |
| 5.1 validator and shipped templates | Task 3.3 (a project is made from a template from the first click) |
| 5.2, 5.3 save as template, the workspace's templates | Task 5.7 |
| 6.1–6.6 the chat link | Tasks 7.1–7.6, unchanged in substance, written out in M7 |
| 7.1 board | Task 3.8 |
| 7.2 calendar | Task 5.4 |
| 8.1–8.5 release readiness | Tasks 8.1–8.6; the volume test is shared with Task 6.6 |

The kept text of M1 and M2 names first-draft tasks by their old numbers (the validator "in Task 5.1", "the M4 spec"); this
table is where each now lives.

### How each task runs

Every task is test-first in five steps, which the tasks below do not repeat: **(1)** write the failing tests it names;
**(2)** run them (`bun --no-env-file --env-file=.env.test test <the task's test files>`) and see each fail for the reason
expected; **(3)** implement; **(4)** run them green, then `bun run typecheck`; **(5)** commit with the message given. A task that
adds a migration first backs up, restores and compares as Task 1.4 Step 1 does, and runs `bun run db:check`. A task that adds
an audit action, a notice kind, a fact, a permission or an error code adds it to the contract **in that task**, beside the code
that first emits it (`audit-emissions.test.ts`, `permission-emissions.test.ts`, `fact-owners.test.ts`, `core-claims.test.ts`,
`scripts/enforcement.test.ts` hold this). A guard only a test holds gets a mutation in `scripts/mutations/api-projects.ts`.

### Test efficiency

- **Run what the task touches.** During a task: its own test files and its folder. `bun run test:all` once at the end of
  the milestone, and before a commit that changes shared ground (the contract, a migration, `lock-order.ts`, the shell).
- **Pure rules carry the cases; routes carry the contract.** Depth and branch height, the wait-graph walk, `rollup`, health,
  `criticalPath`, workload spreading and duration parsing are unit-tested case by case. A route's integration test proves its
  shape, tenancy, permissions and one example per rule, not every case of the rule again.
- **Seed by SQL, in bulk.** Integration worlds — the 300-item and 5 000-item projects, 50 000 items, 100 000 links — are
  built once per file with `generate_series` in one statement, never through requests; a test changes only its own rows.
- **One browser path per milestone** (`apps/web/e2e/projects-<slice>.e2e.ts`) on the default project; the cross-browser,
  visual and axe sets for the module run in M8 and in CI. Screenshots only for screens that are new.
- **Concurrency suites** (fifty rounds each) run when lock code changes and at milestone end, not on every task.
- **Mutations** with `bun run mutate --changed=origin/main` at milestone end; each must be caught.
- **No sleeps.** Clocks are injected (`fixedClock`, Playwright's `page.clock`); a test that waits on time is a bug.

### Delivery, per milestone

1. The screens are built by a specialist in UI and UX, against `UX.md`, the tokens and the design.
2. An independent quality review audits the milestone against the design and this plan before anyone else sees it, and its
   findings are fixed or answered.
3. A tester drives it end to end as a person would, on the running preview (`bun run preview`), with no shortcut through the
   API, and reports what was done and seen, including what could not be tried.
4. Only then the owner sees it on the preview, with the milestone's checkpoint questions; the next milestone starts after the
   answers.

**The preview's world** (`apps/api/src/testing/preview/`, `SEEDERS`) grows each milestone so the owner clicks through real
shapes, never empty screens: by M3 three projects made from the three templates, about 300 items over three levels with
Turkish and English titles, comments and mentions; by M4 links across projects, a blocked chain, estimates, a month of time
entries for four people and a forgotten timer; by M5 dated stages and items for a timeline, saved views; by M6 fourteen
projects in every health with a 5 000-item project among them. The preview is test code, refused in production
(`refusal.ts`); nothing of it ships.

### The web budget

The shell's first page is over its bound since M2 (263.26 KB measured against `SHELL_BYTES = 262` KB, D-365); a raise to
264 KB is with the owner. **Task 3.1 runs first in M3**: the projects client and its schemas leave the shell's `Api` for the
module's chunk. The M2 review estimated that at 0.4–0.6 KB, not measured, against a 1.26 KB overrun, so the move alone may not
bring the page under 262 KB: if it does not, the bound is raised to the measured size plus the house's margin by a dated
decision, as D-365 did, and the owner chooses that before M3 (the checkpoint below). Each view of decision 15 is its own lazy chunk;
`MODULE_BYTES.projects` is re-measured at each milestone end and set for good in Task 8.3.

---

## M3 — Work inside a project

**Goal.** A person makes a project from a template, opens it, and works in it at three levels: a stage, its tasks, their
sub-tasks; opens any item in its panel, comments and mentions, follows; sees the project as a tree in List and by status in
Board; and a parent never finishes over open work.

**What the owner can click on the preview.** **New project** → *Staged delivery* with a start date → five dated stages; add a
task under *Trial* and two sub-tasks under it; close the task with a sub-task open (refused, in words); close *Trial* as a
member (refused: the lead's); open a seeded 300-item project, expand and collapse its tree, switch to Board and drag a card;
open an item, write a comment mentioning a colleague, see it in that colleague's Updates; follow and unfollow; move a branch
under another stage; try a fourth level (refused, naming the height).

**Size.** 13 tasks: 4 API, 1 docs, 6 web, 2 wiring and verification. One migration group.

### Owner checkpoint (ask before M3 starts; added 2026-11-30)

M3 builds on these, and Task 3.2 writes the decision record from the answers, so it waits for them.

1. **The shell's bound** (M2 measured 263.26 KB against 262). *Recommended:* move the projects client out first (Task 3.1);
   if the page is still over, raise the bound to the measured size plus margin by a dated decision, as D-365 did.
2. **Is an epic a gate** that only its lead or an admin closes (design open question 11)? *Recommended:* yes for every
   container type; a task with sub-tasks closes by anyone once they are done.
3. **Comments in Projects as well as threads in chat** where both run (open question 14)? *Recommended:* yes, not mirrored.
4. **Raise the per-project cap to 5 000** (open question 12)? *Recommended:* yes; the budgets are written for it.
5. **The board's drag:** the browser's own drag and drop plus the status menu, no new dependency? *Recommended:* yes.
6. **The shipped templates:** Simple list; Software team with Epic ● and Milestone ●; Staged delivery with stages at +14, +42,
   +70, +84, +98 days, each blocked by the one before once links exist (M4). *Recommended:* ship as written.

### Task 3.1: The projects client leaves the shell

**Order:** First of M3; nothing else in the web starts before it lands.

**Files:** Modify `apps/web/src/data/endpoints/projects.ts` (loaded with the module's chunk, not by the shell's `Api`),
`apps/web/src/data/api.ts`, `apps/web/src/data/keys.ts`, `apps/web/src/testing/fake-api.ts`, the projects screens that call it,
`scripts/budget-web.ts` (`SHELL_BYTES` back to what is measured, with a dated reason). Test:
`apps/web/src/data/endpoints/projects.test.ts`, `apps/web/src/features/palette/command-palette.test.tsx` (the find still works
where the module is not loaded).

**Tests first:** every call hits its path and parses its shape as before; a `409` keeps `code` and `details`; the shell's
first page imports nothing from `features/projects` or `endpoints/projects` (a build-graph assertion beside `web-fences`);
`bun run build:web:mapped && bun run budget:web` green.

If the page is still over 262 KB, the dated decision the owner chose before M3 is written in this task, with the measured
numbers.

**Commit:** `perf(web): load the projects client with the module, not with the shell`

### Task 3.2: The decision for decisions 10–16

**Order:** Parallel with Task 3.1.

**Files:** Create the decision (`bun run decision:new`, design §13's proposed text, "amends D-364"); modify
`docs/decisions/architecture/D-364-projects-module.md` (a note pointing at the new number), `docs/GLOSSARY.md` (the rows of
design §6.10, English and Turkish, the new ones included), `README.md` (the count `check:docs` holds).

**Tests first:** `bun run check:docs` fails until the back-note and the count are written; then passes.

**Commit:** `docs(decisions): projects and their work grow together, amending the projects decision`

### Task 3.3: Templates of version 2, and the two other shipped templates

**Order:** After Task 3.2; before Task 3.5 (the dialog offers them).

**Files:** Modify `packages/types/src/projects.ts` (`TemplateDefinition` version 2: three levels of parent keys,
`startOffsetDays`, `estimateMinutes`, `links[]`; `templateDefinitionProblems(definition)`: more than 12 types or statuses, more
than 300 items, more than 65 536 octets, no `done` status, a container below level 1, a fourth level, a repeated key, a negative
or fractional offset, a start offset after the due offset, a link to an unknown key or between ancestor and descendant, a cycle),
`apps/api/src/features/projects/shipped-templates.ts` (*Software team*: Epic ●, Milestone ●, Task, Bug; *Staged delivery* as
design §6.2, with each stage's start offset the previous stage's due offset),
`template-copy.ts` (copies depths, start offsets and links; reads version 1 as version 2 without them), the catalogues.
Test: `packages/types/src/projects.test.ts`, `apps/api/src/features/projects/template-copy.test.ts`,
`shipped-templates.test.ts`.

**Tests first:** each refusal above named by its problem; `[]` for the three shipped templates; Staged delivery started
2026-11-29 gives Plan 13 Dec … Handover 7 Mar; Turkish names; a version-1 definition copies as before. The `links` field
joins the version-2 schema in Task 4.2, with the table that holds links; until then version 2 has no such field.

**Commit:** `feat(projects): templates of three levels, and the software team and staged delivery templates`

### Task 3.4: Three levels in the database and the service

**Order:** After Task 3.3. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0006_projects_depth.sql` (`depth`, `parent_depth`, `completed_at`; checks
`NOT VALID`; the batched backfill; checks validated), `0007_projects_depth_indexes.sql` (`-- purlay: no-transaction`:
`UNIQUE (project_id, id, depth)`, `UNIQUE (workspace_id, id)`, `CONCURRENTLY`), `0008_projects_depth_key.sql` (the deferred
key of design §6.11, `NOT VALID` then `VALIDATE`). Modify `apps/api/src/features/projects/{work-items,move,lock-order}.ts`
(depth on make and move; branch height; the gate at every level with `details.container`; only a container's close needs the
gatekeeper; a branch move takes the workspace row, the branch deepest first, then the new parent; `lockItems` orders by
depth descending then id, and its comment states design §6.11's four levels), `packages/types/src/projects.ts` (`WorkItem`
gains `depth`, `completedAt`; `DEPTH_LIMIT`), `apps/web/src/data/failure.ts` and the exhaustive switch,
`docs/SCHEMA.md` (§7.12, §12), `docs/DATA.md`, `packages/db/src/{table-owners,table-lifecycle}.ts` if a name changes;
`WORK_ITEMS_PER_PROJECT_MAX` set to 5 000 if the owner agreed before M3 (its test: the 5 001st item → `409
PROJECT_ITEMS_LIMIT`, the 5 000th made).
Test: `packages/db/src/projects-migration.integration.test.ts` (both paths converge; depth backfilled; a depth-4 row refused
by the key at commit; a child's depth not its parent's plus one refused), `move.test.ts` (height, own descendant, container
below level 1, done parent), `http/work-items.integration.test.ts`, `http/gate.concurrency.integration.test.ts` (fifty rounds
at level 2 as at level 1), `apps/api/src/features/projects/lock-order.concurrency.integration.test.ts` (a branch move racing a
project's delete and a child's write: no deadlock, fifty rounds).

**Tests first** (besides the above): a task with an open sub-task cannot finish (`409 STAGE_HAS_OPEN_ITEMS`,
`container: false`), by its assignee or anyone; once its sub-tasks are done any member finishes it; a stage still needs its
lead; nothing is added under a done task (`CONTAINER_DONE`); moving a task with children to another project →
`400 VALIDATION_FAILED` on `projectId`, as a container's is today; `completedAt` set on done and cleared on reopen. Mutations
`projects-depth-skips-the-branch-height` and `projects-lock-items-ignores-depth`.

**Commit:** `feat(projects): items nest three levels, and no parent finishes over open work`

### Task 3.5: The project screen, new project, and its edit

**Order:** After Tasks 3.1 and 3.3.

**Files:** Create `apps/web/src/features/projects/project-screen.tsx` (route `project: '/w/:slug/projects/p/:projectId'`;
header: name, health word and glyph and reason from `project-overview`, lead, dates, current stage; the view switcher of
`views/view-tabs.tsx`; a menu with Edit, Archive, Delete with counts), `new-project-dialog.tsx` (template, name, lead, start,
due; disabled while pending), `edit-project-dialog.tsx` (name, description, dates, lead for the lead and admins only; types and
statuses with add, rename, reorder by buttons, remove; `STATUS_IN_USE`/`TYPE_IN_USE` said on the row). Modify
`projects-sidebar.tsx` (rows become links; **New project** `+`), `overview-table.tsx` (rows link to the project),
`manifest.ts`, the catalogues. Test: their `.test.tsx`.

**Tests first:** the dialog refuses on the field the server names and keeps the typed values; one request for a double click;
the new project opens; Delete names its items and their children; Archive drops it from the sidebar; the header says the
health in words; a foreign id is not found; loading, error with Retry; a member who is not lead sees the lead read-only.

**Commit:** `feat(web): make a project from a template, open it, and edit its shape`

### Task 3.6: The item panel, the item's route, and moves

**Order:** After Tasks 3.4 and 3.5.

**Files:** Create `apps/web/src/features/projects/item-panel.tsx` (route `workItem: '/w/:slug/projects/i/:itemId'` as the
project's right panel, the thread panel's 440 px place: title, body as text, type, status, assignee, due, breadcrumb of its
ancestors, its children with **Add sub-item** where depth allows, parent picker offering only allowed places, **Move to
project**), modify `opened-item.tsx`, `palette/find.ts` (an item's hit opens its panel). Test: `item-panel.test.tsx`.

**Tests first:** a status change refused by the gate keeps the old status and says the words for a stage and for a task; the
parent picker leaves out places that would make depth 4 and the item's own descendants; a move to another project shows the
mapped type and status from the answer, and is refused for an item with children with the words; deep link to a foreign item
is not found; narrow: the panel covers the view with Back; focus returns to the row on Escape.

**Commit:** `feat(web): open, edit and move an item at any of three levels`

### Task 3.7: List as a tree, grouping and sorting

**Order:** After Task 3.6; parallel with Task 3.8.

**Files:** Modify `views/list-view.tsx` (rows indented by depth; a parent expands and collapses, its state per project in
local storage, wrapped in try/catch; group by none, status, assignee or stage; sort by due, created or title, both in `?group=`
and `?sort=`), `project-screen.tsx` (List on the project's items, paged by keyset). Test: `list-view.test.tsx`,
`view-tabs.test.tsx`.

**Tests first:** three levels drawn with their indentation and `aria-level`; ↑/↓ walk visible rows, → expands, ← collapses or
goes to the parent (the tree pattern of `UX.md` §7); grouping and sorting come back from the address; a collapsed parent's
overdue child still marks the parent "has overdue items" in words.

**Commit:** `feat(web): see a project's items as a tree, grouped and sorted`

### Task 3.8: Board

**Order:** Parallel with Task 3.7.

**Files:** Create `views/board-view.tsx` (a column per status in position order, cards by due date, paged per column with
`work-items?project=&status=`; drag with the browser's own drag and drop or the card's status menu; a sub-item card names its
parent), add its entry to `ITEM_VIEWS`. Test: `board-view.test.tsx`, `apps/web/e2e/projects-work.e2e.ts` (begun here).

**Tests first:** columns in order; a drop changes status, never rank; a refused drop returns the card with the server's words
(gate at level 1 and 2); cards are focusable in reading order and the status menu moves them; the board scrolls sideways
inside its region on a narrow window; each column's states.

**Commit:** `feat(web): see a project as a board and move items between statuses`

### Task 3.9: Comments, mentions and following in the API

**Order:** After Task 3.4. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0009_projects_comments.sql` (`work_item_comments`, `work_item_followers`,
design §6.18), `apps/api/src/features/projects/comments.ts`, `followers.ts`, `http/comments.ts`. Modify `module.ts` (routes;
notice kinds `work_item_mentioned`, `work_item_commented`, `work_item_status_changed`; audit `comment.deleted`; erasure,
member-left, purge, export and personal export rows of design §6.21 for these two tables), `work-items.ts` (creator and
assignee follow; a status change tells followers), `notice-words.ts`, `packages/types/src/{projects,api}.ts`
(`COMMENT_NOT_FOUND`, `COMMENTS_LIMIT`), `testing.ts` (`seedLifecycle`), `apps/api/src/testing/cross-tenant.ts`, `docs/API.md`,
`docs/SCHEMA.md`, `docs/DATA.md`, `packages/db/src/{table-owners,table-lifecycle}.ts`. Test: `comments.test.ts` (mention
tokens parsed; unknown member refused), `http/comments.integration.test.ts`, `http/member-left.integration.test.ts`, the export
suites.

**Tests first:** a comment with `<@id>` of a member notifies them once and makes them a follower; of a non-member → `400` on
`body`; followers but the actor get `work_item_commented`, `pushed: false`; a status change tells followers; the author edits,
another member cannot (`403`), an admin deletes and the trail has `comment.deleted`; the 1 001st comment → `409
COMMENTS_LIMIT`; follow and unfollow are idempotent; a foreign item → `404`; member left: follows go, comments stay; purge
empties both tables.

**Commit:** `feat(projects): comment on an item, mention people in it, and follow it`

### Task 3.10: Comments and following in the web

**Order:** After Tasks 3.6 and 3.9.

**Files:** Create `apps/web/src/features/projects/item-comments.tsx` (the list, keyset; the composer with `@` suggestions of
members; edit and delete; mention chips; links made clickable), `follow-button.tsx`; modify `item-panel.tsx`, the Updates
words for the three kinds (`apps/web/src/features/updates/`), the catalogues. Test: their `.test.tsx`.

**Tests first:** `@ay` suggests *Ayşe*, inserts a chip, sends `<@id>`; a former member's chip reads "a former member"; Enter
sends, Shift+Enter breaks a line; the composer is disabled while pending; an edited comment says so; Updates shows a mention
and opens the item.

**Commit:** `feat(web): discuss an item in its comments, and follow it`

### Task 3.11: Palette entries and keys

**Order:** After Task 3.6.

**Files:** Modify `manifest.ts` (`palette`: Overview, My work, New project, New item; `shortcuts` that reuse no key chat binds),
`apps/web/src/features/palette/use-palette-items.ts` (each project by name). Test: `command-palette.test.tsx`,
`apps/web/src/features/shell/global-keys.test.tsx`.

**Tests first:** each entry opens its place; each project is an entry; no projects shortcut binds a key a chat row binds.

**Commit:** `feat(web): reach projects and items from the palette and the keyboard`

### Task 3.12: The preview's world, and the wiring

**Order:** After Tasks 3.4–3.10.

**Files:** Modify `apps/api/src/testing/preview/projects.ts` and `work-items.ts` (three projects from the three templates, one
of about 300 items over three levels, Turkish and English titles, comments with mentions, follows), `summary.ts`;
`apps/api/src/cli/budget-latency.ts` (no new line yet); `scripts/mutations/api-projects.ts`. Test:
`apps/api/src/testing/preview/projects.test.ts`.

**Tests first:** the seeded world satisfies every invariant (depth, gate, followers of mentioned people) when read back;
`bun run preview` prints the new places.

**Commit:** `test(projects): seed a preview world of three levels with comments`

### Task 3.13: Verify M3 end to end

**Order:** Last. Fixes found here are their own test-first commits.

- `apps/web/e2e/projects-work.e2e.ts` finished: create from Staged delivery, three levels, a refused close at each level, a
  comment with a mention, Board drag and menu, a branch move.
- `bun run test:all`, `bun run typecheck && bun run lint && bun run knip && bun run format:check && bun run check:docs`,
  `bun run build:web:mapped && bun run budget:web`, the concurrency suites, `bun run mutate --changed=origin/main`.

### M3 end-to-end verification (report each with what was done and seen)

- **Happy path** as "What the owner can click", on the preview, with `select id, parent_id, depth, state from work_items where
  project_id = …` agreeing with the tree on screen.
- **Invalid:** a fourth level (`DEPTH_LIMIT`, height said), a parent among the item's descendants, a container under a task,
  an empty and a 10 001-character comment, a mention of a non-member.
- **Unauthorized:** a member closing a stage; editing another's comment; a guest without `projects`; a foreign item id.
- **Concurrent:** a stage closed while a sub-task is reopened two levels down; a branch moved while its project is deleted.
- **Repeated request:** a double click on **Create**, **Comment**, **Follow**.
- **Turkish and Unicode:** *Onay Aşaması* › *İş 1* › *ışık testi* sorted and searched; an emoji comment.
- **Narrow and keyboard only:** the tree walked with arrows, the panel with Back, the board by menu.
- **DB failure:** the database stopped while commenting: the error with Retry, nothing half written.

### Owner checkpoint (ask before M4)

M4 builds these rules; the decision record of Task 3.2 is amended by the answers if they differ from its defaults.

1. **Who may finish a blocked item over an open blocker** (design open question 8)? *Recommended:* the project's lead and
   admins, with a reason posted as a comment and audited.
2. **Who sees another person's time entries** (open question 9)? *Recommended:* the lead and admins, one by one; every member
   the totals; nobody a running timer.
3. **Should a blocker in an archived project keep blocking** (open question 13)? *Recommended:* yes, named with "(archived
   project)".
4. **Estimates in time only, no points?** *Recommended:* yes (design §6.13).

---

## M4 — Dependencies and time

**Goal.** Items block each other across projects and cannot finish over an open blocker; every item has a start, a due date,
an estimate, a remaining and the time logged on it, by hand or by a timer; parents, stages and projects roll them up; My work
shows a person's work with all of it.

**What the owner can click on the preview.** Open *Install* and see "Blocked by Supplier sign-off (Customer B), 5 days late";
try to finish it (refused, naming the blocker); finish it anyway as the lead, with a reason that appears as a comment; add a
link that would close a cycle (refused, the path shown); give a task an estimate of "6 sa", log "1 sa 30 dk", start the timer
from My work, stop it; see the stage's progress move "by estimate"; as a member, try to read a colleague's entries (refused,
the totals shown); find the seeded forgotten timer asking for its minutes.

**Size.** 13 tasks: 6 API, 5 web, 2 wiring and verification. One migration group.

### Task 4.1: Links and time in the database

**Order:** First of M4. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0010_projects_links_time.sql` (`starts_on`, `estimate_minutes`,
`remaining_minutes` with their checks `NOT VALID` then validated; `work_item_links`, `time_entries`, `work_item_timers` and
their enums, design §6.18), `0011_projects_time_indexes.sql` (`-- purlay: no-transaction`: the timeline and workload indexes
on `work_items`, `CONCURRENTLY`). Modify `packages/db/src/{table-owners,table-lifecycle,schema}.ts`,
`apps/api/src/features/projects/schema.ts`, `docs/SCHEMA.md`, `docs/DATA.md`. Test: `projects-migration.integration.test.ts`.

**Tests first:** both paths converge; a link to itself, a second link of a pair in either direction or kind, a link across
workspaces, an entry of 0 or 1 441 minutes, a second timer for one person, a due before a start: each refused by the database;
deleting an item removes its links, entries and timer.

**Commit:** `feat(db): add links between items, time entries, timers, and an item's start and estimate`

### Task 4.2: Links, and the wait graph without cycles

**Order:** After Task 4.1.

**Files:** Create `apps/api/src/features/projects/links.ts` (add and remove; the walk of design §6.12 as one recursive
statement over links and parents, returning the first path; the workspace row locked first, then the pair under key share in
the item order), `http/links.ts`. Modify `work-items.ts` (a parent change runs the walk under the workspace row; `GET :itemId`
answers `links`, a side in an archived project marked `archived`), `lock-order.ts` (its comment), `module.ts` (routes; audit
`work_item.link_added`, `work_item.link_removed`), `packages/types/src/projects.ts` (link shapes, `LINK_NOT_FOUND`,
`LINK_EXISTS`, `LINK_CYCLE`, `LINKS_LIMIT`, `TemplateDefinition.links`), `template-copy.ts` (links copied), `cross-tenant.ts`,
`shipped-templates.ts` (Staged delivery's stages each blocked by the one before), `docs/API.md`. Test: `links.test.ts` (the walk on fixtures: direct, through a parent, through three hops, none),
`http/links.integration.test.ts`, `http/links.concurrency.integration.test.ts`.

**Tests first:** "B blocks A" after "A blocks B" → `LINK_EXISTS`; "P blocks A, A blocks B, B under P" → `LINK_CYCLE` with the
path; moving B under P after "P blocks A, A blocks B" → `LINK_CYCLE`; a link between an item and its ancestor → `400`; the
51st link of an item → `LINKS_LIMIT`; a cross-project link allowed; a foreign item → `404`; a link to an item in an archived
project allowed and listed with its title and "archived". Concurrency: fifty rounds of two links over four items
that together would close a cycle → afterwards a recursive check over the table finds none. Mutations
`projects-link-walk-skips-the-parent-edge` and `projects-link-write-skips-the-workspace-lock`.

**Commit:** `feat(projects): link items as blocking or related, across projects, never in a cycle`

### Task 4.3: A blocked item cannot finish

**Order:** After Task 4.2.

**Files:** Modify `work-items.ts` (after the gate, the blocker check without lock; `override: { reason }` for the lead or
`projects.override-block`, posting the reason as a comment and recording `work_item.block_overridden`; on a finish or a delete,
the items unblocked are told `work_item_unblocked`), `module.ts` (permission `projects.override-block`, notice kind
`work_item_unblocked`), `packages/types/src/projects.ts` (`BLOCKED_BY_OPEN_ITEM`, `UpdateWorkItemRequest.override`),
`notice-words.ts`. Test: `http/blocking.integration.test.ts`.

**Tests first:** finishing B while A is open → `409 BLOCKED_BY_OPEN_ITEM` naming A; with *Won't do* the same; a member's
override → `403` naming who may; the lead's → `200`, a comment with the reason, the trail entry with blocker ids and comment
id; an admin's with no lead → `200`; finishing A tells B's assignee and followers once; deleting A tells them too and the trail's
`work_item.deleted` counts `links`; a stage blocked by another stage cannot close; the gate's refusal comes before the
blocker's.

**Commit:** `feat(projects): an item cannot finish while what blocks it is open, but by its lead's word`

### Task 4.4: Dates, estimates and rollups

**Order:** After Task 4.1; parallel with Tasks 4.2–4.3.

**Files:** Create `packages/types/src/projects-rollup.ts` (`rollup(nodes)`: progress by estimate or count with its basis,
span, "ends after its due", sums), `packages/types/src/projects-duration.ts` (parse and format minutes in English and
Turkish), `apps/api/src/features/projects/rollups.ts` (the grouped read of design §6.14), `http/rollups.ts`. Modify
`work-items.ts` (`startsOn`, `estimateMinutes`, `remainingMinutes` on make and change; list rows gain `loggedMinutes`,
`childCount`, `blocked` from grouped reads over the page's ids; filters and `order=start`), `packages/types/src/projects.ts`,
`module.ts`, `docs/API.md`. Test: `projects-rollup.test.ts`, `projects-duration.test.ts`, `http/rollups.integration.test.ts`.

**Tests first:** progress by estimate with two unestimated leaves said; by count with none estimated; a done leaf's remaining
0; a hand remaining cleared by a new estimate; span over three levels; "ends after its due"; `"1 sa 30 dk"`, `"1.5h"`,
`"90m"`, `"1h30"` → 90, `"abc"` and `"-1h"` refused; the route's sums equal a `psql` sum over the same rows on a 300-item
fixture; a page's `loggedMinutes` read in one statement (counted with the query log in the test).

**Commit:** `feat(projects): give items a start and an estimate, and roll them up through the tree`

### Task 4.5: Time entries

**Order:** After Task 4.4.

**Files:** Create `apps/api/src/features/projects/time-entries.ts`, `http/time-entries.ts`. Modify `module.ts` (routes;
permission `projects.manage-time`; audit `time_entry.created`, `.updated`, `.deleted`; erasure, member-left, purge, export and
personal export rows), `packages/types/src/{projects,api}.ts` (`TIME_ENTRY_NOT_FOUND`, `TIME_ENTRIES_LIMIT`), `export.ts`,
`personal-export.ts`, `cross-tenant.ts`, `docs/API.md`. Test: `http/time-entries.integration.test.ts`, the export suites.

**Tests first:** log for oneself; for another as a member → `403`, as the lead → `201` naming both people; a day over 24 hours
→ `400`; `workedOn` far in the past allowed, a malformed one refused; a member reading a colleague's entries → `403`, the item's
total visible; the lead reads all; edit and delete one's own at any age; the 1 001st entry on an item → `409`; the trail has
minutes but never the note; the personal export holds exactly the person's entries.

**Commit:** `feat(projects): log time on an item, and correct it, with the planning privacy of the design`

### Task 4.6: The timer

**Order:** After Task 4.5.

**Files:** Create `apps/api/src/features/projects/timer.ts`, `http/timer.ts`. Modify `module.ts`,
`packages/types/src/projects.ts` (`TIMER_TOO_LONG`), `facts.ts` (member left: the timer goes). Test:
`timer.test.ts` (rounding, the 12-hour bound, the day), `http/timer.integration.test.ts`.

**Tests first:** start, stop after 29.6 minutes → an entry of 30 on the start day; under a minute → no entry, said; a start
while another runs → the other's entry in the answer; stop twice → one entry, the second `200` with none; 14 hours →
`409 TIMER_TOO_LONG` and a stop with `minutes` writes them; `startedOn` two days off → `400`; nobody else can read whether a
timer runs (`GET timer` is the caller's only).

**Commit:** `feat(projects): time an item with a timer that never logs hours nobody confirmed`

### Task 4.7: Links in the web

**Order:** After Tasks 4.3 and 3.6.

**Files:** Create `apps/web/src/features/projects/item-links.tsx` (Blocks, Blocked by, Related; add by searching items across
projects with the find; remove; a side in an archived project named with "(archived project)"), `finish-anyway-dialog.tsx`; modify `item-panel.tsx`,
`views/list-view.tsx` and `views/board-view.tsx` (blocked as a word and a glyph), the catalogues. Test: their `.test.tsx`.

**Tests first:** a refused finish names the blockers and, for the lead, offers **Finish anyway** with a required reason;
a member sees who may; `LINK_CYCLE` shows the path's titles; a blocker in an archived project is named with "(archived project)".

**Commit:** `feat(web): link items, see what blocks them, and finish over a blocker when the lead decides`

### Task 4.8: Dates, estimates and rollups in the web

**Order:** After Tasks 4.4 and 3.7.

**Files:** Modify `item-panel.tsx` (start, due, estimate, remaining, logged), `views/list-view.tsx` (progress and remaining on
parent rows; sort by start and remaining), `project-screen.tsx` (the project's progress in the header), the catalogues.
Test: their `.test.tsx`.

**Tests first:** "6 sa" saved as 360; a due before the start refused on the field; a parent row shows "40 % by estimate · 2
without estimate"; remaining reads "derived" until set; minutes drawn as "3 sa 30 dk" in Turkish.

**Commit:** `feat(web): plan an item's dates and estimate, and see the tree's progress`

### Task 4.9: Time and the timer in the web

**Order:** After Tasks 4.6 and 4.8.

**Files:** Create `apps/web/src/features/projects/item-time.tsx` (log, list one's own entries — everyone's for the lead —,
edit, delete), `timer-control.tsx` (start and stop; the running timer's item and elapsed time in the projects sidebar; the
"did you forget it?" prompt), `my-time-screen.tsx` (a person's days, route `projectsMyTime: '/w/:slug/projects/mine/time'`),
the catalogues. Test: their `.test.tsx`, `apps/web/e2e/projects-time.e2e.ts`.

**Tests first:** log "1 sa 30 dk"; a member sees totals, not a colleague's entries; the timer survives a reload; a second tab
shows the same timer after its next read; 14 hours prompts with 12 h prefilled; the timer started at 23:50 and stopped at 00:20
in `Europe/Istanbul` with Playwright's clock logs on the first day.

**Commit:** `feat(web): log time by hand or by a timer, and see one's own days`

### Task 4.10: Hooks, tenancy and budgets for the new tables

**Order:** After Tasks 4.2–4.6.

**Files:** Modify `module.ts` (erasure, member-left, purge, export for links, entries, timers), `testing.ts`
(`seedLifecycle`), `apps/api/src/testing/cross-tenant.ts` (every new route), `http/budget.integration.test.ts`,
`apps/api/src/cli/budget-latency.ts` (a line for a link write and for a time entry, with their baselines),
`scripts/mutations/api-projects.ts`. Test: `apps/api/src/module-lifecycle.integration.test.ts`,
`apps/api/src/testing/cross-tenant.test.ts`, `entitlement.integration.test.ts`, `modules-off.integration.test.ts`.

**Tests first:** `cross-tenant.test.ts` fails naming each unclassified route; the purge empties every new table; member left
and erasure as design §6.21.

**Commit:** `test(projects): hold links, time and timers to their tenant, their hooks and their budget`

### Task 4.11: My work

**Order:** After Tasks 4.8 and 4.9.

**Files:** Create `apps/web/src/features/projects/my-work-screen.tsx` (route `projectsMine: '/w/:slug/projects/mine'`: my open
items grouped *Overdue*, *Today*, *This week*, *Later*, *No date*, each with blocked, remaining and the timer; then my done items
of the last 14 days), modify the sidebar (**My work** with its count), the catalogues. Test: `my-work-screen.test.tsx`.

**Tests first:** groups by the viewer's date; archived projects' items absent; a blocked item says by what; the four states;
the count matches the overview's `myOpenCount`.

**Commit:** `feat(web): see my work across projects, with what blocks it and the time left`

### Task 4.12: The preview's world for dependencies and time

**Order:** After Tasks 4.2–4.6.

**Files:** Modify `apps/api/src/testing/preview/projects.ts` and `work-items.ts` (links across projects with a chain of three, an
overdue blocker in another project, estimates on most leaves, a month of entries for four people, one forgotten timer),
`summary.ts`. Test: `apps/api/src/testing/preview/projects.test.ts`.

**Tests first:** no cycle in the seeded wait graph; every entry within its day's 24 hours; the forgotten timer older than 12
hours.

**Commit:** `test(projects): seed blocked chains, estimates, time and a forgotten timer in the preview`

### Task 4.13: Verify M4 end to end

**Order:** Last. As Task 3.13, with `apps/web/e2e/projects-time.e2e.ts` and a blocked-chain path.

### M4 end-to-end verification

- **Happy path** as "What the owner can click", with `select … from work_item_links`, `time_entries` and the rollups route
  agreeing with the screen.
- **Invalid:** a cycle through a parent; a 25-hour day; "abc" as a duration; a due before a start; `startedOn` two days off.
- **Unauthorized:** a member overriding a blocker, logging for a colleague, reading a colleague's entries.
- **Concurrent:** two links racing to close a cycle; a stop in two tabs; a blocker finished while its dependant is finished.
- **Timezone near midnight:** the timer across midnight; My work's *Today* at 23:30 and 00:30 local.
- **Repeated request:** **Log time** double-clicked; **Start** pressed twice.
- **Turkish:** "1 sa 30 dk" in and out; the reasons and refusals in Turkish.
- **DB failure:** the database stopped during a timer stop: no entry, the timer still running after restart.

### Owner checkpoint (ask before M5)

1. **Only admins curate templates** (`projects.manage-templates`), members use them? *Recommended:* yes.
2. **No template editor; the editor is a project** (save as template)? *Recommended:* yes.
3. **The Timeline never moves dates by itself**: a dependency the dates contradict is shown, not fixed (design §6.17)?
   *Recommended:* yes.
4. **The calendar's first weekday from the person's language** (Monday in Turkish, Sunday in US English)? *Recommended:* yes.

---

## M5 — Plan the project

**Goal.** A lead plans a project on one screen: stages as gated, dated containers with their progress; a Timeline of every item
with its dependencies and the critical path; a Calendar; saved views; and projects made from, and saved as, templates.

**What the owner can click on the preview.** Open the seeded delivery project's **Timeline**: stages as summary bars, tasks
as bars, arrows between blocked items, the critical path marked; drag a bar's end and see the due date change in the panel;
see a blocked task that starts before its blocker is due flagged; switch to **Calendar** for the month; save "My overdue in
Trial" as a view and share it; **Save as template** and make a new project from it; open the 5 000-item seeded project's
Timeline and scroll.

**Size.** 9 tasks: 3 API, 5 web, 1 verification. One migration.

### Task 5.1: Stages in the screen

**Order:** First of M5.

**Files:** Modify `project-screen.tsx` (the current stage, its progress and its dates in the header; a stage strip above the
views), `views/list-view.tsx` (a stage row shows its gate state: "3 open, closes by Ayşe"), `item-panel.tsx` (**Close stage** for
the gatekeeper, its refusal with the open count and a link to them), the catalogues. Test: their `.test.tsx`.

**Tests first:** the strip marks the current stage by design §6.4's rule; a stage that ends after its due is flagged; the
gatekeeper sees **Close stage**, others see who closes it; a refusal lists the open items.

**Commit:** `feat(web): see a project's stages, their gates and their progress`

### Task 5.2: The timeline's answer and the critical path

**Order:** Parallel with Task 5.1.

**Files:** Create `packages/types/src/projects-critical-path.ts` (`criticalPath(items, links)`: longest path through `blocks`
and child→parent edges by remaining working days; items without dates or estimate weigh zero and are listed apart),
`apps/api/src/features/projects/timeline.ts`, `http/timeline.ts` (`projects/:projectId/timeline`, the compact shape of design
§6.20). Modify `module.ts`, `packages/types/src/projects.ts`, `cross-tenant.ts`, `docs/API.md`,
`apps/api/src/cli/budget-latency.ts` (a line for a 5 000-item timeline). Test: `projects-critical-path.test.ts` (a ten-item
fixture computed by hand; ties by id; an isolated item), `http/timeline.integration.test.ts`.

**Tests first:** the answer for a 300-item and a 5 000-item project within design §6.23's sizes; links touching items of
other projects included with their dates; archived project → `404`.

**Commit:** `feat(projects): answer a project's timeline, and find its critical path`

### Task 5.3: The Timeline view

**Order:** After Task 5.2.

**Files:** Create `views/timeline-view.tsx` and its parts (a scale by day, week or month; rows as the tree; bars, summary bars,
assumed bars hatched; arrows; the critical path; the "starts before its blocker is due" flag; rows drawn as they scroll above
500), add it to `ITEM_VIEWS`. Test: `timeline-view.test.tsx`, `apps/web/e2e/projects-plan.e2e.ts`.

**Tests first:** a bar's end dragged changes `dueOn` through `PATCH` and is painted from the answer; the keyboard's way is the
date fields of the panel (no drag-only action); bars and arrows have names for a screen reader ("Install, 2 Dec to 9 Dec,
blocked by Supplier sign-off"); the critical path is said in words above the chart; a 5 000-item project paints its first
screen within design §6.23's budget in `performance.e2e.ts`.

**Commit:** `feat(web): plan a project on a timeline with its dependencies and critical path`

### Task 5.4: Calendar

**Order:** Parallel with Task 5.3.

**Files:** Create `views/calendar-view.tsx` (a month by due date with `due_from`/`due_to` and `order=due`; containers marked;
"+N" past three; the undated beside; first weekday by language), add it to `ITEM_VIEWS` for a project and for My work.
Test: `calendar-view.test.tsx`.

**Tests first:** four items on a day show three and "+1"; month navigation by keyboard; 31 Dec → 1 Jan in `Europe/Istanbul`
and `Pacific/Auckland` land on their own days; a month in the address that is not a month opens the current one.

**Commit:** `feat(web): see a project's items on a month calendar`

### Task 5.5: Saved views in the API

**Order:** After Task 5.1. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0012_projects_saved_views.sql`, `apps/api/src/features/projects/saved-views.ts`,
`http/saved-views.ts`; `packages/types/src/projects.ts` (the definition's schema, `SAVED_VIEW_NOT_FOUND`,
`SAVED_VIEWS_LIMIT`); `module.ts` (routes; audit `saved_view.deleted`; hooks); `cross-tenant.ts`; `docs/{API,SCHEMA,DATA}.md`.
Test: `http/saved-views.integration.test.ts`.

**Tests first:** personal by default, invisible to others; shared appears for every member of the project; the 51st personal →
`409`; a member deletes another's shared view → `403`, the lead → `204` with the trail; a definition over 4 KiB → `400`.

**Commit:** `feat(projects): save a view of a project's items, and share it with the project`

### Task 5.6: Saved views in the web

**Order:** After Tasks 5.3–5.5.

**Files:** Create `apps/web/src/features/projects/saved-views-menu.tsx` (save the current view, filters, grouping and sorting;
rename; share; delete), modify `views/view-tabs.tsx` (shared views beside the built-in ones). Test: their `.test.tsx`.

**Tests first:** a saved view opens the same address; a filter on a deleted status is dropped and said; a shared view's name in
Turkish sorts as the locale does.

**Commit:** `feat(web): save, share and open views of a project`

### Task 5.7: Save as template, and the workspace's templates

**Order:** After Task 3.3.

**Files:** Create `apps/api/src/features/projects/templates.ts`, `http/templates.ts` (save from a project: three levels, start
and due offsets from the project's start, estimates, links inside the project; list; rename; delete), `apps/web/src/features/projects/templates-page.tsx`
(settings, admins); modify `module.ts` (permission `projects.manage-templates`; audit `template.created`, `template.deleted`;
routes), `new-project-dialog.tsx` (shipped then the workspace's), `project-screen.tsx` (**Save as template**), `cross-tenant.ts`,
`docs/API.md`. Test: `templates.test.ts`, `http/templates.integration.test.ts`, their `.test.tsx`.

**Tests first:** as the first draft's Task 5.2 and 5.3: undated without a start; the 51st → `409 TEMPLATES_LIMIT`; 301 items →
`400`; a member saving → `403`; a shipped template cannot be renamed; editing the template leaves an earlier project's rows
identical (a digest before and after); a link to an item of another project is left out of the template and said.

**Commit:** `feat(projects): save a project as a template, and curate the workspace's templates`

### Task 5.8: The preview's world for planning

**Order:** After Tasks 5.2–5.7.

**Files:** `apps/api/src/testing/preview/projects.ts` (dated items in every stage, a 5 000-item project, two saved views, a
workspace template).

**Commit:** `test(projects): seed a planned project and a large one in the preview`

### Task 5.9: Verify M5 end to end

**Order:** Last. As Task 3.13, with `apps/web/e2e/projects-plan.e2e.ts` and `performance.e2e.ts` on the 5 000-item project.

### M5 end-to-end verification

- **Happy path** as "What the owner can click"; the critical path compared with a hand computation on the seeded project.
- **Invalid:** a bar dragged so its due falls before its start (refused, the bar returns); a 64 KiB template.
- **Unauthorized:** a member saving a template; deleting a shared view.
- **Concurrent:** two people dragging one bar (last write wins; the other sees the answer after its next read).
- **Timezone:** offsets add calendar days, the same in every zone; the calendar at month and year ends.
- **Performance:** design §6.23's timeline numbers at 300 and 5 000 items, measured and reported.
- **Narrow and keyboard only:** the timeline scrolls in its region; every date change by the panel's fields.

### Owner checkpoint (ask before M6)

1. **The working week behind "short of time" and Workload** (open question 10): Monday to Friday, eight hours, the same for
   everyone, no holidays? *Recommended:* yes, as constants; a per-person capacity later.
2. **The meeting view's default "since"**: seven days ago? *Recommended:* yes, the meeting's rhythm.
3. **Workload visible to every member** (it reads plans, never logged time)? *Recommended:* yes.

---

## M6 — Manage the portfolio

**Goal.** The weekly meeting runs from one screen: the Overview says which projects are late or at risk and what holds them,
down to the blocker chain; a meeting view says what changed since last week; a workload view shows who has too much; a
portfolio timeline shows every project's span and stages.

**What the owner can click on the preview.** The Overview's *At risk* row "Install waits on Supplier sign-off (Customer B), 5
days late"; a row *At risk* by "needs 62 h, 40 h of working time left"; switch on **Since last week** and read what finished,
what is due and what is blocked per project; open **Workload** and see one person at 140 % next week; open the **Portfolio
timeline**; narrow the window; switch to Turkish.

**Size.** 8 tasks: 3 API, 4 web, 1 verification.

### Task 6.1: Health, widened

**Order:** First of M6.

**Files:** Modify `packages/types/src/projects-health.ts` (inputs of design §6.15; rules `blocked_by_late` and `short_of_time`
in their places; `cause` by the pick rule; `WORKDAY_MINUTES`, `workingDays`), `apps/api/src/features/projects/overview.ts` (the
grouped reads for remaining, unestimated and people per stage and project; the complete count of items blocked by an open item
of another project, per the blocker's due date; the chains for the twenty blocked items per project whose first blocker is due
earliest, ≤ 5 indexed steps each), `packages/types/src/projects.ts` (`OverviewRow.cause`, the new reason codes),
`apps/web/src/features/projects/health.tsx` (the words). Test: `projects-health.test.ts` (every rule and its order, the pick
with ties, working days over weekends and a year end), `overview.test.ts`, `http/overview.integration.test.ts`.

**Tests first:** an in-project overdue blocker gives `items_overdue` with a `cause`, not `blocked_by_late`; a cross-project one
gives `blocked_by_late`; 62 h for one person with five working days → `short_of_time`; unestimated items are never counted as
zero; *Late* is never set by an estimate; a project with thirty blocked items, the overdue cross-project one last by every
other order, is still `blocked_by_late`; the route's rows equal `projectHealth` of facts read from the database in the test.
Mutation `projects-health-short-of-time-convicts` (the rule made *Late*).

**Commit:** `feat(projects): health sees blocked work and the time left, and says what holds a project`

### Task 6.2: The Overview, widened

**Order:** After Task 6.1.

**Files:** Modify `overview-table.tsx`, `overview-screen.tsx` (the cause under the reason; filters by lead and health in the
address; the narrow layout moving Lead and Why to the row's second line), the catalogues. Create
`apps/web/e2e/projects-overview.e2e.ts` (the first draft's Task 4.2: 23:30 and 00:30 local in `Europe/Istanbul`, `Pacific/Honolulu`
and `Pacific/Auckland`; narrow). Test: `overview-screen.test.tsx`.

**Tests first:** each reason and cause in both languages; "via 2 more" for a long chain; an archived blocker's words; the row is
one link; the midnight flip by the viewer's date.

**Commit:** `feat(web): the overview names the chain that holds a project`

### Task 6.3: The meeting view

**Order:** After Task 6.1.

**Files:** Modify `overview.ts` (`since`: finished since by `completed_at`, due in the next seven days, blocked count),
`packages/types/src/projects.ts`, `overview-screen.tsx` (**Since last week** in the address; each Late and At risk project
expanded with those lists). Test: `http/overview.integration.test.ts`, `overview-screen.test.tsx`.

**Tests first:** an item finished six days ago listed, eight days ago not; a project whose row date fell inside the week reads
"newly late"; `since` after `today` → `400`.

**Commit:** `feat(projects): the overview says what changed since the last meeting`

### Task 6.4: Workload

**Order:** Parallel with Task 6.3.

**Files:** Create `packages/types/src/projects-workload.ts` (spread an item's remaining evenly over its working days between
start, else today, and due), `apps/api/src/features/projects/workload.ts`, `http/workload.ts`,
`apps/web/src/features/projects/workload-screen.tsx` (route `projectsWorkload`; a row per member, a cell per week, the load
in hours and as a share of the week, over 100 % marked in words; unscheduled apart), the sidebar entry. Test:
`projects-workload.test.ts`, `http/workload.integration.test.ts`, `workload-screen.test.tsx`.

**Tests first:** an item of 16 h over two working weeks puts 8 h in each; a weekend-only span counts the next working day; no
logged time is read (the query log); every member may open it.

**Commit:** `feat(projects): see each person's planned load for the coming weeks`

### Task 6.5: The portfolio timeline

**Order:** After Task 5.3.

**Files:** Create `apps/api/src/features/projects/portfolio-timeline.ts`, `http/portfolio-timeline.ts` (`project-timeline`),
`apps/web/src/features/projects/portfolio-timeline.tsx` (a view of the Overview through the same registry pattern), the
catalogues. Test: `http/portfolio-timeline.integration.test.ts`, `portfolio-timeline.test.tsx`.

**Tests first:** a bar per non-archived project with its stages; health a word as well as a colour; a project with no dates
listed apart; 500 projects in one answer.

**Commit:** `feat(web): see every project's span and stages on one timeline`

### Task 6.6: The overview's hot path and the volume

**Order:** After Tasks 6.1–6.5.

**Files:** Modify `apps/api/src/cli/budget-latency.ts` (`HOT_PATHS.projects` times `GET project-overview` for 500 projects and
50 000 items with chat busy, its baseline), `apps/api/src/cli/budget-latency.test.ts`; create
`apps/api/src/testing/projects-volume.ts` (500 projects, 50 000 items, a third with stages, 100 000 links, Turkish names),
`http/overview-volume.integration.test.ts`.

**Tests first:** the overview, the timeline at 5 000 items, a link write and the rollups each within design §6.23 and using the
named indexes (`EXPLAIN` in the test).

**Commit:** `perf(projects): measure the overview, the timeline and the cycle walk at the workspace limits`

### Task 6.7: The preview's world for the portfolio

**Files:** `apps/api/src/testing/preview/projects.ts` (fourteen projects in every health and reason, one overloaded person).

**Commit:** `test(projects): seed a portfolio in every health for the preview`

### Task 6.8: Verify M6 end to end

**Order:** Last. As Task 3.13, with `projects-overview.e2e.ts`.

### M6 end-to-end verification

- **Happy path** as "What the owner can click"; every row's health compared with `projectHealth` run on `psql` rows.
- **Invalid:** `today` two days off, `since` after `today`, `today=2026-13-01`.
- **Unauthorized:** a member of another workspace; a guest without `projects`.
- **Concurrent:** a blocker finished in one tab while the overview is open in another: the next read shows the new health.
- **Timezone:** the flip at local midnight in three zones.
- **Performance:** the volume test's numbers reported.
- **Turkish:** every reason and cause; month names.

### Owner checkpoint (ask before M7)

1. **Status lines in a chat thread: every status change, or only open↔done?** *Recommended:* every change.
2. **"Discuss in chat" on an item whose project has no channel:** pick a channel each time, or set the project's first?
   *Recommended:* pick a channel; the header offers to set one.
3. **The warning when a private channel's message becomes an item:** *Recommended:* keep the design's sentence.

---

## M7 — The chat link, and Projects-only settings

**Goal.** Where chat runs: a message becomes an item, a project and an item have a conversation in chat, a status change posts
a short line in the item's thread. Where chat is not run, stopped, or Projects is not granted, nothing breaks and nothing tells
the difference. A Projects-only workspace's settings say nothing of channels or messages.

**What the owner can click on the preview.** In a channel, a message's menu → **Create item…** → the item opens with its thread;
on the item, **Discuss in chat** beside its comments; change the status → one line in the thread; stop chat in Administration →
Modules: the item still changes, no line, no error; in the Projects-only preview, open every settings page.

**Size.** 8 tasks: the first draft's six (design §6.9, unchanged in substance) and two.

Tasks 7.1–7.6 are the first draft's chat link (design §6.9), unchanged in substance but for this: the item's entry is
**Discuss in chat** beside its comments, and nothing is mirrored between comments and the thread (design §6.9, amended).

### Task 7.1: Chat names projects as an optional partner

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

### Task 7.2: Chat's table of conversations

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

### Task 7.3: The conversation routes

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

### Task 7.4: Status lines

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

### Task 7.5: The second world of degradation

**Files:** Modify `apps/api/src/testing/degradation.ts` and `apps/api/src/degradation.test.ts` (each scenario runs twice: the
partner left out of the build, and the partner run but not granted to the workspace), `docs/MODULES.md` §8 and §10 (the row
"a partner that runs but is not granted" turns to built). Mutation `degradation-skips-the-ungranted-world`.

- [ ] **Step 1: Write the failing test:** chat's scenario run with projects in the build but not granted to the workspace.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/degradation.test.ts apps/api/src/testing/degradation.test.ts`. Expected: FAIL (one world only).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same and `bun run mutate --changed=origin/main`. Expected: PASS, the mutation caught.
- [ ] **Step 5: Commit** `test(modules): run each degradation scenario with the partner withheld from the workspace`

### Task 7.6: The chat link in the web

**Order:** After Tasks 7.3–6.4.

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

### M7 end-to-end verification (chat link)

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

### Task 7.7: Settings pages in a Projects-only workspace

**Order:** Before M8; independent of Tasks 7.1–7.6.

**Files:** Modify the settings pages whose words assume chat (`apps/web/src/features/settings/pages/`: roles and grants'
channel actions, guests and guest invitations as assigned conversations, Data's title and description, the retention card,
audit action words), so that where the workspace does not run chat they speak of work and items, or are not drawn; the
catalogues. Test: their `.test.tsx`, `apps/web/e2e/modules-projects.e2e.ts` (every settings page opened, no chat word, no chat
request).

**Tests first:** in the projects-only frame, `/settings/data` is titled without retention and says nothing of what is said;
the guest pages say nothing of channels; with chat running, each page is as today.

**Commit:** `fix(web): settings speak of work, not channels, where a workspace runs only projects`

### Task 7.8: Verify M7 end to end

**Order:** Last. The verification above, and the Projects-only settings walk of Task 7.7, on both previews.

### Owner checkpoint (ask before M8)

1. **Is a Projects-only package sold on the shared cloud in this release** (open question 1)? *Recommended:* no; Projects-only
   runs as `MODULES=projects`; a yes starts the work item zero plan first.
2. **Retention for items** in a Projects-only workspace: none (a project is the workspace's record), or a setting?
   *Recommended:* none, as design §6.8; the card stays hidden.
3. **The changelog's Featured card for Projects?** *Recommended:* yes, one card, with the Removed line for Issues.

---

## M8 — Release readiness

**Goal.** Projects is documented, measured, accessible and rehearsed, and `bun run verify` passes.

**What the owner can click.** The changelog entry, `UX.md`'s Projects section, the glossary in both languages; the release
rehearsal restoring a copy.

**Size.** 6 tasks.

### Task 8.1: The documents

**Files:** `docs/UX.md` (a Projects section: doors, sidebar, overview and meeting view, project views, the tree, the item
panel, links, time and its privacy, states, keyboard, narrow), `docs/API.md`, `docs/SCHEMA.md`, `docs/DATA.md`,
`docs/GLOSSARY.md` (final rows, English and Turkish; *Issues / Sorunlar* leaves), `docs/MODULES.md` (§8 rows held, §10 steps,
§11 section final), `docs/MODULE-GUIDE.md` if an example still names issues, the decisions (numbers re-checked at rebase,
`bun run decisions:index`), `README.md`.

**Tests first:** `bun run check:docs && bun --no-env-file --env-file=.env.test test scripts/check-docs.test.ts apps/api/src/module-listing.test.ts apps/api/src/testing/module-guide.test.ts`.

**Commit:** `docs(modules): describe Purlay Projects, its screens, its data and its words`

### Task 8.2: The changelog and the deploy notes

**Files:** `docs/changelog/changes.md` (Featured *Projects*; Added; Removed *Issues* with the redirect; Changed: the rail's
doors; the first line of the release notes: **back up before upgrading**, and stop old nodes first, as D-364 says),
`docs/DEPLOY.md` (*Upgrading from a release that ran issues*, checked against what was built; the later migrations are additive
and need no exception). Test: `scripts/changelog.test.ts`.

**Commit:** `docs(changelog): announce Purlay Projects and how to upgrade to it`

### Task 8.3: Budgets

**Files:** `scripts/budget-web.ts` (`MODULE_BYTES.projects` and each view's chunk set from the measured size with the house's
margin and a dated reason; `SHELL_BYTES` as Task 3.1 left it), the latency baselines if a line moved.

**Tests first:** `bun run build:web:mapped && bun run budget:web && bun run budget:api && bun run budget:latency && bun run budget:workspace-cohort`;
the numbers in the commit body.

**Commit:** `perf(web): bound the projects chunks at their measured size`

### Task 8.4: Accessibility and the keyboard

**Files:** `apps/web/e2e/a11y.e2e.ts` (overview and meeting view, List as tree, Board, Timeline, Calendar, item panel with
links, time and comments, My work, Workload, New project, templates page, sidebar; both themes), `apps/web/e2e/visual.e2e.ts`,
`apps/web/e2e/projects-keyboard.e2e.ts` (keyboard only: make a project, three levels, link two items, log time, move a card by
menu, close a stage, change a date on the timeline by the panel, open from the palette).

**Tests first:** every violation fixed, none waived (`CONTRIBUTING.md` §5); new snapshots looked at before committing.

**Commit:** `test(web): hold the projects screens to axe and to a keyboard-only path`

### Task 8.5: The release rehearsal and the whole gate

**Order:** Last but one.

- Repeat Task 1.15 Steps 1–6 from the tip of the branch (upgrade from the last release with seeded issues, both `MODULES`
  values, API versus database, the backup restored and opened on the previous release), now with every later migration.
- `bun run mutate --changed=origin/main` (all caught); `bun run verify` with the database; `bun run test:e2e`,
  `bun run test:modules-none`, `bun run test:modules-projects`.

### Task 8.6: A reading by someone who did not write it

Hand the diff and the design (not this plan's account) to someone who did not write it, and ask for the failing case
(`CONTRIBUTING.md` §6.9). Each finding is fixed test-first or answered in writing.

### M8 end-to-end verification

The design's real-world scenarios (§10, 1–22) run once more on a started server and a browser, each reported with what was done
and what was seen; any that cannot be run is said so, not claimed.

### Owner checkpoint (ask before release)

1. **Go or no-go for the release that carries the rename migration**, with the backup line first in its notes.
   *Recommended:* go once Task 8.5 is green and the rollback rehearsal opened the previous release.
2. **Stop old nodes before migrating** (D-364's upgrading rule). *Recommended:* yes, as written in `DEPLOY.md`.

---

## Risks and rollback, per milestone

| Milestone | Main risk | Mitigation | Rollback |
|---|---|---|---|
| M1 | The rename or the core rewrite corrupts or loses rows; a `MODULES=chat` database misses the rename | two-path convergence test, the digest over 10 000 rows, the successor-rule tests, the rehearsal on a release-made database, `modules:upgrade` in every cell | before release: revert the branch's commits (nothing shipped). After release: restore the backup taken before the upgrade (`ARCHITECTURE.md` §11 step 6), losing later writes |
| M1 | A bulk rename touches chat's GitHub *issues* features | every replacement reviewed per file; the GitHub tests and the upgrade test's GitHub rows stay green | revert the commit |
| M2 | A core import of chat grows, or Projects-only asks a chat route | `web-fences.test.ts`, `chatless-shell.test.tsx`, `modules-projects.e2e.ts`'s network assertion | revert the shell commits; the manifest slots are additive |
| M3 | A deadlock through a branch move, or a parent finishing over open work at level 2 | the restated lock order, its concurrency suites and mutations; the deferred depth key as a backstop | revert; the migrations are additive and inert under an older image |
| M3 | The shell grows past its bound again | Task 3.1 first; `budget:web` at each milestone end | revert the screen that grew it |
| M4 | A cycle closes under concurrency, or a blocked item finishes unseen | the walk over the wait graph under the workspace row; fifty-round suite; mutations | `bun run module:suspend projects` stops writes; revert |
| M4 | Time read as surveillance | the visibility rules tested per role; no notice or ranking about time | revert the screens; entries stay |
| M5 | A 5 000-item timeline too slow, or a drag-only action | windowing, `performance.e2e.ts`, the panel's date fields | revert the view; List stays |
| M6 | Two people see two healths, or a guess convicts a project | one pure function; `short_of_time` at risk only, its mutation; the midnight spec | revert the screen; the route stays |
| M7 | A status line posted twice or into a channel the actor cannot see; chat breaks when projects is off | fact keyed on `factId`, channel-visibility rows, both worlds of degradation | `bun run module:suspend projects` stops the link; the chat migration is additive |
| M8 | A budget or an axe failure found late | each milestone runs `budget:web` and its screens' axe | fix, never waive |

## Task dependency overview

```
M1  (done) 1.1 … 1.15
M2  (done) 2.1 … 2.6
M3  3.1 client out of shell ║ 3.2 decision ── 3.3 templates v2 ── 3.4 three levels (migration) ── 3.9 comments API (migration)
    3.1 + 3.3 ── 3.5 project screen ── 3.6 item panel ── 3.7 tree ║ 3.8 board ;  3.6 + 3.9 ── 3.10 comments web ;  3.6 ── 3.11 palette
    3.12 preview ── 3.13 verify
M4  4.1 migration ── 4.2 links ── 4.3 blocking ── 4.7 links web
              └──── 4.4 dates + rollups ── 4.5 time entries ── 4.6 timer ── 4.9 time web ;  4.4 ── 4.8 dates web
    4.10 hooks (after 4.2–4.6) ;  4.11 my work (after 4.8, 4.9) ;  4.12 preview ── 4.13 verify
M5  5.1 stages ║ 5.2 timeline API ── 5.3 timeline ║ 5.4 calendar ;  5.5 saved views API (migration) ── 5.6 web ;  5.7 templates
    5.8 preview ── 5.9 verify
M6  6.1 health ── 6.2 overview ║ 6.3 meeting view ║ 6.4 workload ;  6.5 portfolio timeline (after 5.3) ── 6.6 volume ── 6.7 ── 6.8
M7  7.1 chat optional ── 7.2 chat migration ── 7.3 routes ── 7.4 status lines ── 7.6 web ; 7.5 second world ║ 7.7 projects-only settings ── 7.8 verify
M8  8.1 docs ║ 8.2 changelog ║ 8.3 budgets ║ 8.4 a11y ── 8.5 rehearsal + verify ── 8.6 independent reading
```

`║` marks tasks that may run at once. Their shared files are the catalogues (`en.ts`, `tr.ts`), `ITEM_VIEWS` and the projects
manifest: each adds its own keys, entries and routes, and the second to land rebases onto the first. Migration tasks (3.4, 3.9,
4.1, 5.5, and 7.2 for chat's set) never run at once: one migration number at a time.
