/**
 * An idea becomes work (D-450 §11, plan PR 5): an idea decided Yap with no work, by an owner or an admin, becomes one work item, or
 * an epic with its named sub-items, in a project of the workspace, in one transaction with the link and the history line.
 *
 * - **The make is projects' own** (`createWorkItems`): the project's numbers, its ranks, its room, the archived project's and the
 *   container's refusals (an epic is a container: its project's lead, or whoever may close any stage, makes one), the audit,
 *   the follow and the project's log, as a make from the item dialog does them. The work starts in an open status: work made done
 *   tells nobody it shipped (`idea-shipped.ts` hears of a status change, not of a make).
 * - **What the work says** is the idea's: its title, and a plain description with its key, the Yap and its reason, its note and a
 *   bug's fields, in the converter's language, cut at the item's limit so the key and the decision always survive. A bug's
 *   severity is the item's priority (spec §4), and a bug becomes the project's bug type when it has one. Plain, not Markdown: the
 *   idea's text is not read for references to items.
 * - **Once.** The request's `id` is the `converted` line's: the same id again, by the same person, of the same shape into the
 *   same project, is answered `200` with the work it made while that work stands; any other convert of an idea with work is
 *   `409 IDEA_ALREADY_CONVERTED`; the id held by any other line, here or in another workspace, is `409 IDEA_ID_REUSED`, and
 *   the whole make is rolled back with it (another workspace's line is never read: the insert meets it).
 * - **Locks** (`lock-order.ts`): the workspace's row, as every make takes it first; then the idea, held for update, so a second
 *   convert, a decision or an undo of it waits and then sees the work; then the project and the items, by the make. The links
 *   and the line go last, after the idea's latest (`nextLineAt`), so the Yap before it is no longer undone from its toast.
 */
import {
  IDEA_SEVERITY_PRIORITY,
  WORK_ITEM_BODY_MAX,
  ideaKey,
  messageId as newId,
  type ConvertIdeaRequest,
  type ConvertedIdea,
  type CreateWorkItemRequest,
  type IdeaSeverity,
  type PushLocale,
  type WorkItem,
} from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { NotificationSink, WrittenNotice } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { ITEM_COLUMNS, invalid, toWorkItem } from '../item-row';
import { liveItems } from '../live-items';
import { lockWorkspace } from '../lock-order';
import { languageOf } from '../projects';
import type { ProjectsTx } from '../schema';
import { createWorkItems, type ItemToMake } from '../work-items';
import { ideaById } from './idea-read';
import {
  alreadyConverted,
  hasWork,
  holdIdeaForChange,
  ideaIdReused,
  ideaStateConflict,
  nextLineAt,
  type HeldIdea,
} from './idea-row';

/** The glyphs of the types a convert makes: an epic's, and a bug's when the project has one (`shipped-templates.ts`). */
const EPIC_GLYPH = 'epic';
const BUG_GLYPH = 'bug';

/** What a convert answers, whether this request made the work (`201`) or found it made by the same request (`200`). */
export interface ConvertAnswer {
  readonly converted: ConvertedIdea;
  readonly made: boolean;
  readonly told: readonly WrittenNotice[];
}

/** The work an idea became, the epic before its sub-items and these in the order they were made. */
const workOf = async (transaction: ProjectsTx, ideaId: string): Promise<WorkItem[]> => {
  const rows = await transaction
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('id', 'in', (eb) =>
      eb.selectFrom('idea_work_items').select('work_item_id').where('idea_id', '=', ideaId),
    )
    .orderBy('depth')
    .orderBy('number')
    .orderBy('id')
    .execute();
  return rows.map(toWorkItem);
};

/**
 * The same convert again, its answer lost: the idea's own `converted` line under this id, by this person, of the same shape into
 * the same project, whose first item is still the idea's, answered with the work the idea has. Any other line of this workspace
 * under the id, a request that asks for something else, or a line whose work was deleted since (the idea a Yap with no work
 * again, perhaps converted anew) is a refusal; `null` when no line holds the id here.
 */
