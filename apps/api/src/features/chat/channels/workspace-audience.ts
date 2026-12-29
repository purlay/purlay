/**
 * Which of the people a frame is waiting for may have it, asked in one statement however many sockets wait, where the
 * workspace has no sign-in policy of its own (D-514). The rule is the one the other frames of a workspace are written by:
 * an active membership of a workspace that stands, and for a guest the frame's module among their own.
 */
import type { ServerFrame } from '@purlay/types';
import { withinRequest } from '../../../platform/logging';
import { asFrameDelivery } from '../../../platform/module-budget';
import type { WorkspaceFrameProjector } from '../../../platform/ports/channel-delivery';
import { activeWorkspaceMembership } from '../../../platform/tenancy';
import type { ChatDb } from '../schema';
import { moduleOfFrame } from './workspace-delivery';

/** Whether this person may have the frame, or that only their own session says: the workspace asks how people sign in. */
type Audience = boolean | 'by session';

interface Waiting {
  readonly userId: string;
  readonly signal: AbortSignal;
  readonly resolve: (audience: Audience) => void;
  readonly reject: (error: unknown) => void;
}

/**
 * One statement at a time for each workspace and module: who waits while one runs is asked by the next, so nobody takes an
 * answer read before they waited, and a burst of frames holds no more connections than one.
 */
const workspaceAudience = (
  database: ChatDb,
): ((
  workspaceId: string,
  module: string,
  userId: string,
  signal: AbortSignal,
) => Promise<Audience>) => {
  const waiting = new Map<string, Waiting[]>();
  const asking = new Set<string>();
  const ask = async (
    workspaceId: string,
    module: string,
    batch: readonly Waiting[],
  ): Promise<void> => {
    const userIds = [...new Set(batch.map((one) => one.userId))];
    // Asked as nobody's request, so that no one recipient's session or proof stands for another's.
    const statement = withinRequest(
      { requestId: 'live:audience', startedAt: performance.now() },
      () =>
        database
          .selectFrom('workspaces')
          .leftJoin('workspace_members', (join) =>
            join
              .onRef('workspace_members.workspace_id', '=', 'workspaces.id')
              .on('workspace_members.user_id', 'in', userIds)
              .on(activeWorkspaceMembership())
              .on((eb) =>
                eb.or([
                  eb('workspace_members.access_kind', '=', 'member'),
                  eb(
                    eb.fn<number | null>('array_position', [
                      eb.ref('workspace_members.guest_modules'),
                      eb.val(module),
                    ]),
                    'is not',
                    null,
                  ),
                ]),
              ),
          )
          .select(['workspaces.access_policy_epoch', 'workspace_members.user_id'])
          .where('workspaces.id', '=', workspaceId)
          .where('workspaces.deleted_at', 'is', null),
    );
    // A share and a time limit of the delivery's own, whoever's request published the frame.
    const rows = await asFrameDelivery(() => statement.execute());
    const bySession = rows.some((row) => row.access_policy_epoch !== '0');
    const allowed = new Set(rows.map((row) => row.user_id));
    for (const one of batch) {
      if (one.signal.aborted) one.reject(one.signal.reason);
      else one.resolve(bySession ? 'by session' : allowed.has(one.userId));
    }
  };
  const next = (key: string, workspaceId: string, module: string): void => {
    const batch = waiting.get(key);
    if (batch === undefined) {
      asking.delete(key);
      return;
    }
    waiting.delete(key);
    void ask(workspaceId, module, batch)
      .catch((error: unknown) => {
        for (const one of batch) one.reject(error);
      })
      .finally(() => {
        next(key, workspaceId, module);
      });
  };
  return (workspaceId, module, userId, signal): Promise<Audience> =>
    new Promise((resolve, reject) => {
      const key = `${workspaceId} ${module}`;
      const batch = waiting.get(key) ?? [];
      waiting.set(key, batch);
      batch.push({ userId, signal, resolve, reject });
      if (asking.has(key)) return;
      asking.add(key);
      // After the others of this turn have joined.
      queueMicrotask(() => {
        next(key, workspaceId, module);
      });
    });
};

/**
 * Each person told of one change holds a frame of their own, and the readings behind `bySession` are shared by the object:
 * one of them stands for all that say the same in a turn, so that those waiting are asked together.
 */
const sharedFrames = (): ((frame: ServerFrame) => ServerFrame) => {
  const turn = new Map<string, ServerFrame>();
  return (frame) => {
    const key = JSON.stringify([frame.event, 'data' in frame ? frame.data : undefined]);
    const first = turn.get(key);
    if (first !== undefined) return first;
    if (turn.size === 0)
      queueMicrotask(() => {
        turn.clear();
      });
    turn.set(key, frame);
    return frame;
  };
};

/**
 * The delivery of a project's frames (D-514): who may have one is asked for everyone waiting at once, apart from the request
 * that published it. Every other frame is `bySession`'s, as it was.
 */
export const projectFrames = (
  database: ChatDb,
  bySession: WorkspaceFrameProjector,
): WorkspaceFrameProjector => {
  const audience = workspaceAudience(database);
  const shared = sharedFrames();
  return async (identity, channelIds, frame, signal, scope) => {
    if (frame.event !== 'PROJECT_CHANGED')
      return await bySession(identity, channelIds, frame, signal, scope);
    if (identity.companyWorkspaceId === undefined) {
      const { workspaceId } = frame.data;
      const may = await audience(workspaceId, moduleOfFrame(frame), identity.userId, signal);
      if (may !== 'by session') return may ? { frame } : { workspaceId, channelIds: [] };
    }
    // A sign-in policy, or a company's sign-in: asked session by session, on the delivery's share.
    const asked = shared(frame);
    const answer = await asFrameDelivery(
      async () => await bySession(identity, channelIds, asked, signal, scope),
      signal,
    );
    return 'frame' in answer && answer.frame === asked ? { frame } : answer;
  };
};
