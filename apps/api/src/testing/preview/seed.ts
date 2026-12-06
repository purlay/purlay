/**
 * The preview's world, seeded after the demo's into the scratch database `DATABASE_URL` names, by `scripts/demo.ts --preview`:
 *
 *   DATABASE_URL=postgres://…/purlay_demo_preview APP_URL=http://localhost:4300 \
 *     bun run apps/api/src/testing/preview/seed.ts --out preview.json
 *
 * It writes the sessions a browser signs in with (`/__demo/login?as=<username>`, a route of the demo's front server only; the API has
 * none) and the lines the harness prints. Test code: nothing that ships imports it (`purlay/no-test-code-import`), the image leaves
 * `src/testing` out, and it refuses a production process or a database that is not a scratch demo one before it opens anything.
 *
 * Each feature seeds its part in order over one shared context; a feature added later is one more entry of `SEEDERS`, before the
 * departures, which must come after everything a departed person was given.
 */
import { writeFileSync } from 'node:fs';
import { createDatabase } from '@purlay/db';
import { demoSecret } from '../../cli/demo-seed';
import { issueSession } from '../../modules/auth/sessions';
import { systemClock } from '../../platform/clock';
import { DEVELOPMENT_ENCRYPTION_KEY, loadConfig } from '../../platform/config';
import { previewContext, type PreviewSeeder } from './context';
import { seedDependencies } from './dependencies';
import { seedDepartures } from './departures';
import { ERASED, seedPeople } from './people';
import { previewRefusal } from './refusal';
import { summarize } from './summary';
import { seedProjects } from './projects';
import { seedWorkItems } from './work-items';
import { seedWork } from './work';
import { seedWorkspaces } from './workspaces';

const SEEDERS: readonly PreviewSeeder[] = [
  seedPeople,
  seedWorkspaces,
  seedWorkItems,
  seedProjects,
  seedWork,
  seedDependencies,
  seedDepartures,
];

/** The instant the preview's workspaces are made at: before every item, the far-past ones too. */
const WORLD_START = new Date('1999-12-01T09:00:00.000Z');
const SESSION_DAYS = 30;

const flag = (name: string): string | undefined => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};

const refused = previewRefusal({
  nodeEnv: process.env.NODE_ENV,
  databaseUrl: process.env['DATABASE_URL'],
});
if (refused !== null) {
  process.stderr.write(`${refused}\n`);
  process.exit(1);
}
const out = flag('--out');
if (out === undefined) {
  process.stderr.write('usage: bun run apps/api/src/testing/preview/seed.ts --out <file>\n');
  process.exit(1);
}

const config = loadConfig({
  // The seed never listens or signs in with a provider, so these only have to be well-formed.
  APP_URL: 'http://localhost:4300',
  GITHUB_CLIENT_ID: 'demo',
  GITHUB_CLIENT_SECRET: 'demo',
  ENCRYPTION_KEY: DEVELOPMENT_ENCRYPTION_KEY,
  ...process.env,
});
const database = createDatabase({ connectionString: config.DATABASE_URL, poolSize: 4 });
try {
  const context = previewContext({ database, config, start: WORLD_START });
  for (const seed of SEEDERS) await seed(context);
  const summary = await summarize(context, config.APP_URL);
  // The browser's sessions are issued now by the wall clock, not the seed's: a person's list of sessions shows when they signed in.
  const sessions: Record<string, string> = {};
  for (const person of context.people.values()) {
    if (person.username === ERASED) continue;
    sessions[person.username] = (
      await issueSession(database, systemClock, demoSecret(), person.userId, SESSION_DAYS)
    ).token;
  }
  writeFileSync(out, `${JSON.stringify({ sessions, summary }, null, 2)}\n`);
  process.stdout.write(
    `seeded the preview into ${new URL(config.DATABASE_URL).pathname.slice(1)}; manifest: ${out}\n`,
  );
} finally {
  await database.destroy();
}