const convertedBefore = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: ConvertIdeaRequest,
): Promise<ConvertedIdea | null> => {
  // Another workspace's line is never read, as a capture never reads one: the insert meets it, and the make is rolled back.
  const line = await transaction
    .selectFrom('idea_events')
    .select(['idea_id', 'kind', 'actor_id', 'to_value', 'work_item_id'])
    .where('id', '=', input.id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (line === undefined) return null;
  if (
    line.idea_id !== ideaId ||
    line.kind !== 'converted' ||
    line.actor_id !== context.userId ||
    line.to_value !== input.shape ||
    line.work_item_id === null
  )
    throw ideaIdReused();
  const items = await workOf(transaction, ideaId);
  const [first, ...rest] = items;
  if (first?.id !== line.work_item_id || first.projectId !== input.projectId) throw ideaIdReused();
  return {
    idea: await ideaById(transaction, context, ideaId),
    eventId: input.id,
    items: [first, ...rest],
  };
};

/** The project named, of this workspace: anything else is the make's own refusal, said before the project is read further. */
const requireProject = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  projectId: string,
): Promise<void> => {
  const project = await transaction
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (project === undefined) throw invalid('projectId', 'Choose a project of this workspace.');
};

/** A status named is an open one: work made done would ship unannounced. One not of the project is the make's to refuse. */
const requireOpenStatus = async (
  transaction: ProjectsTx,
  projectId: string,
  statusId: string | undefined,
): Promise<void> => {
  if (statusId === undefined) return;
  const status = await transaction
    .selectFrom('project_statuses')
    .select('category')
    .where('id', '=', statusId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (status?.category === 'done')
    throw invalid('statusId', 'Work made from an idea starts open: choose an open status.');
};

/** The project's first type of this glyph, holding others or not as asked; `undefined` when it has none. */
const typeOf = async (
  transaction: ProjectsTx,
  projectId: string,
  glyph: string,
  contains: boolean,
): Promise<string | undefined> =>
  (
    await transaction
      .selectFrom('project_types')
      .select('id')
      .where('project_id', '=', projectId)
      .where('glyph', '=', glyph)
      .where('contains', '=', contains)
      .orderBy('position')
      .limit(1)
      .executeTakeFirst()
  )?.id;

/** What the work's description is written from: the idea's words, and a bug's fields. */
export interface IdeaWords {
  readonly number: number;
  readonly kind: string;
  readonly note: string | null;
  readonly severity: string | null;
  readonly environment: string | null;
  readonly steps: string[] | null;
  readonly expected: string | null;
  readonly actual: string | null;
}

export const wordsOf = async (transaction: ProjectsTx, ideaId: string): Promise<IdeaWords> =>
  await transaction
    .selectFrom('ideas')
    .select(['number', 'kind', 'note', 'severity', 'environment', 'steps', 'expected', 'actual'])
    .where('id', '=', ideaId)
    .executeTakeFirstOrThrow();

/** The fixed words of the description, in the converter's language. */
const BODY_WORDS: Readonly<
  Record<
    PushLocale,
    {
      readonly idea: string;
      readonly decision: string;
      readonly environment: string;
      readonly steps: string;
      readonly expected: string;
      readonly actual: string;
    }
  >
> = {
  en: {
    idea: 'Idea',
    decision: 'Decision: Do',
    environment: 'Environment',
    steps: 'Steps',
    expected: 'Expected',
    actual: 'Actual',
  },
  tr: {
    idea: 'Fikir',
    decision: 'Karar: Yap',
    environment: 'Ortam',
    steps: 'Adımlar',
    expected: 'Beklenen',
    actual: 'Olan',
  },
};

const ELLIPSIS = '…';

/** The text cut to a limit in characters (code points, as a table counts), its head kept, never through a surrogate pair. */
export const cutAt = (text: string, limit: number): string => {
  const characters = Array.from(text);
  return characters.length <= limit
    ? text
    : `${characters.slice(0, limit - 1).join('')}${ELLIPSIS}`;
};

/** The text cut to the item's limit. */
const withinBodyLimit = (text: string): string => cutAt(text, WORK_ITEM_BODY_MAX);

/** What an idea says, section by section, in one language: what a work item's description and a GitHub issue's body are made of. */
export interface IdeaSections {
  /** The idea's key with its word: `Fikir: F-33`. */
  readonly key: string;
  /** The Yap, and its reason on the next line when it has one. */
  readonly decision: string;
  readonly note: string | null;
  /** A bug's environment, steps, expected and actual, each that it has. */
  readonly bug: readonly string[];
}

export const ideaSections = (
  idea: IdeaWords,
  reason: string | null,
  language: PushLocale,
): IdeaSections => {
  const words = BODY_WORDS[language];
  const bug: string[] = [];
  if (idea.environment !== null) bug.push(`${words.environment}: ${idea.environment}`);
  if (idea.steps !== null)
    bug.push(
      [`${words.steps}:`, ...idea.steps.map((step, at) => `${String(at + 1)}. ${step}`)].join('\n'),
    );
  if (idea.expected !== null) bug.push(`${words.expected}:\n${idea.expected}`);
  if (idea.actual !== null) bug.push(`${words.actual}:\n${idea.actual}`);
  return {
    key: `${words.idea}: ${ideaKey(idea.number)}`,
    decision: reason === null ? words.decision : `${words.decision}\n${reason}`,
    note: idea.note,
    bug,
  };
};

/**
 * The work's description: the idea's key and the Yap with its reason first, so a cut never takes them; then its note; then a
 * bug's environment, steps, expected and actual, each that it has.
 */
export const workDescription = (
  idea: IdeaWords,
  reason: string | null,
  language: PushLocale,
): string => {
  const sections = ideaSections(idea, reason, language);
  return withinBodyLimit(
    [
      `${sections.key}\n${sections.decision}`,
      ...(sections.note === null ? [] : [sections.note]),
      ...sections.bug,
    ].join('\n\n'),
  );
};

/** The items the convert makes: the idea's own, and an epic's sub-items under it in the order named. */
const itemsToMake = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'userId'>,
  held: HeldIdea,
  input: ConvertIdeaRequest,
): Promise<readonly [ItemToMake, ...ItemToMake[]]> => {
  const idea = await wordsOf(transaction, held.id);
  const typeId =
    input.shape === 'epic'
      ? await typeOf(transaction, input.projectId, EPIC_GLYPH, true)
      : idea.kind === 'bug'
        ? await typeOf(transaction, input.projectId, BUG_GLYPH, false)
        : undefined;
  if (input.shape === 'epic' && typeId === undefined)
    throw invalid('shape', 'This project has no epic type: make it a single item instead.');
  const place: Pick<CreateWorkItemRequest, 'projectId' | 'statusId'> = {
    projectId: input.projectId,
    ...(input.statusId === undefined ? {} : { statusId: input.statusId }),
  };
  const severity = idea.severity as IdeaSeverity | null;
  const own: ItemToMake = {
    id: newId(clock.now()),
    input: {
      ...place,
      title: held.title,
      body: workDescription(
        idea,
        held.decision_reason,
        await languageOf(transaction, context.userId),
      ),
      bodyFormat: 'plain',
      ...(typeId === undefined ? {} : { typeId }),
      ...(severity === null ? {} : { priority: IDEA_SEVERITY_PRIORITY[severity] }),
    },
  };
  if (input.shape === 'single') return [own];
  return [
    own,
    ...input.children.map((child): ItemToMake => ({
      id: newId(clock.now()),
      input: { ...place, title: child.title, parentId: own.id },
    })),
  ];
};

