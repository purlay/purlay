/**
 * How ideas are read (D-450): a view's page in an order, one idea with its notes and history, the idea a chat message became,
 * and the rail's count.
 *
 * - **A fixed number of statements, whatever the page holds.** A page is one statement for its ideas — their vote and note
 *   counts, the caller's own vote and follow, and the history line of each decision, as subqueries of that one statement — and
 *   one for the work every idea of the page became; never one an idea.
 * - **The order is a keyset**: each order is one integer key a row has (`orderKey`), descending, then the number (the newest
 *   first, but by severity the oldest, as the review queue reads, D-450 §5), so no two ideas tie and a page from a cursor
 *   neither repeats nor skips one while others are captured. A key that moves between two pages (a vote given, a score or a
 *   severity changed) can move its idea across the cursor: it is then missed or read twice, as any keyset over a live value.
 * - **What is derived is not stored**: the stage is the client's `ideaStage` over `works` and `milestones`, which are read here
 *   off the work items the idea became: their state, whether each is past its project's first open status, when each was done,
 *   and the states of the milestones above it, with the one it goes out with as its release (its title and when it was done).
 */
import type { AliasableExpression, Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import {
  IDEA_SEVERITIES,
  PAGE_LIMIT,
  canDecideIdeas,
  type Idea,
  type IdeaDetailAnswer,
  type IdeaEvent,
  type IdeaEventKind,
  type IdeaKind,
  type IdeaLevel,
  type IdeaNote,
  type IdeaPage,
  type IdeaQuery,
  type IdeaSeverity,
  type IdeaSort,
  type IdeaSource,
  type IdeaSummary,
  type IdeaRelease,
  type IdeaView,
  type IdeaWork,
  type WorkItemState,
} from '@purlay/types';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { dayOf } from '../dates';
import { liveItems, notInTrash } from '../live-items';
import type { ProjectsSchema, ProjectsTx } from '../schema';
import {
  DECISION_EVENT_KINDS,
  DECISION_RESTORING_KINDS,
  ideaNotFound,
  type IdeaName,
} from './idea-row';

type EventsBuilder = ExpressionBuilder<ProjectsSchema, 'idea_events'>;

/**
 * Whether a history line wrote the decision an idea holds when it is the latest such line: a decision, a change, or an undo that
 * put one back. The decision's `eventId`, which a client sends as `basedOn`, is that line, so an undo that restores an earlier
 * decision moves it, and a client that saw the decision undone is refused rather than changing the one put back unseen.
 */
const isDecisionLine = (eb: EventsBuilder): Expression<SqlBool> =>
  eb.or([
    eb('idea_events.kind', 'in', DECISION_EVENT_KINDS),
    eb.and([
      eb('idea_events.kind', '=', 'undone'),
      eb('idea_events.from_value', 'in', DECISION_RESTORING_KINDS),
    ]),
  ]);

/** The line that wrote the decision a decided idea holds (`isDecisionLine`), or `null` when it holds none. */
export const decisionLineOf = async (
  transaction: ProjectsTx,
  idea: { readonly id: string; readonly status: string },
): Promise<string | null> => {
  if (idea.status !== 'decided') return null;
  const line = await transaction
    .selectFrom('idea_events')
    .select('idea_events.id')
    .where('idea_events.idea_id', '=', idea.id)
    .where(isDecisionLine)
    .orderBy('idea_events.occurred_at', 'desc')
    .orderBy('idea_events.id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return line?.id ?? null;
};

/** The statuses each view holds; the path from idea to product holds every idea, merged ones included. */
const VIEW_STATUSES: Readonly<Record<IdeaView, readonly string[] | null>> = {
  awaiting: ['new', 'evaluating'],
  decided: ['decided'],
  lifecycle: null,
};

type IdeasBuilder = ExpressionBuilder<ProjectsSchema, 'ideas'>;

/**
 * A bug's severity as a rank, the highest first: `critical` is 4, an unset one (and an idea) 0, after every set one. Its place in
 * `IDEA_SEVERITIES`, lowest first, so the order is the contract's.
 */
const severityRank = (eb: IdeasBuilder): AliasableExpression<number> => {
  let ranked = eb.case('ideas.severity').when(IDEA_SEVERITIES[0]).then(eb.lit<number>(1));
  for (const [at, severity] of IDEA_SEVERITIES.entries())
    if (at > 0) ranked = ranked.when(severity).then(eb.lit(at + 1));
  return ranked.else(eb.lit(0)).end();
};

/** The number of ranks a severity has, unset included: a score's key leaves room for each under every score. */
const SEVERITY_RANKS = IDEA_SEVERITIES.length + 1;

/**
 * The score at one decimal as a whole number of tenths (3 to 90), or 0 with no score, after every scored idea. It is `ideaScore`
 * (`packages/types/src/ideas.ts`), the one formula, said in SQL for the order: `ideas.integration.test.ts` holds the two to one
 * answer for each of the 27 scores.
 */
const scoreTenths = (eb: IdeasBuilder): Expression<number> =>
  eb.fn.coalesce(
    eb.cast<number>(
      eb.fn('round', [
        eb(
          eb(
            eb.cast(eb('ideas.impact', '*', eb.ref('ideas.confidence')), 'numeric'),
            '*',
            eb.lit(10),
          ),
          '/',
          eb.ref('ideas.effort'),
        ),
      ]),
      'integer',
    ),
    eb.lit(0),
  );

/** Whether ideas of one key come oldest first: by severity, the review queue's critical, then high, then the oldest (D-450 §5). */
const OLDEST_FIRST: Readonly<Record<IdeaSort, boolean>> = {
  newest: false,
  score: false,
  severity: true,
  votes: false,
};

/** Each order's key, a whole number: higher first, then the number as `OLDEST_FIRST` says. */
const orderKey = (eb: IdeasBuilder, sort: IdeaSort): AliasableExpression<unknown> => {
  if (sort === 'newest') return eb.lit(0);
  if (sort === 'severity') return severityRank(eb);
  if (sort === 'votes')
    return eb
      .selectFrom('idea_votes')
      .select((inner) => inner.fn.countAll().as('votes'))
      .whereRef('idea_votes.idea_id', '=', 'ideas.id');
  // A tie of scores is broken by severity (spec §4): the rank fits under each step of the score.
  return eb(eb(scoreTenths(eb), '*', eb.lit(SEVERITY_RANKS)), '+', severityRank(eb));
};

interface IdeaRow {
  readonly id: string;
  readonly number: number;
  readonly kind: string;
  readonly title: string;
  readonly note: string | null;
  readonly severity: string | null;
  readonly environment: string | null;
  readonly steps: string[] | null;
  readonly expected: string | null;
  readonly actual: string | null;
  readonly source: string;
  readonly source_message_id: string | null;
  readonly status: string;
  readonly impact: number | null;
  readonly effort: number | null;
  readonly confidence: number | null;
  readonly scored_by: string | null;
  readonly scored_at: Date | null;
  readonly decision: string | null;
  readonly decision_reason: string | null;
  readonly decided_by: string | null;
  readonly decided_at: Date | null;
  readonly revisit_on: Date | null;
  readonly returned_at: Date | null;
  readonly merged_into_id: string | null;
  readonly author_id: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly vote_count: string | number | bigint | null;
  readonly note_count: string | number | bigint | null;
  readonly voted: SqlBool;
  readonly following: SqlBool;
  readonly decision_event_id: string | null;
  readonly order_key: unknown;
}

/**
 * The ideas of the workspace that `which` holds, with the per-row subqueries of every read of an idea for the caller, in `sort`'s
 * order: one statement, at most `limit` rows.
 */
const ideaRows = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  sort: IdeaSort,
  which: (eb: IdeasBuilder) => Expression<SqlBool>,
  limit?: number,
): Promise<IdeaRow[]> => {
  const { workspaceId, userId } = context;
  const rows = transaction
    .selectFrom('ideas')
    .select([
      'ideas.id',
      'ideas.number',
      'ideas.kind',
      'ideas.title',
      'ideas.note',
      'ideas.severity',
      'ideas.environment',
      'ideas.steps',
      'ideas.expected',
      'ideas.actual',
      'ideas.source',
      'ideas.source_message_id',
      'ideas.status',
      'ideas.impact',
      'ideas.effort',
      'ideas.confidence',
      'ideas.scored_by',
      'ideas.scored_at',
      'ideas.decision',
      'ideas.decision_reason',
      'ideas.decided_by',
      'ideas.decided_at',
      'ideas.revisit_on',
      'ideas.returned_at',
      'ideas.merged_into_id',
      'ideas.author_id',
      'ideas.created_at',
      'ideas.updated_at',
    ])
    .select((eb) => [
      eb
        .selectFrom('idea_votes')
        .select((inner) => inner.fn.countAll().as('count'))
        .whereRef('idea_votes.idea_id', '=', 'ideas.id')
        .as('vote_count'),
      eb
        .selectFrom('idea_notes')
        .select((inner) => inner.fn.countAll().as('count'))
        .whereRef('idea_notes.idea_id', '=', 'ideas.id')
        .as('note_count'),
      eb
        .exists(
          eb
            .selectFrom('idea_votes')
            .select('idea_votes.idea_id')
            .whereRef('idea_votes.idea_id', '=', 'ideas.id')
            .where('idea_votes.user_id', '=', userId),
        )
        .as('voted'),
      eb
        .exists(
          eb
            .selectFrom('idea_followers')
            .select('idea_followers.idea_id')
            .whereRef('idea_followers.idea_id', '=', 'ideas.id')
            .where('idea_followers.user_id', '=', userId),
        )
        .as('following'),
      eb
        .selectFrom('idea_events')
        .select('idea_events.id')
        .whereRef('idea_events.idea_id', '=', 'ideas.id')
        .where(isDecisionLine)
        .orderBy('idea_events.occurred_at', 'desc')
        .orderBy('idea_events.id', 'desc')
        .limit(1)
        .as('decision_event_id'),
      orderKey(eb, sort).as('order_key'),
    ])
    .where('ideas.workspace_id', '=', workspaceId)
    .where(which)
    .orderBy('order_key', 'desc')
    .orderBy('ideas.number', OLDEST_FIRST[sort] ? 'asc' : 'desc');
  return await (limit === undefined ? rows : rows.limit(limit)).execute();
};

const count = (value: string | number | bigint | null): number => Number(value ?? 0);

const level = (value: number): IdeaLevel => value as IdeaLevel;

/** A row the table's checks hold whole: a decided one has its decision and the line that wrote it. */
const stateOf = (row: IdeaRow): Idea['state'] => {
  if (row.status === 'new' || row.status === 'evaluating') return { status: row.status };
  if (row.status === 'merged' && row.merged_into_id !== null)
    return { status: 'merged', mergedIntoId: row.merged_into_id };
  if (row.status !== 'decided' || row.decided_at === null || row.decision_event_id === null)
    throw new Error(`idea ${row.id} is ${row.status} without what that status holds`);
  const decided = {
    eventId: row.decision_event_id,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at.toISOString(),
  };
  if (row.decision === 'do')
    return {
      status: 'decided',
      decision: { value: 'do', reason: row.decision_reason, ...decided },
    };
  const revisitOn = dayOf(row.revisit_on);
  if (row.decision === 'later' && row.decision_reason !== null && revisitOn !== null)
    return {
      status: 'decided',
      decision: { value: 'later', reason: row.decision_reason, revisitOn, ...decided },
    };
  if (row.decision === 'no' && row.decision_reason !== null)
    return {
      status: 'decided',
      decision: { value: 'no', reason: row.decision_reason, ...decided },
    };
  throw new Error(`idea ${row.id} holds a decision the contract cannot say`);
};

const detailOf = (row: IdeaRow): Idea['detail'] =>
  row.kind === 'bug'
    ? {
        kind: 'bug',
        severity: row.severity as IdeaSeverity | null,
        environment: row.environment,
        steps: row.steps,
        expected: row.expected,
        actual: row.actual,
      }
    : { kind: row.kind as Exclude<IdeaKind, 'bug'> };

const originOf = (row: IdeaRow): Idea['origin'] =>
  row.source === 'chat' && row.source_message_id !== null
    ? { source: 'chat', messageId: row.source_message_id }
    : { source: row.source as Exclude<IdeaSource, 'chat'> };

const scoreOf = (row: IdeaRow): Idea['score'] =>
  row.impact === null || row.effort === null || row.confidence === null || row.scored_at === null
    ? null
    : {
        impact: level(row.impact),
        effort: level(row.effort),
        confidence: level(row.confidence),
        scoredBy: row.scored_by,
        scoredAt: row.scored_at.toISOString(),
      };

/** The work an idea became, the states of the milestones above that work, and the one it goes out with. */
export interface WorkOf {
  readonly works: IdeaWork[];
  readonly milestones: WorkItemState[];
  readonly release: IdeaRelease | null;
}

const toIdea = (row: IdeaRow, work: WorkOf | undefined): Idea => ({
  id: row.id,
  number: row.number,
  title: row.title,
  note: row.note,
  detail: detailOf(row),
  origin: originOf(row),
  state: stateOf(row),
  score: scoreOf(row),
  authorId: row.author_id,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  returnedAt: row.returned_at?.toISOString() ?? null,
  voteCount: count(row.vote_count),
  noteCount: count(row.note_count),
  voted: Boolean(row.voted),
  following: Boolean(row.following),
  works: work?.works ?? [],
  milestones: work?.milestones ?? [],
  release: work?.release ?? null,
});

/** The milestone glyph, as the shipped templates give the milestone type (`shipped-templates.ts`). */
const MILESTONE_GLYPH = 'milestone';

/**
 * The work every idea named became, in one statement: each item with whether it is under way, and the one or two items above
 * it with whether each is a milestone. A milestone above two works of one idea is counted once.
 */
export const worksOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  ideaIds: readonly string[],
): Promise<ReadonlyMap<string, WorkOf>> => {
  if (ideaIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom('idea_work_items')
    .innerJoin(liveItems('work'), 'work.id', 'idea_work_items.work_item_id')
    .leftJoin('project_statuses as status', 'status.id', 'work.status_id')
    .leftJoin(liveItems('parent'), 'parent.id', 'work.parent_id')
    .leftJoin('project_types as parent_type', 'parent_type.id', 'parent.type_id')
    .leftJoin(liveItems('grandparent'), 'grandparent.id', 'parent.parent_id')
    .leftJoin('project_types as grandparent_type', 'grandparent_type.id', 'grandparent.type_id')
    .select([
      'idea_work_items.idea_id',
      'work.id as item_id',
      'work.state',
      'work.completed_at',
      'parent.id as parent_id',
      'parent.state as parent_state',
      'parent.title as parent_title',
      'parent.completed_at as parent_completed_at',
      'parent_type.glyph as parent_glyph',
      'grandparent.id as grandparent_id',
      'grandparent.state as grandparent_state',
      'grandparent.title as grandparent_title',
      'grandparent.completed_at as grandparent_completed_at',
      'grandparent_type.glyph as grandparent_glyph',
    ])
    .select((eb) =>
      eb
        .or([
          eb('work.state', '=', 'done'),
          eb(
            'status.position',
            '>',
            eb
              .selectFrom('project_statuses as first_open')
              .select((inner) => inner.fn.min('first_open.position').as('position'))
              .whereRef('first_open.project_id', '=', 'work.project_id')
              .where('first_open.category', '=', 'open'),
          ),
        ])
        .as('started'),
    )
    .where('idea_work_items.workspace_id', '=', workspaceId)
    .where('idea_work_items.idea_id', 'in', ideaIds)
    .orderBy('idea_work_items.idea_id')
    // The idea's own work first, then its sub-items in their order, as the GitHub issue reads them (`work-item-github.ts`).
    .orderBy('work.depth')
    .orderBy('work.number')
    .orderBy('work.id')
    .execute();
  const byIdea = new Map<string, { works: IdeaWork[]; milestones: Map<string, Milestone> }>();
  for (const row of rows) {
    const held = byIdea.get(row.idea_id) ?? {
      works: [] as IdeaWork[],
      milestones: new Map<string, Milestone>(),
    };
    held.works.push({
      itemId: row.item_id,
      state: row.state,
      started: Boolean(row.started),
      finishedAt: row.completed_at?.toISOString() ?? null,
    });
    if (
      row.parent_id !== null &&
      row.parent_state !== null &&
      row.parent_title !== null &&
      row.parent_glyph === MILESTONE_GLYPH
    )
      held.milestones.set(row.parent_id, {
        itemId: row.parent_id,
        state: row.parent_state,
        title: row.parent_title,
        finishedAt: row.parent_completed_at,
      });
    if (
      row.grandparent_id !== null &&
      row.grandparent_state !== null &&
      row.grandparent_title !== null &&
      row.grandparent_glyph === MILESTONE_GLYPH
    )
      held.milestones.set(row.grandparent_id, {
        itemId: row.grandparent_id,
        state: row.grandparent_state,
        title: row.grandparent_title,
        finishedAt: row.grandparent_completed_at,
      });
    byIdea.set(row.idea_id, held);
  }
  return new Map(
    [...byIdea].map(([id, held]) => {
      const milestones = [...held.milestones.values()];
      return [
        id,
        {
          works: held.works,
          milestones: milestones.map((milestone) => milestone.state),
          release: releaseOf(milestones),
        },
      ];
    }),
  );
};

/** A milestone above an idea's work, as the release is chosen from. */
interface Milestone {
  readonly itemId: string;
  readonly state: WorkItemState;
  readonly title: string;
  readonly finishedAt: Date | null;
}

/**
 * The release an idea goes out with (`IdeaRelease`): an open milestone above its work first, as that is what holds it back;
 * when every one is done, the one finished last, which shipped it. Ties go to the lower id, so a read never flips between two.
 */
const releaseOf = (milestones: readonly Milestone[]): IdeaRelease | null => {
  const [chosen] = milestones.toSorted((a, b) => {
    const aOpen = a.state !== 'done';
    const bOpen = b.state !== 'done';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    const byFinish = (b.finishedAt?.getTime() ?? 0) - (a.finishedAt?.getTime() ?? 0);
    return byFinish !== 0 ? byFinish : a.itemId.localeCompare(b.itemId);
  });
  return chosen === undefined
    ? null
    : {
        itemId: chosen.itemId,
        title: chosen.title,
        finishedAt: chosen.finishedAt?.toISOString() ?? null,
      };
};

/** The rows as the contract's ideas, with their work, in the order they came. */
const ideasOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  rows: readonly IdeaRow[],
): Promise<Idea[]> => {
  const works = await worksOf(
    transaction,
    workspaceId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toIdea(row, works.get(row.id)));
};

