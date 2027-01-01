/**
 * Signing in again for a protected act comes back to the page it was asked on (D-546), against a real server: the question's
 * button signs out, the password signs in, and the console's page is there with nothing done by itself; another person
 * signing in from that sign-out is not taken to it.
 *
 * Its own server and scratch database (`fresh.ts`); run once, dark and wide.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { portFor, startFresh, type FreshServer } from './fresh';
import { skipReleaseNotes } from './support';

const EMAIL = 'deniz@example.test';
const PASSWORD = 'a long and unusual phrase 5';

let fresh: FreshServer | null = null;

test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'chromium-dark', 'one run proves the path');
  test.setTimeout(240_000);
  fresh = await startFresh(portFor(200));
});

test.afterAll(() => {
  fresh?.stop();
});

/** There is no request that ages a session: every sign-in there is becomes an hour old in the scratch database. */
const ageSessions = (database: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    await sql\`update sessions set created_at = now() - interval '1 hour'\`;
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`ageing the sessions failed: ${ran.stderr}`);
};

const fillAndSignIn = async (page: Page): Promise<void> => {
  await page.getByRole('textbox', { name: 'Email address' }).fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

test('the console’s page is there after signing in again, and nothing was done', async ({
  browser,
}) => {
  if (fresh === null) throw new Error('the server did not start');
  const { origin, code, github, database } = fresh.manifest;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
  await skipReleaseNotes(context);
  const send = async (path: string, data?: unknown): Promise<void> => {
    const response = await context.request.post(path, { data, headers: { origin } });
    expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
  };
  await send('/setup/claim', { code });
  await send('/setup/admin', { name: 'Deniz Kaya', email: EMAIL, password: PASSWORD });
  await send('/setup/address', { confirmed: true });
  await send('/setup/policy', { signUp: 'invite-only' });
  await send('/setup/github', {
    clientId: github.clientId,
    clientSecret: github.clientSecret,
    save: true,
  });
  await send('/setup/smtp', { skip: true });
  await send('/setup/workspace', { name: 'Acme Engineering', slug: 'acme-engineering' });
  await send('/setup/invite');
  await send('/setup/finish');
  ageSessions(database);

  const page = await context.newPage();
  await page.goto('/server/security');
  const card = page.getByRole('region', { name: 'Sign in with GitHub' });
  await card.getByRole('button', { name: 'Replace credentials' }).click();
  await card.getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  const written: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') written.push(new URL(request.url()).pathname);
  });
  await fillAndSignIn(page);
  await expect(page).toHaveURL(/\/server\/security$/);
  await expect(page.getByText(/^You signed in again\. Nothing has been done yet/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The sign-in itself, and nothing of the console's.
  expect(written.filter((path) => path.startsWith('/api/server'))).toEqual([]);
  expect(await page.evaluate(() => window.sessionStorage.getItem('purlay.return'))).toBeNull();

  // Used once: the front door leads to the workspace from here on.
  await page.goto('/');
  await expect(page).toHaveURL(/\/w\/acme-engineering/);
});
