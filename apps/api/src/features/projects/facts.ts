/**
 * What projects does when the core tells it something (`MODULES.md` §4, D-355): a person who stopped being a member of a workspace
 * is taken off its open work items, since an item assigned to somebody who can no longer open it is stuck and nobody is told. A
 * finished item keeps its assignee, as the record of who did it. They are taken off as the lead of its projects too, open or
 * archived: a lead who left is a lead nobody can ask (design §6.8). Their follows, reminders, personal views and default views go:
 * a person's own wishes and working state (D-366, D-377, D-522); so do their votes, follows and seen marks on ideas (D-450).
 *
 * Delivered at least once and late (D-288): the person's membership is read now, and one who may be given an item again (they
 * came back) keeps what they hold; a second delivery finds nothing assigned and changes nothing.
 */
import { CORE_MEMBER_LEFT, PROJECTS_ITEM_STATUS_CHANGED } from '@purlay/types';
import { recordAudits } from '../../modules/audit/audit';
import { holdWorkspace } from '../../modules/auth/person-locks';
import { fixedClock } from '../../platform/clock';
import { consumerOf, type FactConsumers } from '../../platform/fact-consumers';
import { isAssignable } from './assignable';
import { shipIdeas } from './ideas/idea-shipped';
import { lockItems, lockProjectsLedBy } from './lock-order';

export const projectsFactConsumers: FactConsumers = {
  // An item finished may ship the idea it was made from (D-450 §8): its own fact, heard after the change committed.
  ...consumerOf(PROJECTS_ITEM_STATUS_CHANGED, shipIdeas),
  ...consumerOf(CORE_MEMBER_LEFT, async (fact, transaction) => {
    const { workspaceId, payload, deliveredAt } = fact;
    await holdWorkspace(transaction, workspaceId);
    if (await isAssignable(transaction, workspaceId, payload.userId)) return 'skipped';
    // The projects, then the items, each in the one order every writer takes them in (`lock-order.ts`): taken in the order a
    // scan found them, the items waited in a circle with a project's or a stage's delete, which locks a stage's items first.
    await lockProjectsLedBy(transaction, payload.userId, workspaceId);
    const unled = await transaction
      .updateTable('projects')
      .set({ lead_id: null, updated_at: deliveredAt })
      .where('workspace_id', '=', workspaceId)
      .where('lead_id', '=', payload.userId)
      .returning('id')
      .execute();
    await recordAudits(
      transaction,
      fixedClock(deliveredAt),
      unled.map(({ id }) => ({
        workspaceId,
        actorUserId: null,
        action: 'project.lead_changed',
        targetType: 'project',
        targetId: id,
        metadata: { from: payload.userId, to: '' },
      })),
    );
    await lockItems(transaction, 'no key update', {
      workspaceId,
      assigneeId: payload.userId,
      openOnly: true,
    });
    const unassigned = await transaction
      .updateTable('work_items')
      // Changed by nobody, as the trail says below: leaving the last changer would name them as the one who took it off.
      .set({ assignee_id: null, updated_at: deliveredAt, updated_by: null })
      .where('workspace_id', '=', workspaceId)
      .where('assignee_id', '=', payload.userId)
      .where('state', '=', 'open')
      .returning('id')
      .execute();
    // On the trail as a taking back by hand is, with nobody as the actor: the core's fact did it, not a person (D-254 §5).
    await recordAudits(
      transaction,
      fixedClock(deliveredAt),
      unassigned.map(({ id }) => ({
        workspaceId,
        actorUserId: null,
        action: 'work_item.assigned',
        targetType: 'work_item',
        targetId: id,
        metadata: { from: payload.userId, to: '' },
      })),
    );
    // Their follows of the workspace's items go with them; their comments stay (design §6.21).
    await transaction
      .deleteFrom('work_item_followers')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', payload.userId)
      .execute();
    // So do their default views and personal views on its projects, the defaults first; a view they shared stays the
    // project's (D-377).
    await transaction
      .deleteFrom('project_view_prefs')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', payload.userId)
      .execute();
    await transaction
      .deleteFrom('project_saved_views')
      .where('workspace_id', '=', workspaceId)
      .where('owner_id', '=', payload.userId)
      .execute();
    // And their own views over its items; one they shared stays the workspace's (D-547).
    await transaction
      .deleteFrom('workspace_saved_views')
      .where('workspace_id', '=', workspaceId)
      .where('owner_id', '=', payload.userId)
      .execute();
    // And their own My work placements, of done items too: a person's plan in a workspace they are no longer in (D-386).
    await transaction
      .deleteFrom('my_work_placements')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', payload.userId)
      .execute();
    // And their reminders on its items, finished ones too: their own wishes, as a follow is (D-522).
    await transaction
      .deleteFrom('work_item_reminders')
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', payload.userId)
      .execute();
    // And their votes, follows and seen marks on its ideas, as their follows of items go; what they captured or wrote under an
    // idea stays (D-450).
    for (const table of ['idea_votes', 'idea_followers', 'idea_views'] as const)
      await transaction
        .deleteFrom(table)
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', payload.userId)
        .execute();
    return 'done';
  }),
};
