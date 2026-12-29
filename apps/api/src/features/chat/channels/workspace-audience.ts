/**
 * Which of the sessions a project's frame is waiting for may have it, asked for all of them together (D-514). The answer is
 * `readAdmittedSessions`', by the rules every other frame of a workspace is written by.
 */
import type { Clock } from '../../../platform/clock';
import { asFrameDelivery } from '../../../platform/module-budget';
import type { WorkspaceFrameProjector } from '../../../platform/ports/channel-delivery';
import {
  readAdmittedSessions,
  type AskingSession,
  type WorkspaceAccessLifetime,
} from '../../../platform/tenancy';
import type { ChatDb } from '../schema';
import { moduleOfFrame } from './workspace-delivery';

/** Sessions of one ask: what one page of their facts holds, so an ask's time does not grow with who waits. */
const ASKED_AT_ONCE = 100;

interface Waiting {
  readonly session: AskingSession;
  readonly signal: AbortSignal;
  readonly resolve: (admitted: boolean) => void;
  readonly reject: (error: unknown) => void;
}

/**
 * One ask at a time for each workspace and module: who waits while one runs is answered by a later one, so nobody takes an
 * answer read before they waited, a burst of frames holds no more connections than one, and nothing is kept once told.
 */
const sessionAudience = (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
): ((
  workspaceId: string,
  module: string,
  session: AskingSession,
  signal: AbortSignal,
) => Promise<boolean>) => {
  /** By the workspace and the module, then by the session: its frames of one ask share the answer. */
  const waiting = new Map<string, Map<string, Waiting[]>>();
  const asking = new Set<string>();
  const take = (key: string): Waiting[] => {
    const sessions = waiting.get(key);
    if (sessions === undefined) return [];
    const taken: Waiting[] = [];
    for (const [sessionId, frames] of [...sessions].slice(0, ASKED_AT_ONCE)) {
      sessions.delete(sessionId);
      taken.push(...frames);
    }
    if (sessions.size === 0) waiting.delete(key);
    return taken;
  };
  const ask = async (
    workspaceId: string,
    module: string,
    batch: readonly Waiting[],
  ): Promise<void> => {
    const asked = new Map(batch.map((one) => [one.session.sessionId, one.session]));
    // A share and a time limit of the delivery's own, and nobody's session: none stands for another's.
    const admitted = await asFrameDelivery(
      async () =>
        await readAdmittedSessions(database, {
          workspaceId,
          module,
          sessions: [...asked.values()],
          now: clock.now(),
          lifetime,
        }),
    );
    for (const one of batch) {
      if (one.signal.aborted) one.reject(one.signal.reason);
      else one.resolve(admitted.has(one.session.sessionId));
    }
  };
  const next = (key: string, workspaceId: string, module: string): void => {
    const batch = take(key);
    if (batch.length === 0) {
      asking.delete(key);
      return;
    }
    void ask(workspaceId, module, batch)
      .catch((error: unknown) => {
        for (const one of batch) one.reject(error);
      })
      .finally(() => {
        next(key, workspaceId, module);
      });
  };
  return (workspaceId, module, session, signal): Promise<boolean> =>
    new Promise((resolve, reject) => {
      const key = `${workspaceId} ${module}`;
      const sessions = waiting.get(key) ?? new Map<string, Waiting[]>();
      waiting.set(key, sessions);
      const frames = sessions.get(session.sessionId) ?? [];
      sessions.set(session.sessionId, frames);
      frames.push({ session, signal, resolve, reject });
      if (asking.has(key)) return;
      asking.add(key);
      // After the others of this turn have joined.
      queueMicrotask(() => {
        next(key, workspaceId, module);
      });
    });
};

/**
 * The delivery of a project's frames (D-514): who may have one is asked for everyone waiting together, apart from the request
 * that published it. Every other frame is `others`'.
 */
export const projectFrames = (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
  others: WorkspaceFrameProjector,
): WorkspaceFrameProjector => {
  const audience = sessionAudience(database, clock, lifetime);
  return async (identity, channelIds, frame, signal, scope) => {
    if (frame.event !== 'PROJECT_CHANGED')
      return await others(identity, channelIds, frame, signal, scope);
    const { workspaceId } = frame.data;
    // A company session hears of its own workspace only, and is not closed for another's frame.
    if (identity.companyWorkspaceId !== undefined && identity.companyWorkspaceId !== workspaceId)
      return { frame: undefined };
    return (await audience(workspaceId, moduleOfFrame(frame), identity, signal))
      ? { frame }
      : { workspaceId, channelIds: [] };
  };
};
