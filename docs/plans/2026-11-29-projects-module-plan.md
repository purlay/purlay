# Purlay Projects Implementation Plan

**Goal:** A workspace can run Purlay Projects (module `projects`): projects with stages and typed work items, one overview that
says which projects are late, at risk, on track or done and why, copied templates, and a small link to chat, while every
existing issue lives on as a work item with no project.

**Architecture:** One new module, `projects`, made with `bun run module:new projects`, absorbs `issues` (design approach C):
the `issues` table is renamed in place to `work_items` and widened, the module id `issues` is retired (read as `projects` for
one release, then refused, reserved for good), and the core's stored values that name it are rewritten once. The health rule
is one pure function in `packages/types`, used by the API to build the overview and by the web only to mark a row overdue.
The web shell learns two manifest slots (`door` on a rail link, `sidebar` on a module) so the rail chooses the product and the
sidebar is the module's. Chat lists `projects` as `optional`; projects knows nothing of chat.

**Tech Stack:** Bun, TypeScript, Elysia (module routes), Kysely + PostgreSQL (module migration set), TypeBox contract in
`@purlay/types`, React with TanStack Query (`apps/web`), Playwright and axe for the browser, `bun:test`. No new dependency.

**Spec:** `docs/specs/2026-11-29-projects-module-design.md` (approved; its decisions 1–9 and its **Call:** lines are the
requirements; "design §N" below means a section of it).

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
  undecided), private projects, guests per project, item keys, Gantt, dependencies, custom fields, automation, live
  updates over the socket: non-goals of the design (§2), each a follow-up decision of its own.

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
- Nesting two levels; every container is a gate; a container cannot close while a child is open (blocking, not a warning).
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
- Repeated and double requests: a double click on **New project** or **Create item…** makes one row (the web disables the
  control while pending; the server, like issues today, makes two for two requests, which the plan states and tests); a
  repeated `PATCH` changes nothing the second time; a retried `POST record-conversations` finds the existing mapping.

---

## M1 — Foundation

**Goal.** The `projects` module exists in the build and has absorbed `issues`: one migration set, one contract, the full API
for projects, types, statuses, work items and the overview, the pure health function, and the data hooks. The old issues
screen keeps working, now reading the new API.

**What the owner can try.** Start `bun run dev`; open the workspace: the rail entry that said *Issues* opens the same list
(now at `/w/:slug/projects/none`, `/w/:slug/issues` redirects there); every existing issue is there with its id, title,
body, state, assignee and history; assign, close and delete behave as before. `curl` the new routes (below) to create a
project from *Simple list* and read the overview.

### Task 1.1: Scaffold the module and write its decision

**Model:** mechanical (smaller model). Runs first; everything else waits on it.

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

**Model:** careful. After Task 1.1 (both edit `packages/types/src/index.ts`); then parallel with Task 1.3.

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

**Model:** careful. After Task 1.1; parallel with Task 1.2.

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

**Model:** careful; one model, not parallel (it moves code every later task builds on). The largest single change of the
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
  `projects.delete-any`; notice kind `work_item_assigned`; search source `projects`; port `projects.records`; consumes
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

**Model:** careful. Not parallel with any other migration task (one migration number at a time, `CONTRIBUTING.md` §7.2).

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

**Model:** careful.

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

**Model:** careful. Not parallel with another migration task.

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

**Model:** careful.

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

**Model:** careful. After Task 1.8.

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

**Model:** careful. After Task 1.9.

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

**Model:** careful. After Tasks 1.2 and 1.9.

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

**Model:** mechanical (smaller model). After Tasks 1.7–1.9; before Task 1.13 (both edit `module.ts`).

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

**Model:** mechanical (smaller model). After Task 1.12.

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

**Model:** mechanical (smaller model). After Tasks 1.8–1.13.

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

**Model:** careful. Last task of the milestone.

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

**Goal.** The rail's top holds one product door per module (Chat, Projects), the 264 px sidebar is the module's, the front
door follows the rule of design §6.10, and the three packages — chat only, Projects only per process, both — are proven by
tests and by a real browser.

**What the owner can try.** `bun run demo` (both): the rail shows *Chat* and *Projects* above a hairline; clicking Projects
swaps the sidebar to Overview / My work / No project / Projects. `bun run demo -- --modules chat`: no Projects door, nothing of
projects asked. `bun run demo -- --modules projects`: sign in at `/__demo/login?as=dogancan`, the rail has only *Projects*,
`/w/<slug>` opens the Projects overview, Updates and the palette's search work, the browser's network tab shows no chat route.

### Task 2.1: Product doors on the rail

**Model:** careful (shared shell). Before Tasks 2.2–2.3.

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

**Model:** careful. After Task 2.1.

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

**Model:** mechanical (smaller model). After Task 2.1.

