/**
 * A project's items that repeat, read (D-521): its list, one whole, and the repeat an item belongs to. Setting, changing and deleting
 * one is `item-repeat-changes.ts`'.
 *
 * - **Who.** Every member; a guest none, as with templates. The routes refuse one before anything here runs.
 * - **As the project stands now.** What a repeat names that is gone is left out and counted (`item-template-fit.ts`), and the item it
 *   is set under is said only while a next one could be made there. Both are worked out as it is read, never stored.
 * - **One a later release wrote**, met after a rollback, is in no list and on no item, and is said by its own code when it is asked
 *   for: `409 ITEM_REPEAT_UNREADABLE`, as a template is.
 */
import { Value } from '@sinclair/typebox/value';
import {
  ItemRepeatRule,
  ItemTemplateDefinition,
  Uuid,
  WORK_ITEM_DEPTH_MAX,
  fitsInCharacters,
  type ItemRepeat,
  type ItemRepeatSummary,
  type ItemRepeats,
  type RepeatOfItem,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { assignableNow } from './assignable';
import { dayOf } from './dates';
import { fitTemplate, peopleNamedInTemplate } from './item-template-fit';
import { partsOf } from './item-template-ground';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';
import { requireProject } from './settings-hold';

export const repeatNotFound = (): AppError =>
  new AppError({ code: 'ITEM_REPEAT_NOT_FOUND', message: 'Item that repeats not found.' });

export const repeatUnreadable = (): AppError =>
  new AppError({
    code: 'ITEM_REPEAT_UNREADABLE',
    message: 'This item repeats in a way this version of the server does not read.',
  });

export const REPEAT_COLUMNS = [
  'id',
  'project_id',
  'definition',
  'parent_id',
  'rule',
  'starts_on',
  'ends_on',
  'next_on',
  'paused_at',
  'refused_at',
  'refusal',
  'created_by',
  'created_at',
  'updated_at',
] as const;

export interface RepeatRow {
  readonly id: string;
  readonly project_id: string;
  readonly definition: unknown;
  readonly parent_id: string | null;
  readonly rule: unknown;
  readonly starts_on: Date;
  readonly ends_on: Date | null;
  readonly next_on: Date | null;
  readonly paused_at: Date | null;
  readonly refused_at: Date | null;
  readonly refusal: string | null;
  readonly created_by: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** A day of a row that has one. */
export const dayIn = (date: Date): string => {
  const day = dayOf(date);
  if (day === null) throw new Error('a date is a day');
  return day;
};

/** A stored definition or rule as this build reads it, or null for a later release's. */
export const definitionIn = (row: Pick<RepeatRow, 'definition'>): ItemTemplateDefinition | null =>
  fitsInCharacters(ItemTemplateDefinition, row.definition) ? row.definition : null;
export const ruleIn = (row: Pick<RepeatRow, 'rule'>): ItemRepeatRule | null =>
  Value.Check(ItemRepeatRule, row.rule) ? row.rule : null;

/** A repeat this build reads whole. */
export interface ReadableRepeat {
  readonly row: RepeatRow;
  readonly stored: ItemTemplateDefinition;
  readonly rule: ItemRepeatRule;
}

/** The row read whole, or null for a later release's. */
export const readable = (row: RepeatRow): ReadableRepeat | null => {
  const stored = definitionIn(row);
  const rule = ruleIn(row);
  return stored === null || rule === null ? null : { row, stored, rule };
};

/** How many levels what is made takes: 1 for an item alone. Each item is named after the one it is under. */
const levelsOf = ({ items }: ItemTemplateDefinition): number => {
  const levels = new Map<string, number>();
  for (const { key, parentKey } of items)
    levels.set(key, parentKey === undefined ? 1 : (levels.get(parentKey) ?? 0) + 1);
  return Math.max(...levels.values());
};

/**
 * Of the items these repeats are set under, the ones a next one can be made under now, by the repeat's id: open, of this project,
 * not in the trash, and high enough for the levels of what is made. One statement however many they are. The worker has them `held`, for key
 * share as any make holds a parent (`place-of-new.ts`), so that none is finished or deleted before the item is under it.
 */
export const parentsNow = async (
  executor: ProjectsDb,
  projectId: string,
  repeats: readonly Pick<ReadableRepeat, 'row' | 'stored'>[],
  held = false,
): Promise<ReadonlyMap<string, string>> => {
  const ids = [...new Set(repeats.flatMap(({ row }) => row.parent_id ?? []))];
  if (ids.length === 0) return new Map();
  const found = executor
    .selectFrom(liveItems())
    .select(['id', 'depth'])
    .where('id', 'in', ids)
    .where('project_id', '=', projectId)
    .where('state', '=', 'open')
    .orderBy('id');
  const items = await (held ? found.forKeyShare() : found).execute();
  const depths = new Map(items.map(({ id, depth }) => [id, depth]));
  return new Map(
    repeats.flatMap(({ row, stored }) => {
      const depth = row.parent_id === null ? undefined : depths.get(row.parent_id);
      return row.parent_id === null ||
        depth === undefined ||
        depth + levelsOf(stored) > WORK_ITEM_DEPTH_MAX
        ? []
        : [[row.id, row.parent_id] as const];
    }),
  );
};

/** Where a repeat stands. While it is paused no day is said to be its next: it is given one anew as it goes on. */
const standingOf = (
  row: Pick<RepeatRow, 'next_on' | 'paused_at' | 'created_by'>,
  rule: ItemRepeatRule,
): Pick<ItemRepeatSummary, 'rule' | 'nextOn' | 'pausedAt' | 'setBy'> => ({
  rule,
  nextOn: row.paused_at === null ? dayOf(row.next_on) : null,
  pausedAt: row.paused_at?.toISOString() ?? null,
  setBy: row.created_by,
});

/** A repeat in the two parts a list and a read of one are made of. */
interface Said {
  readonly summary: ItemRepeatSummary;
  readonly definition: ItemTemplateDefinition;
}

/** Repeats of one project as it stands: seven statements at the most, however many they are. */
const answersOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
  repeats: readonly ReadableRepeat[],
): Promise<readonly Said[]> => {
  if (repeats.length === 0) return [];
  const parts = await partsOf(executor, projectId);
  // As the worker gives them: somebody who is suspended is passed over as somebody who left is.
  const people = await assignableNow(
    executor,
    context.workspaceId,
    [...new Set(repeats.flatMap(({ stored }) => peopleNamedInTemplate(stored, parts.fields)))],
    'not suspended',
  );
  const parents = await parentsNow(executor, projectId, repeats);
  return repeats.map(({ row, stored, rule }) => {
    const { definition, left } = fitTemplate(stored, { ...parts, people });
    const parentId = parents.get(row.id) ?? null;
    const summary = {
      id: row.id,
      title: definition.items[0]?.title ?? '',
      assigneeId: definition.items[0]?.assigneeId ?? null,
      contains: definition.contains,
      itemsUnder: definition.items.length - 1,
      parentId,
      parentLeft: row.parent_id !== null && parentId === null,
      ...standingOf(row, rule),
      startsOn: dayIn(row.starts_on),
      endsOn: dayOf(row.ends_on),
      refusal:
        row.refused_at === null || row.refusal === null
          ? null
          : { at: row.refused_at.toISOString(), reason: row.refusal },
      left: [...left],
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
    return { summary, definition };
  });
};

/** The last day a repeat was made on; the runs' key begins with the repeat, so one row is read. */
export const lastMadeOn = async (
  executor: ProjectsDb,
  repeatId: string,
): Promise<string | null> => {
  const { last } = await executor
    .selectFrom('project_item_repeat_runs')
    .select((builder) => builder.fn.max<Date | null>('occurs_on').as('last'))
    .where('repeat_id', '=', repeatId)
    .executeTakeFirstOrThrow();
  return dayOf(last);
};

/** A row as the API answers it, or refused as one this build does not read. */
export const repeatAnswer = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  row: RepeatRow,
): Promise<ItemRepeat> => {
  const read = readable(row);
  if (read === null) throw repeatUnreadable();
  const [answer] = await answersOf(executor, context, row.project_id, [read]);
  if (answer === undefined) throw new Error('one repeat read is one answered');
  return {
    ...answer.summary,
    madeOn: await lastMadeOn(executor, row.id),
    definition: answer.definition,
  };
};

/** The project's repeats, the oldest first: at most fifty. */
export const itemRepeats = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
): Promise<ItemRepeats> => {
  await requireProject(executor, context, projectId);
  const rows = await executor
    .selectFrom('project_item_repeats')
    .select(REPEAT_COLUMNS)
    .where('project_id', '=', projectId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const answers = await answersOf(
    executor,
    context,
    projectId,
    rows.flatMap((row) => readable(row) ?? []),
  );
  return { projectId, repeats: answers.map(({ summary }) => summary) };
};

export const itemRepeat = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  projectId: string,
  repeatId: string,
): Promise<ItemRepeat> => {
  await requireProject(executor, context, projectId);
  if (!Value.Check(Uuid, repeatId)) throw repeatNotFound();
  const row = await executor
    .selectFrom('project_item_repeats')
    .select(REPEAT_COLUMNS)
    .where('id', '=', repeatId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (row === undefined) throw repeatNotFound();
  return await repeatAnswer(executor, context, row);
};

/** The repeat an item of the workspace belongs to, with the day it was made for; none is undefined. One statement. */
export const repeatOfItem = async (
  executor: ProjectsDb,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemId: string,
): Promise<RepeatOfItem | undefined> => {
  const row = await executor
    .selectFrom('project_item_repeat_runs as run')
    .innerJoin('project_item_repeats as repeat', 'repeat.id', 'run.repeat_id')
    .select([
      'repeat.id',
      'repeat.project_id',
      'repeat.rule',
      'repeat.next_on',
      'repeat.paused_at',
      'repeat.created_by',
      'run.occurs_on',
    ])
    .where('run.item_id', '=', itemId)
    .where('run.workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  const rule = row === undefined ? null : ruleIn(row);
  if (row === undefined || rule === null) return undefined;
  return {
    id: row.id,
    projectId: row.project_id,
    occursOn: dayIn(row.occurs_on),
    ...standingOf(row, rule),
  };
};
