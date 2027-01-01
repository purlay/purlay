/**
 * Passkeys (#2517, D-566) against the real server, signed by Playwright's virtual authenticator: one added, named and removed on
 * the account page, one the server kept and then refused when the request came again, and one that signs its person in from the
 * sign-in screen. What that authenticator cannot do (it takes no notice of an `AbortSignal`, `docs/spikes/webauthn.md`) is the
 * component tests' to show.
 */
import type { Page } from '@playwright/test';
import type { MeResponse, PasswordLinkMade } from '@purlay/types';
import { codeFor } from './authenticator';
import { expect, test } from './fixtures';
import { administers } from './server-administrator';

const NAME = 'İş bilgisayarım';
const SECOND = 'Yedek anahtarım';
const PASSWORD = 'a long enough passphrase';

/**
 * Gives the person a password, by a link of a server administrator's (this server sends no mail), signs them in with it and
 * turns the second step on; answers the app's key and a backup code.
 */
const secondStepOn = async (
  page: Page,
  baseURL: string,
  link: () => Promise<PasswordLinkMade>,
): Promise<{ key: string; backup: string }> => {
  const post = async (path: string, data: unknown): Promise<unknown> => {
    const answer = await page.request.post(path, { data, headers: { origin: baseURL } });
    expect(answer.ok(), `${path}: ${String(answer.status())}`).toBe(true);
    const said = await answer.text();
    return said === '' ? null : (JSON.parse(said) as unknown);
  };
  const { user } = (await (await page.request.get('/api/me')).json()) as MeResponse;
  const made = await link();
  if (made.delivery !== 'copy') throw new Error('a server without mail answers the link');
  const token = new URL(made.url).hash.slice(1);
  await post('/auth/password-link/consume', { token, password: PASSWORD });
  await post('/auth/sign-in/email', { email: user.email, password: PASSWORD });
  const { totpURI, backupCodes } = (await post('/auth/two-factor/enable', {
    password: PASSWORD,
  })) as { totpURI: string; backupCodes: string[] };
  const key = new URL(totpURI).searchParams.get('secret') ?? '';
  await post('/auth/two-factor/verify-totp', { code: codeFor(key) });
  return { key, backup: backupCodes[0] ?? '' };
};

const signOutEverywhere = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Sign out everywhere…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
};

// A person of the test's own: adding a key changes what signs them in, and removing one ends their other sessions.
test.use({ ownPeople: {} });