**Files:** Modify `apps/web/src/features/shell/workspace-home.tsx` (chat's front door where the workspace has chat; else the first
door of the registry; else today's core notice). Test: create `apps/web/src/features/shell/workspace-home.test.tsx`; extend `chatless-shell.test.tsx`.

- [ ] **Step 1: Write failing tests:** `/w/acme` with `['projects']` replaces the address with `/w/acme/projects`; with
  `['chat','projects']` opens the last channel as today; with `[]` the core notice (the existing case).
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/shell`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): a workspace without chat opens on its first product's door`

### Task 2.4: Updates in the core

**Model:** careful (moves a file across the fence). Parallel with Task 2.5.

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

**Model:** careful. Parallel with Task 2.4.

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

**Model:** careful.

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

## M3 — Projects, stages and the item list

**Goal.** A person makes a project, sees its header and its List tab with stages as headings, opens an item in the right
panel, edits it, passes a gate, and uses My work and No project.

**What the owner can try.** **New project** → *Simple list* (the other templates arrive in M5) → name, lead, dates → the
project opens on its List tab; add a container type and statuses in **Edit**; add items under a stage; close a stage with an
open item and read the refusal; open `/w/<slug>/projects/i/<id>` directly.

### Task 3.1: The client for projects and items

**Model:** mechanical (smaller model). First of M3.

**Files:** Modify `apps/web/src/data/endpoints/projects.ts`, `apps/web/src/data/keys.ts`, `apps/web/src/testing/fake-api.ts`.
Test: `apps/web/src/data/endpoints/projects.test.ts`.

- [ ] **Step 1: Write failing tests:** each call hits its path with its query (`project=none`, `assignee=me`, `before`,
  `today`) and parses the contract's shape; a `409` keeps its `code` and `details`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/data`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): a client for projects, their shapes and their items`

### Task 3.2: New project and the project's header

**Model:** careful.

**Files:** Create `apps/web/src/features/projects/new-project-dialog.tsx`, `project-screen.tsx` (header: name, health word
and glyph from `project-overview`, lead, dates, current stage; a menu with Edit, Save as template (M5), Archive, Delete with
the counts), `project-tabs.tsx` (an ARIA tablist, its choice in the address; List only until M7). Modify the manifest
(routes `project: '/w/:slug/projects/p/:projectId'`), catalogues. Test: `new-project-dialog.test.tsx`, `project-screen.test.tsx`.

- [ ] **Step 1: Write failing tests:** the dialog refuses on the field the server names (`VALIDATION_FAILED.fields`), keeps
  the typed values, disables **Create** while pending (one request for a double click), and opens the new project; Delete
  names "3 items" and a container's children; Archive drops it from the sidebar list; the header shows *4 days late* as
  words to a screen reader, never colour alone; loading, error with Retry, not found for a foreign id.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): make a project and see its header`

### Task 3.3: The List tab

**Model:** careful.

**Files:** Create `apps/web/src/features/projects/list-tab.tsx`, `item-row.tsx` (type glyph, title, status, assignee, due date
marked overdue with `isOverdue` from `@purlay/types`). Test: `list-tab.test.tsx`.

- [ ] **Step 1: Write failing tests:** containers as headings with their children, then items with no parent; keyset pages
  (a page, a page and one); an overdue row says "overdue" in text; ↑/↓ move the focused row, Enter opens the panel, Escape
  closes it and focus returns to the row; empty state "No items yet" with **New item**.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): list a project's stages and items`

### Task 3.4: The item panel

**Model:** careful.

**Files:** Create `apps/web/src/features/projects/item-panel.tsx` (the thread panel's 440 px place, `UX.md` §2: title, body as
text, type, status, assignee, due, parent, project; every edit painted from the server's answer), route
`workItem: '/w/:slug/projects/i/:itemId'`. Test: `item-panel.test.tsx`.

- [ ] **Step 1: Write failing tests:** a status change to *Done* on a stage with an open child shows "1 item is still open"
  from `STAGE_HAS_OPEN_ITEMS` and keeps the old status; `CONTAINER_DONE` shows "Reopen the stage first"; moving to another
  project shows the mapped type and status from the answer; a deep link to a foreign item is not found; narrow: the panel
  covers the view with Back.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL (no panel route).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): open, edit and move an item in its panel`

### Task 3.5: Edit a project's shape and lead

**Model:** mechanical (smaller model). Parallel with Task 3.6.

**Files:** Create `apps/web/src/features/projects/edit-project-dialog.tsx` (name, description, dates, lead — offered only to
the lead and admins —, the types and statuses lists with add, rename, reorder by buttons, remove). Test: `edit-project-dialog.test.tsx`.

- [ ] **Step 1: Write failing tests:** a used status cannot be removed (`STATUS_IN_USE` said on its row); reorder by
  buttons sends the whole list; a member who is not lead sees the lead read-only.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL (no edit dialog).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): edit a project's types, statuses and lead`

