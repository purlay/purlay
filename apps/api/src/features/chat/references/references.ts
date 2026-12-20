/**
 * Which messages refer to which work item (D-391, `chat/0023`): the rows the send and the edit derive from a body, in their
 * transaction, and the tombstone deletes with the words.
 *
 * **What a body may refer to.** At most `ITEM_REFERENCES_PER_TEXT_MAX` items, and each one new to the message must be an item its
 * author may see now in the message's workspace: asked of projects through the port chat `uses` (`projects.records`, D-291),
 * under the author's own scope, so a guest let into chat alone, a workspace not granted projects and a process that does not run
 * it have no port and refer to nothing. Anything else — an item of another workspace, a deleted one, an id of nothing — is the
 * same `400` on the words: the author is told nothing a guess could not tell. A reference the message already had is kept as it
 * is by an edit, so fixing a typo does not fail because an item was deleted since.
 *
 * The rows hold the reference only (no title, no label): what a reader is shown of the item is read live, for that reader.
 */
import { ITEM_REFERENCES_PER_TEXT_MAX } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import type { ModulePorts } from '../../../platform/ports/module-ports';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import type { ChatDb } from '../schema';

/** A work item, as chat names a record of projects: the opaque reference of D-291. */
const WORK_ITEM_RECORD = { module: 'projects', type: 'work_item' } as const;

/** The message the rows are of, with the places it is in. */
export interface ReferenceSource {
  readonly messageId: string;
  readonly workspaceId: string;
  readonly channelId: string;
}

const refused = (says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: says,
    details: { fields: { content: says } },
  });

/**
 * Refuses a body that refers to too many items, or to an item new to it that its author may not see now. `kept` are the items
 * the message referred to before an edit.
 */
export const requireReferencesSeen = async (
  db: ChatDb,
  ports: ModulePorts,
  author: { readonly workspaceId: string; readonly userId: string },
  ids: readonly string[],
  kept: ReadonlySet<string> = new Set(),
): Promise<void> => {
  if (ids.length > ITEM_REFERENCES_PER_TEXT_MAX)
    throw refused(`A message refers to at most ${String(ITEM_REFERENCES_PER_TEXT_MAX)} items.`);
  const fresh = ids.filter((id) => !kept.has(id));
  if (fresh.length === 0) return;
  // The author's scope as the guard mints it now: their membership, and for a guest the modules their access names.
  const scope = await requireWorkspaceMembership(db, author.userId, author.workspaceId);
  // Asked on the write's own transaction: the send already holds its connection.
  const here = ports.on(db);
  // One question for all the items, however many the body names: the port's one statement for the kind.
  const resolved = await here.resolveRefs(
    fresh.map((id) => ({ ...WORK_ITEM_RECORD, id })),
    scope,
  );
  if (resolved.some((answer) => answer.status !== 'available'))
    throw refused('This message refers to an item you cannot see.');
};

/** The items a message refers to now, from its rows. */
export const referencesOf = async (db: ChatDb, messageId: string): Promise<ReadonlySet<string>> =>
  new Set(
    (
      await db
        .selectFrom('message_record_references')
        .select('record_id')
        .where('message_id', '=', messageId)
        .where('module', '=', WORK_ITEM_RECORD.module)
        .where('record_type', '=', WORK_ITEM_RECORD.type)
        .execute()
    ).map((row) => row.record_id),
  );

/** A new message's rows: one statement where its words refer to an item, none where they do not (the send's budget). */
export const addReferences = async (
  db: ChatDb,
  source: ReferenceSource,
  ids: readonly string[],
): Promise<void> => {
  if (ids.length === 0) return;
  await db
    .insertInto('message_record_references')
    .values(
      ids.map((id) => ({
        message_id: source.messageId,
        workspace_id: source.workspaceId,
        channel_id: source.channelId,
        module: WORK_ITEM_RECORD.module,
        record_type: WORK_ITEM_RECORD.type,
        record_id: id,
      })),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
};

/** Makes an edited message's rows the items `ids` names: those it no longer refers to go, the new ones are added. */
export const replaceReferences = async (
  db: ChatDb,
  source: ReferenceSource,
  ids: readonly string[],
): Promise<void> => {
  let stale = db.deleteFrom('message_record_references').where('message_id', '=', source.messageId);
  if (ids.length > 0) stale = stale.where('record_id', 'not in', ids);
  await stale.execute();
  await addReferences(db, source, ids);
};
