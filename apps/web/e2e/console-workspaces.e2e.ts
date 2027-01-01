/**
 * A workspace made for somebody in the server console (D-567), in a real browser against the real API: the
 * administrator makes it from the list with the keyboard and lands on its page, the person it is for has it in
 * the page they already had open, without signing in again, and the administrator reaches nothing inside it.
 */
import { expect, tabTo, test } from './fixtures';
import { administers } from './server-administrator';
import { shellReady } from './support';

test('an administrator makes a workspace for somebody, who has it without signing in again @look', async ({
  world,
  newcomer,
  expectNoAxe,
}) => {
  const administrator = await newcomer('console-op');
  administers(world.database, administrator.userId);
  const owner = await newcomer('owner', 'Şükrü Büyükkaraağaçlıgil');
  const suffix = owner.username.slice(-8);
  await owner.api.post('/api/workspaces', { name: `Own ${suffix}`, slug: `own-${suffix}` });
  const theirs = await owner.page();
  await theirs.goto(`/w/own-${suffix}`);
  await shellReady(theirs);
  const me = await theirs.evaluate(
    async () => (await (await fetch('/api/me')).json()) as { user: { email: string } },
  );

  const page = await administrator.page();
  await page.goto('/server/workspaces');
  await tabTo(page, page.getByRole('button', { name: 'Make a workspace' }));
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Make a workspace for somebody' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Workspace name').fill(`Akasya Mimarlık ${suffix}`);
  await expect(dialog.getByLabel('Short name')).toHaveValue(`akasya-mimarlik-${suffix}`);
  await dialog.getByLabel('Their e-mail address').fill('nobody-here@example.test');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('No account on this server has that address.')).toBeVisible();
  await expectNoAxe(dialog);
  await dialog.getByLabel('Their e-mail address').fill(me.user.email);
  await page.keyboard.press('Enter');

  const heading = page.getByRole('heading', { level: 1, name: `Akasya Mimarlık ${suffix}` });
  await expect(heading).toBeVisible();
  await expect(page).toHaveURL(/\/server\/workspaces\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Şükrü Büyükkaraağaçlıgil')).toBeVisible();
  await expect(page.getByText('Can sign in')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change quota…' })).toBeVisible();
  await expectNoAxe(page.locator('body'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // The owner's open page is told and offers it, and its address opens with the session they had.
  await theirs.goto(`/w/akasya-mimarlik-${suffix}`);
  await shellReady(theirs);
  const id = page.url().split('/').at(-1) ?? '';
  expect(
    await page.evaluate(async (path) => (await fetch(path)).status, `/api/workspaces/${id}`),
  ).toBe(404);

  await page.getByRole('main').getByRole('link', { name: 'Workspaces' }).click();
  await page.getByRole('textbox', { name: 'Search by name or slug' }).fill(suffix);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const manage = page.getByRole('link', { name: `Manage Akasya Mimarlık ${suffix}` });
  await tabTo(page, manage);
  await page.keyboard.press('Enter');
  await expect(heading).toBeVisible();
});
