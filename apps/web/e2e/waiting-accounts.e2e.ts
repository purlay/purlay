/**
 * An account that waits and is denied (D-559), against the real server: the page the person left open says what happened,
 * once, before it asks them to sign in; and the administrator's Users page says what becomes of the word that accounts wait.
 * The e2e server sends no mail, so the sentence stands in the box's place.
 */
import { expect, tabTo, test } from './fixtures';
import { administers, awaitsApproval } from './server-administrator';

test('the open page of a person who is denied says so before it asks for a sign-in @look', async ({
  world,
  newcomer,
  expectNoAxe,
}) => {
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const applicant = await newcomer('basvuran', 'Şükrü Büyükkaraağaçlıgil');
  awaitsApproval(world.database, applicant.userId);

  const users = await administrator.page();
  await users.goto('/server/users');
  await expect(users.getByText('This server cannot send email', { exact: false })).toBeVisible();

  const page = await applicant.page();
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Your account is awaiting approval' }),
  ).toBeVisible();
  await administrator.api.post(`/api/server/users/${applicant.userId}/admission`, {
    decision: 'denied',
  });
  const told = page.getByRole('heading', { name: 'Your request to join was not accepted' });
  await expect(told).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toContainText('That is why you were signed out.');
  await expectNoAxe(page.locator('body'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Their session is over: it is told once, and reaches nothing.
  const answers = await page.evaluate(
    async () =>
      await Promise.all(
        ['/api/me', '/api/admission'].map(async (path) => {
          const response = await fetch(path);
          return [response.status, response.ok ? await response.json() : null] as const;
        }),
      ),
  );
  expect(answers).toEqual([
    [401, null],
    [200, { state: null }],
  ]);

  await tabTo(page, page.getByRole('button', { name: 'Go to sign-in' }));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in$/);
});