const cursorOf = (row: IdeaRow): string => `${String(Number(row.order_key))}:${String(row.number)}`;

const parseCursor = (cursor: string): { readonly key: number; readonly number: number } => {
  const [key, number] = cursor.split(':').map(Number) as [number, number];
  return { key, number };
};

type ListQuery = Extract<IdeaQuery, { view: IdeaView }>;

/** `GET …/ideas?view=` — a view's page in its order, narrowed by kind and source. */
export const ideaPage = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  query: ListQuery,
): Promise<IdeaPage> => {
  const sort = query.sort ?? 'newest';
  const limit = query.limit ?? PAGE_LIMIT.default;
  const statuses = VIEW_STATUSES[query.view];
  const after = query.cursor === undefined ? null : parseCursor(query.cursor);
  const found = await ideaRows(
    transaction,
    context,
    sort,
    (eb) => {
      const held: Expression<SqlBool>[] = [];
      if (statuses !== null) held.push(eb('ideas.status', 'in', statuses));
      if (query.kind !== undefined) held.push(eb('ideas.kind', '=', query.kind));
      if (query.source !== undefined) held.push(eb('ideas.source', '=', query.source));
      if (after !== null)
        held.push(
          eb.or([
            eb(orderKey(eb, sort), '<', after.key),
            eb.and([
              eb(orderKey(eb, sort), '=', after.key),
              eb('ideas.number', OLDEST_FIRST[sort] ? '>' : '<', after.number),
            ]),
          ]),
        );
      return eb.and(held);
    },
    limit + 1,
  );
  const page = found.slice(0, limit);
  const last = page.at(-1);
  return {
    data: await ideasOf(transaction, context.workspaceId, page),
    nextCursor: found.length > limit && last !== undefined ? cursorOf(last) : null,
  };
};

