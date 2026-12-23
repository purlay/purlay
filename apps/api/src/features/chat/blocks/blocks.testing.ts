/** The block list for a test, as an independent sign-in reads and changes it unless the test names a limit. */
import type { BlockList } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { ChatDb, ChatTx } from '../schema';
import * as list from './blocks';

const INDEPENDENT: list.SignInLimit = { companyWorkspaceId: undefined };

export const blockedPeople = async (
  executor: ChatDb,
  userId: string,
  limit = INDEPENDENT,
): Promise<BlockList> => await list.blockedPeople(executor, userId, limit);

export const blockPerson = async (
  executor: ChatTx,
  clock: Clock,
  userId: string,
  otherId: string,
  limit = INDEPENDENT,
): ReturnType<typeof list.blockPerson> =>
  await list.blockPerson(executor, clock, userId, otherId, limit);

export const unblockPerson = async (
  executor: ChatTx,
  userId: string,
  otherId: string,
  limit = INDEPENDENT,
): Promise<list.BlockChange> => await list.unblockPerson(executor, userId, otherId, limit);
