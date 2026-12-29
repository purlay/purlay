/**
 * An item of a project set to repeat, changed, paused, resumed and stopped for good (D-521). Reading one is `item-repeats.ts`', and
 * making its items on their days a worker's.
 *
 * - **Who.** Any member sets one, of an item they may make: one that holds others is the project's lead's, or an owner's or an admin's,
 *   as making one is (`gate.ts`). Changing it, pausing it and deleting it is for who set it, the project's lead, and an owner or an
 *   admin (`projects.delete-any`). A guest, and an archived project, are refused by the routes first (`write-rule.ts`, D-371).
 * - **The item it is set on is the first one:** today, in the workspace's zone, is written as made with it, so the day is never made
 *   again and the item says that it repeats. An item belongs to one repeat at the most.
 * - **Which day is next** is the calendar's (`dayOnOrAfter`) from today on, past any day already made. It is worked out anew when the
 *   rhythm changes and when a pause ends; until then a day that was missed stays the next one, for the worker to make up for.
 * - **What is kept** is held to the contract and to the project as it stands, as a template is (`item-template-keep.ts`).
 * - **Locks** (`lock-order.ts`): setting one holds the workspace's row, under which both limits and the item's belonging are read, then
 *   the project's; every other write the project's, then the repeat's.
 * - **Recorded:** `project.item_repeats_changed`, by what was done and the repeat's id, never its title.
 */
import { Value } from '@sinclair/typebox/value';
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  ITEM_REPEATS_PER_WORKSPACE_MAX,
  Uuid,
  addDays,
  dayOnOrAfter,
  type CreateItemRepeatRequest,
  type ItemRepeat,
  type ItemRepeatAct,
  type ItemRepeatRhythm,
  type ItemRepeatRule,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { MAKE_CONTAINER_REFUSAL, requireGatekeeper } from './gate';
import {
  REPEAT_COLUMNS,
  dayIn,
  definitionIn,
  repeatAnswer,
  repeatNotFound,
  repeatUnreadable,
  ruleIn,
  type RepeatRow,
} from './item-repeats';
import { invalid, itemNotFound } from './item-row';
import type { FittedDefinition } from './item-template-fit';
import { workspaceDay } from './item-template-ground';
import { keptDefinition, type GivenDefinition } from './item-template-keep';
import { liveItems } from './live-items';
import { lockWorkspace } from './lock-order';
import type { ProjectsTx } from './schema';
import { holdProjectInUse, type ProjectHeld } from './settings-hold';
import { PROJECTS_DELETE_ANY } from './trash';

const forbidden = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message:
      'Only who set it, the project’s lead, or an owner or an admin, can change an item that repeats.',
  });

const changedSince = (): AppError =>
  new AppError({
    code: 'ITEM_REPEAT_CHANGED',
    message: 'Somebody changed this item that repeats since you read it: read it again.',
  });

const idNamesAnother = (): AppError =>
  invalid('id', 'This id names another item that repeats: set it under a new id.');

const NEVER_AGAIN = 'It would not come again by its last day.';

const record = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  projectId: string,
  repeat: string,
  act: ItemRepeatAct,
): Promise<void> => {
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'project.item_repeats_changed',
    targetType: 'project',
    targetId: projectId,
    metadata: { repeat, act },
  });
};

/** The rule as it is kept: the days of a week in their order, so the same rhythm is one rule however it was given. */
const settled = (rule: ItemRepeatRule): ItemRepeatRule =>
  rule.unit === 'week' ? { ...rule, weekdays: rule.weekdays.toSorted((a, b) => a - b) } : rule;

/** The item a repeat is set on or read from, of this project and in use, held so that nobody deletes it for good meanwhile. */
const itemHere = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  itemId: string,
): Promise<{ readonly parent_id: string | null }> => {
  const item = await transaction
    .selectFrom(liveItems())
    .select('parent_id')
    .where('id', '=', itemId)
    .where('project_id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .forKeyShare()
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  return item;
};

/** What a set answers: the repeat, and whether this request set it (`201`) or found it set by the same id (`200`). */
export interface MadeRepeat {
  readonly repeat: ItemRepeat;
  readonly made: boolean;
}

/** The repeat a set's id made before in this project, or null where the id is free, as a template's (`item-templates.ts`). */
const madeBefore = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  id: string,
): Promise<MadeRepeat | null> => {
  const row = await transaction
    .selectFrom('project_item_repeats')
    .select(REPEAT_COLUMNS)
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (row === undefined) return null;
  if (row.project_id !== projectId) throw idNamesAnother();
  return { repeat: await repeatAnswer(transaction, context, row), made: false };
};