test('a key whose first answer was lost is added, though the request sent again is refused', async ({
  context,
  page,
  signIn,
  tenant,
}) => {
  await context.credentials.install();
  await signIn();
  await page.goto(`/w/${tenant.slug}/settings/account`);
  const statuses: number[] = [];
  await page.route('**/api/me/passkeys', async (route) => {
    const first = await route.fetch();
    const second = await route.fetch();
    statuses.push(first.status(), second.status());
    await route.fulfill({ response: second });
  });
  const ways = page.getByRole('region', { name: 'How you sign in' });
  const dialog = page.getByRole('dialog');
  await ways.getByRole('button', { name: 'Add a passkey…' }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('Passkey name').fill(NAME);
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(dialog).toBeHidden();
  expect(statuses).toEqual([201, 400]);
  await expect(
    ways.getByRole('list', { name: 'Your passkeys' }).getByRole('listitem'),
  ).toContainText([NAME]);
});

test('a passkey is added, named and removed from the account page @look', async ({
  context,
  expectNoAxe,
  page,
  signIn,
  tenant,
}) => {
  await context.credentials.install();
  await signIn();
  await page.goto(`/w/${tenant.slug}/settings/account`);
  const ways = page.getByRole('region', { name: 'How you sign in' });
  const add = ways.getByRole('button', { name: 'Add a passkey…' });
  const dialog = page.getByRole('dialog');
  const keys = ways.getByRole('list', { name: 'Your passkeys' });
  const addNamed = async (typed: string): Promise<void> => {
    await add.click();
    // A newcomer has no password and no second step: the fresh sign-in is the proof.
    const proceed = dialog.getByRole('button', { name: 'Continue' });
    await expectNoAxe(dialog);
    await proceed.click();
    const name = dialog.getByLabel('Passkey name');
    await expect(name).toBeFocused();
    await expectNoAxe(dialog);
    await name.fill(typed);
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();
  };

  await addNamed(NAME);
  // As the server has it, and not as this page remembers it.
  await page.reload();
  await expect(keys.getByRole('listitem')).toContainText([`${NAME}Added on `]);
  // It is the only thing that signs this person in, so there is nothing to remove it with.
  await keys.getByRole('button', { name: `Options for ${NAME}` }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Rename…']);
  await page.keyboard.press('Escape');

  // The authenticator holds one key of an account; without the first it makes the second.
  for (const held of await context.credentials.get()) await context.credentials.delete(held.id);
  await addNamed(SECOND);
  await expect(keys.getByRole('listitem')).toHaveCount(2);
  await expectNoAxe(page.getByRole('main'));

  await keys.getByRole('button', { name: `Options for ${NAME}` }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  await expect(dialog).toContainText(`Remove ${NAME}?`);
  await expectNoAxe(dialog);
  await dialog.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(dialog).toBeHidden();
  await expect(keys.getByRole('listitem')).toHaveCount(1);
  await expect(ways.getByRole('list', { name: 'How you sign in' })).toBeFocused();
  await page.reload();
  await expect(keys.getByRole('listitem')).toContainText([SECOND]);
  await expect(keys.getByRole('listitem')).toHaveCount(1);
});

test('a passkey signs its person in with the second step on, and no longer once removed @look', async ({
  browser,
  browserName,
  context,
  expectNoAxe,
  newcomer,
  page,
  signIn,
  tenant,
  world,
}) => {
  await context.credentials.install();
  await signIn();
  const account = `/w/${tenant.slug}/settings/account`;
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const second = await secondStepOn(
    page,
    tenant.baseURL,
    async () =>
      await administrator.api.post<PasswordLinkMade>(
        `/api/server/users/${tenant.userIds.dogancan}/password-link`,
        { locale: 'en' },
      ),
  );
  await page.goto(account);
  const ways = page.getByRole('region', { name: 'How you sign in' });
  const keys = ways.getByRole('list', { name: 'Your passkeys' });
  const dialog = page.getByRole('dialog');
  const passwordAndCode = async (code: string): Promise<void> => {
    await dialog.getByLabel('Your password').fill(PASSWORD);
    await dialog.getByLabel('Code from the app, or a backup code').fill(code);
  };
  await ways.getByRole('button', { name: 'Add a passkey…' }).click();
  await passwordAndCode(codeFor(second.key, 1));
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('Passkey name').fill(NAME);
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(dialog).toBeHidden();
  const held = await context.credentials.get();
  await signOutEverywhere(page);

  const passkey = page.getByRole('button', { name: 'Sign in with a passkey' });
  await expect(passkey).toBeVisible();
  await expectNoAxe(page.getByRole('main'));
  // The browser library is here before the press: the challenge is the one request between it and the prompt.
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // By the keyboard alone.
  await passkey.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/w/${tenant.slug}(/|$)`));
  expect(requests.slice(0, 2)).toEqual(['/auth/sign-in/passkey/options', '/auth/sign-in/passkey']);
  await page.goto(account);
  await expect(page.getByText('Opened with a passkey')).toBeVisible();

  // A device that does not check who holds it signs nobody in (Chromium can be such a device).
  if (browserName === 'chromium') {
    const other = await browser.newContext({ baseURL: tenant.baseURL });
    const unchecked = await other.newPage();
    const devtools = await other.newCDPSession(unchecked);
    await devtools.send('WebAuthn.enable');
    const { authenticatorId } = await devtools.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: false,
        automaticPresenceSimulation: true,
      },
    });
    const standard = (text: string): string => Buffer.from(text, 'base64url').toString('base64');
    for (const one of held)
      await devtools.send('WebAuthn.addCredential', {
        authenticatorId,
        credential: {
          credentialId: standard(one.id),
          isResidentCredential: true,
          rpId: one.rpId,
          privateKey: standard(one.privateKey),
          userHandle: standard(one.userHandle),
          signCount: 100,
        },
      });
    await unchecked.goto('/sign-in');
    const theirs = unchecked.getByRole('button', { name: 'Sign in with a passkey' });
    await theirs.click();
    await expect(theirs).toHaveAccessibleDescription('No passkey was used.');
    await expect(unchecked).toHaveURL(/\/sign-in/);
    await other.close();
  }

  await keys.getByRole('button', { name: `Options for ${NAME}` }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  await passwordAndCode(second.backup);
  await dialog.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(dialog).toBeHidden();
  await expect(keys).toBeHidden();
  await signOutEverywhere(page);
  // The page told the device the key is gone; put back, it is the server that refuses it.
  for (const one of await context.credentials.get()) await context.credentials.delete(one.id);
  for (const { rpId, ...one } of held) await context.credentials.create(rpId, one);
  await page.goto('/sign-in');
  await passkey.click();
  await expect(passkey).toHaveAccessibleDescription(
    'That passkey did not sign you in. Try again, or sign in another way.',
  );
  await expect(page).toHaveURL(/\/sign-in/);
  await expectNoAxe(page.getByRole('main'));
});
