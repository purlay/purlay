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
  `WORK_ITEMS_PER_PROJECT_MAX = 2_000` (5 000 from Task 3.5, the owner's answer) → `409 PROJECT_ITEMS_LIMIT`; `TEMPLATES_PER_WORKSPACE_MAX = 50` →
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
- The limits of design §6.19 beside those above (`WORK_ITEMS_PER_PROJECT_MAX` becomes 5 000 in Task 3.5, decided by the owner
  on 2026-11-30), and its errors, each added in the task that first answers it.
- The web of design §6.25 and `UX.md` §9: one snapshot per project, windowed views, optimistic changes the server's answer
  settles, a motion system on `transform` and `opacity` with every duration 0 under reduced motion, dark first in three
  themes, and the performance gate per milestone.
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
  in the chunk, a frame-time comparison with our own primitive, the alternative beside it; 6 KB gzipped at most for motion and
  windowing together). The board's drag is the browser's own drag and drop (the owner's answer); the timeline's is pointer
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
ending in something the owner clicks through on the preview with a rich seeded world. The same day the owner required the
interface to be **animated, smooth and fluid, dark first, and fast with thousands of items and a large timeline** (design
§6.25, `UX.md` §9): the motion system, the windowing primitive, optimistic changes and a performance gate are built at the
start of M3, before any screen that uses them. An independent review of this plan (2026-11-30) is applied throughout.

**The owner's answers (2026-11-30), binding.** Every container type (stage, epic, milestone) closes only by its lead or an
admin; a task with sub-tasks closes by anyone once they are done. Items have comments of their own and, where chat runs, a
chat thread, not mirrored. A project holds up to 5 000 items. The board's drag is the browser's own drag and drop plus the
status menu. A blocked item finishes over an open blocker only by the lead or an admin, with a mandatory reason, audited.
Another person's time entries are seen by the lead and admins; members see totals; nobody sees a running timer. Estimates are
time only. A blocker in an archived project keeps blocking. The working week is Monday to Friday, eight hours, no holidays.
No workspace time zone. The shell's bound is raised by a dated decision if moving the projects client out is not enough.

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
  performance gate below. M8 adds only the cross-browser run and the whole set.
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

### Delivery, per milestone

1. The screens are built by a specialist in UI and UX, against `UX.md` (its §9 motion system), the tokens and the design.
2. An independent quality review audits the milestone against the design and this plan before anyone else sees it, and its
   findings are fixed or answered.
3. A tester drives it end to end as a person would, on the running preview (`bun run preview`), with no shortcut through the
   API, and reports what was done and seen, with the performance gate's numbers, including what could not be tried.
4. Only then the owner sees it on the preview, in the dark theme first; the next milestone starts after the owner's word.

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
when they are added, set from the measured size with a margin; Task 8.3 only tightens them.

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

## M4 — Dependencies and time

**Goal.** Items block each other across projects and cannot finish over an open blocker; every item has a start, a due date,
an estimate, a remaining and the time logged on it, by hand or by a timer; parents, stages and projects roll them up; My work
shows a person's work with all of it.

**What the owner can click on the preview.** Open *Install* and see "Blocked by Supplier sign-off (Customer B), 5 days late";
try to finish it (moves back, naming the blocker); finish it anyway as the lead, with a reason that appears as a reason, not an
editable comment; add a link that would close a cycle (refused, the path shown); give a task an estimate of "6 sa", log "1 sa
30 dk", start the timer from My work, stop it; see the stage's progress move "by estimate"; sign in as the member and try to
read a colleague's entries (refused, the totals shown); find the forgotten timer on your own account asking for its minutes.

**Size.** 13 tasks: 6 API, 5 web, 2 wiring, preview and verification. One migration group.

### Task 4.1: Links, time and their data hooks

**Order:** First of M4. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0015_projects_links_time.sql` (`logged_minutes`; `work_item_links`,
`time_entries`, `work_item_timers`, their enums and indexes, design §6.18), `0016_projects_time_indexes.sql`
(`-- purlay: no-transaction`: the workload index on `work_items`, `CONCURRENTLY`). Modify `module.ts` (the three tables'
hooks: erasure, member left — the timer goes —, purge, export, personal export), `testing.ts` (`seedLifecycle`), `export.ts`,
`personal-export.ts`, `facts.ts`, `packages/db/src/{table-owners,table-lifecycle,schema}.ts`, `apps/api/src/features/projects/schema.ts`,
`docs/SCHEMA.md`, `docs/DATA.md`. Test: `projects-migration.integration.test.ts`, `apps/api/src/module-lifecycle.integration.test.ts`,
the export suites.

**Tests first:** both paths converge; a link to itself, a second link of a pair in either direction or kind, a link across
workspaces, an entry of 0 or 1 441 minutes, a second timer for one person: each refused by the database; deleting an item
removes its links, entries and timer; the purge empties all three; member left removes the timer.

**Commit:** `feat(db): add links between items, time entries and timers, with their data hooks`

### Task 4.2: Links, and the wait graph without cycles

**Order:** After Task 4.1.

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

### Task 4.3: A blocked item cannot finish

**Order:** After Task 4.2.

**Files:** Modify `gate.ts` (after the gate, the blocker check without lock; `override: { reason }` for the lead or
`projects.override-block`, writing a comment of kind `override_reason` and `work_item.block_overridden`; on a single item's
finish or delete, the items unblocked are told `work_item_unblocked`, recipients filtered by `membershipReachesModule`; a
project's or a branch's delete tells nobody), `comments.ts` (an override reason is neither edited nor deleted alone, nor
counted), `list.ts` and `snapshot.ts` (`blocked` per item), `module.ts` (permission `projects.override-block`, notice kind
`work_item_unblocked`), `packages/types/src/projects.ts` (`BLOCKED_BY_OPEN_ITEM`, `UpdateWorkItemRequest.override`),
`notice-words.ts`. Test: `http/blocking.integration.test.ts`.

**Tests first:** finishing B while A is open → `409 BLOCKED_BY_OPEN_ITEM` naming A, with *Won't do* the same; a member's
override → `403` naming who may; the lead's → `200`, a reason comment that cannot be edited (`403`) or deleted alone, the trail
entry with blocker ids and comment id; an admin's with no lead → `200`; on an item with 1 000 comments the override still
works; finishing A tells B's assignee and followers once, a guest without `projects` nobody; deleting A tells them too and the
trail counts `links`; deleting A's project tells nobody; a stage blocked by another stage cannot close; the gate's refusal
comes before the blocker's.

**Commit:** `feat(projects): an item cannot finish while what blocks it is open, but by its lead's recorded word`

### Task 4.4: Dates, estimates and rollups

**Order:** After Task 4.3 (both touch `list.ts` and `snapshot.ts`).

**Files:** Create `packages/types/src/projects-rollup.ts` (`rollup(nodes)`: progress by estimate or count with its basis; span
and "ends after its due"; estimate beside the own guess; logged; remaining over leaves only, design §6.14),
`packages/types/src/projects-duration.ts` (parse and format minutes in English and Turkish). Modify `place.ts` (`startsOn`,
`estimateMinutes`, `remainingMinutes` on make and change; a new estimate clears a set remaining), `list.ts` (rows and filters
of design §6.20; `order=start`), `packages/types/src/projects.ts`, `docs/API.md`. Test: `projects-rollup.test.ts`,
`projects-duration.test.ts`, `http/work-items.integration.test.ts`.

**Tests first:** progress by estimate with two unestimated leaves said; by count with none estimated; a 40 h task over 38 h of
sub-tasks has 38 h remaining; a done leaf's remaining 0; span over three levels; "ends after its due"; `"1 sa 30 dk"`,
`"1.5h"`, `"90m"`, `"1h30"` → 90, `"abc"` and `"-1h"` refused; a due before a start → `400`.

**Commit:** `feat(projects): give items a start and an estimate, and roll them up through the tree`

### Task 4.5: Time entries

**Order:** After Task 4.4.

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

### Task 4.6: The timer

**Order:** After Task 4.5.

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

### Task 4.7: Links in the web

**Order:** After Tasks 4.3 and 3.12.

**Files:** Create `apps/web/src/features/projects/item-links.tsx` (Blocks, Blocked by, Related; add by searching items across
projects with the find; remove; an archived side named "(archived project)"), `finish-anyway-dialog.tsx`; modify
`item-panel.tsx`, `views/list-view.tsx` and `views/board-view.tsx` (blocked as a word and a glyph), the catalogues. Test:
their `.test.tsx`.

**Tests first:** a refused finish moves back, names the blockers and, for the lead, offers **Finish anyway** with a required
reason, shown afterwards as a reason without edit or delete; a member sees who may; `LINK_CYCLE` shows the path's titles.

**Commit:** `feat(web): link items, see what blocks them, and finish over a blocker when the lead decides`

### Task 4.8: Dates, estimates and rollups in the web

**Order:** After Tasks 4.4 and 3.13.

**Files:** Modify `item-panel.tsx` (start, due, estimate, remaining, logged), `views/list-view.tsx` (progress and remaining on
parent rows from `rollup()`; sort by start and remaining), `project-screen.tsx` (the project's progress), the catalogues. Test:
their `.test.tsx`.

**Tests first:** "6 sa" saved as 360 and shown at once; a due before the start moves back with the words; a parent row shows "40 %
by estimate · 2 without estimate"; remaining reads "derived" until set; "3 sa 30 dk" in Turkish.

**Commit:** `feat(web): plan an item's dates and estimate, and see the tree's progress`

### Task 4.9: Time and the timer in the web

**Order:** After Tasks 4.6 and 4.8.

**Files:** Create `apps/web/src/features/projects/item-time.tsx` (log, list one's own entries — everyone's for the lead —,
edit, delete), `timer-control.tsx` (start and stop; the running timer's item and elapsed time in the projects sidebar; the
"did you forget it?" prompt), `my-time-screen.tsx` (route `projectsMyTime: '/w/:slug/projects/mine/time'`), the catalogues,
`scripts/budget-web.ts`. Test: their `.test.tsx`, `apps/web/e2e/projects-time.e2e.ts`.

**Tests first:** log "1 sa 30 dk"; a member sees totals, not a colleague's entries; the timer survives a reload; 14 hours prompts
with 12 h prefilled; the timer started at 23:50 and stopped at 00:20 in `Europe/Istanbul` with Playwright's clock logs on the
first day.

**Commit:** `feat(web): log time by hand or by a timer, and see one's own days`

### Task 4.10: Tenancy, budgets and mutations for M4's routes

**Order:** After Tasks 4.2–4.6.

**Files:** `apps/api/src/testing/cross-tenant.ts` (every route of M4), `http/budget.integration.test.ts`,
`apps/api/src/cli/budget-latency.ts` (a time entry write and a timer stop), `scripts/mutations/api-projects.ts`. Test:
`cross-tenant.test.ts`, `entitlement.integration.test.ts`, `modules-off.integration.test.ts`.

**Tests first:** `cross-tenant.test.ts` fails naming each unclassified route; then green.

**Commit:** `test(projects): hold links, time and timers to their tenant and their budget`

### Task 4.11: My work

**Order:** After Tasks 4.8 and 4.9.

**Files:** Create `apps/web/src/features/projects/my-work-screen.tsx` (route `projectsMine: '/w/:slug/projects/mine'`: my open
items grouped *Overdue*, *Today*, *This week*, *Later*, *No date*, in `windowed-rows`, each with blocked, remaining and the
timer; then my done items since the start of my day 14 days ago, sent as an instant), the sidebar's **My work** entry with its
count (drawn from here on), the catalogues, `scripts/budget-web.ts`. Test: `my-work-screen.test.tsx`.

**Tests first:** groups by the viewer's date; archived projects' items absent; a blocked item says by what; the four states; the
count matches the overview's `myOpenCount`; an item finished 13 days 23 hours ago in the viewer's zone listed, 14 days 1 hour not.

**Commit:** `feat(web): see my work across projects, with what blocks it and the time left`

### Task 4.12: The preview's world for dependencies and time

**Order:** After Tasks 4.2–4.6.

**Files:** `apps/api/src/testing/preview/projects.ts`, `work-items.ts`, `summary.ts` (links across projects with a chain of
three, an overdue blocker in another project, estimates on most leaves, a month of entries for four people, a timer on the
owner's own account started fourteen hours before the seed runs). Test: `apps/api/src/testing/preview/projects.test.ts`.

**Tests first:** no cycle in the seeded wait graph; every day within its 24 hours; `logged_minutes` equal to the entries' sums.

**Commit:** `test(projects): seed blocked chains, estimates, time and a forgotten timer in the preview`

### Task 4.13: Verify M4 end to end, with the performance gate

**Order:** Last.

- `apps/web/e2e/projects-time.e2e.ts` and a blocked-chain path in `projects-work.e2e.ts`.
- The performance gate gains My work's scroll and the panel with links and time; axe and visual snapshots of the new parts in
  three themes.
- Concurrency: `links.concurrency`, `timer.concurrency`, the M3 suites; mutations `projects-link-walk-skips-the-parent-edge`,
  `projects-link-write-skips-the-workspace-lock`, `projects-link-walk-carries-paths`, `projects-blocked-check-skipped`,
  `projects-logged-minutes-not-updated`.
- The gates of Task 3.19.

### M4 end-to-end verification

- **Happy path** as "What the owner can click", with `select … from work_item_links`, `time_entries`, `work_items.logged_minutes`
  and the snapshot agreeing with the screen.
- **Invalid:** a cycle through a parent; a 25-hour day; "abc" as a duration; a due before a start; `startedOn` two days off.
- **Unauthorized:** the member overriding a blocker, logging for a colleague, reading a colleague's entries, editing a reason.
- **Concurrent:** two links racing to close a cycle; a stop racing a delete; a blocker finished while its dependant is finished.
- **Timezone near midnight:** the timer across midnight; My work's *Today* at 23:30 and 00:30 local; "done lately" at its edge.
- **Repeated request:** **Log time** double-clicked; **Start** pressed twice.
- **Turkish:** "1 sa 30 dk" in and out; the refusals in Turkish.
- **DB failure:** the database stopped during a timer stop: no entry, the timer still running after restart.

### Owner decisions this milestone rests on (answered 2026-11-30)

The lead and admins finish over a blocker, with a mandatory reason, audited. The lead and admins see others' entries; members
see totals; nobody a running timer. Estimates in time only. Archived projects' blockers keep blocking. **Nothing is asked
before M5** but the owner's word on the preview.

---

## M5 — Plan the project

**Goal.** A lead plans a project on one screen: stages as gated, dated containers with their progress; a Timeline of every item
with its dependencies and the critical path; a Calendar; saved views; and projects made from, and saved as, templates.

**What the owner can click on the preview.** Open the seeded delivery project's **Timeline**: stages as summary bars, tasks
as bars, arrows between blocked items, the critical path marked; drag a bar and its ends and watch it settle, the panel's dates
following; see a blocked task that starts before its blocker is due flagged; zoom from days to months; switch to **Calendar**;
save "My overdue in Trial" as a view and share it; **Save as template** and make a new project from it; open the 5 000-item
project's Timeline and scroll and zoom.

**Size.** 12 tasks: a rendering spike, 3 Timeline tasks, 2 for saved views, 2 for stages and the critical path, calendar,
templates, preview and verification. One migration.

### Task 5.1: Stages in the screen

**Order:** First of M5.

**Files:** Modify `project-screen.tsx` (the current stage, its progress and its dates in the header; a stage strip above the
views), `views/list-view.tsx` (a stage row shows its gate: "3 open, closes by Ayşe"), `item-panel.tsx` (**Close stage** for the
gatekeeper, its refusal with the open count and a link to them), the catalogues. Test: their `.test.tsx`.

**Tests first:** the strip marks the current stage by design §6.4's rule; a stage that ends after its due is flagged; the
gatekeeper sees **Close stage**, others see who closes it; a refusal moves back and lists the open items.

**Commit:** `feat(web): see a project's stages, their gates and their progress`

### Task 5.2: The critical path

**Order:** Parallel with Task 5.1.

**Files:** Create `packages/types/src/projects-critical-path.ts` (`criticalPath(items, links)` as design §6.17 defines it,
linear; items without a span listed apart). Modify `snapshot.ts` (items of other projects that a link reaches, with their dates
only). Test: `projects-critical-path.test.ts` (a ten-item fixture computed by hand; ties by id; an isolated item; a chain through
a parent), `http/snapshot.integration.test.ts`.

**Commit:** `feat(projects): find a project's critical path from its dated chains`

### Task 5.3: How the Timeline is drawn — a measured spike

**Order:** Before Tasks 5.4–5.6.

**Files:** Create `docs/spikes/timeline-rendering.md` (DOM rows with positioned bars, SVG, and canvas compared on the 5 000-item
project with its links: frame time while scrolling and zooming, memory, how arrows to rows outside the window are drawn, how a
screen reader reads bars, how a drag is hit-tested; the choice and why). Throwaway code stays in the scratch directory.

**Commit:** `docs(spikes): measure how a five-thousand-row timeline is drawn`

### Task 5.4: The Timeline: grid and bars

**Order:** After Task 5.3.

**Files:** Create `views/timeline-view.tsx` and its grid (rows as the tree in `windowed-rows`; days, weeks or months windowed
horizontally; bars, summary bars of parents, hatched "assumed" bars; the today line; a skeleton of bar lanes; zoom animated
on `transform`), its entry in `ITEM_VIEWS`, `scripts/budget-web.ts`. Test: `timeline-view.test.tsx`.

**Tests first:** bars at their dates in three zones; an item with a due date and an estimate but no start drawn hatched; the
undated listed apart; bars have names for a screen reader ("Install, 2 Dec to 9 Dec"); 5 000 rows mount only the window in both
directions.

**Commit:** `feat(web): see a project's items on a timeline`

### Task 5.5: The Timeline: arrows, critical path and flags

**Order:** After Task 5.4.

**Files:** `views/timeline-arrows.tsx` (arrows for `blocks` links, including to rows outside the window as the spike chose; the
critical path marked and said in words above the chart; "starts before its blocker is due" flagged). Test: its `.test.tsx`.

**Tests first:** the critical path equals `criticalPath` on the seeded project; a flagged bar says why to a screen reader; arrows
redraw within the frame budget while scrolling.

**Commit:** `feat(web): draw a project's dependencies and critical path on its timeline`

### Task 5.6: The Timeline: dragging bars

**Order:** After Task 5.5.

**Files:** `views/timeline-drag.ts` (pointer events with `setPointerCapture`; the bar or an end moved by `transform` each
animation frame; snapped to days; written once on release through the optimistic helper; Escape cancels; a refused write
moves back), `item-panel.tsx` (the keyboard's way: its date fields). Test: `timeline-drag.test.ts`,
`apps/web/e2e/projects-plan.e2e.ts`.

**Tests first:** dragging an end changes `dueOn` once on release; a due before the start moves back; Escape restores; touch and
mouse both; no layout read during the drag (a performance trace in the e2e).

**Commit:** `feat(web): plan dates by dragging bars on the timeline`

### Task 5.7: Calendar

**Order:** Parallel with Tasks 5.4–5.6.

**Files:** Create `views/calendar-view.tsx` (a month by due date with `due_from`/`due_to` and `order=due` for My work and from
the snapshot for a project; containers marked; "+N" past three; the undated beside; first weekday by language; months slide),
its entry in `ITEM_VIEWS`, `scripts/budget-web.ts`. Test: `calendar-view.test.tsx`.

**Tests first:** four items on a day show three and "+1"; month navigation by keyboard; 31 Dec → 1 Jan in `Europe/Istanbul` and
`Pacific/Auckland` on their own days; a month in the address that is not a month opens the current one.

**Commit:** `feat(web): see a project's items on a month calendar`

### Task 5.8: Saved views in the API

**Order:** After Task 5.1. Not parallel with another migration task.

**Files:** Create `packages/db/migrations/projects/0017_projects_saved_views.sql` (with its indexes and the hooks of the table),
`apps/api/src/features/projects/saved-views.ts`, `http/saved-views.ts`; `packages/types/src/projects.ts` (the definition's
schema, `SAVED_VIEW_NOT_FOUND`, `SAVED_VIEWS_LIMIT`); `module.ts` (routes; audit `saved_view.deleted`; hooks); `cross-tenant.ts`;
`docs/{API,SCHEMA,DATA}.md`. Test: `http/saved-views.integration.test.ts`.

**Tests first:** personal by default, invisible to others; shared appears for every member of the project; the 51st personal →
`409`, counted under the workspace's row; a member deletes another's shared view → `403`, the lead → `204` with the trail; a
definition over 4 KiB → `400`.

**Commit:** `feat(projects): save a view of a project's items, and share it with the project`

### Task 5.9: Saved views in the web

**Order:** After Tasks 5.4 and 5.8.

**Files:** Create `apps/web/src/features/projects/saved-views-menu.tsx`, modify `views/view-tabs.tsx`. Test: their `.test.tsx`.

**Tests first:** a saved view opens the same address; a filter on a deleted status is dropped and said; a shared view's Turkish
name sorts as the locale does.

**Commit:** `feat(web): save, share and open views of a project`

### Task 5.10: Save as template, and the workspace's templates

**Order:** After Task 4.2 (templates carry links).

**Files:** Create `apps/api/src/features/projects/templates.ts`, `http/templates.ts` (save from a project: three levels, start
and due offsets, estimates, links inside the project; list; rename; delete), `apps/web/src/features/projects/templates-page.tsx`
(settings, admins); modify `module.ts` (permission `projects.manage-templates`; audit `template.created`, `template.deleted`;
routes), `new-project-dialog.tsx`, `project-screen.tsx` (**Save as template**), `cross-tenant.ts`, `docs/API.md`. Test:
`templates.test.ts`, `http/templates.integration.test.ts`, their `.test.tsx`.

**Tests first:** undated without a start; the 51st → `409 TEMPLATES_LIMIT`; 301 items → `400`; a member saving → `403`; a shipped
template cannot be renamed; editing the template leaves an earlier project's rows identical (a digest); a link to another
project's item left out and said.

**Commit:** `feat(projects): save a project as a template, and curate the workspace's templates`

### Task 5.11: The preview's world for planning

**Files:** `apps/api/src/testing/preview/projects.ts` (dated items in every stage, links forming a visible critical path, two
saved views, a workspace template).

**Commit:** `test(projects): seed a planned project for the preview`

### Task 5.12: Verify M5 end to end, with the performance gate

**Order:** Last.

- `apps/web/e2e/projects-plan.e2e.ts`; the performance gate gains Timeline scroll, zoom and bar drag at 5 000 items and its first
  paint; axe and visual snapshots of Timeline, Calendar and the templates page in three themes.
- The gates of Task 3.19; the M3 and M4 concurrency suites; mutations `projects-critical-path-ignores-parent-edge`.

### M5 end-to-end verification

- **Happy path** as "What the owner can click"; the critical path compared with a hand computation on the seeded project.
- **Invalid:** a bar dragged so its due falls before its start (moves back); a 64 KiB template.
- **Unauthorized:** the member saving a template; deleting a shared view.
- **Concurrent:** two people dragging one bar (the last answer wins; the other sees "changed by" and the name, design §6.25).
- **Timezone:** offsets add calendar days, the same in every zone; the calendar at month and year ends.
- **Performance:** design §6.23's timeline numbers at 300 and 5 000 items, measured and reported.
- **Narrow and keyboard only:** the timeline scrolls in its region; every date change by the panel's fields.

### Owner decisions this milestone rests on (answered 2026-11-30)

Only admins curate templates; the editor is a project. The Timeline never moves dates by itself. The calendar's first weekday
from the person's language. **Nothing is asked before M6** but the owner's word on the preview.

---

## M6 — Manage the portfolio

**Goal.** The weekly meeting runs from one screen: the Overview says which projects are late or at risk and what holds them,
down to the blocker chain; a meeting view says what changed since last week; a workload view shows who has too much; a
portfolio timeline shows every project's span and stages.

**What the owner can click on the preview.** The Overview's *At risk* row "Install waits on Supplier sign-off (Customer B), 5
days late"; a row *At risk* by "needs 62 h, 40 h of working time left"; an *On track* row "Waiting on …" in muted ink; switch on
**Since last week** and read what finished, what is due and what is blocked; open **Workload** and see one person at 140 % next
week; open the **Portfolio timeline**; narrow the window; switch to Turkish.

**Size.** 8 tasks: 3 API, 3 web, the volume, verification.

### Task 6.1: Health, widened, timed where it is written

**Order:** First of M6.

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

### Task 6.2: The Overview, widened

**Order:** After Task 6.1.

**Files:** Modify `overview-table.tsx`, `overview-screen.tsx` (`detail=cause`; the cause under the reason, "Waiting on …" in muted
ink on an *On track* row; filters by lead and health in the address; groups re-sorted by FLIP; the narrow layout moving Lead and
Why to the row's second line), the catalogues. Create `apps/web/e2e/projects-overview.e2e.ts` (23:30 and 00:30 local in
`Europe/Istanbul`, `Pacific/Honolulu` and `Pacific/Auckland`; narrow). Test: `overview-screen.test.tsx`.

**Tests first:** each reason and cause in both languages; "via 2 more"; an archived blocker named; the row is one link; the
midnight flip by the viewer's date.

**Commit:** `feat(web): the overview names the chain that holds a project`

### Task 6.3: The meeting view

**Order:** After Task 6.1.

**Files:** Modify `overview.ts` (`since` as an instant: finished since by `completed_at`, due in the next seven days, blocked
count; "approximate" for items finished before the upgrade), `packages/types/src/projects.ts`, `overview-screen.tsx` (**Since
last week** in the address, sent as the instant the viewer's day began seven days ago; each Late and At risk project
expanded). Test: `http/overview.integration.test.ts`, `overview-screen.test.tsx`.

**Tests first:** an item finished one minute after the start of the viewer's day seven days ago listed, one minute before not,
in Istanbul and Auckland; a project whose row date fell inside the week reads "newly late"; `since` in the future or 401 days
back → `400`.

**Commit:** `feat(projects): the overview says what changed since the last meeting`

### Task 6.4: Workload

**Order:** Parallel with Task 6.3.

**Files:** Create `packages/types/src/projects-workload.ts` (weeks from Monday; an item's remaining spread evenly over its
working days between start, else today, and due), `apps/api/src/features/projects/workload.ts`, `http/workload.ts`,
`apps/web/src/features/projects/workload-screen.tsx` (route `projectsWorkload`; a row per member in `windowed-rows`, a cell per
week, hours and a share of the week, over 100 % marked in words; unscheduled apart), the sidebar entry,
`scripts/budget-web.ts`. Test: `projects-workload.test.ts`, `http/workload.integration.test.ts`, `workload-screen.test.tsx`.

**Tests first:** 16 h over two working weeks puts 8 h in each; a weekend-only span counts the next working day; weeks start on
Monday in US English too; no `time_entries` row is read (the query log), only items' `logged_minutes` through remaining; every
member may open it.

**Commit:** `feat(projects): see each person's planned load for the coming weeks`

### Task 6.5: The portfolio timeline

**Order:** After Task 5.4.

**Files:** Create `apps/api/src/features/projects/portfolio-timeline.ts`, `http/portfolio-timeline.ts` (`project-timeline`),
`apps/web/src/features/projects/portfolio-timeline.tsx` (on the Timeline's grid), the catalogues, `scripts/budget-web.ts`.
Test: `http/portfolio-timeline.integration.test.ts`, `portfolio-timeline.test.tsx`.

**Tests first:** a bar per non-archived project with its stages; health a word as well as a colour; a project with no dates
listed apart; 500 projects in one answer within budget.

**Commit:** `feat(web): see every project's span and stages on one timeline`

### Task 6.6: The volume at the limits

**Order:** After Tasks 6.1–6.5.

**Files:** `apps/api/src/features/projects/http/limits-volume.integration.test.ts` (deleting a project at the cap with its
entries, comments and links within the statement timeout; the purge of a workspace at its limits; the snapshot and the overview
together under chat's busy load).

**Commit:** `perf(projects): measure deletes and reads at the workspace limits`

### Task 6.7: The preview's world for the portfolio

**Order:** After Tasks 6.1–6.4.

**Files:** `apps/api/src/testing/preview/projects.ts` (fourteen projects in every health and reason, one overloaded person).

**Commit:** `test(projects): seed a portfolio in every health for the preview`

### Task 6.8: Verify M6 end to end, with the performance gate

**Order:** Last.

- `projects-overview.e2e.ts`; the performance gate gains the Overview at 500 projects, Workload's scroll and the portfolio
  timeline; axe and visual snapshots of the Overview, meeting view, Workload and portfolio timeline in three themes.
- The gates of Task 3.19; all concurrency suites; mutation `projects-health-short-of-time-convicts`.

### M6 end-to-end verification

- **Happy path** as "What the owner can click"; every row's health compared with `projectHealth` run on `psql` rows.
- **Invalid:** `today` two days off, `since` in the future, `today=2026-13-01`.
- **Unauthorized:** a member of another workspace; a guest without `projects`.
- **Concurrent:** a blocker finished in one tab while the overview is open in another: the next read shows the new health.
- **Timezone:** the flip at local midnight in three zones; "since" at its edge.
- **Performance:** the volume test's and the gate's numbers reported.
- **Turkish:** every reason and cause; month names.

### Owner checkpoint (ask before M7)

These were not among the questions answered on 2026-11-30; they shape only the chat link.

1. **Status lines in a chat thread: every status change, or only open↔done?** *Recommended:* every change in the thread (it is
   a thread people chose to open); followers' notices stay on category changes only (design §6.16).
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

**Order:** After Tasks 7.3–7.4.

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

**Order:** Each milestone already ran axe and visual snapshots of its screens in three themes; this task runs the whole set
across the browsers CI runs and fills what is missing.

**Files:** `apps/web/e2e/a11y.e2e.ts` (overview and meeting view, List as tree, Board, Timeline, Calendar, item panel with
links, time and comments, My work, Workload, New project, templates page, sidebar; light, dark and midnight), `apps/web/e2e/visual.e2e.ts`,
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
| M3 | A deadlock through a branch move or delete, or a parent finishing over open work at level 2 | the restated lock order, its three concurrency suites and mutations; the deferred depth key as a backstop | revert; the depth files ship in the release whose way back is the backup (design §6.18) |
| M3 | A 5 000-item project that stutters, or motion that slows the work | the snapshot, the windowing primitive, compositor-only motion, the performance gate from Task 3.19 | fix in the milestone; a budget is never raised to pass |
| M3 | The shell grows past its bound again | Task 3.1 first; a bound per lazy chunk | revert the screen that grew it |
| M4 | A cycle closes under concurrency, or the walk runs long under the workspace's row | node-only walk with its bound, measured on the volume graph in Task 4.2; fifty-round suite; mutations | `bun run module:suspend projects` stops writes; revert |
| M4 | Time read as surveillance | the visibility rules tested per role; no notice or ranking about time | revert the screens; entries stay |
| M5 | A 5 000-item timeline too slow, or a drag-only action | the rendering spike, two-way windowing, pointer drag measured, the panel's date fields | revert the view; List stays |
| M6 | Two people see two healths, a guess convicts a project, or the overview is slow | one pure function; `short_of_time` at risk only, its mutation; both depths timed in Task 6.1 | revert the screen; the route stays |
| M7 | A status line posted twice or into a channel the actor cannot see; chat breaks when projects is off | fact keyed on `factId`, channel-visibility rows, both worlds of degradation | `bun run module:suspend projects` stops the link; the chat migration is additive |
| M8 | A cross-browser failure found late | each milestone's three-theme axe, visual and performance runs | fix, never waive |

## Task dependency overview

```
M1  (done) 1.1 … 1.15
M2  (done) 2.1 … 2.6
M3  3.1 client out, chunk bounds ║ 3.2 decision ── 3.3 motion ║ 3.4 windowing
    3.2 ── 3.5 depth migration ── 3.6 depth + gates ── 3.7 branch moves, deletes, locks
                                      ├── 3.8 templates v2 ;  3.9 snapshot ── 3.10 optimism
                                      └── 3.15 comments API (migration)
    3.1 + 3.3 + 3.8 + 3.9 ── 3.11 project screen ── 3.12 item panel (+3.7, 3.10) ── 3.13 tree ║ 3.14 board
    3.12 + 3.15 ── 3.16 comments web ;  3.12 ── 3.17 palette ;  3.18 preview ── 3.19 verify + performance gate
M4  4.1 migration + hooks ── 4.2 links ── 4.3 blocking ── 4.4 dates + rollups ── 4.5 time entries ── 4.6 timer
    4.3 ── 4.7 links web ;  4.4 ── 4.8 dates web ;  4.6 + 4.8 ── 4.9 time web ── 4.11 my work
    4.10 tenancy (after 4.2–4.6) ;  4.12 preview ── 4.13 verify
M5  5.1 stages ║ 5.2 critical path ;  5.3 spike ── 5.4 grid ── 5.5 arrows ── 5.6 drag ;  5.7 calendar
    5.8 saved views API (migration) ── 5.9 web ;  5.10 templates (after 4.2) ;  5.11 preview ── 5.12 verify
M6  6.1 health (timed) ── 6.2 overview ║ 6.3 meeting view ║ 6.4 workload ;  6.5 portfolio timeline (after 5.4)
    6.6 volume ── 6.7 preview ── 6.8 verify
M7  7.1 chat optional ── 7.2 chat migration ── 7.3 routes ── 7.4 status lines ── 7.6 web ; 7.5 second world ║ 7.7 settings ── 7.8
M8  8.1 docs ║ 8.2 changelog ║ 8.3 budgets ║ 8.4 cross-browser a11y ── 8.5 rehearsal + verify ── 8.6 independent reading
```

`║` marks tasks that may run at once. Their shared files are the catalogues (`en.ts`, `tr.ts`), `ITEM_VIEWS`, the projects
manifest and `scripts/budget-web.ts`: each adds its own keys, entries, routes and bounds, and the second to land rebases onto
the first. Tasks that touch `work-items.ts` and its split files (`place.ts`, `gate.ts`, `list.ts`, `snapshot.ts`) run one
after another, as the graph draws them. Migration tasks (3.5, 3.15, 4.1, 5.8, and 7.2 for chat's set) never run at once: one
migration number at a time.
