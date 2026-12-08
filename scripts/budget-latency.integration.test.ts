/**
 * The door runs the real measurement (#73): with the database, the API's command is started with the
 * arguments given, and what it keeps is a measurement of every message.
 */
import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from './budget-latency';

/**
 * Three quiet trials, three of projects' paths with the others busy and two with projects busy: some 96 s on a laptop, about
 * 75 s of it paced requests, the rest three worlds at the caps and eight scenes (121 s before their seeds skipped the key
 * checks, 144 s on a CI runner).
 */
const DOOR_MS = 150_000;

describe('integration: the latency budget, run through its door', () => {
  test(
    'measures and keeps the result',
    async () => {
      const file = join(tmpdir(), `latency-${crypto.randomUUID()}.json`);
      const result = await main(process.env, ['--record', file]);
      expect(result).toEqual({ line: null, code: 0 });
      expect(await Bun.file(file).json()).toMatchObject({
        messages: 60,
        trials: [{ messages: 60 }, { messages: 60 }, { messages: 60 }],
      });
    },
    DOOR_MS,
  );
});
