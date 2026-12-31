/**
 * Messages that were sent and not yet known to have arrived, kept across a reload.
 *
 * "A send is never silently dropped" (`ARCHITECTURE.md` §5.3) was true of a page that stayed
 * open and false of one that did not: the in-flight rows live in memory, and the composer
 * clears its draft the moment a message is sent, so a tab closed, crashed or reloaded in the
 * seconds a send was waiting — which is exactly when the network is bad — lost what the
 * person had written, with nobody told. These are written to `localStorage` as they are
 * sent and read back on boot as **failed**, with the Retry the row already has: the same
 * id, so a message that did reach the server comes back as itself and is not duplicated (D-8).
 *
 * **An entry for each message.** Several tabs of a browser keep theirs in the one storage, and none knows what another holds. A tab
 * therefore writes and removes the entries of the messages it acts on itself, and never a list of all that wait: that was
 * the list as it knew it, and took away what another tab had kept (#3080).
 *
 * **Per person.** The key carries the user id, so a different person signing in on the same
 * browser never sees, and never re-sends, what someone else wrote. Signing out removes them
 * all (`browser-storage.ts`).
 *
 * **Bounded.** Fifty messages and about two hundred thousand characters, newest kept: the
 * quota is shared with everything else the page stores, and a store that fills it makes
 * the next draft fail to save instead. Every access is guarded — storage can be missing,
 * full or refuse — and a failure to remember is a message that is not remembered, never a
 * send that does not work.
 */
import { Value } from '@sinclair/typebox/value';
import { Attachment, isMessageIdShape, OUTBOX_MAX_CHARS, OUTBOX_MAX_MESSAGES } from '@purlay/types';
import { noteStorageFailure, type ClientStorage } from '../data/browser-storage';

export interface StoredMessage {
  readonly id: string;
  readonly channelId: string;
  readonly parentId: string | null;
  readonly content: string;
  readonly createdAt: string;
  /** What it carries; absent in what an older page kept, which carried nothing. */
  readonly attachments?: readonly Attachment[];
  /** Asked for beyond the usual (#1381); absent in what an older page kept, which asked for nothing. */
  readonly priority?: 'important' | 'urgent';
}

/** What a send says beside its id and its channel, on either door; what it does not carry is left out. */
export const bodyOf = ({
  content,
  parentId,
  attachments = [],
  priority,
}: Pick<StoredMessage, 'content' | 'parentId' | 'attachments' | 'priority'>): {
  content: string;
  parentId?: string;
  attachmentIds?: string[];
  priority?: 'important' | 'urgent';
} => ({
  content,
  ...(parentId === null ? {} : { parentId }),
  ...(attachments.length === 0
    ? {}
    : { attachmentIds: attachments.map((attachment) => attachment.id) }),
  ...(priority === undefined ? {} : { priority }),
});

export const pendingKey = (userId: string): string => `purlay.pending.${userId}`;

const isStored = (value: unknown): value is StoredMessage =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  isMessageIdShape(value.id) &&
  'channelId' in value &&
  typeof value.channelId === 'string' &&
  'content' in value &&
  typeof value.content === 'string' &&
  // No words is a message only beside an attachment (D-109 §7).
  (value.content !== '' ||
    ('attachments' in value && Array.isArray(value.attachments) && value.attachments.length > 0)) &&
  (!('attachments' in value) ||
    (Array.isArray(value.attachments) &&
      value.attachments.every((a: unknown) => Value.Check(Attachment, a)))) &&
  (!('priority' in value) || value.priority === 'important' || value.priority === 'urgent') &&
  'createdAt' in value &&
  typeof value.createdAt === 'string' &&
  'parentId' in value &&
  (value.parentId === null || typeof value.parentId === 'string');

/** What was once one list for all that waited, an older page's, and begins the name of each message's own entry. */
const entryKey = (userId: string, id: string): string => `${pendingKey(userId)}.${id}`;

const parsed = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    noteStorageFailure('pending-read');
    return null;
  }
};

