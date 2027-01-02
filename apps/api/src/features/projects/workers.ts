/**
 * The background loops projects runs inside the API process (`MODULES.md` §9): the daily date check (`events.ts`, D-375),
 * the items that repeat (`item-repeat-make.ts`, D-521), people's reminders on items (`item-reminder-tell.ts`, D-522), Sonra's return of ideas on their day (`ideas/idea-return.ts`, D-450 §7) and the sweep of the attempts to open a GitHub issue
 * past their thirty days (`work-item-github.ts`, D-454). A loop is added here as
 * `{ name, intervalMs, work }`; it runs in the module's share and is cut off at its `workerDeadline`.
 *
 * The module is a grant, so a loop that acts for workspaces is written per workspace: the framework walks the workspaces the
 * module may act for now and calls `visit` for each, never for one that lost the grant or while the administrator has the module
 * stopped (D-289). The build refuses a plain `work` on a grant.
 *
 *   {
 *     name: 'sweep:overdue',
 *     intervalMs: 60_000,
 *     work: perWorkspaceWorker(async (workspace, { database, clock }) => {
 *       // `workspace.workspaceId` is the one to work on; `ports.of(workspace)` is right for it.
 *     }),
 *   },
 *
 * and the loop tells the build something through `inWorkspace(workspace, async (transaction, seam) => { ... })`: `seam.notify`
 * (`seam.notifyMany` for many at once; a kind this module declares under `notifications`; no actor) and `seam.publishFact` (a type it lists under `publishes`) are written in
 * that transaction as this module, and the notice is announced after the commit. A fact consumer is handed the same `seam` as its
 * fourth argument.
 */
import { perWorkspaceWorker, type ModuleWorker } from '../../modules/workers/module-workers';
import { checkDates } from './events';
import { tellDueReminders } from './item-reminder-tell';
import { makeDueRepeats } from './item-repeat-make';
import { RETURN_BATCH_MAX, returnLaterIdeas } from './ideas/idea-return';
import { GITHUB_OPERATIONS_SWEEP_BATCH, sweepGitHubOperations } from './work-item-github';

/**
 * How often the date check looks: a project's day turns at its own midnight, so the check runs through the day and writes a
 * line once a project's day has moved its health; a quarter of an hour is the longest a line waits after midnight.
 */
const DATE_CHECK_INTERVAL_MS = 15 * 60_000;

/**
 * How often Sonra's return looks (D-450 §7): an idea returns on its day in the workspace's zone, so within a quarter of an hour of
 * that day's start.
 */
const RETURN_LATER_INTERVAL_MS = 15 * 60_000;

/**
 * How often the attempts to open a GitHub issue past their thirty days are swept (D-454): the longest interval a worker may
 * have; a row kept an hour past its thirty days holds a request id and a digest, nothing more.
 */
const GITHUB_OPERATIONS_SWEEP_INTERVAL_MS = 60 * 60_000;

/**
 * How often the items that repeat are looked at (D-521): a day begins at a midnight of the workspace's own, so one is made within a
 * minute or so of it. Where nothing is due a workspace costs one statement on the index of what is.
 */
const MAKE_REPEATS_INTERVAL_MS = 60_000;

/**
 * How often reminders on items are looked at (D-522): a person chose the minute. A loop beside `make:repeats` and not in it, so that a midnight
 * with much to make holds back nobody's reminder.
 */
const DELIVER_REMINDERS_INTERVAL_MS = 60_000;

export const projectsWorkers: readonly ModuleWorker[] = [
  {
    name: 'check:dates',
    intervalMs: DATE_CHECK_INTERVAL_MS,
    work: perWorkspaceWorker(async (workspace, { clock, inWorkspace }) => {
      await inWorkspace(workspace, async (transaction) => {
        await checkDates(transaction, clock, workspace.workspaceId);
      });
    }),
  },
  {
    name: 'make:repeats',
    intervalMs: MAKE_REPEATS_INTERVAL_MS,
    work: perWorkspaceWorker(makeDueRepeats),
  },
  {
    name: 'deliver:item-reminders',
    intervalMs: DELIVER_REMINDERS_INTERVAL_MS,
    work: perWorkspaceWorker(tellDueReminders),
  },
  {
    name: 'return:later',
    intervalMs: RETURN_LATER_INTERVAL_MS,
    // A batch a transaction, until a batch comes back short: a day's few in one, a backlog in several.
    work: perWorkspaceWorker(async (workspace, { clock, inWorkspace }) => {
      let returned = RETURN_BATCH_MAX;
      while (returned === RETURN_BATCH_MAX)
        returned =
          (await inWorkspace(
            workspace,
            async (transaction, seam) =>
              await returnLaterIdeas(transaction, clock, seam, workspace.workspaceId),
          )) ?? 0;
    }),
  },
  {
    name: 'sweep:github-operations',
    intervalMs: GITHUB_OPERATIONS_SWEEP_INTERVAL_MS,
    // A batch a transaction, until a batch comes back short, as Sonra's return.
    work: perWorkspaceWorker(async (workspace, { clock, inWorkspace }) => {
      let swept = GITHUB_OPERATIONS_SWEEP_BATCH;
      while (swept === GITHUB_OPERATIONS_SWEEP_BATCH)
        swept =
          (await inWorkspace(
            workspace,
            async (transaction) =>
              await sweepGitHubOperations(transaction, clock, workspace.workspaceId),
          )) ?? 0;
    }),
  },
];
