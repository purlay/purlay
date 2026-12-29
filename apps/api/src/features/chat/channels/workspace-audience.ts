/**
 * Which of the sessions a project's frame is waiting for may have it, asked for all of them together (D-514). The answer is
 * `readAdmittedSessions`', by the rules every other frame of a workspace is written by.
 */
import type { Clock } from '../../../platform/clock';
import { asFrameDelivery, FRAME_DELIVERY_MS } from '../../../platform/module-budget';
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
export interface DeliveryLimits {
  /** How long one read may take. */
  readonly readMs: number;
  /**
   * The longest anybody waits, counted from when they asked: enough over one read's time that a read which runs out of its
   * own has ended, and settled who was behind it, before those it was asked for give up.
   */
  readonly waitMs: number;
}

const DELIVERY_LIMITS: DeliveryLimits = {
  readMs: FRAME_DELIVERY_MS,
  waitMs: FRAME_DELIVERY_MS + 100,
};

interface Waiting {
  readonly session: AskingSession;
  /** Aborted by the caller, or once they have waited as long as a delivery may take, whichever comes first. */
  readonly givenUp: AbortSignal;
  readonly resolve: (admitted: boolean) => void;
  readonly reject: (error: unknown) => void;
}

/** By session: its frames of one ask share the answer. */
type Queue = Map<string, Waiting[]>;

/** The next ask's waiters, out of the queue; who has given up leaves it unasked. */
const take = (queue: Queue): Waiting[] => {
  const taken: Waiting[] = [];
  let sessions = 0;
  for (const [sessionId, frames] of queue) {
    if (sessions === ASKED_AT_ONCE) break;
    queue.delete(sessionId);
    const still = frames.filter((one) => !one.givenUp.aborted);
    if (still.length === 0) continue;
    taken.push(...still);
    sessions += 1;
  }
  return taken;
};

/**
 * One ask at a time for each workspace and module: who waits while one runs is answered by a later one, so nobody takes an
 * answer read before they waited, a burst of frames holds no more connections than one, and nothing is kept once told.
 * Nobody waits longer than one delivery may take, however many are ahead of them, and a read that fails refuses those
 * behind it too: asked again, a database that did not answer would hold each group in turn.
 */
const sessionAudience = (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
  limits: DeliveryLimits,
): ((
  workspaceId: string,
  module: string,
  session: AskingSession,
  signal: AbortSignal,
) => Promise<boolean>) => {
  /** By the workspace and the module. One that is here is being asked. */
  const waiting = new Map<string, Queue>();
  const read = async (
    workspaceId: string,
    module: string,
    batch: readonly Waiting[],
  ): Promise<ReadonlySet<string>> => {
    const asked = new Map(batch.map((one) => [one.session.sessionId, one.session]));
    // A share and a time limit of the delivery's own, and nobody's session: none stands for another's.
    return await asFrameDelivery(
      async () =>
        await readAdmittedSessions(database, {
          workspaceId,
          module,
          sessions: [...asked.values()],
          now: clock.now(),
          lifetime,
        }),
      AbortSignal.timeout(limits.readMs),
    );
  };
  const drain = async (
    workspaceId: string,
    module: string,
    key: string,
    queue: Queue,
  ): Promise<void> => {
    for (let batch = take(queue); batch.length > 0; batch = take(queue)) {
      try {
        const admitted = await read(workspaceId, module, batch);
        for (const one of batch) one.resolve(admitted.has(one.session.sessionId));
      } catch (error) {
        for (const one of [...batch, ...[...queue.values()].flat()]) one.reject(error);
        queue.clear();
      }
    }
    waiting.delete(key);
  };
  return (workspaceId, module, session, signal): Promise<boolean> =>
    new Promise((resolve, reject) => {
      const givenUp = AbortSignal.any([signal, AbortSignal.timeout(limits.waitMs)]);
      const refuse = (): void => {
        reject(givenUp.reason as Error);
      };
      if (givenUp.aborted) {
        refuse();
        return;
      }
      givenUp.addEventListener('abort', refuse, { once: true });
      const key = `${workspaceId} ${module}`;
      let queue = waiting.get(key);
      if (queue === undefined) {
        const started: Queue = new Map();
        queue = started;
        waiting.set(key, started);
        // After the others of this turn have joined.
        queueMicrotask(() => {
          void drain(workspaceId, module, key, started);
        });
      }
      const frames = queue.get(session.sessionId) ?? [];
      queue.set(session.sessionId, frames);
      frames.push({ session, givenUp, resolve, reject });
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
  limits: DeliveryLimits = DELIVERY_LIMITS,
): WorkspaceFrameProjector => {
  const audience = sessionAudience(database, clock, lifetime, limits);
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