### Task 3.6: My work and No project

**Model:** mechanical (smaller model). Parallel with Task 3.5.

**Files:** Create `apps/web/src/features/projects/my-work-screen.tsx` (my open items across projects by due date, then my done
items), modify `no-project-screen.tsx` (the old issues screen gains due date and **Move to project**), route
`projectsMine: '/w/:slug/projects/mine'`. Test: their `.test.tsx`.

- [ ] **Step 1: Write failing tests:** order by due date with undated last; archived projects' items absent; the four states.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL (no My work screen; the No project screen has no due date).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): see my work across projects, and the items with no project`

### Task 3.7: Palette entries and keys

**Model:** mechanical (smaller model).

**Files:** Modify the projects manifest (`palette`: Overview, My work, New project, New item; `shortcuts` rows that reuse no key
chat binds), `apps/web/src/features/palette/use-palette-items.ts` (each project by name). Test: `command-palette.test.tsx`,
`apps/web/src/features/shell/global-keys.test.tsx`.

- [ ] **Step 1: Write failing tests:** each palette entry opens its route; each project is an entry by name; no shortcut
  row of projects binds a key a row of chat binds.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/palette apps/web/src/features/shell/global-keys.test.tsx`. Expected: FAIL (entries missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): reach projects and items from the palette and the keyboard`

### M3 end-to-end verification

Browser on `bun run demo`: make *Proje İşleri 🚀* from Simple list; add a type *Stage* that contains; add stage *Trial* with two
items; close Trial with one open (refused, words shown), set the other to a done status, close (passes); a second tab
reopening the child at the same moment (one of the two refused, never a closed stage over an open item — read
`select … from work_items` after); a member who is not lead tries to close (refused); the panel's edits match
`GET work-items/:id` and the row in `work_items`; a 200-character title wraps without breaking the row; a narrow window and
keyboard-only for create, move and close; the database stopped mid-edit shows the error state with Retry and no half write.

- **Invalid:** an empty project name and a 121-character one are refused on the field; a due date before the start date is
  refused by the check and said on the field.
- **Timezone near midnight:** an item due today is not marked overdue at 23:30 local and is at 00:30 (`isOverdue` with the
  viewer's date), in `Europe/Istanbul` with Playwright's clock.
- **Repeated request:** a double click on **Create** makes one project (button disabled while pending; the network log
  shows one `POST`); the same status chosen twice sends one `PATCH` or two identical ones with one audit entry.
- **Turkish:** a stage *Onay Aşaması* and items *İş 1*, *ışık testi* sort and display correctly in TR and EN.

### Owner checkpoint (ask before M4)

1. **Is seven days the at-risk window, and does one overdue task alone make a project at risk** (open question 5)?
   *Recommended:* yes to both, as the design's Calls; the window is one constant.
2. **Do overdue containers count in "n items overdue"?** The design's row definition counts every open item, its at-risk
   rule only non-containers. *Recommended:* count only non-containers; a missed stage already says so as *Late*.
3. **Should the overview show the archived projects anywhere?** *Recommended:* no; archived projects are reached from the
   sidebar's folded section only.

---

## M4 — The overview

**Goal.** The screen the product is for: groups Late, At risk, On track, Done, each row one link with Stage, Due, Days,
Lead, Open and Why.

**What the owner can try.** Open Projects: the late projects first with "Stage Trial missed 21 Nov", "3 items overdue" beside
an at-risk one; Done folded; narrow the window and see Lead and Why move to the row's second line.

### Task 4.1: The overview screen

**Model:** careful.

**Files:** Modify `apps/web/src/features/projects/overview-screen.tsx`; create `overview-reason.ts` (one function from
`HealthReason` to the sentence, EN and TR, dates in the person's language with the web's shared formatter); catalogues.
Test: `overview-screen.test.tsx`, `overview-reason.test.ts`.

- [ ] **Step 1: Write failing tests:** a table with header cells; groups in order and an empty group not drawn; Done collapsed;
  each reason code's words in both languages ("Stage Trial missed 21 Nov" / *Trial aşaması 21 Kas tarihini kaçırdı*, wording
  per the glossary and D-348); *8 late* / *21 left* as text; the row is one link; the empty state and the "No project (7)" line;
  loading skeleton; error with Retry.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): the overview says which projects are late, at risk, on track or done, and why`

### Task 4.2: Narrow layout, and today at midnight

**Model:** careful.

**Files:** Modify `overview-screen.tsx`; create `apps/web/e2e/projects-overview.e2e.ts`.

- [ ] **Step 1: Write the failing spec:** with Playwright's `timezoneId: 'Europe/Istanbul'` and `page.clock` at 23:30 and then
  00:30 local, a project due "today" reads *At risk, due today* then *Late, 1 late*; with `Pacific/Honolulu` and
  `Pacific/Auckland` the request's `today` is the local date and accepted; narrow width moves Lead and Why under the name.
- [ ] **Step 2: Run** `bun run test:e2e -- projects-overview.e2e.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** PASS.
- [ ] **Step 5: Commit** `test(web): hold the overview to the viewer's date across midnight and to the narrow layout`

