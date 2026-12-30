import { sql, type RawBuilder } from '@purlay/db';
import type { ChatDb } from '../schema';
import type { Message } from '@purlay/types';
import { blocks, blocksAuthorOf } from '../blocks/predicates';

/** The person did not delete the message for themselves (D-103). A feed asks this alone: it keeps a blocked person's place. */
export const notDeletedBy = (
  userId: string | RawBuilder<unknown>,
  message: RawBuilder<unknown> = sql.ref('messages.id'),
): RawBuilder<boolean> =>
  sql<boolean>`not exists (select 1 from hidden_messages h where h.user_id = ${userId} and h.message_id = ${message})`;

/**
 * Personal lists omit what the person deleted for themselves and what somebody they block wrote (D-478), before
 * pagination. Shared content remains available to others.
 */
export const notHiddenBy = (
  userId: string | RawBuilder<unknown>,
  message: RawBuilder<unknown> = sql.ref('messages.id'),
): RawBuilder<boolean> =>
  sql<boolean>`(${notDeletedBy(userId, message)} and not ${blocksAuthorOf(userId, message)})`;

/** `notHiddenBy` for a row of `from` that carries `id` and `sender_id`: the message is not read a second time for its author. */
export const notHiddenRow = (userId: string, from: string): RawBuilder<boolean> =>
  sql<boolean>`(${notDeletedBy(userId, sql.ref(`${from}.id`))} and not ${blocks(userId, sql.ref(`${from}.sender_id`))})`;

const NO_WORDS = {
  content: '',
  editedAt: null,
  githubEvent: null,
  attachments: [],
  mentions: [],
  reactions: [],
} as const satisfies Partial<Message>;

const hiddenMessage = (message: Message, at: string): Message => ({
  ...message,
  ...NO_WORDS,
  attachments: [],
  mentions: [],
  reactions: [],
  hiddenForMe: true,
  deletedAt: message.deletedAt ?? at,
});

/**
 * A blocked person's message as the one who blocks them is shown it (D-478 §3): who, when and where, and no words. The
 * priority goes too: it is something the author asked of them. `deletedAt` is for clients older than the flag.
 */
export const blockedMessage = (message: Message): Message => {
  const shown: Message = {
    ...message,
    ...NO_WORDS,
    attachments: [],
    mentions: [],
    reactions: [],
    blockedSender: true,
    deletedAt: message.deletedAt ?? message.createdAt,
  };
  delete shown.priority;
  return shown;
};

/** The thread without the preview of its accepted answer, whose place stays: a save must not take the answer off. */
export const withoutAnswerWords = <Thread extends Message['thread']>(thread: Thread): Thread =>
  thread?.knowledge?.acceptedAnswer == null
    ? thread
    : {
        ...thread,
        knowledge: {
          ...thread.knowledge,
          acceptedAnswer: { ...thread.knowledge.acceptedAnswer, content: '' },
        },
      };

/**
 * A batch projection preserves keyset cursors and reply ancestry, while removing the hidden words: of what the reader
 * deleted for themselves, of what a person they block wrote, and of an accepted answer that is either. One statement.
 */
export const hideForReader = async (
  db: ChatDb,
  userId: string | undefined,
  messages: Message[],
): Promise<Message[]> => {
  if (userId === undefined || messages.length === 0) return messages;
  const ids = messages.map((message) => message.id);
  const authors = [...new Set(messages.flatMap((message) => message.sender?.id ?? []))];
  const answers = messages.flatMap(
    (message) => message.thread?.knowledge?.acceptedAnswer?.id ?? [],
  );
  const { rows } = await sql<{
    what: 'deleted' | 'blocked' | 'answer';
    id: string;
    at: Date | null;
  }>`
    select 'deleted' as what, h.message_id as id, h.hidden_at as at
    from hidden_messages h where h.user_id = ${userId} and h.message_id = any(${ids}::uuid[])
    union all
    select 'blocked', b.blocked_user_id, null
    from person_blocks b where b.user_id = ${userId} and b.blocked_user_id = any(${authors}::uuid[])
    union all
    select 'answer', answer.id, null
    from messages answer where answer.id = any(${answers}::uuid[])
      and not ${notHiddenBy(userId, sql.ref('answer.id'))}
  `.execute(db);
  if (rows.length === 0) return messages;
  const deleted = new Map<string, string>();
  const blocked = new Set<string>();
  const unread = new Set<string>();
  for (const row of rows) {
    if (row.what === 'deleted' && row.at !== null) deleted.set(row.id, row.at.toISOString());
    else if (row.what === 'blocked') blocked.add(row.id);
    else unread.add(row.id);
  }
  return messages.map((message) => {
    const answer = message.thread?.knowledge?.acceptedAnswer?.id;
    const shown =
      answer !== undefined && unread.has(answer)
        ? { ...message, thread: withoutAnswerWords(message.thread) }
        : message;
    const at = deleted.get(message.id);
    if (at !== undefined) return hiddenMessage(shown, at);
    return message.sender !== null && blocked.has(message.sender.id)
      ? blockedMessage(shown)
      : shown;
  });
};

/** One message a writer answers with, as the caller may read it; what the room is told is built apart (D-35). */
export const shownTo = async (db: ChatDb, userId: string, message: Message): Promise<Message> =>
  (await hideForReader(db, userId, [message]))[0] ?? message;