/** `GET …/ideas?messageId=` — the idea the message became, as a page of it alone, or an empty one. */
export const ideaOfMessage = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  messageId: string,
): Promise<IdeaPage> => {
  const rows = await ideaRows(transaction, context, 'newest', (eb) =>
    eb('ideas.source_message_id', '=', messageId),
  );
  return { data: await ideasOf(transaction, context.workspaceId, rows), nextCursor: null };
};

/**
 * `GET …/ideas?workItemId=` — the idea a work item came from (its own item or one of its sub-items), as a page of it alone, or an
 * empty one. Of this workspace only: another's item is no item here.
 */
export const ideaOfWorkItem = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  workItemId: string,
): Promise<IdeaPage> => {
  const rows = await ideaRows(transaction, context, 'newest', (eb) =>
    eb(
      'ideas.id',
      'in',
      eb
        .selectFrom('idea_work_items')
        .select('idea_work_items.idea_id')
        .where('idea_work_items.workspace_id', '=', context.workspaceId)
        .where('idea_work_items.work_item_id', '=', workItemId)
        .where((where) => notInTrash(where.ref('idea_work_items.work_item_id'))),
    ),
  );
  return { data: await ideasOf(transaction, context.workspaceId, rows), nextCursor: null };
};

/** One idea of the workspace by its id or its number, for the caller, with its work: two statements. */
const oneIdea = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  name: IdeaName,
): Promise<Idea> => {
  const [row] = await ideaRows(transaction, context, 'newest', (eb) =>
    'id' in name ? eb('ideas.id', '=', name.id) : eb('ideas.number', '=', name.number),
  );
  if (row === undefined) throw ideaNotFound();
  const [idea] = await ideasOf(transaction, context.workspaceId, [row]);
  if (idea === undefined) throw ideaNotFound();
  return idea;
};