/** An item of one repeat is given no second one: two would make it again side by side. */
const requireOnItsOwn = async (transaction: ProjectsTx, itemId: string): Promise<void> => {
  const run = await transaction
    .selectFrom('project_item_repeat_runs')
    .select('repeat_id')
    .where('item_id', '=', itemId)
    .executeTakeFirst();
  if (run !== undefined)
    throw new AppError({
      code: 'ITEM_HAS_REPEAT',
      message: 'This item repeats already: change how it does, or delete that first.',
    });
};

/** Room for one more in the project and in the workspace, counted under the workspace's row. */
const requireRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
): Promise<void> => {
  const { inWorkspace, inProject } = await transaction
    .selectFrom('project_item_repeats')
    .select((builder) => [
      builder.fn.countAll<string>().as('inWorkspace'),
      builder.fn.countAll<string>().filterWhere('project_id', '=', projectId).as('inProject'),
    ])
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  if (Number(inProject) >= ITEM_REPEATS_PER_PROJECT_MAX)
    throw new AppError({
      code: 'ITEM_REPEATS_LIMIT',
      message: `A project has at most ${String(ITEM_REPEATS_PER_PROJECT_MAX)} items that repeat; delete one first.`,
    });
  if (Number(inWorkspace) >= ITEM_REPEATS_PER_WORKSPACE_MAX)
    throw new AppError({
      code: 'ITEM_REPEATS_LIMIT',
      message: `A workspace has at most ${String(ITEM_REPEATS_PER_WORKSPACE_MAX)} items that repeat; delete one first.`,
    });
};

export const createItemRepeat = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  { id, fromItemId, rule: given, endsOn: wantedEnd }: CreateItemRepeatRequest,
): Promise<MadeRepeat> => {
  await lockWorkspace(transaction, context);
  const project = await holdProjectInUse(transaction, context, projectId);
  const before = await madeBefore(transaction, context, projectId, id);
  if (before !== null) return before;
  const item = await itemHere(transaction, context, projectId, fromItemId);
  await requireOnItsOwn(transaction, fromItemId);
  await requireRoom(transaction, context, projectId);
  const { definition, left } = await keptDefinition(transaction, context, projectId, {
    fromItemId,
  });
  if (definition.contains)
    requireGatekeeper(context, permissions, project.lead_id, MAKE_CONTAINER_REFUSAL);
  const now = clock.now();
  const today = await workspaceDay(transaction, context, now);
  const rule = settled(given);
  const endsOn = wantedEnd ?? null;
  const nextOn = dayOnOrAfter({ rule, startsOn: today, endsOn }, addDays(today, 1));
  if (nextOn === null) throw invalid('endsOn', NEVER_AGAIN);
  const row = await transaction
    .insertInto('project_item_repeats')
    .values({
      id,
      workspace_id: context.workspaceId,
      project_id: projectId,
      definition: JSON.stringify(definition),
      parent_id: item.parent_id,
      rule: JSON.stringify(rule),
      starts_on: today,
      ends_on: endsOn,
      next_on: nextOn,
      created_by: context.userId,
      created_at: now,
      updated_at: now,
    })
    // An id another workspace's repeat has.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(REPEAT_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) throw idNamesAnother();
  await transaction
    .insertInto('project_item_repeat_runs')
    .values({
      repeat_id: id,
      occurs_on: today,
      workspace_id: context.workspaceId,
      item_id: fromItemId,
      made_at: now,
    })
    .execute();
  await record(transaction, clock, context, projectId, id, 'made');
  const repeat = await repeatAnswer(transaction, context, row);
  return { repeat: { ...repeat, left: [...left] }, made: true };
};

