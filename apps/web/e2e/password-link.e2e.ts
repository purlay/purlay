/**
 * An administrator's link against the real server (D-503): a person made by it signs in, and the same link opened again
 * says that it ended. The e2e server sends no mail, so the link is answered to the administrator, as it is to be passed on.
 */
import type { PasswordLinkMade } from '@purlay/types';
import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures';
import { administers } from './server-administrator';

const PASSWORD = 'uzun bir parola cümlesi 7';

test('the console adds a person, lists the link and withdraws it', async ({
  browserName,
  world,
  newcomer,
}) => {
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const email = `konsol-${browserName}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const page = await administrator.page();
  await page.goto('/server/users');
  await page.getByRole('button', { name: 'Add a person' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email address').fill(email);
  await dialog.getByLabel('Name', { exact: true }).fill('Konsol Kişisi');
  await dialog.getByRole('button', { name: 'Make link' }).click();
  const link = dialog.getByLabel('Link', { exact: true });
  await expect(link).toHaveValue(/\/sign-in\/password#[0-9a-f]{64}$/);
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeFocused();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Close anyway' }).click();
  await expect(dialog).toHaveCount(0);

  const row = page
    .getByRole('region', { name: 'Open links' })
    .getByRole('listitem')
    .filter({ hasText: email });
  await expect(row).toContainText('New person');
  await row.getByRole('button', { name: 'Withdraw' }).click();
  await expect(row).toHaveCount(0);
});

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

/** A pending account has two decisions and its menu: the widest row of the people's page. */
const PENDING = {
  id: '00000000-0000-4000-8000-0000000000a1',
  username: 'zeynep',
  displayName: 'Zeynep Ünlü',
  email: 'zeynep@example.test',
  emailVerified: true,
  admissionState: 'pending',
  isServerAdmin: false,
  twoFactor: false,
  suspendedAt: null,
  createdAt: '2026-12-31T10:00:00.000Z',
};

test('on a phone a pending account’s menu stands with the name, never on a line of its own', async ({
  world,
  newcomer,
}) => {
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const page = await administrator.page();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/server/users?*', (route) =>
    route.fulfill({ json: { data: [PENDING], nextCursor: null } }),
  );
  await page.goto('/server/users');
  const button = (name: string): Locator => page.getByRole('button', { name, exact: true });
  const box = async (target: Locator): Promise<{ top: number; bottom: number; left: number }> => {
    const found = await target.boundingBox();
    if (found === null) throw new Error('not drawn');
    return { top: found.y, bottom: found.y + found.height, left: found.x };
  };
  await expect(button('Approve account')).toBeVisible();
  await expect(button('Deny admission')).toBeVisible();
  const name = page.getByRole('heading', { name: PENDING.displayName });
  const menu = await box(button('More for Zeynep Ünlü'));
  const heading = await box(name);
  // The menu is on the name's line, above the two decisions, which share theirs.
  expect(menu.top).toBeLessThan(heading.bottom);
  expect(menu.bottom).toBeGreaterThan(heading.top);
  const approve = await box(button('Approve account'));
  expect(menu.bottom).toBeLessThanOrEqual(approve.top);
  expect((await box(button('Deny admission'))).top).toBe(approve.top);
});
