/**
 * Whether a direct message of two can be written to (D-478 §4).
 *
 * The writer who blocks the other is told so, since it is their own act. Everything else that keeps the other person from
 * reading it is one refusal: an account suspended or erased, a membership gone, or a block of theirs. Which of them it was
 * is never said, and nothing here tells them apart. A group and a note to self are never closed.
 */
import { sql, type RawBuilder } from '@purlay/db';
import { AppError } from '../../../platform/errors';
import { blocks } from './predicates';

/** Who closed a conversation of two: the writer, or something about the other person. Null while it is open. */
export type Closed = 'mine' | 'theirs' | null;

const personBlocked = (): AppError =>
  new AppError({
    code: 'PERSON_BLOCKED',
    message: 'You blocked this person. Unblock them to write to them.',
  });

const conversationUnavailable = (): AppError =>
  new AppError({
    code: 'CONVERSATION_UNAVAILABLE',
    message: 'This person cannot receive messages in this conversation right now.',
  });

/** The one refusal for each; undefined while the conversation is open. */
export const refusalOf = (closed: Closed): AppError | undefined =>
  closed === null ? undefined : closed === 'mine' ? personBlocked() : conversationUnavailable();

/** Of two people, the one who is not `userId`; null in a channel, a group and a note to self (I-5). */
const otherOf = (userId: string): RawBuilder<string | null> => sql<string | null>`(
  case when channels.type = 'direct_message'
      and cardinality(string_to_array(channels.dm_key, ':')) = 2
    then nullif(replace(replace(channels.dm_key, ${userId}::text, ''), ':', ''), '')::uuid
  end
)`;

/** Read beside `channels`, in the caller's own statement. `reaches` says whether that person can read the conversation. */
export const closedFor = (
  userId: string,
  reaches: (person: RawBuilder<string | null>) => RawBuilder<boolean>,
): RawBuilder<Closed> => {
  const other = otherOf(userId);
  return sql<Closed>`(
    case when ${other} is null then null
      when ${blocks(userId, other)} then 'mine'
      when ${blocks(other, userId)} or not ${reaches(other)} then 'theirs'
    end
  )`;
};
