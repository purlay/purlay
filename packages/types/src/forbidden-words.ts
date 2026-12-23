/**
 * The words a workspace does not allow (D-480): kept by its owners and admins, empty until they add one, and refused in the
 * messages its people write, edit and schedule, and in the names and topics of its channels.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient } from './models';

/** The most words a workspace's list holds. */
export const FORBIDDEN_WORDS_MAX = 500;
/** The longest entry, in characters; it may be a phrase. */
export const FORBIDDEN_WORD_LENGTH_MAX = 64;

const Word = Type.String({ minLength: 1, maxLength: FORBIDDEN_WORD_LENGTH_MAX });

/** `GET /api/workspaces/:workspaceId/forbidden-words`: the list as it was spelled, in alphabetical order. */
export const ForbiddenWords = Type.Object({ words: Type.Array(Type.String()) });
export type ForbiddenWords = Static<typeof ForbiddenWords>;

/**
 * `PATCH` of the same path: what to take off and what to add, so that two people changing it at once both have their way.
 * `starter` adds the server's own short list in Turkish and English, whatever is there already.
 */
export const ChangeForbiddenWordsRequest = FromClient({
  add: Type.Optional(Type.Array(Word, { maxItems: FORBIDDEN_WORDS_MAX })),
  remove: Type.Optional(Type.Array(Word, { maxItems: FORBIDDEN_WORDS_MAX })),
  starter: Type.Optional(Type.Literal(true)),
});
export type ChangeForbiddenWordsRequest = Static<typeof ChangeForbiddenWordsRequest>;
