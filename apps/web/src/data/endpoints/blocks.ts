// The people the caller blocks: a private list, for the whole server (D-478).
import { BlockedPerson, BlockList } from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface BlocksApi {
  readonly blockedPeople: (signal?: AbortSignal) => Promise<BlockList>;
  readonly blockPerson: (userId: string) => Promise<BlockedPerson>;
  /** Somebody not on the list is not an error. */
  readonly unblockPerson: (userId: string) => Promise<void>;
}

export const createBlocksApi = (http: Http): BlocksApi => ({
  blockedPeople: (signal) => http.request('GET', '/api/me/blocks', BlockList, options({}, signal)),
  blockPerson: (userId) =>
    http.request('PUT', `/api/me/blocks/${at(userId)}`, BlockedPerson, options()),
  unblockPerson: (userId) => http.send('DELETE', `/api/me/blocks/${at(userId)}`, options()),
});
