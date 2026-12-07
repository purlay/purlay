/**
 * The latency budget measured for real (#73): an API process, two signed-in sockets in one channel,
 * every message answered and delivered. The numbers are this machine's; what is held is that they
 * were taken — every message timed both ways — and are not absurd.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  type ClonedDatabase,
} from '@purlay/db';
import { deriveAuthSecret } from '../modules/auth/better-auth';
import {
  START_ATTEMPTS,
  aPerson,
  measureLatency,
  measureUnder,
  startedApi,
  type Person,
} from './budget-latency';

describe('integration: starting the API to measure, on a port another process holds', () => {
  let clone: ClonedDatabase;
  let key: string;
  let probe: Person;
  // Another process's server on the port the API is handed first: it says yes to everything, `/health/ready` included,
  // as another test's API would, and answers `/api/me` for somebody else.
  let squatter: ReturnType<typeof Bun.serve>;
  beforeAll(async () => {
    clone = await cloneIntegrationDatabase();
    key = randomBytes(32).toString('base64');
    probe = await aPerson(clone, deriveAuthSecret(key), 'budget-probe');
    squatter = Bun.serve({
      port: 0,
      fetch: () => Response.json({ user: { id: 'somebody-else' } }),
    });
  }, CLONE_HOOK_MS);
  afterAll(async () => {
    await squatter.stop(true);
    await clone.drop();
  }, DROP_HOOK_MS);

  const squatted = (): number => {
    if (squatter.port === undefined) throw new Error('the squatter listens on no port');
    return squatter.port;
  };

  test('is started again on another port, and answers there for this run', async () => {
    const handed: number[] = [];
    const api = await startedApi(clone, key, probe, async () => {
      const port = handed.length === 0 ? squatted() : await freeNow();
      handed.push(port);
      return port;
    });
    try {
      expect(handed).toHaveLength(2);
      expect(handed[0]).toBe(squatted());
      expect(api.origin).toBe(`http://localhost:${String(handed[1])}`);
      const me = await fetch(`${api.origin}/api/me`, { headers: { cookie: probe.cookie } });
      expect(((await me.json()) as { user: { id: string } }).user.id).toBe(probe.id);
    } finally {
      await api.stop();
    }
  }, 120_000);

  test('gives up, saying so, when every port it is handed is held', async () => {
    let asked = 0;
    const start = startedApi(clone, key, probe, () => {
      asked += 1;
      return Promise.resolve(squatted());
    });
    const failure = await start.then(
      () => 'started',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    expect(failure).toContain(`could not take a port of its own in ${String(START_ATTEMPTS)}`);
    expect(asked).toBe(START_ATTEMPTS);
  }, 180_000);
});

/** A port nothing listens on, for the start that follows the squatted one. */
const freeNow = async (): Promise<number> => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response('') });
  const port = probe.port;
  await probe.stop(true);
  if (port === undefined) throw new Error('no free port');
  return port;
};

describe('integration: measuring the latency budget', () => {
  test('times every message to its ACK and to the other socket', async () => {
    const latency = await measureLatency(5);
    expect(latency.messages).toBe(5);
    for (const value of [latency.ackP95Ms, latency.fanOutP95Ms]) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(5_000);
    }
  }, 120_000);

  test('with projects busy, answers every message and says what the readers of projects were answered', async () => {
    const latency = await measureLatency(5, true);
    expect(latency.messages).toBe(5);
    expect(latency.projects?.answered).toBeGreaterThan(0);
    for (const value of [latency.ackP95Ms, latency.fanOutP95Ms]) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(5_000);
    }
  }, 120_000);

  test('times projects’ list and a link’s write at the caps through their routes while chat’s senders are answered, each request of them', async () => {
    const { samples, busy } = await measureUnder('projects', 5, ['chat']);
    expect(samples['list']).toHaveLength(5);
    for (const value of samples['list'] ?? []) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(5_000);
    }
    // A link's write at the caps, each one timed (design §6.23).
    expect(samples['linkWrite']).toHaveLength(5);
    expect(busy.chat?.answered).toBeGreaterThan(0);
  }, 180_000);
});
