/** The work an idea became, read from any one of its items: what its GitHub issue is opened for and says (D-454 §2). */
import { itemKeyOf } from '@purlay/types';
import { liveItems } from '../live-items';
import type { ProjectsTx } from '../schema';

/** One of the work an idea became, with its key while it is in a project. */
interface WorkPart {
  readonly id: string;
  readonly title: string;
  readonly key: string | null;
}

/** The idea an item is the work of, and all of that work, its first (the shallowest) first. */
export interface IdeaWork {
  readonly idea: {
    readonly id: string;
    readonly status: string;
    readonly decision: string | null;
    readonly decision_reason: string | null;
  };
  readonly items: readonly WorkPart[];
}

export const ideaWorkOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  itemId: string,
): Promise<IdeaWork | null> => {
  const idea = await transaction
    .selectFrom('idea_work_items')
    .innerJoin('ideas', 'ideas.id', 'idea_work_items.idea_id')
    .select(['ideas.id', 'ideas.status', 'ideas.decision', 'ideas.decision_reason'])
    .where('idea_work_items.work_item_id', '=', itemId)
    .where('idea_work_items.workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (idea === undefined) return null;
  const rows = await transaction
    .selectFrom('idea_work_items')
    .innerJoin(liveItems(), 'work_items.id', 'idea_work_items.work_item_id')
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .select(['work_items.id', 'work_items.title', 'work_items.number', 'projects.key'])
    .where('idea_work_items.idea_id', '=', idea.id)
    .orderBy('work_items.depth')
    .orderBy('work_items.number')
    .orderBy('work_items.id')
    .execute();
  return {
    idea,
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
    })),
  };
};

/** Whether the item is the idea's first work, of an idea still decided Yap (D-454 §2). */
export const reachesGitHub = (work: IdeaWork | null, itemId: string): work is IdeaWork =>
  work !== null &&
  work.items[0]?.id === itemId &&
  work.idea.status === 'decided' &&
  work.idea.decision === 'do';
