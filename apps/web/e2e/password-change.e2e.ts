/**
 * Changing the password through the screens, against a real server (D-179 §4, `UX.md` §11): a wrong current one is
 * refused beside its field, the right one changes it, this browser stays signed in and the other one is signed out;
 * then the old password no longer signs in, and the new one does.
 *
 * Its own server and scratch database (`fresh.ts`); run once, dark and wide.
 */
import { expect, test, type Page } from '@playwright/test';
import { portFor, startFresh, type FreshServer } from './fresh';
import { skipReleaseNotes } from './support';

const EMAIL = 'deniz@example.test';
const PASSWORD = 'a long and unusual phrase 5';
const NEXT = 'another rather long phrase 6';

let fresh: FreshServer | null = null;

test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'chromium-dark', 'one run proves the path');
  test.setTimeout(240_000);
  fresh = await startFresh(portFor(30));
});

test.afterAll(() => {
  fresh?.stop();
});

const signIn = async (page: Page, password: string): Promise<void> => {
  await page.goto('/sign-in');
  await page.getByRole('textbox', { name: 'Email address' }).fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

const statusOf = async (page: Page): Promise<number> =>
  (await page.request.get('/api/me')).status();

test('a changed password signs the other browser out, and only the new one signs in', async ({
  browser,
}) => {
  if (fresh === null) throw new Error('the server did not start');
  const { origin, code, github } = fresh.manifest;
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

  const elsewhere = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce' });
  await skipReleaseNotes(elsewhere);
  const other = await elsewhere.newPage();
  await signIn(other, PASSWORD);
  await expect.poll(async () => await statusOf(other)).toBe(200);

  const page = await context.newPage();
  await page.goto('/w/acme-engineering/settings/account');
  await page.getByRole('button', { name: 'Change password…' }).click();
  const card = page.getByRole('dialog', { name: 'Change password' });
  const change = async (current: string): Promise<void> => {
    await card.getByLabel('Current password').fill(current);
    await card.getByLabel('New password').fill(NEXT);
    await card.getByRole('button', { name: 'Change password' }).click();
  };
  await change('not the password at all');
  await expect(card.getByText('That is not your current password.')).toBeVisible();
  expect(await statusOf(other)).toBe(200);

  await change(PASSWORD);
  await expect(
    page.getByText('Your password was changed. Your other sessions were signed out.'),
  ).toBeVisible();
  expect(await statusOf(page)).toBe(200);
  expect(await statusOf(other)).toBe(401);

  await signIn(other, PASSWORD);
  await expect(other.getByText('Wrong email or password.').first()).toBeVisible();
  expect(await statusOf(other)).toBe(401);
  await signIn(other, NEXT);
  await expect.poll(async () => await statusOf(other)).toBe(200);
  await elsewhere.close();
  await context.close();
});