/** A repeat of the project, locked for its change by somebody who may change it; one of another project, or none, is not there. */
const heldRepeat = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  project: ProjectHeld,
  repeatId: string,
): Promise<RepeatRow> => {
  if (!Value.Check(Uuid, repeatId)) throw repeatNotFound();
  const row = await transaction
    .selectFrom('project_item_repeats')
    .select(REPEAT_COLUMNS)
    .where('id', '=', repeatId)
    .where('project_id', '=', project.id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw repeatNotFound();
  if (
    row.created_by !== context.userId &&
    project.lead_id !== context.userId &&
    !permissions.holds(context.role, PROJECTS_DELETE_ANY)
  )
    throw forbidden();
  return row;
};

/** The first day from today on that it was not made on yet: a day already made, today or one of a zone left since, is past. */
const firstDayFrom = async (
  transaction: ProjectsTx,
  repeatId: string,
  rhythm: ItemRepeatRhythm,
  today: string,
): Promise<string | null> => {
  const { last } = await transaction
    .selectFrom('project_item_repeat_runs')
    .select((builder) => builder.fn.max<Date | null>('occurs_on').as('last'))
    .where('repeat_id', '=', repeatId)
    .executeTakeFirstOrThrow();
  const madeOn = dayOf(last);
  return dayOnOrAfter(rhythm, madeOn === null || madeOn < today ? today : addDays(madeOn, 1));
};

/** The rhythm a change asks for; what the request does not say stays as it is. */
interface Wanted {
  readonly rhythm: ItemRepeatRhythm;
  readonly anotherRule: boolean;
  readonly anotherEnd: boolean;
}

const rhythmWanted = (
  before: RepeatRow,
  { rule: given, endsOn: wantedEnd }: UpdateItemRepeatRequest,
  today: string,
): Wanted => {
  const stored = ruleIn(before);
  const rule = given === undefined ? stored : settled(given);
  if (rule === null) throw repeatUnreadable();
  const endedOn = dayOf(before.ends_on);
  const endsOn = wantedEnd === undefined ? endedOn : wantedEnd;
  const anotherRule = !Value.Equal(rule, stored);
  const anotherEnd = endsOn !== endedOn;
  if (anotherEnd && endsOn !== null && endsOn < today) throw invalid('endsOn', NEVER_AGAIN);
  const startsOn = anotherRule ? today : dayIn(before.starts_on);
  return { rhythm: { rule, startsOn, endsOn }, anotherRule, anotherEnd };
};

/** The rhythm a change leaves, and its next day. */
interface Rhythm extends ItemRepeatRhythm {
  readonly nextOn: string | null;
  readonly changed: boolean;
}

const rhythmAfter = async (
  transaction: ProjectsTx,
  before: RepeatRow,
  input: UpdateItemRepeatRequest,
  today: string,
): Promise<Rhythm> => {
  const { rhythm, anotherRule, anotherEnd } = rhythmWanted(before, input, today);
  const changed = anotherRule || anotherEnd;
  const due = dayOf(before.next_on);
  const isPaused = before.paused_at !== null;
  if (!changed && !(isPaused && input.paused === false)) return { ...rhythm, nextOn: due, changed };
  // The day it has stands: one that was missed is still to be made. A paused one has none, nor has one that ended.
  const stands = due !== null && !isPaused && !anotherRule;
  const nextOn = !stands
    ? await firstDayFrom(transaction, before.id, rhythm, today)
    : rhythm.endsOn !== null && due > rhythm.endsOn
      ? null
      : due;
  if (changed && nextOn === null)
    throw invalid(input.endsOn === undefined ? 'rule' : 'endsOn', NEVER_AGAIN);
  return { ...rhythm, nextOn, changed };
};

/** What a change leaves it to make, and under which item; null for as it is. */
interface Made extends Pick<FittedDefinition, 'definition' | 'left'> {
  readonly parentId: string | null;
  readonly changed: boolean;
}

const madeAfter = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  permissions: PermissionTable,
  project: ProjectHeld,
  before: RepeatRow,
  { definition: wanted, fromItemId }: UpdateItemRepeatRequest,
): Promise<Made | null> => {
  const given: GivenDefinition | null =
    wanted !== undefined
      ? { definition: wanted }
      : fromItemId !== undefined
        ? { fromItemId }
        : null;
  if (given === null) {
    // What it makes stays, so what cannot be read is refused before anything is written.
    if (definitionIn(before) === null) throw repeatUnreadable();
    return null;
  }
  const under =
    'fromItemId' in given
      ? (await itemHere(transaction, context, project.id, given.fromItemId)).parent_id
      : before.parent_id;
  const { definition, left } = await keptDefinition(transaction, context, project.id, given);
  // An item that holds others is at the top of its project.
  const parentId = definition.contains ? null : under;
  // Compared as values: jsonb keeps its own order of keys.
  const changed = parentId !== before.parent_id || !Value.Equal(definition, definitionIn(before));
  if (changed && definition.contains)
    requireGatekeeper(context, permissions, project.lead_id, MAKE_CONTAINER_REFUSAL);
  return { definition, left, parentId, changed };
};

