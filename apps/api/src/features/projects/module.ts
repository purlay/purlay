/**
 * Projects, as a module (D-364, `MODULES.md` §11): it absorbed issues (D-254), whose table is its `work_items`, with a
 * migration set of its own, so its tables exist only where the set was applied — and wherever the retired issues set was
 * (`RETIRED_SETS`, `packages/db/src/migrator.ts`). It contributes to the places the core leaves open what it has: what an erased
 * account leaves of it, what a deleted workspace's purge takes, and the tables of the two exports.
 *
 * **Held whether or not it runs**, as every bundled module's data is (`composition.ts`): where the set was applied and the
 * module was then turned off, a deleted workspace's titles and bodies are still purged, an export still holds them, and
 * an erased account is still taken off its assignments and its leads. Where the set was never applied there is no table, and each hook
 * asks `tableExists` at the moment it needs it (the purge does so for every table it names, the exports through
 * `ownSet`, which asks `tableExists` for them). `module-lifecycle.integration.test.ts` runs every step in every database state and process.
 */
import { tableExists } from '@purlay/db';
import {
  CORE_MEMBER_LEFT,
  PROJECTS_AUDIT_ACTIONS,
  PROJECTS_HISTORICAL_AUDIT_ACTIONS,
  PROJECTS_ITEM_STATUS_CHANGED,
  PROJECTS_NOTIFICATION_KINDS,
} from '@purlay/types';
import type { Batch, WorkspacePurge } from '../../modules/workspaces/deletion-purge';
import { projectsBudget } from './budget';
import type { PermissionDeclaration } from '../../platform/module-kit/manifest';
import type { CapabilityPorts } from '../../platform/ports/module-ports';
import { PROJECTS_OVERRIDE_BLOCK } from './blocking';
import { PROJECTS_CLOSE_ANY_STAGE } from './gate';
import { PROJECTS_DELETE_ANY } from './trash';
import { projectsExport } from './export';
import { projectsFactConsumers } from './facts';
import { projectsJobWork } from './jobs';
import { lockItems, lockProjectsLedBy } from './lock-order';
import { projectsNoticeWords } from './notice-words';
import { projectsRoutes } from './http/routes';
import { projectsPersonalExport } from './personal-export';
import { projectsMessageIdeas } from './ideas/message-ideas';
import { projectsRecords } from './records';
import { projectsSearchSource, workItemsSearchSource } from './search';
import type { ProjectsTx } from './schema';
import { projectsWorkers } from './workers';

/**
 * An erased account's work items and projects stay, under the anonymised person, as a message does (D-139 §5): the
 * workspace's. What goes is every assignment and every lead, which mean nothing of a person who is no longer there to do
 * the work or to be asked about it.
 */
