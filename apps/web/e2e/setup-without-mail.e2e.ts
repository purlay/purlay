/**
 * A server that sends no mail and has no sign-in provider, set up and joined (D-503 §13), on a server of its own: the
 * administrator skips both, leaves at the last step and comes back to it, finishes, and adds a person by a link; the
 * person, whose invitation first says whom to ask, makes the account by the link and joins by the invitation.
 *
 * One run, at a narrow width: the wizard's other paths are `setup.e2e.ts` and `setup-paths.e2e.ts`.
 */
import { expect, test } from '@playwright/test';
import { portFor, startFresh, type FreshServer } from './fresh';
import { skipReleaseNotes } from './support';

const PORT = portFor(130);
const ADMIN_PASSWORD = 'a long and unusual phrase 7';
const PASSWORD = 'uzun bir parola cümlesi 7';

let fresh: FreshServer | null = null;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({}, info) => {
  test.skip(info.project.name !== 'chromium-dark', 'one run proves the path');
  test.setTimeout(240_000);
  fresh = await startFresh(PORT);
});

test.afterAll(() => {
  fresh?.stop();
});

test('is set up, left and come back to, and takes in a person by a link', async ({ browser }) => {
  test.setTimeout(90_000);
  if (fresh === null) throw new Error('the server did not start');
  const { origin, code } = fresh.manifest;
  const options = {
    baseURL: origin,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  } as const;
  const context = await browser.newContext(options);
  await skipReleaseNotes(context);
  const first = await context.newPage();
  await first.goto('/setup');
  await first.getByLabel('Setup code').fill(code);
  await first.keyboard.press('Enter');
  await first.getByLabel('Name', { exact: true }).fill('Ada Admin');
  await first.getByLabel('Email address').fill('ada@example.test');
  await first.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD);
  await first.getByRole('button', { name: 'Create account' }).click();
  await first.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(first.getByRole('heading', { name: 'Sign in with GitHub' })).toBeVisible();
  await first.getByRole('button', { name: 'Skip for now' }).click();
  await expect(first.getByRole('heading', { name: 'Connect email' })).toBeVisible();
  await first.getByRole('button', { name: 'Skip for now' }).click();
  await first.getByLabel('Name', { exact: true }).fill('Acme Metal');
  await first.getByRole('button', { name: 'Create workspace' }).click();
  await first.getByRole('button', { name: 'Make an invitation link' }).click();
  const shown = first.getByText(`${origin}/invite#`, { exact: false });
  const invitation = /\/invite#[0-9a-f]{64}/.exec(await shown.innerText())?.[0];
  if (invitation === undefined) throw new Error('the setup shows no invitation link');
  await first.close();

  // Left half done: the same browser comes back to the step it had not passed, and goes on.
  const page = await context.newPage();
  await page.goto('/setup');
  await expect(page.getByRole('heading', { name: 'Invite your team' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByText('A link you give each person')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to email' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(/\/w\/acme-metal/);

  // Invited, with no account and no way to make one: whom to ask, on the invitation and on the sign-in card.
  const theirs = await browser.newContext(options);
  await skipReleaseNotes(theirs);
  const guest = await theirs.newPage();
  await guest.goto(invitation);
  await expect(
    guest.getByText(/ask the person who invited you or the server’s administrator/),
  ).toBeVisible();
  await guest.getByRole('link', { name: 'Sign in with your password' }).click();
  await expect(
    guest.getByText('No account yet? Ask this server’s administrator to add you.'),
  ).toBeVisible();

  // Where the setup's last step said: the console, Add a person.
  await page.goto('/server/users');
  await page.getByRole('button', { name: 'Add a person' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email address').fill('ayse@example.test');
  await dialog.getByRole('button', { name: 'Make link' }).click();
  const link = await dialog.getByLabel('Link', { exact: true }).inputValue();

  await guest.goto(link);
  await guest.getByLabel('Your name').fill('Ayşe Yılmaz');
  await guest.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await guest.getByLabel('Type it again').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Create account' }).click();
  await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
  await guest.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
  // The invitation is still held by the tab: signed in, they are on it at once.
  await expect(guest.getByRole('heading', { name: 'Join Acme Metal' })).toBeVisible();
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(guest).toHaveURL(/\/w\/acme-metal\/welcome/);

  // Having chosen a password by the link, they can be made an administrator here, though no address is verified (#3010).
  await page.goto('/server/users');
  const added = page.getByRole('listitem').filter({ hasText: 'ayse@example.test' });
  await added.getByRole('button', { name: /^More for / }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Grant administrator access' }),
  ).not.toHaveAttribute('aria-disabled', 'true');
  await theirs.close();
  await context.close();
});
