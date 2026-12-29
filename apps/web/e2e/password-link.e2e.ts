/**
 * An administrator's link against the real server (D-503): a person made by it signs in, and the same link opened again
 * says that it ended. The e2e server sends no mail, so the link is answered to the administrator, as it is to be passed on.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { PasswordLinkMade } from '@purlay/types';
import { expect, test } from './fixtures';

const PASSWORD = 'uzun bir parola cümlesi 7';

/** There is no request that makes the first administrator of a running server: written into the scratch database. */
const administers = (database: string, userId: string): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    await sql\`update users set is_server_admin = true where id = \${process.argv[1]}::uuid\`;
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, userId], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`making an administrator failed: ${ran.stderr}`);
};

test('a link makes an account once, and opened again says that it ended @look', async ({
  browserName,
  browser,
  world,
  newcomer,
  expectNoAxe,
  page,
}) => {
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const email = `yeni-${browserName}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const made = await administrator.api.post<PasswordLinkMade>('/api/server/people', {
    email,
    name: 'Yeni Kişi',
    locale: 'en',
  });
  if (made.delivery !== 'copy') throw new Error('a server without mail answers the link');
  const { url } = made;

  await page.goto(url);
  await expect(page).toHaveURL(/\/sign-in\/password$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
  await expect(page.getByLabel('Your name')).toHaveValue('Yeni Kişi');
  await expectNoAxe();

  const another = await browser.newContext();
  try {
    const late = await another.newPage();
    await late.goto(url);
    await late.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await late.getByLabel('Type it again').fill(PASSWORD);

    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Type it again').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Your account is ready' })).toBeVisible();

    // Open while it ended: the same card, and nothing left to press that cannot succeed.
    await late.getByRole('button', { name: 'Create account' }).click();
    await expect(late.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
    await expect(late.getByRole('textbox')).toHaveCount(0);
  } finally {
    await another.close();
  }

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  // On the administrator's own browser: the last card's button ends their session, not the way into it.
  const second = await administrator.api.post<PasswordLinkMade>('/api/server/people', {
    email: `iki-${email}`,
    name: 'İkinci Kişi',
    locale: 'en',
  });
  if (second.delivery !== 'copy') throw new Error('a server without mail answers the link');
  const theirs = await administrator.page();
  await theirs.goto(second.url);
  await expect(theirs.getByRole('note')).toContainText('This browser is signed in as');
  await theirs.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await theirs.getByLabel('Type it again').fill(PASSWORD);
  await theirs.getByRole('button', { name: 'Create account' }).click();
  await expect(theirs.getByRole('note')).toContainText('that account is signed out first');
  await theirs.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(theirs).toHaveURL(/\/sign-in$/);
  await expect(theirs.getByLabel('Email address')).toHaveValue(`iki-${email}`);

  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
  await expect(page.getByText(/ask the person who gave you the link/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Go to sign in' })).toBeFocused();
  await expectNoAxe();
});