### Task 4.3: The overview's hot path

**Model:** mechanical (smaller model).

**Files:** Modify `apps/api/src/cli/budget-latency.ts` (`HOT_PATHS.projects` times `GET project-overview` for a workspace of
500 projects and 50 000 items while chat is busy), its baseline entry, `apps/api/src/cli/budget-latency.test.ts`.

- [ ] **Step 1:** Change `HOT_PATHS.projects` to the overview in `budget-latency.test.ts`'s expectation first.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/cli/budget-latency.test.ts`. Expected: FAIL (the line still times the item list).
- [ ] **Step 3: Implement** the line and its busy load; run `bun run budget:latency` and record the measured baseline.
- [ ] **Step 4: Run** the test and `bun run budget:latency`. Expected: PASS against the recorded number.
- [ ] **Step 5: Commit** `perf(projects): time the overview with chat busy`

### M4 end-to-end verification

On a demo world seeded through the API with the design's scenarios 1 and 3 (a Staged-delivery-shaped project built by hand
until M5): *Late, 8 late, Stage Trial missed 21 Nov*; one overdue task → *At risk, 3 items overdue*; a childless stage due in
three days → *At risk*; an empty undated project → *On track, No items*; past its date → *Late*. For each row compare the
route's answer with `projectHealth` run on the rows `psql` returns (a short script in the scratch directory). `today` two
days off returns `400`. Turkish month names in TR. 500 projects render in one response within the latency baseline.

- **Unauthorized:** a member of another workspace opening the overview's URL gets not found; signed out goes to sign-in.
- **Invalid:** a hand-made request with `today` missing or `2026-13-01` answers `400` naming `today`.
- **Concurrent:** a stage closed in one tab while the overview is open in another: the overview shows the new health after
  focus or its next read (no socket, design §4.2), never a mix of both.
- **Repeated request:** the overview's query keyed by `today` is asked once per focus, not per render.
- **DB failure or timeout:** a lock held on `work_items` past the module's statement timeout gives the shared error state with
  Retry, and Retry succeeds once the lock goes.

### Owner checkpoint (ask before M5)

1. **Only admins curate templates** (`projects.manage-templates`), members use them? *Recommended:* yes, as the design's Call.
2. **The shipped set and its dates:** Simple list, Software team, Staged delivery with stages at +14, +42, +70, +84, +98
   days. *Recommended:* ship as written; a team's own process is saved from a project.
3. **No template editor; the editor is a project.** *Recommended:* yes.

---

## M5 — Templates

**Goal.** Projects are made from three shipped templates or a workspace's own; a project saves as a template; changing a
template never changes a project made from it.

**What the owner can try.** New project → *Staged delivery* with a start date → five dated stages; **Save as template**; rename it
in Settings → Templates (admins); make a second project from it; rename a stage in the template's source project: the second
project is unchanged.

### Task 5.1: The two other shipped templates

**Model:** careful for the validator, then mechanical. Before Task 5.2 (which uses the validator).

**Files:** Modify `packages/types/src/projects.ts` (`templateDefinitionProblems(definition): readonly string[]`: more than
12 types or statuses, more than 300 items, more than 65 536 octets, no `done` status, a parent that is not a container, a
container under a container, a repeated key, a `dueOffsetDays` that is negative or not an integer),
`apps/api/src/features/projects/shipped-templates.ts` (Software team: Milestone ● Task Bug; Backlog, To do,
In progress, In review (open), Done, Won't do (done). Staged delivery: Stage ● Task Document; Not started, In progress,
Waiting (open), Done, Not needed (done); stages Plan, Prepare, Trial, Approval, Handover at +14, +42, +70, +84, +98), the
catalogues for their names. Test: `packages/types/src/projects.test.ts` (each refusal above named; `[]` for the three
shipped shapes), `apps/api/src/features/projects/shipped-templates.test.ts` (offsets; TR names).

- [ ] **Step 1:** Write the failing tests.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test packages/types/src/projects.test.ts apps/api/src/features/projects/shipped-templates.test.ts`. Expected: FAIL (validator and templates missing).
- [ ] **Step 3:** Implement. **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): check a template's definition, and ship the software team and staged delivery templates`

### Task 5.2: Save as template, and the workspace's templates

**Model:** careful.

**Files:** (after Task 5.1) Create `apps/api/src/features/projects/templates.ts` (save: types, statuses, containers and their items, due dates
turned into offsets from the project's start; list shipped and the workspace's; rename; delete), `http/templates.ts`; modify
routes, `module.ts` (permission `projects.manage-templates`, audit `template.created`, `template.deleted`),
`apps/api/src/testing/cross-tenant.ts` (template rows), `docs/API.md`, `module.ts` (routes `…/project-templates`,
`…/project-templates/**`). Test: `templates.test.ts`, `http/templates.integration.test.ts`.

