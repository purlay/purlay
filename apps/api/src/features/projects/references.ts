/**
 * References between items, and what a reader is told of the items any text refers to (D-391, `projects/0027`).
 *
 * - **Written with the words.** A description (Markdown; a plain one was never written by the editor and names none) and a comment
 *   (plain text, the same spelling) are read for `[KEY](purlay:item/<id>)` when they are written, and `work_item_references`
 *   is made equal to them in the write's transaction: a reference no longer in the words goes, a new one is added, one kept
 *   keeps when it was first written. An item's own id in its own description is no reference to list.
 * - **Only items of the workspace.** At most `ITEM_REFERENCES_PER_TEXT_MAX`, and each one new to the text an item of the
 *   writer's workspace (`400` on `body`, one answer for another workspace's, a deleted one or none at all). Any member reads
 *   every item of the workspace (D-254, D-364), so an item of the workspace is one the writer may see; projects has no fence
 *   narrower than the workspace and the guard's module check.
 * - **Read for the reader.** The resolve and the candidates answer only items of the reader's workspace, and an item's
 *   "Mentioned in" only its own workspace's sources; the guard has turned away whoever may not open projects (a guest let into
 *   chat alone, a workspace without it) before any of this is asked.
 */
import { parseMarkdown, itemReferencesInPlain, itemReferencesOf } from '@purlay/markdown';
import {
  ITEM_REFERENCE_CANDIDATES_MAX,
  ITEM_REFERENCE_TITLE_QUERY_MIN,
  ITEM_REFERENCES_PER_TEXT_MAX,
  STATUS_GLYPHS,
  STATUS_TONES,
  itemKeyOf,
  itemNumberRangesFrom,
  parseItemKeyStart,
  type ItemMention,
  type ItemMentionPage,
  type ItemMentionQuery,
  type ReferencedItem,
  type StatusGlyph,
  type StatusTone,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import { literalPattern } from '../../platform/like-pattern';
import { limitOf } from '../../platform/pagination';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { membersAmong } from './dashboard';
import { invalid, itemNotFound } from './item-row';
import { mentionExcerpt, mentionedPeopleIn } from './mention-excerpt';
import type { ItemWriter } from './item-changes';
import { liveItems } from './live-items';
import type { ProjectsDb, ProjectsTx } from './schema';

/** Where a text that refers is: an item's description, or a comment on it. */
export interface ReferenceSource {
  readonly workspaceId: string;
  readonly itemId: string;
  readonly commentId: string | null;
}

/** The items a description refers to, by its stored format: a Markdown one's references, read from the tree the renderer draws. */
export const descriptionReferences = (body: string, format: string): readonly string[] =>
  format === 'markdown' ? itemReferencesOf(parseMarkdown(body)) : [];

/** The items a comment refers to. */
export const commentReferences = (body: string): readonly string[] => itemReferencesInPlain(body);

/** The items of the workspace some texts refer to: those held for key share, and those there but held by another writer. */
export interface Referable {
  readonly held: ReadonlySet<string>;
  readonly busy: ReadonlySet<string>;
}

/**
 * Holds what the texts refer to for key share so an item cannot be deleted between this read and the row that names it, without
 * waiting: the writer may already hold its own item, and a delete, a move or any change of an item holds it for update (deepest
 * first for a branch), so waiting here on one of them could be a circle (`lock-order.ts`). A text with too many is refused by
 * `requireReferableAmong`, and nothing of it is held.
 */
export const holdReferable = async (
  transaction: ProjectsTx,
  workspaceId: string,
  texts: readonly (readonly string[])[],
): Promise<Referable> => {
  const wanted = [
    ...new Set(texts.filter((ids) => ids.length <= ITEM_REFERENCES_PER_TEXT_MAX).flat()),
  ];
  if (wanted.length === 0) return { held: new Set(), busy: new Set() };
  const held = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .where('id', 'in', wanted)
    .forKeyShare()
    .skipLocked()
    .execute();
  if (held.length === wanted.length) return { held: new Set(wanted), busy: new Set() };
  const there = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .where('id', 'in', wanted)
    .execute();
  return { held: new Set(held.map(({ id }) => id)), busy: new Set(there.map(({ id }) => id)) };
};

/** Refuses a text that refers to more items than one may, whatever they are: a gone one, or one it was copied with, counts too. */
export const requireFewReferences = (ids: readonly string[], field = 'body'): void => {
  if (ids.length > ITEM_REFERENCES_PER_TEXT_MAX)
    throw invalid(field, `Refer to at most ${String(ITEM_REFERENCES_PER_TEXT_MAX)} items.`);
};

/**
 * Refuses a text that refers to too many items, or to one new to it that is not an item of the workspace; one another writer holds
 * is busy, and the writer is told so and sends again. `kept` are those not asked again: what the text referred to before this
 * write, or what is made in it before the text's own item.
 */
export const requireReferableAmong = (
  { held, busy }: Referable,
  ids: readonly string[],
  kept: { readonly has: (id: string) => boolean } = new Set(),
  field = 'body',
): void => {
  requireFewReferences(ids, field);
  const fresh = ids.filter((id) => !kept.has(id) && !held.has(id));
  if (fresh.length === 0) return;
  if (fresh.some((id) => !busy.has(id)))
    throw invalid(field, 'Refer only to items of this workspace that are still there.');
  throw new AppError({
    code: 'REFERENCED_ITEM_BUSY',
    message: 'An item this refers to is being changed right now: send it again.',
  });
};

/** Holds what one text newly refers to, and refuses it by `requireReferableAmong`. */
export const requireReferable = async (
  transaction: ProjectsTx,
  workspaceId: string,
  ids: readonly string[],
  kept: ReadonlySet<string> = new Set(),
  field = 'body',
): Promise<void> => {
  const referable =
    ids.length > ITEM_REFERENCES_PER_TEXT_MAX
      ? { held: new Set<string>(), busy: new Set<string>() }
      : await holdReferable(transaction, workspaceId, [ids.filter((id) => !kept.has(id))]);
  requireReferableAmong(referable, ids, kept, field);
};

/** Writes what the descriptions of new items refer to, each item held or made by the caller: one statement for all. */
export const addReferences = async (
  transaction: ProjectsTx,
  writer: ItemWriter,
  items: readonly { readonly id: string; readonly references: readonly string[] }[],
  at: Date,
): Promise<void> => {
  const rows = items.flatMap(({ id, references }) =>
    references.map((target) => ({
      workspace_id: writer.workspaceId,
      target_id: target,
      source_item_id: id,
      source_comment_id: null,
      referenced_by: writer.userId,
      referenced_at: at,
    })),
  );
  if (rows.length > 0) await transaction.insertInto('work_item_references').values(rows).execute();
};

/** Makes the source's rows the items `ids` names, but itself: those it no longer names go, new ones are added as `by`'s at `at`. */
export const replaceReferences = async (
  transaction: ProjectsTx,
  source: ReferenceSource,
  ids: readonly string[],
  by: string,
  at: Date,
): Promise<void> => {
  const targets = ids.filter((id) => id !== source.itemId);
  let stale = transaction
    .deleteFrom('work_item_references')
    .where('source_item_id', '=', source.itemId)
    .where((eb) =>
      source.commentId === null
        ? eb('source_comment_id', 'is', null)
        : eb('source_comment_id', '=', source.commentId),
    );
  if (targets.length > 0) stale = stale.where('target_id', 'not in', targets);
  await stale.execute();
  if (targets.length === 0) return;
  // Only the targets still there: one kept from before may have been deleted since, and is no row to write.
  await transaction
    .insertInto('work_item_references')
    .columns([
      'workspace_id',
      'target_id',
      'source_item_id',
      'source_comment_id',
      'referenced_by',
      'referenced_at',
    ])
    .expression((eb) =>
      eb
        .selectFrom(liveItems())
        .select((select) => [
          'work_items.workspace_id',
          'work_items.id',
          select.cast<string>(select.val(source.itemId), 'uuid').as('source_item_id'),
          select.cast<string | null>(select.val(source.commentId), 'uuid').as('source_comment_id'),
          select.cast<string>(select.val(by), 'uuid').as('referenced_by'),
          select.cast<Date>(select.val(at), 'timestamptz').as('referenced_at'),
        ])
        .where('work_items.workspace_id', '=', source.workspaceId)
        .where('work_items.id', 'in', targets),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
};

const toneOf = (tone: string | null): StatusTone | null =>
  STATUS_TONES.find((known) => known === tone) ?? null;

const glyphOf = (glyph: string | null): StatusGlyph | null =>
  STATUS_GLYPHS.find((known) => known === glyph) ?? null;

/** The items of `ids` in the workspace, as a chip and its card draw them; any other id is left out. One statement. */
export const referencedItems = async (
  database: ProjectsDb,
  workspaceId: string,
  ids: readonly string[],
): Promise<readonly ReferencedItem[]> => {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return [];
  const rows = await database
    .selectFrom(liveItems())
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .leftJoin('project_statuses', 'project_statuses.id', 'work_items.status_id')
    .select([
      'work_items.id',
      'work_items.title',
      'work_items.state',
      'work_items.due_on',
      'work_items.number',
      'work_items.assignee_id',
      'work_items.project_id',
      'projects.key',
      'projects.name as project_name',
      'projects.archived_at',
      'project_statuses.name as status_name',
      'project_statuses.tone as status_tone',
      'project_statuses.glyph as status_glyph',
    ])
    .where('work_items.workspace_id', '=', workspaceId)
    .where('work_items.id', 'in', wanted)
    .execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return wanted.flatMap((id): ReferencedItem[] => {
    const row = byId.get(id);
    if (row === undefined) return [];
    return [
      {
        id: row.id,
        key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
        title: row.title,
        state: row.state,
        statusName: row.status_name,
        statusTone: toneOf(row.status_tone),
        statusGlyph: glyphOf(row.status_glyph),
        assigneeId: row.assignee_id,
        dueOn: dayOf(row.due_on),
        projectId: row.project_id,
        projectName: row.project_name,
        archived: row.archived_at !== null,
      },
    ];
  });
};

/**
 * The items of the workspace whose key starts as `typed` does (`WEB-1`: WEB-1, WEB-10 to WEB-19, WEB-100…; `WEB-`: any), lowest
 * number first: the whole key is the first when it is there. Read by the `(project_id, number)` index, one range per length of
 * number (`itemNumberRangesFrom`), never as text.
 */
const itemsByKeyStart = async (
  database: ProjectsDb,
  workspaceId: string,
  typed: string,
): Promise<readonly string[]> => {
  const start = parseItemKeyStart(typed);
  if (start === null) return [];
  // The project first, by `(workspace_id, key)`; then its items in number order by `(project_id, number)`, which stops at the
  // eighth match instead of sorting every item whose number starts so.
  const project = await database
    .selectFrom('projects')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .where('key', '=', start.projectKey)
    .executeTakeFirst();
  if (project === undefined) return [];
  const rows = await database
    .selectFrom(liveItems())
    .select('id')
    .where('project_id', '=', project.id)
    .where('workspace_id', '=', workspaceId)
    .where((eb) =>
      eb.or(
        itemNumberRangesFrom(start.digits).map(([low, high]) => eb.between('number', low, high)),
      ),
    )
    .orderBy('number')
    .limit(ITEM_REFERENCE_CANDIDATES_MAX)
    .execute();
  return rows.map((row) => row.id);
};

/**
 * What a picker offers for `words`: the items whose key starts so, the whole key first (`itemsByKeyStart`), then the newest
 * items whose title holds them (by the folded title's trigram index, from `ITEM_REFERENCE_TITLE_QUERY_MIN` characters; shorter
 * words find by key alone), or the newest items of the workspace for no words. At most `ITEM_REFERENCE_CANDIDATES_MAX`.
 */
export const referenceCandidates = async (
  database: ProjectsDb,
  context: WorkspaceContext,
  words: string,
): Promise<readonly ReferencedItem[]> => {
  const typed = words.trim();
  const ids = [...(await itemsByKeyStart(database, context.workspaceId, typed))];
  // Words too short for the title's trigram index find by key alone; no words, the newest items.
  if (
    (typed !== '' && typed.length < ITEM_REFERENCE_TITLE_QUERY_MIN) ||
    ids.length >= ITEM_REFERENCE_CANDIDATES_MAX
  )
    return await referencedItems(database, context.workspaceId, ids);
  let titled = database
    .selectFrom(liveItems())
    .select('id')
    .where('workspace_id', '=', context.workspaceId)
    .orderBy('id', 'desc')
    .limit(ITEM_REFERENCE_CANDIDATES_MAX);
  if (typed !== '')
    titled = titled.where((eb) =>
      eb(
        eb.fn<string>('purlay_fold_bare', ['title']),
        'like',
        eb.fn<string>('purlay_fold_bare', [eb.val(literalPattern(typed))]),
      ),
    );
  for (const row of await titled.execute()) if (!ids.includes(row.id)) ids.push(row.id);
  return await referencedItems(
    database,
    context.workspaceId,
    ids.slice(0, ITEM_REFERENCE_CANDIDATES_MAX),
  );
};

/** A page's place: the last line's time, item and comment, so the next page starts after it. */
interface MentionCursor {
  readonly at: string;
  readonly item: string;
  readonly comment: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const encodeCursor = (cursor: MentionCursor): string =>
  Buffer.from(JSON.stringify([cursor.at, cursor.item, cursor.comment])).toString('base64url');

const decodeCursor = (text: string): MentionCursor => {
  const refused = invalid('cursor', 'Use the cursor of the page before.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw refused;
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) throw refused;
  const [at, item, comment] = parsed as readonly unknown[];
  if (
    typeof at !== 'string' ||
    Number.isNaN(Date.parse(at)) ||
    typeof item !== 'string' ||
    !UUID.test(item) ||
    (comment !== null && (typeof comment !== 'string' || !UUID.test(comment)))
  )
    throw refused;
  return { at, item, comment };
};

/** The description's comment column read as the order wants it: a description sorts before the comments of its item. */
const NO_COMMENT = '00000000-0000-0000-0000-000000000000';

/**
 * An item's "Mentioned in" from projects: the descriptions and comments of its workspace that refer to it, newest first, with
 * who wrote the reference and when. `WORK_ITEM_NOT_FOUND` for an item that is not the workspace's.
 */
export const itemMentionsOf = async (
  database: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
  query: ItemMentionQuery,
): Promise<ItemMentionPage> => {
  const target = await database
    .selectFrom(liveItems())
    .select('id')
    .where('workspace_id', '=', context.workspaceId)
    .where('id', '=', itemId)
    .executeTakeFirst();
  if (target === undefined) throw itemNotFound();
  const limit = limitOf(query);
  const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
  let lines = database
    .selectFrom('work_item_references as reference')
    .innerJoin(liveItems('source'), 'source.id', 'reference.source_item_id')
    .leftJoin('projects', 'projects.id', 'source.project_id')
    .leftJoin('work_item_comments as comment', 'comment.id', 'reference.source_comment_id')
    .select([
      'reference.source_item_id',
      'reference.source_comment_id',
      'reference.referenced_by',
      'reference.referenced_at',
      'source.title',
      'source.number',
      'source.body as description',
      'source.body_format as descriptionFormat',
      'comment.body as comment',
      'projects.key',
    ])
    .where('reference.workspace_id', '=', context.workspaceId)
    .where('reference.target_id', '=', itemId)
    .orderBy('reference.referenced_at', 'desc')
    .orderBy('reference.source_item_id', 'desc')
    .orderBy((eb) => eb.fn.coalesce('reference.source_comment_id', eb.val(NO_COMMENT)), 'desc')
    .limit(limit + 1);
  if (after !== undefined) {
    const at = new Date(after.at);
    const comment = after.comment ?? NO_COMMENT;
    lines = lines.where((eb) =>
      eb.or([
        eb('reference.referenced_at', '<', at),
        eb.and([
          eb('reference.referenced_at', '=', at),
          eb('reference.source_item_id', '<', after.item),
        ]),
        eb.and([
          eb('reference.referenced_at', '=', at),
          eb('reference.source_item_id', '=', after.item),
          eb(eb.fn.coalesce('reference.source_comment_id', eb.val(NO_COMMENT)), '<', comment),
        ]),
      ]),
    );
  }
  const rows = await lines.execute();
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const bodyOf = (row: (typeof page)[number]): string =>
    row.source_comment_id === null ? row.description : (row.comment ?? '');
  const people = [...new Set(page.flatMap((row) => mentionedPeopleIn(bodyOf(row))))];
  const names = new Map(
    (await membersAmong(database, context, people)).map((person) => [
      person.id,
      person.displayName,
    ]),
  );
  return {
    data: page.map((row): ItemMention => ({
      source: row.source_comment_id === null ? 'description' : 'comment',
      item: {
        id: row.source_item_id,
        key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
        title: row.title,
      },
      commentId: row.source_comment_id,
      referencedBy: row.referenced_by,
      referencedAt: row.referenced_at.toISOString(),
      excerpt: mentionExcerpt({
        body: bodyOf(row),
        format:
          row.source_comment_id === null && row.descriptionFormat === 'markdown'
            ? 'markdown'
            : 'plain',
        targetId: itemId,
        names,
      }),
    })),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeCursor({
            at: last.referenced_at.toISOString(),
            item: last.source_item_id,
            comment: last.source_comment_id,
          })
        : null,
  };
};
