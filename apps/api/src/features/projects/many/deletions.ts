/**
 * Which items of a request to delete many go, and with which deletion: the rules of a single delete (`deleteWorkItem`), in its order,
 * by the same refusals, on what the request read under its locks and on what the deletions before it took. Pure: no statement.
 *
 * **One deletion for each outermost item.** An item named with one it is under goes with that one, as it would had that one been
 * deleted first; when that one is refused for good, the item is a deletion of its own.
 */
import { AppError } from '../../../platform/errors';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { leadRequired, sayOver } from '../blocking';
import { changedMeanwhile, type ItemRow } from '../item-row';
import type { HeldProjects } from '../lock-order';
import { deleteForbidden, mayDelete, requireTrashTakes } from '../trash';
import { projectArchived } from '../write-rule';
import { ON_NOTHING, inTurns, type WaitsOn } from './turns';
import type { HeldItem, PlacedItem, World } from './world';

/** An item that may go, with who made it. */
export type DoomedItem = HeldItem & Pick<ItemRow, 'created_by'>;

/** A link between two items in use, with what a delete asks of its ends. */
export interface LinkEnds {
  readonly id: string;
  readonly kind: 'blocks' | 'relates';
  readonly source: Pick<PlacedItem, 'id' | 'state' | 'project_id'>;
  readonly target: Pick<PlacedItem, 'id' | 'state' | 'project_id'>;
}

/** What the request read under its locks. */
export interface DeletionFacts {
  readonly context: WorkspaceContext;
  readonly permissions: PermissionTable;
  /** The items named, deepest last: of this workspace and in use. */
  readonly named: readonly DoomedItem[];
  readonly world: World;
  readonly projects: HeldProjects;
  /** Whether the workspace's row is held, which the trash of the items in no project is counted under. */
  readonly workspaceHeld: boolean;
  /** How many items each project's trash holds, and that of the items in no project (`null`). */
  readonly trashed: ReadonlyMap<string | null, number>;
  /** Every link with an end among the items that may go. */
  readonly links: readonly LinkEnds[];
}

/** One deletion: the item it was asked for, every item that goes, itself first, and how many links go with them. */
export interface PlannedDeletion {
  readonly item: DoomedItem;
  readonly branch: readonly PlacedItem[];
  readonly links: number;
}

export interface PlannedDeletions {
  readonly deletions: readonly PlannedDeletion[];
  readonly refused: ReadonlyMap<string, AppError>;
}

/** A refusal, and what it waits on: open work held back may go itself. Every other stands however the rest go. */
class NotGoing extends Error {
  readonly refusal: AppError;
  readonly waitsOn: WaitsOn;
  constructor(refusal: AppError, waitsOn: WaitsOn) {
    super(refusal.message);
    this.refusal = refusal;
    this.waitsOn = waitsOn;
  }
}

const linksByEnd = (links: readonly LinkEnds[]): ReadonlyMap<string, readonly LinkEnds[]> => {
  const byEnd = new Map<string, LinkEnds[]>();
  for (const link of links)
    for (const end of [link.source.id, link.target.id])
      byEnd.set(end, [...(byEnd.get(end) ?? []), link]);
  return byEnd;
};

export const planDeletions = (facts: DeletionFacts): PlannedDeletions => {
  const { context, permissions, named, world, projects } = facts;
  const byEnd = linksByEnd(facts.links);
  const trashed = new Map(facts.trashed);
  const gone = new Set<string>();
  const refused = new Map<string, AppError>();
  const deletions: PlannedDeletion[] = [];

  /** The links of the branch to items still in use. */
  const linksOf = (branch: readonly PlacedItem[]): readonly LinkEnds[] =>
    [...new Set(branch.flatMap(({ id }) => byEnd.get(id) ?? []))].filter(
      ({ source, target }) => !gone.has(source.id) && !gone.has(target.id),
    );

  /** Open work outside the branch that an open item of it holds back goes by its links' say alone (`passHeldBack`). */
  const passLinks = (branch: readonly PlacedItem[], links: readonly LinkEnds[]): void => {
    const going = new Set(branch.map(({ id }) => id));
    const holding = links.filter(
      ({ kind, source, target }) =>
        kind === 'blocks' &&
        going.has(source.id) &&
        !going.has(target.id) &&
        source.state === 'open' &&
        target.state === 'open',
    );
    if (holding.length === 0) return;
    const say = sayOver(
      context,
      permissions,
      projects,
      holding.flatMap(({ source, target }) => [source.project_id, target.project_id]),
    );
    if (say.allowed) return;
    // One after the other: what is gone stays gone.
    let at = 0;
    throw new NotGoing(leadRequired('delete', say.leadless), () => {
      for (let link = holding[at]; link !== undefined; link = holding[(at += 1)])
        if (!gone.has(link.source.id) && !gone.has(link.target.id))
          return [link.source.id, link.target.id];
      return null;
    });
  };

  const judged = (item: DoomedItem): PlannedDeletion => {
    const { project_id: projectId } = item;
    const project = projectId === null ? undefined : projects.get(projectId);
    // Moved to another project between the look and the lock: the row its trash is counted under is not held.
    if (projectId === null ? !facts.workspaceHeld : project === undefined) throw changedMeanwhile();
    if (project?.archived === true) throw projectArchived();
    if (!mayDelete(permissions, context, item.created_by)) throw deleteForbidden();
    const branch = world.branchOf(item.id).filter(({ id }) => !gone.has(id));
    requireTrashTakes(trashed.get(projectId) ?? 0, branch.length);
    const links = linksOf(branch);
    passLinks(branch, links);
    return { item, branch, links: links.length };
  };

  const take = (deletion: PlannedDeletion): void => {
    const { project_id: projectId } = deletion.item;
    deletions.push(deletion);
    trashed.set(projectId, (trashed.get(projectId) ?? 0) + deletion.branch.length);
    for (const { id } of deletion.branch) {
      gone.add(id);
      refused.delete(id);
    }
  };

  // Those under no other named first; one under another has its turn once that one goes no further. No tier is missing: the nearest
  // named one above an item has one fewer above it.
  const namedIds = new Set(named.map(({ id }) => id));
  const tiers: number[][] = [];
  for (const [place, { id }] of named.entries())
    (tiers[world.above(id).filter((above) => namedIds.has(above)).length] ??= []).push(place);
  inTurns(tiers, (place) => {
    const item = named[place];
    if (item === undefined || gone.has(item.id)) return { happened: [] };
    try {
      const deletion = judged(item);
      take(deletion);
      return { happened: deletion.branch.map(({ id }) => id) };
    } catch (error) {
      const refusal = error instanceof NotGoing ? error.refusal : error;
      if (!(refusal instanceof AppError)) throw error;
      refused.set(item.id, refusal);
      return { waitsOn: error instanceof NotGoing ? error.waitsOn : ON_NOTHING };
    }
  });
  return { deletions, refused };
};