- [ ] **Step 1: Write failing tests:** save from a project with no start date keeps items undated; the 51st →
  `409 TEMPLATES_LIMIT`; a project of 301 items → `400 VALIDATION_FAILED`; a member saving → `403`; a shipped template
  cannot be renamed or deleted (`404 TEMPLATE_NOT_FOUND` for its id on `PATCH`); create from a saved template copies it;
  editing the template afterwards leaves the project's rows identical (an `md5(string_agg(row::text, '|' ORDER BY id))`
  digest of its types, statuses and items before and after); another workspace's template id → `404`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/features/projects`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(projects): save a project as a template and make projects from the workspace's own`

### Task 5.3: Templates in the web

**Model:** mechanical (smaller model). After Task 5.2.

**Files:** Modify `new-project-dialog.tsx` (template choice: shipped, then the workspace's), `project-screen.tsx` (menu **Save as
template**), the projects manifest (`settings`: a page `templates`, `for: 'admins'`), create `apps/web/src/features/projects/templates-page.tsx`.
Test: their `.test.tsx`.

- [ ] **Step 1: Write failing tests:** the dialog lists shipped templates then the workspace's; **Save as template** posts
  and says so; rename and delete ask to confirm; the settings page is drawn for admins only and refused words come from
  `403`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL (no template choice or page).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): choose a template, save one from a project, and curate them in settings`

### M5 end-to-end verification

Browser: Staged delivery started 29 Nov gives Plan 13 Dec … Handover 7 Mar; a Turkish-named template *Saha Kurulumu*; save,
rename, delete as admin, refused as member (403 in the network log, the page hides the action); a 64 KiB definition and the
301st item refused with the code; two admins renaming one template at once (last write wins); create from it twice and
change the template: `select name from project_statuses where project_id in (…)` unchanged.

- **Timezone:** offsets add calendar days to a `DATE` start, so a start of 31 Mar gives the same stage dates in every zone;
  no time of day is involved (checked in `template-copy.test.ts`).
- **Repeated request:** **Save as template** clicked twice makes one template (disabled while pending); the server makes two
  for two requests, counted against `TEMPLATES_PER_WORKSPACE_MAX`.
- **DB failure:** the database stopped during **Save as template** leaves no half-written template (one transaction), and the
  dialog shows the error with Retry.

### Owner checkpoint (ask before M6)

1. **Status lines in a thread: every status change, or only open↔done?** *Recommended:* every change, as the design says
   (a line nobody reads is cheaper than a change nobody saw).
2. **"Discuss" on an item whose project has no channel:** ask the person to pick a channel each time, or set the project's
   channel first? *Recommended:* pick a channel, as the design says; the header offers to set one.
3. **The warning when a private channel's message becomes an item** ("Everyone in the workspace can see items"):
   *Recommended:* keep the design's sentence, in both languages.

---

## M6 — The chat link

**Goal.** Where chat runs: a message becomes an item, a project and an item have a conversation, a status change posts a
short line in the item's thread. Where chat is not run, stopped, or Projects is not granted, nothing breaks and nothing
tells the difference.

**What the owner can try.** In a channel, a message's menu → **Create item…** → the item opens and its thread is the message;
on the item, **Discuss** → a thread in the project's channel; change the status → one line in the thread; stop chat in
Administration → Modules: the item still changes, no line, no error.

### Task 6.1: Chat names projects as an optional partner

**Model:** careful.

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

### Task 6.2: Chat's table of conversations

**Model:** careful. Not parallel with another migration task.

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

### Task 6.3: The conversation routes

**Model:** careful.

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

### Task 6.4: Status lines

**Model:** careful.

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

### Task 6.5: The second world of degradation

**Model:** careful (framework change).

**Files:** Modify `apps/api/src/testing/degradation.ts` and `apps/api/src/degradation.test.ts` (each scenario runs twice: the
partner left out of the build, and the partner run but not granted to the workspace), `docs/MODULES.md` §8 and §10 (the row
"a partner that runs but is not granted" turns to built). Mutation `degradation-skips-the-ungranted-world`.

- [ ] **Step 1: Write the failing test:** chat's scenario run with projects in the build but not granted to the workspace.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/api/src/degradation.test.ts apps/api/src/testing/degradation.test.ts`. Expected: FAIL (one world only).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same and `bun run mutate --changed=origin/main`. Expected: PASS, the mutation caught.
- [ ] **Step 5: Commit** `test(modules): run each degradation scenario with the partner withheld from the workspace`

### Task 6.6: The chat link in the web

**Model:** careful. After Tasks 6.3–6.4.

