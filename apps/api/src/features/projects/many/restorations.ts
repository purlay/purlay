/**
 * Which deletions of a request to put back many come back, and where: the rules of a single restore (`restoreDeletion`), in its order,
 * by the same refusals, on what the request read under its locks and on what the restores before it brought back. Pure: no statement.
 *
 * A deletion whose item was deleted from under one of another deletion named comes after that one, whatever the order asked, so a
 * stage and the item deleted from it before come back together as they were. A refusal is for room, authority or an archived
 * project, and none of them comes right by another restore.
 */
import { WORK_ITEMS_PER_PROJECT_MAX, WORK_ITEM_DEPTH_MAX } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import { passes } from '../../../platform/quotas';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { itemNotFound, type ItemRow } from '../item-row';
import type { HeldProjects } from '../lock-order';
import { projectFull } from '../place';
import { mayRestore, restoreForbidden } from '../trash';
import { wipLimitReached } from '../wip-limit';
import { workspaceFull } from '../work-items';
import { projectArchived } from '../write-rule';
import type { HeldItem, PlacedItem } from './world';

/** An item in the trash, with what its restore asks of it. */
export type TrashedRow = HeldItem &
  Pick<ItemRow, 'type_id'> & {
    readonly deletion_id: string;
    readonly deleted_by: string | null;
    readonly deleted_from_parent_id: string | null;
  };

/** A deletion as it lies in the trash: its item at the top, and every item of it, that one among them. */
export interface TrashedDeletion {
  readonly id: string;
  readonly item: TrashedRow;
  readonly rows: readonly TrashedRow[];
}

/** An idea's work: which convert made it, by the moment of it, and whether the idea is still decided to be done. */
export interface IdeaWork {
  readonly itemId: string;
  readonly ideaId: string;
  readonly madeAt: number;
  readonly decided: boolean;
}

/** What the request read under its locks. */
export interface RestoreFacts {
  readonly context: WorkspaceContext;
  readonly permissions: PermissionTable;
  readonly deletions: readonly TrashedDeletion[];
  readonly projects: HeldProjects;
  /** The parents the deletions' items were deleted from that are in use. */
  readonly parents: readonly PlacedItem[];
  readonly workspace: { readonly held: number; readonly limit: number | null };
  /** How many items in use each project holds. */
  readonly projectItems: ReadonlyMap<string, number>;
  /** Each status with a hard limit that a card comes back to. */
  readonly limited: ReadonlyMap<string, { readonly limit: number; readonly count: number }>;
  /** The types whose items hold others: such an item is no card. */
  readonly containers: ReadonlySet<string>;
  /** The ideas that the items which come back are the work of. */
  readonly ideas: readonly IdeaWork[];
  /** The converts whose work is in use, by idea. */
  readonly converts: ReadonlyMap<string, ReadonlySet<number>>;
}

/** One deletion that comes back: where its item goes. */
export interface PlannedRestore {
  readonly deletion: TrashedDeletion;
  readonly parentId: string | null;
  readonly depth: number;
  /** It was deleted from under an item that takes it no longer. */
  readonly movedToTop: boolean;
}

export interface PlannedRestores {
  readonly restores: readonly PlannedRestore[];
  /** By deletion. */
  readonly refused: ReadonlyMap<string, AppError>;
  /** The items that come back as no idea's work. */
  readonly leaveIdeas: readonly string[];
}

/** The deletions, each after the one its item's parent is in. No two hang on each other: a parent is deleted after what left it. */
const parentsFirst = (deletions: readonly TrashedDeletion[]): readonly TrashedDeletion[] => {
  const holding = new Map(deletions.flatMap((each) => each.rows.map(({ id }) => [id, each])));
  const ordered = new Set<TrashedDeletion>();
  for (const deletion of deletions) {
    const chain: TrashedDeletion[] = [];
    for (
      let each: TrashedDeletion | undefined = deletion;
      each !== undefined && !ordered.has(each) && !chain.includes(each);
      each = holding.get(each.item.deleted_from_parent_id ?? '')
    )
      chain.push(each);
    for (const each of chain.reverse()) ordered.add(each);
  }
  return [...ordered];
};