export const convertIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  ideaId: string,
  input: ConvertIdeaRequest,
  inbox: NotificationSink,
): Promise<ConvertAnswer> => {
  // The workspace's row before the idea, as every make takes it first (`lock-order.ts`).
  await lockWorkspace(transaction, context);
  const held = await holdIdeaForChange(transaction, context, ideaId);
  const before = await convertedBefore(transaction, context, held.id, input);
  if (before !== null) return { converted: before, made: false, told: [] };
  if (await hasWork(transaction, held.id)) throw alreadyConverted();
  if (held.status !== 'decided' || held.decision !== 'do')
    throw ideaStateConflict('Only an idea decided Yap becomes work: decide it first.');
  await requireProject(transaction, context, input.projectId);
  await requireOpenStatus(transaction, input.projectId, input.statusId);
  const made = await createWorkItems(
    transaction,
    clock,
    context,
    permissions,
    await itemsToMake(transaction, clock, context, held, input),
    inbox,
  );
  const now = await nextLineAt(transaction, held.id, clock.now());
  await transaction
    .insertInto('idea_work_items')
    .values(
      made.map(({ item }) => ({
        workspace_id: context.workspaceId,
        idea_id: held.id,
        work_item_id: item.id,
        created_by: context.userId,
        created_at: now,
      })),
    )
    .execute();
  const line = await transaction
    .insertInto('idea_events')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      idea_id: held.id,
      occurred_at: now,
      kind: 'converted',
      actor_id: context.userId,
      from_value: 'do',
      to_value: input.shape,
      work_item_id: made[0].item.id,
    })
    // The id held by another workspace's line: refused below, and the transaction, the make with it, rolled back.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (line === undefined) throw ideaIdReused();
  const [first, ...rest] = made;
  return {
    converted: {
      idea: await ideaById(transaction, context, held.id),
      eventId: input.id,
      items: [first.item, ...rest.map(({ item }) => item)],
    },
    made: true,
    told: made.flatMap(({ told }) => told),
  };
};