**Files:** Modify `apps/web/src/features/chat/messages/message-actions.tsx` (**Create item…** where `useRuns('projects')`, title prefilled with the message's first
line, body empty, the warning when the channel is not public; two calls: `POST work-items`, then `POST record-conversations`,
the second retried on failure with the item kept), `apps/web/src/features/projects/item-panel.tsx` (**Discuss** / **Open thread**
where `useRuns('chat')`, navigating by the router's route names, never importing chat), `project-screen.tsx`
("Conversation: #channel"). Test: their `.test.tsx` and `apps/web/e2e/projects-chat.e2e.ts`.

- [ ] **Step 1: Write failing tests:** **Create item…** absent where projects is not run; present, prefilled, warning on a
  private channel; one item for a double click; the second call retried keeps the item; **Discuss** absent where chat is
  not run; **Open thread** navigates to chat's thread route.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/chat/messages apps/web/src/features/projects` and `bun run test:e2e -- projects-chat.e2e.ts`. Expected: FAIL (no menu entry, no Discuss).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): turn a message into an item, and discuss an item in chat`

### M6 end-to-end verification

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

### Owner checkpoint (ask before M7)

1. **The board's drag:** the browser's own drag and drop plus the status menu (no new dependency), or a drag library?
   *Recommended:* the browser's own; the status menu is the keyboard's and touch's move.
2. **The calendar's first weekday:** from the person's language (Monday in Turkish, Sunday in US English)? *Recommended:* yes.

---

## M7 — Board and calendar tabs

**Goal.** The two other views inside a project: a board by status and a month calendar by due date.

**What the owner can try.** A project's **Board**: a column per status, cards by due date, drag a card or use its status menu;
a drop the gate refuses snaps back with the server's words. **Calendar**: the month with items by due date, stages marked,
"+N" on a crowded day, undated items beside the month.

### Task 7.1: The board

**Model:** careful.

**Files:** Create `apps/web/src/features/projects/board-tab.tsx`, `board-column.tsx` (paged per column with
`work-items?project=&status=`), routes `projectBoard: '/w/:slug/projects/p/:projectId/board'`; modify `project-tabs.tsx`.
Test: `board-tab.test.tsx`, `apps/web/e2e/projects-board.e2e.ts`.

- [ ] **Step 1: Write failing tests:** columns in position order; a drop changes status, never rank; a refused drop
  (`STAGE_HAS_OPEN_ITEMS`) returns the card and says why; cards focusable in reading order and the status menu moves them;
  the board scrolls sideways inside its region on a narrow window, never the page; each column's four states.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects` and `bun run test:e2e -- projects-board.e2e.ts`. Expected: FAIL (no board tab).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): see a project as a board and move items between statuses`

### Task 7.2: The calendar

**Model:** careful. Parallel with Task 7.1 (different files; `project-tabs.tsx` edited last by whichever lands second).

**Files:** Create `apps/web/src/features/projects/calendar-tab.tsx` (reads `due_from`/`due_to` for the month, keyset by
`(due_on, id)`), route `projectCalendar: '/w/:slug/projects/p/:projectId/calendar'`. Test: `calendar-tab.test.tsx`.

- [ ] **Step 1: Write failing tests:** a day with four items shows three and "+1"; containers marked; undated items listed
  beside; month navigation by keyboard; the first weekday by language; a 31 Dec → 1 Jan item lands on its own day in
  `Europe/Istanbul` and `Pacific/Auckland`.
- [ ] **Step 2: Run** `bun --no-env-file --env-file=.env.test test apps/web/src/features/projects`. Expected: FAIL (no calendar tab).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): see a project's items on a month calendar`

### M7 end-to-end verification