const takeErasedPersonOffTheWork = async (
  transaction: ProjectsTx,
  userId: string,
): Promise<void> => {
  // The projects, then the items, each in the one order every writer takes them in (`lock-order.ts`), so that a project's or a
  // stage's delete and this never wait on each other in a circle. Without the projects' tables there is no stage and no
  // project to delete, and the items are only updated.
  const withProjects = await tableExists(transaction, 'projects');
  if (withProjects) {
    await lockProjectsLedBy(transaction, userId);
    await transaction
      .updateTable('projects')
      .set({ lead_id: null })
      .where('lead_id', '=', userId)
      .execute();
  }
  if (await tableExists(transaction, 'work_items')) {
    if (withProjects) {
      await lockItems(transaction, 'no key update', { assigneeId: userId });
    }
    await transaction
      .updateTable('work_items')
      .set({ assignee_id: null })
      .where('assignee_id', '=', userId)
      .execute();
  }
  // Their follows go: a wish to be told is a person's; what they wrote stays, under the anonymised account (D-366).
  if (await tableExists(transaction, 'work_item_followers')) {
    await transaction.deleteFrom('work_item_followers').where('user_id', '=', userId).execute();
  }
  // Their default views and personal views go: a person's working state, which nobody else ever read (D-377). The defaults
  // first, so deleting the views clears nothing about to go; a view they shared stays the project's, naming the anonymised
  // account. After the projects and the items, as `lock-order.ts` says.
  if (await tableExists(transaction, 'project_saved_views')) {
    await transaction.deleteFrom('project_view_prefs').where('user_id', '=', userId).execute();
    await transaction.deleteFrom('project_saved_views').where('owner_id', '=', userId).execute();
  }
  // Their own views over the workspaces' items go too; one they shared stays the workspace's (D-547).
  if (await tableExists(transaction, 'workspace_saved_views')) {
    await transaction.deleteFrom('workspace_saved_views').where('owner_id', '=', userId).execute();
  }
  // Their My work placements go: a person's private plan, which nobody else ever read (D-386).
  if (await tableExists(transaction, 'my_work_placements')) {
    await transaction.deleteFrom('my_work_placements').where('user_id', '=', userId).execute();
  }
  // Their reminders go: when a person wished to be told, which nobody else ever read (D-522).
  if (await tableExists(transaction, 'work_item_reminders')) {
    await transaction.deleteFrom('work_item_reminders').where('user_id', '=', userId).execute();
  }
  // Their votes, follows and seen marks on ideas go: a person's own, as a follow of an item is. What they wrote or decided on
  // an idea stays, under the anonymised account.
  if (await tableExists(transaction, 'idea_votes')) {
    await transaction.deleteFrom('idea_votes').where('user_id', '=', userId).execute();
    await transaction.deleteFrom('idea_followers').where('user_id', '=', userId).execute();
    await transaction.deleteFrom('idea_views').where('user_id', '=', userId).execute();
  }
};

/**
 * A deleted workspace's work items, all in one transaction and in the one order (`lock-order.ts`): deleted in the order a scan
 * met them, they waited in a circle with the departure sweep or the erasure hook holding the same person's items. A stage's
 * items go with it on the cascade, already locked. Without the projects' tables there is no stage, and the items are only
 * deleted.
 */
const purgeWorkItems = async (transaction: ProjectsTx, workspaceId: string): Promise<Batch> => {
  if (!(await tableExists(transaction, 'work_items'))) return { rows: 0, files: 0, keys: [] };
  if (await tableExists(transaction, 'projects')) {
    await lockItems(transaction, 'update', { workspaceId });
  }
  const gone = await transaction
    .deleteFrom('work_items')
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
  return { rows: Number(gone.numDeletedRows), files: 0, keys: [] };
};

/**
 * The purge takes the workspace's work items, projects and templates with the tables that still name it, once its content
 * is gone: the items first, in a step of their own, then the types and statuses their keys named, and the projects they
 * belonged to. `work_items` stays among the tables, which the last transaction finds empty.
 */
const projectsWorkspacePurge: WorkspacePurge = {
  before: [],
  after: [{ batch: purgeWorkItems, size: Number.POSITIVE_INFINITY, messages: false }],
  tables: [
    'idea_work_items',
    'idea_events',
    'idea_notes',
    'idea_views',
    'idea_followers',
    'idea_votes',
    'ideas',
    'idea_counters',
    'my_work_placements',
    'work_item_reminders',
    'project_item_repeat_runs',
    'project_item_repeats',
    'work_item_references',
    'work_item_github_operations',
    'work_item_github_links',
    'work_item_field_choices',
    'work_item_field_values',
    'work_item_labels',
    'work_item_links',
    'work_item_followers',
    'work_item_comments',
    'work_items',
    'project_events',
    'project_view_prefs',
    'project_saved_views',
    'workspace_saved_views',
    'project_item_templates',
    'project_field_options',
    'project_fields',
    'project_labels',
    'project_statuses',
    'project_types',
    'projects',
    'project_templates',
  ],
};