/** The workspace's ideas of these ids, for the caller, in the order of the ids: two statements, whatever their number. */
export const ideasByIds = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ids: readonly string[],
): Promise<Idea[]> => {
  if (ids.length === 0) return [];
  const rows = await ideaRows(transaction, context, 'newest', (eb) => eb('ideas.id', 'in', ids));
  const ideas = new Map(
    (await ideasOf(transaction, context.workspaceId, rows)).map((idea) => [idea.id, idea]),
  );
  return ids.flatMap((id) => {
    const idea = ideas.get(id);
    return idea === undefined ? [] : [idea];
  });
};

/** One idea by its id, for the caller: what a capture answers. */
export const ideaById = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
): Promise<Idea> => await oneIdea(transaction, context, { id: ideaId });

export const NOTE_COLUMNS = [
  'id',
  'idea_id',
  'author_id',
  'body',
  'created_at',
  'edited_at',
] as const;

export const toNote = (row: {
  readonly id: string;
  readonly idea_id: string;
  readonly author_id: string | null;
  readonly body: string;
  readonly created_at: Date;
  readonly edited_at: Date | null;
}): IdeaNote => ({
  id: row.id,
  ideaId: row.idea_id,
  authorId: row.author_id,
  body: row.body,
  createdAt: row.created_at.toISOString(),
  editedAt: row.edited_at?.toISOString() ?? null,
});