Browser with a 2 000-item project (the per-project cap): every column pages without loading all cards; drag, menu and keyboard
moves agree with `GET work-items/:id` and the row; two tabs moving one card at once (last write wins, the other tab shows the
server's state after its next read); the calendar at month ends and in two zones; narrow width; Turkish month names.

- **Unauthorized:** a guest without `projects` opening a board URL gets not found; a member dragging a stage to *Done* that
  they do not lead sees the card return with the `403` words.
- **Invalid:** a drop on a status of another project cannot happen (columns are the project's); a calendar month in the URL
  that is not a month opens the current one.
- **Repeated request:** dropping a card on its own column sends nothing; dropping twice quickly sends one `PATCH` per drop
  and the card ends where the last answer puts it.
- **DB failure:** a failed move returns the card and says why; the column reloads on Retry.

### Owner checkpoint (ask before M8)

1. **Is a Projects-only package sold on the shared cloud in this release** (open question 1)? *Recommended:* no: this release
   sells Chat and Chat + Projects there, Projects-only runs as `MODULES=projects`; a yes starts the work item zero plan first.
2. **The changelog's Featured card for Projects?** *Recommended:* yes, one card, *Projects*, with the Removed line for Issues.
3. **The removal threshold** (open question 6). *Recommended:* "decided by the owner at each release, against the measured
   use", as issues had, until a measurable rule is needed before an edition is sold.

---

## M8 — Release readiness

**Goal.** Projects is documented, measured, accessible and rehearsed, and `bun run verify` passes.

**What the owner can try.** Read the changelog entry and `UX.md`'s Projects section; run the release rehearsal script steps
below on a copy and watch it restore.

### Task 8.1: The documents

**Model:** mechanical (smaller model). Parallel with Tasks 8.2–8.4.

**Files:** Modify `docs/UX.md` (a Projects section: rail doors, sidebar, overview, project tabs, item panel, states,
keyboard, narrow), `docs/API.md`, `docs/SCHEMA.md`, `docs/DATA.md`, `docs/GLOSSARY.md` (the rows of design §6.10 in English and
Turkish; *Issues / Sorunlar* leaves), `docs/MODULES.md` (§8 rows now held, §10 steps, §11 section final),
`docs/MODULE-GUIDE.md` if a guide example still names issues, the decision file (final text; its number re-checked at rebase,
`bun run decisions:index`), `docs/changelog/changes.md` (Featured *Projects*; Added; Removed *Issues* with the redirect;
Changed: the rail's doors; first line of the release notes: **back up before upgrading**, and drain old nodes), `README.md`
(decision count, which `module:new` already wrote; `check:docs` holds it).

- [ ] **Step 1:** `bun run check:docs && bun --no-env-file --env-file=.env.test test scripts/changelog.test.ts scripts/check-docs.test.ts apps/api/src/module-listing.test.ts apps/api/src/testing/module-guide.test.ts`. Expected: PASS.
- [ ] **Step 2: Commit** `docs(modules): describe Purlay Projects, its screens, its data and its words`

### Task 8.2: Budgets

**Model:** mechanical (smaller model).

**Files:** Modify `scripts/budget-web.ts` (`MODULE_BYTES.projects` set from the measured chunk with the house's margin and a
dated reason), the latency baseline if M4's moved.

- [ ] **Step 1:** `bun run build:web:mapped && bun run budget:web && bun run budget:api && bun run budget:latency && bun run budget:workspace-cohort`. Expected: PASS; the measured numbers in the commit body.
- [ ] **Step 2: Commit** `perf(web): bound the projects chunk at its measured size`

### Task 8.3: Accessibility

**Model:** careful.

**Files:** Modify `apps/web/e2e/a11y.e2e.ts` (overview, project List, Board, Calendar, item panel, New project, templates
page, projects sidebar; both themes), `apps/web/e2e/visual.e2e.ts` (a snapshot per screen and theme), create
`apps/web/e2e/projects-keyboard.e2e.ts` (keyboard only: create a project, add an item, move it on the board by menu, close a
stage, open from the palette).

- [ ] **Step 1:** run `bun run test:e2e -- a11y.e2e.ts projects-keyboard.e2e.ts visual.e2e.ts`. Expected: FAIL until fixed; every violation fixed,
  none waived (`CONTRIBUTING.md` §5). `bun run test:e2e:update` for new snapshots, looked at before committing.
- [ ] **Step 2: Commit** `test(web): hold the projects screens to axe and to a keyboard-only path`

### Task 8.4: Performance with a realistic volume

**Model:** careful.

**Files:** Create `apps/api/src/testing/projects-volume.ts` (a test seeder: 500 projects, 50 000 items, a third with stages,
Turkish names), used by `apps/api/src/features/projects/http/overview-volume.integration.test.ts`.

- [ ] **Step 1:** the test asserts the overview answers within the module's statement timeout and its `EXPLAIN` uses the
  `(project_id, state, due_on)` index; the board's first column page and the calendar's month each one indexed read.
- [ ] **Step 2:** run it, and the browser's `performance.e2e.ts` with the volume world. Expected: PASS; numbers reported.
- [ ] **Step 3: Commit** `perf(projects): measure the overview, board and calendar at the workspace limits`

### Task 8.5: The release rehearsal and the whole gate

**Model:** careful. Last.

- [ ] **Step 1:** Repeat Task 1.15 Steps 1–6 from the tip of the branch (upgrade from `v0.9.1` with seeded issues, both
  `MODULES` values, API versus database, backup restored and opened on the previous release).
- [ ] **Step 2:** Every mutation of the plan: `bun run mutate --changed=origin/main`. Expected: all caught.
- [ ] **Step 3:** `bun run verify` with the database. Expected: every step passes; paste the output.
- [ ] **Step 4:** `bun run test:e2e`, `bun run test:modules-none`, `bun run test:modules-projects`. Expected: PASS.
- [ ] **Step 5:** Hand the diff and the design (not this plan's account) to a reviewer who did not write it, and ask for
  the failing case (`CONTRIBUTING.md` §6.9).

### M8 end-to-end verification

The design's thirteen real-world scenarios (§10) run once more on a started server and a browser, each reported with what was
done and what was seen; any that cannot be run (no access to a production dump, no second machine for a two-node drain) is
said so, not claimed.

### Owner checkpoint (ask before release)

1. **Go or no-go for the release that carries the rename migration**, with the backup line first in its notes. *Recommended:*
   go once Task 8.5 is green and the rollback rehearsal opened the previous release.
2. **Drain old nodes before migrating, or accept their errors during the drain?** *Recommended:* drain first.

---

## Risks and rollback, per milestone

| Milestone | Main risk | Mitigation | Rollback |
|---|---|---|---|
| M1 | The rename or the core rewrite corrupts or loses rows; a `MODULES=chat` database misses the rename | two-path convergence test, the digest over 10 000 rows, the successor-rule tests, the rehearsal on a release-made database, `modules:upgrade` in every cell | before release: revert the branch's commits (nothing shipped). After release: restore the backup taken before the upgrade (`ARCHITECTURE.md` §11 step 6), losing later writes |
| M1 | A bulk rename touches chat's GitHub *issues* features | every replacement reviewed per file; the GitHub tests (`features/chat/integrations/github*.test.ts`) and the upgrade test's GitHub rows stay green | revert the commit |
| M2 | A core import of chat grows, or Projects-only asks a chat route | `web-fences.test.ts`, `chatless-shell.test.tsx`, `modules-projects.e2e.ts`'s network assertion | revert the shell commits; the manifest slots are additive |
| M3 | A gate passes over an open item under load | the concurrency suite and its mutations | revert; the API's gate (M1) still refuses |
| M4 | Two people see two healths for one project, or the overview is slow at the limits | one pure function, `today` window, the midnight spec; the volume test and `budget:latency` | revert the screen; the route stays |
| M5 | A template edit reaches an existing project | the copy-independence test | revert; templates are rows, no migration |
| M6 | A status line posted twice or into a channel the actor cannot see; chat breaks when projects is off | fact keyed on `factId`, channel-visibility rows, both worlds of degradation | `bun run module:suspend projects` stops the link at run time; the chat migration is additive (a new table, a widened check), reverted by a restore only after release |
| M7 | A drag-only action, or a board that loads 2 000 cards | the status menu, per-column paging, the keyboard spec | revert the tabs; List stays |
| M8 | A budget or an axe failure found late | each earlier milestone runs `budget:web` and its screens' axe | fix, never waive |

## Task dependency overview

```
M1  1.1 scaffold ──┬─ 1.2 health ║ 1.3 contract ── 1.4 issues→projects (careful) ── 1.5 core rewrite ── 1.6 retire id
                   │                                   │
                   │                                   └─ 1.7 tables ── 1.8 projects API ── 1.9 items in projects ── 1.10 gates
                   │                                                                              │
                   └── (1.2 also feeds) ──────────────────────────────────────── 1.11 overview ◄──┘
                                                       1.12 hooks ── 1.13 search/records       (after 1.7–1.9)
                                                       1.14 wiring (after 1.8–1.13) ── 1.15 rehearsal + gates
M2  2.1 doors ── 2.2 sidebar ── 2.3 front door
                 2.4 updates in core ║ 2.5 find in palette       ── 2.6 package matrix (after 2.1–2.5)
M3  3.1 client ── 3.2 new project + header ── 3.3 list ── 3.4 item panel ── 3.5 edit ║ 3.6 my work ── 3.7 palette
M4  4.1 overview screen ── 4.2 narrow + midnight ── 4.3 hot path          (needs 1.11, 2.2)
M5  5.1 validator + shipped templates ── 5.2 save + workspace templates ── 5.3 web
M6  6.1 chat optional ── 6.2 chat migration ── 6.3 routes ── 6.4 status lines ── 6.6 web ;  6.5 second world (after 6.1)
M7  7.1 board ║ 7.2 calendar                                             (needs 3.3, 3.4)
M8  8.1 docs ║ 8.2 budgets ║ 8.3 a11y ║ 8.4 volume ── 8.5 rehearsal + verify
```

`║` marks tasks that may run at once. Their only shared files are the catalogues (`en.ts`, `tr.ts`) and, for 3.5 ║ 3.6 and
7.1 ║ 7.2, the projects manifest and `project-tabs.tsx`: each adds its own keys and routes, and the second to land rebases
onto the first. Migration tasks (1.4, 1.5, 1.7, 6.2) never run at once: one migration number at a time. Mechanical tasks,
suitable for a smaller model: 1.1, 1.12, 1.13, 1.14, 2.3, 3.1, 3.5, 3.6, 3.7, 4.3, 5.3, 8.1, 8.2, and 5.1 after its
validator. Every other task needs a careful model.
