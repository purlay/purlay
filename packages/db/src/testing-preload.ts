/**
 * Run by `bun test` before the first test, from `bunfig.toml`: builds the cloned
 * databases' template where no hook timer is running (see `buildIntegrationTemplate`), and
 * brings the configured database itself up to date (`migrateIntegrationDatabase`). Where there is one, a test
 * that stands still says what it waited for (`testing/stall-watch.ts`).
 */
import { afterEach, beforeEach } from 'bun:test';
import { openedThrough } from './client';
import {
  migrateIntegrationDatabase,
  prepareIntegrationTemplate,
  prepareTemplateForRun,
} from './testing';
import { inLog, rememberPools, stallWatch } from './testing/stall-watch';
import { asTheProgram } from './testing/session-order';
import { watchSessionOrder } from './testing/watch-session-order';

// The template the clones come from, and the database `withRollback` uses itself: both current.
await prepareTemplateForRun(async () => {
  await prepareIntegrationTemplate();
  await migrateIntegrationDatabase();
}, process.stderr.write.bind(process.stderr));

// Whoever writes the trail holds the session it names before anything else, and whoever writes in a workspace its gate.
watchSessionOrder();
openedThrough(asTheProgram);

const { DATABASE_URL: databaseUrl = '' } = process.env;
if (databaseUrl !== '') {
  rememberPools();
  const watch = stallWatch(databaseUrl, inLog(process.stderr.write.bind(process.stderr)));
  beforeEach(watch.begin);
  afterEach(watch.end);
}
