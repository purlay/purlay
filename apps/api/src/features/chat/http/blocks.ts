/**
 * The caller's own list of blocked people through HTTP (D-478): read, add, take off. A change tells the caller's other
 * devices alone, after the commit; the other person is told nothing here or anywhere.
 */
import { Value } from '@sinclair/typebox/value';
import { Elysia, type AnyElysia } from 'elysia';
import { Uuid, type BlockedPerson, type BlockList } from '@purlay/types';
import type { ChatRouteDependencies } from './dependencies';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireSession } from '../../../ingress/http/session';
import { AppError } from '../../../platform/errors';
import {
  NO_LOG,
  publication,
  publishAfterCommit,
  publishBlocksUpdated,
  publishChannelState,
} from '../../../platform/events';
import { atomicallyOn } from '../../../platform/transactions';
import { blockedPeople, blockPerson, unblockPerson, type BlockChange } from '../blocks/blocks';
import type { ChannelDependencies, ChannelWriteDependencies } from './channels';

const told = async (
  { bus, clock, log = NO_LOG }: ChannelWriteDependencies,
  userId: string,
  otherId: string,
  blocked: boolean,
  change: BlockChange,
): Promise<void> => {
  if (!change.changed) return;
  await publishAfterCommit(log, [
    [
      publication('BLOCKS_UPDATED', () =>
        publishBlocksUpdated(bus, clock, userId, { userId: otherId, blocked }),
      ),
    ],
    change.states.map((state) =>
      publication('CHANNEL_STATE', () =>
        publishChannelState(bus, clock, userId, state.channelId, state.state, state.version),
      ),
    ),
  ]);
};

/** `GET /api/me/blocks` — the latest first, bounded by `BLOCKS_MAX`. */
const listBlocks = async (
  { auth, database }: Pick<ChannelDependencies, 'auth' | 'database'>,
  request: Request,
): Promise<BlockList> => {
  const { userId, companyWorkspaceId } = await requireSession(auth, request);
  return await blockedPeople(database, userId, { companyWorkspaceId });
};

/** `PUT /api/me/blocks/:userId` — on the list; the same answer again. */
const putBlock = async (
  dependencies: ChannelWriteDependencies,
  request: Request,
  otherId: string,
): Promise<BlockedPerson> => {
  const { auth, database, clock } = dependencies;
  const { userId, sessionId, companyWorkspaceId } = await requireSession(auth, request);
  if (!Value.Check(Uuid, otherId)) {
    throw new AppError({ code: 'USER_NOT_FOUND', message: 'No such person here.' });
  }
  // An id is one person however its letters are cased; the list and the frame say it as the database does.
  const other = otherId.toLowerCase();
  const change = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await blockPerson(transaction, clock, userId, other, { companyWorkspaceId });
  });
  await told(dependencies, userId, other, true, change);
  return change.person;
};

/** `DELETE /api/me/blocks/:userId` — off the list; taking off nobody is the same 204. */
const deleteBlock = async (
  dependencies: ChannelWriteDependencies,
  request: Request,
  otherId: string,
): Promise<void> => {
  const { auth, database, clock } = dependencies;
  const { userId, sessionId, companyWorkspaceId } = await requireSession(auth, request);
  if (!Value.Check(Uuid, otherId)) return;
  const other = otherId.toLowerCase();
  const change = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    return await unblockPerson(transaction, userId, other, { companyWorkspaceId });
  });
  await told(dependencies, userId, other, false, change);
};

/** The routes of this file, as the plugin chat's slot supplies (D-280). */
export const blockRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia()
    .get('/api/me/blocks', async ({ request }) => await listBlocks(context, request))
    .put(
      '/api/me/blocks/:userId',
      async ({ request, params }) => await putBlock(context, request, params.userId),
    )
    .delete('/api/me/blocks/:userId', async ({ request, params, set }) => {
      await deleteBlock(context, request, params.userId);
      set.status = 204;
      return null;
    });
