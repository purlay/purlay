/** Whether a person blocks another (D-478), asked inside the statement that reads or writes what depends on it. */
import { sql, type RawBuilder } from '@purlay/db';

type Id = string | RawBuilder<unknown> | null;

/** `userId` has `authorId` on their list. Never true of a message nobody wrote. */
export const blocks = (userId: Id, authorId: Id): RawBuilder<boolean> =>
  sql<boolean>`exists (
    select 1 from person_blocks blocked
    where blocked.user_id = ${userId}::uuid and blocked.blocked_user_id = ${authorId}::uuid
  )`;

/** `userId` has the author of the message on their list. */
export const blocksAuthorOf = (
  userId: string | RawBuilder<unknown>,
  messageId: string | RawBuilder<unknown>,
): RawBuilder<boolean> =>
  sql<boolean>`exists (
    select 1 from person_blocks blocked
    join messages blocked_message on blocked_message.sender_id = blocked.blocked_user_id
    where blocked.user_id = ${userId} and blocked_message.id = ${messageId}
  )`;