export const projectsModule = {
  manifest: {
    id: 'projects',
    requires: [],
    optional: [],
    degrades: {},
    // A module that links to a work item asks for it by id and is told its title, or that it is not available (D-291); chat
    // turns a message its reader may read into an idea (D-460).
    provides: ['projects.records', 'projects.ideas'],
    // A third of the pool, so that a module whose queries are slow cannot make chat's sends queue (`budget.ts`).
    budget: { poolShare: projectsBudget },
    // Past its own queue (1 s) and statement limit (5 s), well under the default: a list of items is not a long request.
    deadline: { ms: 8_000 },
    routes: [
      '/api/workspaces/:workspaceId/work-items',
      '/api/workspaces/:workspaceId/work-items/**',
      '/api/workspaces/:workspaceId/item-reminders',
      '/api/workspaces/:workspaceId/item-views',
      '/api/workspaces/:workspaceId/item-views/**',
      '/api/workspaces/:workspaceId/work-item-comments/**',
      '/api/workspaces/:workspaceId/work-item-links/**',
      '/api/workspaces/:workspaceId/work-item-references',
      '/api/workspaces/:workspaceId/work-item-reference-candidates',
      '/api/workspaces/:workspaceId/projects',
      '/api/workspaces/:workspaceId/projects/**',
      '/api/workspaces/:workspaceId/trash',
      '/api/workspaces/:workspaceId/trash/**',
      '/api/workspaces/:workspaceId/project-overview',
      '/api/workspaces/:workspaceId/project-dashboard',
      '/api/workspaces/:workspaceId/project-dashboard/items',
      '/api/workspaces/:workspaceId/project-events',
      '/api/workspaces/:workspaceId/all-items',
      '/api/workspaces/:workspaceId/my-work',
      '/api/workspaces/:workspaceId/my-work/**',
      '/api/workspaces/:workspaceId/ideas',
      '/api/workspaces/:workspaceId/ideas/**',
    ],
    jobs: [],
    // What has been in the trash its days goes whether projects runs or not, and whoever is granted it (D-508, `jobs.ts`).
    retention: ['purge:trash'],
    permissions: [
      { name: PROJECTS_DELETE_ANY, minimumRole: 'admin' },
      // Changing a project's lead without being it, and passing a gate (design §6.7).
      { name: PROJECTS_CLOSE_ANY_STAGE, minimumRole: 'admin' },
      // Finishing an item over an open blocker without leading its project (plan G2, design §6.12).
      { name: PROJECTS_OVERRIDE_BLOCK, minimumRole: 'admin' },
    ] satisfies readonly PermissionDeclaration[],
    // Its own actions, and the issues module's it absorbed, which the trail still holds and reads (D-364).
    auditActions: [
      {
        read: 'audit.read',
        actions: [...PROJECTS_AUDIT_ACTIONS, ...PROJECTS_HISTORICAL_AUDIT_ACTIONS],
      },
    ],
    // What the workspace-wide find reads of projects: a project's name, and an item's title or body, that hold the words.
    searchSources: ['projects', 'work_items'],
    // An assignment tells the assignee, in the core's inbox and in the assignment's transaction (D-286).
    notifications: PROJECTS_NOTIFICATION_KINDS,
    // A person who stops being a member is taken off the workspace's open items and its projects' leads (D-355, `facts.ts`);
    // an item finished may ship the idea it was made from (D-450 §8, `ideas/idea-shipped.ts`).
    consumes: [CORE_MEMBER_LEFT.type, PROJECTS_ITEM_STATUS_CHANGED.type],
    // A change of an item's status, for a module that shows it where the item is discussed (design §6.9).
    publishes: [PROJECTS_ITEM_STATUS_CHANGED.type],
  },
  noticeWords: projectsNoticeWords,
  userErased: takeErasedPersonOffTheWork,
  workspacePurge: projectsWorkspacePurge,
  export: projectsExport,
  personalExport: projectsPersonalExport,
  searchSources: [projectsSearchSource, workItemsSearchSource],
  routes: projectsRoutes,
  workers: projectsWorkers,
  jobWork: projectsJobWork,
  factConsumers: projectsFactConsumers,
  ports: {
    'projects.records': projectsRecords,
    'projects.ideas': projectsMessageIdeas,
  } satisfies Partial<CapabilityPorts>,
};