/** `GET …/ideas/:idOrKey` — the idea, its notes in the order they were written, and its history, oldest first. */
export const ideaDetail = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  name: IdeaName,
): Promise<IdeaDetailAnswer> => {
  const idea = await oneIdea(transaction, context, name);
  const notes = await transaction
    .selectFrom('idea_notes')
    .select(NOTE_COLUMNS)
    .where('workspace_id', '=', context.workspaceId)
    .where('idea_id', '=', idea.id)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const events = await transaction
    .selectFrom('idea_events')
    .select([
      'id',
      'kind',
      'occurred_at',
      'actor_id',
      'from_value',
      'to_value',
      'reason',
      'other_idea_id',
      'work_item_id',
    ])
    .where('workspace_id', '=', context.workspaceId)
    .where('idea_id', '=', idea.id)
    .orderBy('occurred_at')
    .orderBy('id')
    .execute();
  return {
    idea,
    notes: notes.map(toNote),
    events: events.map((event): IdeaEvent => ({
      id: event.id,
      kind: event.kind as IdeaEventKind,
      occurredAt: event.occurred_at.toISOString(),
      actorId: event.actor_id,
      from: event.from_value,
      to: event.to_value,
      reason: event.reason,
      otherIdeaId: event.other_idea_id,
      workItemId: event.work_item_id,
    })),
  };
};

