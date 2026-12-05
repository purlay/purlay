/**
 * The latency budget measured for real (#73): an API process, two signed-in sockets in one channel,
 * every message answered and delivered. The numbers are this machine's; what is held is that they
 * were taken — every message timed both ways — and are not absurd.
 *
 * @needs-modules chat, projects
 */
import { describe, expect, test } from 'bun:test';
import { measureLatency, measureUnder } from './budget-latency';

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