export const planRestores = (facts: RestoreFacts): PlannedRestores => {
  const { context, permissions, projects, containers } = facts;
  const inUse = new Map(facts.parents.map((parent) => [parent.id, parent]));
  const limited = new Map(facts.limited);
  const projectItems = new Map(facts.projectItems);
  const converts = new Map([...facts.converts].map(([idea, made]) => [idea, new Set(made)]));
  const workOf = new Map(facts.ideas.map((work) => [work.itemId, work]));
  let workspaceItems = facts.workspace.held;
  const restores: PlannedRestore[] = [];
  const refused = new Map<string, AppError>();
  const leaveIdeas: string[] = [];

  /** The cards the deletion brings to each status with a hard limit, the statuses by id. */
  const cardsOf = ({ rows }: TrashedDeletion): readonly (readonly [string, number])[] => {
    const cards = new Map<string, number>();
    for (const { status_id: statusId, type_id: typeId } of rows)
      if (statusId !== null && limited.has(statusId) && typeId !== null && !containers.has(typeId))
        cards.set(statusId, (cards.get(statusId) ?? 0) + 1);
    return [...cards].toSorted(([a], [b]) => (a < b ? -1 : 1));
  };

  /** Where the item comes back to: under the parent it was deleted from, or at the top when that takes it no longer. */
  const placeOf = (deletion: TrashedDeletion): PlannedRestore => {
    const { item, rows } = deletion;
    const parentId = item.deleted_from_parent_id;
    const top = { deletion, parentId: null, depth: 1, movedToTop: parentId !== null };
    const parent = parentId === null ? undefined : inUse.get(parentId);
    if (parent?.project_id !== item.project_id) return top;
    if (parent.state === 'done' && item.state === 'open') return top;
    // It lies at the top of its deletion, so its deepest item's level is the branch's height.
    const deepest = parent.depth + Math.max(...rows.map(({ depth }) => depth));
    return deepest > WORK_ITEM_DEPTH_MAX
      ? top
      : { deletion, parentId, depth: parent.depth + 1, movedToTop: false };
  };

  const judged = (deletion: TrashedDeletion): PlannedRestore => {
    const { item, rows } = deletion;
    const project = item.project_id === null ? undefined : projects.get(item.project_id);
    if (item.project_id !== null && project === undefined) throw itemNotFound();
    if (!mayRestore(permissions, context, project?.leadId ?? null, item.deleted_by))
      throw restoreForbidden();
    if (project?.archived === true) throw projectArchived();
    if (passes(facts.workspace.limit, workspaceItems, rows.length))
      throw workspaceFull(facts.workspace.limit);
    if (
      item.project_id !== null &&
      (projectItems.get(item.project_id) ?? 0) + rows.length > WORK_ITEMS_PER_PROJECT_MAX
    )
      throw projectFull();
    for (const [statusId, adding] of cardsOf(deletion)) {
      const status = limited.get(statusId);
      if (status !== undefined && status.count + adding > status.limit)
        throw wipLimitReached(statusId, status.limit, status.count, adding);
    }
    return placeOf(deletion);
  };

  /** Work that comes back stays its idea's while that is decided to be done and has no other convert's work in use. */
  const keepIdeas = (rows: readonly TrashedRow[]): void => {
    const works = rows.flatMap(({ id }) => workOf.get(id) ?? []);
    const kept = works.filter(
      ({ ideaId, madeAt, decided }) =>
        decided && [...(converts.get(ideaId) ?? [])].every((made) => made === madeAt),
    );
    const keeps = new Set(kept);
    for (const work of works) if (!keeps.has(work)) leaveIdeas.push(work.itemId);
    for (const { ideaId, madeAt } of kept)
      converts.set(ideaId, (converts.get(ideaId) ?? new Set()).add(madeAt));
  };

  const take = (restore: PlannedRestore): void => {
    const { deletion, depth, parentId } = restore;
    const { item, rows } = deletion;
    restores.push(restore);
    workspaceItems += rows.length;
    if (item.project_id !== null)
      projectItems.set(item.project_id, (projectItems.get(item.project_id) ?? 0) + rows.length);
    for (const [statusId, adding] of cardsOf(deletion)) {
      const status = limited.get(statusId);
      if (status !== undefined) limited.set(statusId, { ...status, count: status.count + adding });
    }
    for (const row of rows)
      inUse.set(row.id, {
        ...row,
        depth: row.depth + depth - 1,
        parent_id: row.id === item.id ? parentId : row.parent_id,
      });
    keepIdeas(rows);
  };

  const judgeAll = (deletions: readonly TrashedDeletion[]): void => {
    for (const deletion of deletions) {
      try {
        take(judged(deletion));
        refused.delete(deletion.id);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        refused.set(deletion.id, error);
      }
    }
  };
  const ordered = parentsFirst(facts.deletions);
  judgeAll(ordered);
  // Those refused once more, once the others are back: a refusal that counts says how full it is in the end.
  judgeAll(ordered.filter(({ id }) => refused.has(id)));
  return { restores, refused, leaveIdeas };
};