/** Every message kept for this person, by whichever tab, the oldest first: an id sorts by its time. */
const entriesOf = (storage: ClientStorage, userId: string): readonly StoredMessage[] => {
  const prefix = entryKey(userId, '');
  const found: StoredMessage[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(prefix) !== true) continue;
    const message = parsed(storage.getItem(key));
    if (isStored(message) && key === entryKey(userId, message.id)) found.push(message);
  }
  return found.sort((a, b) => (a.id < b.id ? -1 : 1));
};

/** Gives each message of an older page's list an entry of its own. One that finds no place leaves the list for the next time. */
const splitOlderList = (storage: ClientStorage, userId: string): readonly StoredMessage[] => {
  const text = storage.getItem(pendingKey(userId));
  if (text === null) return [];
  const list = parsed(text);
  const messages = Array.isArray(list) ? list.filter(isStored) : [];
  try {
    for (const message of messages)
      storage.setItem(entryKey(userId, message.id), JSON.stringify(message));
    storage.removeItem(pendingKey(userId));
  } catch {
    noteStorageFailure('pending-write');
  }
  return messages;
};

/** What was kept for this person; anything that is not what this wrote is ignored, not trusted. */
export const loadStored = (storage: ClientStorage | null, userId: string): StoredMessage[] => {
  if (storage === null) return [];
  try {
    const older = splitOlderList(storage, userId);
    const own = entriesOf(storage, userId);
    const known = new Set(own.map(({ id }) => id));
    return [...older.filter(({ id }) => !known.has(id)), ...own].slice(-OUTBOX_MAX_MESSAGES);
  } catch {
    noteStorageFailure('pending-read');
    return [];
  }
};

/** Keeps one message, and lets the oldest go that no longer fit beside it. The others' entries are left as they are. */
export const keepStored = (
  storage: ClientStorage | null,
  userId: string,
  message: StoredMessage,
): void => {
  if (storage === null) return;
  try {
    const all = [...entriesOf(storage, userId).filter(({ id }) => id !== message.id), message];
    let chars = 0;
    let fit = 0;
    for (const { content } of all.sort((a, b) => (a.id < b.id ? 1 : -1))) {
      chars += content.length;
      if (fit >= OUTBOX_MAX_MESSAGES || chars > OUTBOX_MAX_CHARS) break;
      fit += 1;
    }
    for (const { id } of all.slice(fit)) storage.removeItem(entryKey(userId, id));
    if (all.indexOf(message) < fit)
      storage.setItem(entryKey(userId, message.id), JSON.stringify(message));
  } catch {
    // Not remembered (full, refused, missing); the send itself is unaffected.
    noteStorageFailure('pending-write');
  }
};

/** Forgets one message: the server has it, or its person took it back. */
export const dropStored = (storage: ClientStorage | null, userId: string, id: string): void => {
  try {
    storage?.removeItem(entryKey(userId, id));
  } catch {
    noteStorageFailure('pending-write');
  }
};

/** A message as a tab holds it, as far as what is kept of it goes. */
interface Held extends StoredMessage {
  readonly delivery: 'sending' | 'sent' | 'failed';
}

/**
 * Writes what a tab changed among the messages it holds, and nothing else: one it began to send is kept, one that was sent or let
 * go is forgotten. One it only heard failed is not written again, since another tab may have deleted it meanwhile.
 */
export const storeChange = (
  storage: ClientStorage | null,
  userId: string,
  before: readonly Held[],
  after: readonly Held[],
): void => {
  const now = new Map(after.map((held) => [held.id, held]));
  const was = new Map(before.map((held) => [held.id, held]));
  for (const { id, delivery } of before)
    if (delivery !== 'sent' && (now.get(id)?.delivery ?? 'sent') === 'sent')
      dropStored(storage, userId, id);
  for (const held of after) {
    if (held.delivery !== 'sending' || was.get(held.id)?.delivery === 'sending') continue;
    const { id, channelId, parentId, content, createdAt, attachments, priority } = held;
    keepStored(storage, userId, {
      id,
      channelId,
      parentId,
      content,
      createdAt,
      ...(attachments === undefined ? {} : { attachments }),
      ...(priority === undefined ? {} : { priority }),
    });
  }
};