/** A change that asks for something, and for one thing to make at the most. */
const requireAsked = ({
  rule,
  endsOn,
  paused,
  definition,
  fromItemId,
}: UpdateItemRepeatRequest): void => {
  if ([rule, endsOn, paused, definition, fromItemId].every((given) => given === undefined))
    throw invalid('rule', 'Give what is to change: how often, until when, what, or a pause.');
  if (definition !== undefined && fromItemId !== undefined)
    throw invalid('fromItemId', 'Give a definition or an item to read it from, not both.');
};

/** The repeat with what the change left of it. `pause` is empty where neither a pause nor its end was asked for. */
const written = async (
  transaction: ProjectsTx,
  before: RepeatRow,
  now: Date,
  rhythm: Rhythm,
  made: Made | null,
  pause: { readonly paused_at?: Date | null },
): Promise<RepeatRow> =>
  await transaction
    .updateTable('project_item_repeats')
    .set({
      rule: JSON.stringify(rhythm.rule),
      starts_on: rhythm.startsOn,
      ends_on: rhythm.endsOn,
      next_on: rhythm.nextOn,
      ...(made === null
        ? {}
        : { definition: JSON.stringify(made.definition), parent_id: made.parentId }),
      ...pause,
      // Why the last try was refused was of the repeat as it was: the next one is tried afresh.
      refused_at: null,
      refusal: null,
      updated_at: now,
    })
    .where('id', '=', before.id)
    .returning(REPEAT_COLUMNS)
    .executeTakeFirstOrThrow();

/** Another rhythm, last day or thing to make, a pause or its end, against the repeat as the person read it. */
export const updateItemRepeat = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  repeatId: string,
  input: UpdateItemRepeatRequest,
): Promise<ItemRepeat> => {
  requireAsked(input);
  const project = await holdProjectInUse(transaction, context, projectId);
  const before = await heldRepeat(transaction, context, permissions, project, repeatId);
  if (Date.parse(input.expectedUpdatedAt) !== before.updated_at.getTime()) throw changedSince();
  const now = clock.now();
  const made = await madeAfter(transaction, context, permissions, project, before, input);
  const today = await workspaceDay(transaction, context, now);
  const rhythm = await rhythmAfter(transaction, before, input, today);
  const wasPaused = before.paused_at !== null;
  const turned = input.paused !== undefined && input.paused !== wasPaused;
  const acts: readonly ItemRepeatAct[] = [
    ...(rhythm.changed || made?.changed === true ? (['changed'] as const) : []),
    ...(turned ? ([wasPaused ? 'resumed' : 'paused'] as const) : []),
  ];
  /** The repeat as it stands, and what this save left out of what it was given. */
  const saidWith = async (row: RepeatRow): Promise<ItemRepeat> => {
    const answer = await repeatAnswer(transaction, context, row);
    return made === null ? answer : { ...answer, left: [...made.left] };
  };
  if (acts.length === 0) return await saidWith(before);
  const pause = turned ? { paused_at: wasPaused ? null : now } : {};
  const row = await written(transaction, before, now, rhythm, made, pause);
  for (const act of acts) await record(transaction, clock, context, projectId, row.id, act);
  return await saidWith(row);
};

/** The repeat with the days it was made on; the items it made stay, and belong to none. */
export const deleteItemRepeat = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  projectId: string,
  repeatId: string,
): Promise<void> => {
  const project = await holdProjectInUse(transaction, context, projectId);
  const row = await heldRepeat(transaction, context, permissions, project, repeatId);
  await transaction.deleteFrom('project_item_repeats').where('id', '=', row.id).execute();
  await record(transaction, clock, context, projectId, row.id, 'deleted');
};