/**
 * `GET …/ideas/summary` — the rail's count (D-450 §9), for an owner or an admin: the new ideas they have not opened and did not
 * write, and the ideas returned from Sonra they have not opened since. Whoever may not decide is answered 0 without a read.
 */
export const ideaSummary = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId' | 'role'>,
): Promise<IdeaSummary> => {
  if (!canDecideIdeas(context.role)) return { unseen: 0 };
  const { unseen } = await transaction
    .selectFrom('ideas')
    .leftJoin('idea_views', (join) =>
      join
        .onRef('idea_views.idea_id', '=', 'ideas.id')
        .on('idea_views.user_id', '=', context.userId),
    )
    .select((eb) => eb.fn.countAll().as('unseen'))
    .where('ideas.workspace_id', '=', context.workspaceId)
    .where((eb) =>
      eb.or([
        eb.and([
          eb('ideas.status', '=', 'new'),
          eb('ideas.author_id', 'is distinct from', context.userId),
          eb('idea_views.seen_at', 'is', null),
        ]),
        eb.and([
          eb('ideas.status', '=', 'evaluating'),
          eb('ideas.returned_at', 'is not', null),
          eb.or([
            eb('idea_views.seen_at', 'is', null),
            eb('idea_views.seen_at', '<', eb.ref('ideas.returned_at')),
          ]),
        ]),
      ]),
    )
    .executeTakeFirstOrThrow();
  return { unseen: count(unseen) };
};
