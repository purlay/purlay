/**
 * A workspace made for somebody in the server console (D-567), in a real browser against the real API: the
 * administrator makes it from the list with the keyboard and lands on its page, the person it is for has it in
 * the page they already had open, without signing in again, and the administrator reaches nothing inside it.
 */
import { expect, tabTo, test, workspaceFor } from './fixtures';
import { administers, keepsPassword } from './server-administrator';
import { openNav, shellReady } from './support';

interface Me {
  readonly user: { readonly email: string };
}

test('an administrator makes a workspace for somebody, who has it without signing in again @look', async ({
  world,
  newcomer,
  expectNoAxe,
}) => {
  const administrator = await newcomer('console-op');
  administers(world.database, administrator.userId);
  const owner = await newcomer('owner', 'Şükrü Büyükkaraağaçlıgil');
  keepsPassword(world.database, owner.userId);
  const suffix = owner.username.slice(-8);
  await owner.api.post('/api/workspaces', { name: `Own ${suffix}`, slug: `own-${suffix}` });
  const theirs = await owner.page();
  await theirs.goto(`/w/own-${suffix}`);
  await shellReady(theirs);
  const me = await theirs.evaluate(async () => (await (await fetch('/api/me')).json()) as Me);

  // Somebody with no workspace yet, waiting at the front door.
  const waiter = await newcomer('waiter');
  // A workspace is made only for an account something signs in to (D-567).
  keepsPassword(world.database, waiter.userId);
  const waiting = await waiter.page();
  await waiting.goto('/');
  await expect(
    waiting.getByRole('heading', { name: 'You are not in a workspace yet' }),
  ).toBeVisible();
  const waiterEmail = await waiting.evaluate(
    async () => ((await (await fetch('/api/me')).json()) as Me).user.email,
  );
  // Gone if either page is loaded again: what follows has to reach the page as it stands.
  await theirs.evaluate(() => Object.assign(window, { keptPage: true }));
  await waiting.evaluate(() => Object.assign(window, { keptPage: true }));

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

  // The owner's open page is told, and offers it without being loaded again.
  await openNav(theirs);
  await theirs.getByRole('button', { name: 'Switch workspace' }).click();
  await expect(
    theirs.getByRole('menuitemradio', { name: `Akasya Mimarlık ${suffix}` }),
  ).toBeVisible();
  expect(await theirs.evaluate(() => 'keptPage' in window)).toBe(true);
  await theirs.keyboard.press('Escape');

  // The front door has no connection to be told over: it reads again as its window comes back.
  expect(
    await page.evaluate(
      async (body) =>
        (
          await fetch('/api/server/workspaces', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        ).status,
      { name: `Kavak ${suffix}`, slug: `kavak-${suffix}`, ownerEmail: waiterEmail },
    ),
  ).toBe(201);
  await waiting.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(waiting).toHaveURL(new RegExp(`/w/kavak-${suffix}`));
  await openNav(waiting);
  await expect(waiting.getByRole('button', { name: 'Switch workspace' })).toContainText(
    `Kavak ${suffix}`,
  );
  expect(await waiting.evaluate(() => 'keptPage' in window)).toBe(true);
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

test('a workspace no owner can sign in to is handed to one of its members, who is told @look', async ({
  world,
  newcomer,
  expectNoAxe,
}) => {
  const administrator = await newcomer('console-op');
  administers(world.database, administrator.userId);
  // Nothing signs in to this account: a session is all it was made with.
  const gone = await newcomer('gone', 'Selin Aydınlıoğlu Karaosmanoğlu');
  const member = await newcomer('heir', 'Şükrü Büyükkaraağaçlıgil');
  keepsPassword(world.database, member.userId);
  const workspace = await workspaceFor(gone, member);
  const theirs = await member.page();
  await theirs.goto(`/w/${workspace.slug}/settings/members`);
  // A member has no page of members: what an owner alone is shown stands at this address.
  await expect(theirs.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeVisible();
  const add = theirs.getByRole('main').getByRole('link', { name: 'Invite people' });
  await theirs.evaluate(() => Object.assign(window, { keptPage: true }));

  const page = await administrator.page();
  await page.goto(`/server/workspaces/${workspace.id}`);
  await expect(page.getByText(/^No owner can sign in:/)).toBeVisible();
  await expectNoAxe(page.locator('body'));
  await tabTo(page, page.getByRole('button', { name: 'Hand over…' }));
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: `A new owner for ${workspace.slug}` });
  const choice = dialog.getByRole('radio', { name: 'Şükrü Büyükkaraağaçlıgil' });
  await expect(choice).toBeVisible();
  await expectNoAxe(dialog);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tabTo(page, choice);
  await page.keyboard.press('Space');
  await tabTo(page, dialog.getByRole('button', { name: 'Hand over', exact: true }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Can sign in', { exact: true })).toBeVisible();
  // The button that opened the window is gone with what it did: the focus is on the page's heading.
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  // The new owner's open page is told, and offers what an owner does without being loaded again.
  await expect(add).toBeVisible();
  expect(await theirs.evaluate(() => 'keptPage' in window)).toBe(true);
});
