/**
 * Where new items go (D-364 design §6.1): in no project, open; or in the project named, by what was given and the project's first
 * rows. What a make's items are placed by is held once for all of them (`holdPlaces`), then each is placed by it and by the items
 * made before it (`placeOfNew`).
 */
import {
  WORK_ITEMS_PER_PROJECT_MAX,
  type CreateWorkItemRequest,
  type WorkItemState,
} from '@purlay/types';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { MAKE_CONTAINER_REFUSAL, MAKE_DONE_REFUSAL, parentDone, requireGatekeeper } from './gate';
import { invalid, type Place } from './item-row';
import { liveItems } from './live-items';
import {
  NO_PROJECT,
  depthBelow,
  firstStatusOf,
  holdsOthers,
  itemsInProject,
  notAProject,
  projectFull,
  requireNotArchived,
  shapeOf,
  statusOf,
  type Shape,
} from './place';
import type { ProjectsTx } from './schema';

/** What the gate and the depth read of a parent. */
interface Parent {
  readonly depth: number;
  readonly state: WorkItemState;
  readonly type_id: string | null;
}

/** The project a make goes to, held against a change of it, and the items there that its items go under. */
export interface HeldPlaces {
  readonly shape: Shape;
  /** How many items the project held before the make. */
  readonly held: number;
  readonly parents: ReadonlyMap<string, Parent>;
}

/** Holds the parents for key share, deepest first and by id (`lock-order.ts`, level 3), so none is deleted, or finished, meanwhile. */
const holdParents = async (
  transaction: ProjectsTx,
  projectId: string,
  parentIds: readonly string[],
): Promise<HeldPlaces['parents']> => {
  if (parentIds.length === 0) return new Map();
  const parents = await transaction
    .selectFrom(liveItems())
    .select(['id', 'depth', 'state', 'type_id'])
    .where('id', 'in', parentIds)
    .where('project_id', '=', projectId)
    .orderBy('depth', 'desc')
    .orderBy('id')
    .forKeyShare()
    .execute();
  return new Map(parents.map((parent) => [parent.id, parent]));
};

/**
 * What a make is placed by, held; nothing for a project that is not the workspace's, which `requirePlaces` refuses once the make has
 * asked what is said before it. The caller holds the workspace's row, under which the project's room is counted (`requireProjectRoom`).
 */
export const holdPlaces = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  parentIds: readonly string[],
): Promise<HeldPlaces | undefined> => {
  const shape = await shapeOf(transaction, context, projectId, true);
  if (shape === undefined) return undefined;
  return {
    shape,
    held: await itemsInProject(transaction, projectId),
    parents: await holdParents(transaction, projectId, parentIds),
  };
};

/** Refuses a make into a project that is not there, or is archived. */
export const requirePlaces = (places: HeldPlaces | undefined): HeldPlaces => {
  if (places === undefined) throw notAProject();
  requireNotArchived(places.shape);
  return places;
};

type Given = Pick<CreateWorkItemRequest, 'typeId' | 'statusId'>;

/** The type a new item takes: the one given, else the project's first that holds no others. */
const typeOfNew = ({ types }: Shape, { typeId }: Given): Shape['types'][number] | undefined =>
  types.find((type) => (typeId === undefined ? !type.contains : type.id === typeId));

/** The statuses these items may bring a card to: what their hard limits are held for before any is placed. */
export const statusesFilledBy = (
  { shape }: HeldPlaces,
  inputs: readonly Given[],
): readonly string[] => [
  ...new Set(
    inputs
      .filter((input) => typeOfNew(shape, input)?.contains === false)
      .flatMap(({ statusId }) => statusId ?? firstStatusOf(shape, 'open').id)
      .filter((statusId) => shape.statuses.some(({ id }) => id === statusId)),
  ),
];

export const placeOfNew = (
  context: WorkspaceContext,
  permissions: PermissionTable,
  places: HeldPlaces | null,
  /** The items made before this one, by id: a parent may be one of them. */
  made: ReadonlyMap<string, Place>,
  input: CreateWorkItemRequest,
): Place => {
  if (places === null) {
    for (const field of ['typeId', 'statusId', 'parentId'] as const) {
      if (input[field] !== undefined)
        throw invalid(field, 'Only an item in a project has one: name the project.');
    }
    return { ...NO_PROJECT, state: 'open' };
  }
  const { shape, held, parents } = places;
  if (held + made.size + 1 > WORK_ITEMS_PER_PROJECT_MAX) throw projectFull();
  const type = typeOfNew(shape, input);
  if (type === undefined) throw invalid('typeId', 'Choose a type of this project.');
  const status =
    input.statusId === undefined
      ? firstStatusOf(shape, 'open')
      : statusOf(shape, input.statusId, 'statusId');
  if (type.contains)
    requireGatekeeper(
      context,
      permissions,
      shape.leadId,
      status.category === 'done' ? MAKE_DONE_REFUSAL : MAKE_CONTAINER_REFUSAL,
    );
  const place = {
    project_id: shape.projectId,
    type_id: type.id,
    status_id: status.id,
    state: status.category,
  };
  if (input.parentId === undefined) return { ...place, parent_id: null, depth: 1 };
  const parent = made.get(input.parentId) ?? parents.get(input.parentId);
  const depth = depthBelow(parent, type.contains, 1);
  // Nothing is made under what is done (`requireOpenParent`).
  if (parent?.state === 'done') throw parentDone(holdsOthers(shape, parent.type_id));
  return { ...place, parent_id: input.parentId, depth };
};
