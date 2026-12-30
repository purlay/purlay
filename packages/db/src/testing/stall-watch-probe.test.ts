/**
 * The test that never ends in time, which `stall-watch.integration.test.ts` runs in a `bun test` of its own to read what
 * the preload says of it. In an ordinary run it does nothing.
 */
import { test } from 'bun:test';
import { sql } from 'kysely';
import { integrationDatabase } from '../testing';

const probed = process.env['PURLAY_STALL_PROBE'] === '1';

test.skipIf(!probed)('stands in a statement longer than its limit', async () => {
  await sql`select pg_sleep(7)`.execute(integrationDatabase());
});
