/** The people a person blocks, for the whole server and privately (D-478). */
import { Type, type Static } from '@sinclair/typebox';
import { Timestamp, User } from './models';

/** How many people one person may block: what their list holds, unpaged. */
export const BLOCKS_MAX = 1_000;

/** Somebody on the caller's list — the anonymised account once theirs is erased — and since when. */
export const BlockedPerson = Type.Object({ user: User, blockedAt: Timestamp });
export type BlockedPerson = Static<typeof BlockedPerson>;

/** `GET /api/me/blocks` — the caller's own list, the latest first; bounded, not paged. */
export const BlockList = Type.Array(BlockedPerson, { maxItems: BLOCKS_MAX });
export type BlockList = Static<typeof BlockList>;
