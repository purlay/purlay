/**
 * A live frame as somebody who blocks the author may have it (D-478 §3): the same answer the next read gives. The room is
 * told once, for everybody; whose words a recipient is not shown is decided for each of them in the final statement.
 */
import { sql, type RawBuilder } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { blocks, blocksAuthorOf } from '../blocks/predicates';
import { blockedMessage, notHiddenBy, withoutAnswerWords } from '../messages/hidden';

/** The answer for a frame that carries nobody's words, this very one: whom it is for need not be asked. */
export const NOBODYS_WORDS = sql<boolean>`false`;

/** Whether the recipient is not to be shown the words this frame carries. */
export const wordsWithheld = (
  frame: ServerFrame,
  recipient: RawBuilder<string>,
): RawBuilder<boolean> => {
  switch (frame.event) {
    case 'MESSAGE_CREATED':
      return blocks(recipient, frame.data.sender?.id ?? null);
    case 'TYPING':
      return blocks(recipient, frame.data.userId);
    case 'MESSAGE_REVISED':
    case 'REACTIONS_UPDATED':
      return blocksAuthorOf(recipient, sql`${frame.data.messageId}::uuid`);
    case 'THREAD_UPDATED': {
      const answer = frame.data.thread.knowledge?.acceptedAnswer;
      return answer == null
        ? NOBODYS_WORDS
        : sql<boolean>`(not ${notHiddenBy(recipient, sql`${answer.id}::uuid`)})`;
    }
    // Nobody's words: a pointer, a count or the recipient's own state. A new frame is decided here to compile.
    case 'ACK':
    case 'ERROR':
    case 'CHANNEL_STATE':
    case 'CHANNEL_ADDED':
    case 'CHANNEL_UPDATED':
    case 'SESSION_ENDED':
    case 'ACCESS_REVOKED':
    case 'DEEP_WORK_UPDATED':
    case 'INBOX_UPDATED':
    case 'PROJECT_CHANGED':
    case 'SAVED_UPDATED':
    case 'REMINDERS_UPDATED':
    case 'MESSAGE_HIDDEN':
    case 'BLOCKS_UPDATED':
    case 'NOTIFICATIONS_UPDATED':
    case 'PINS_UPDATED':
    case 'BOOKMARKS_UPDATED':
    case 'INCIDENT_UPDATED':
    case 'MESSAGE_VERSIONS_UPDATED':
    case 'CHANNELS_UPDATED':
    case 'WORKSPACE_UPDATED':
    case 'PRESENCE':
    case 'PONG':
      return NOBODYS_WORDS;
  }
};

/** What is left of it: the placeholder, the thread without its answer's words, a deletion, or nothing at all. */
export const withoutWords = (frame: ServerFrame): ServerFrame | undefined => {
  if (frame.event === 'MESSAGE_CREATED') return { ...frame, data: blockedMessage(frame.data) };
  if (frame.event === 'THREAD_UPDATED')
    return { ...frame, data: { ...frame.data, thread: withoutAnswerWords(frame.data.thread) } };
  // A deletion carries no words, and the placeholder of a deleted message goes from the feed as any does.
  if (frame.event === 'MESSAGE_REVISED' && frame.data.deletedAt !== null) return frame;
  return undefined;
};
