/**
 * The second step where it is asked beside a password's sign-in (D-504), through the screens and against a real server that
 * sends mail: a link opened by an account with two-step verification asks for a code on its own page, refuses a wrong one
 * and signs in with the right one; GitHub, vouching for the account's address, is linked to it by a code and signs in
 * without one afterwards (D-506); GitHub is removed with the password and a code, which ends the other browser, and is not
 * linked again without a code (D-507); and turning it off asks for the password and a code, after which a link signs in
 * alone. The letters that say so are read in the mailbox.
 *
 * Its own server and scratch database (`fresh.ts`), in Chromium and in WebKit, whose cookies and focus are their own.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { codeFor } from './authenticator';
import { letterWith, linkIn, portFor, startFresh, type FreshServer } from './fresh';
import { onEngine, skipReleaseNotes } from './support';

const PORT = portFor(40);
const EMAIL = 'ayse@example.test';
const PASSWORD = 'a long and unusual phrase 7';
const SIGN_IN_LINK = /\/sign-in\/email#[0-9a-f]{64}/;

let fresh: FreshServer | null = null;
/** The browser that did the setup, signed in as the administrator, and the key its account's codes are made from. */
let administrator: BrowserContext | null = null;
let authenticatorKey = '';
/** The account's backup codes, for what comes after the app's codes of the moment are used. */
let backupCodes: readonly string[] = [];

test.describe.configure({ mode: 'serial' });

/** A browser with nobody in it. Its server is this spec's own, so its certificate is not one to judge (`browser-tls.ts`). */
const newBrowser = async (browser: Browser, origin: string): Promise<BrowserContext> => {
  const context = await browser.newContext({
    baseURL: origin,
    reducedMotion: 'reduce',
    ignoreHTTPSErrors: origin.startsWith('https:'),
  });
  await skipReleaseNotes(context);
  return context;
};

test.beforeAll(async ({ browser }, info) => {
  const webkit = onEngine(info, 'webkit');
  test.skip(!webkit && info.project.name !== 'chromium-dark', 'one run in each engine proves it');
  test.setTimeout(240_000);
  fresh = await startFresh(PORT, webkit);
  const { origin, code, github, relay, mailbox } = fresh.manifest;
  administrator = await newBrowser(browser, origin);
  const { request } = administrator;
  const send = async (path: string, data?: unknown): Promise<string> => {
    const response = await request.post(path, { data, headers: { origin } });
    const answer = await response.text();
    expect(response.ok(), `${path}: ${String(response.status())} ${answer}`).toBe(true);
    return answer;
  };
  await send('/setup/claim', { code });
  await send('/setup/admin', { name: 'Ayse Demir', email: EMAIL, password: PASSWORD });
  await send('/setup/address', { confirmed: true });
  await send('/setup/policy', { signUp: 'invite-only' });
  await send('/setup/github', {
    clientId: github.clientId,
    clientSecret: github.clientSecret,
    save: true,
  });
  await send('/setup/smtp', {
    smtpUrl: `smtp://127.0.0.1:${String(relay.port)}`,
    from: 'no-reply@example.test',
    allowPlaintext: true,
    locale: 'en',
    save: true,
  });
  const verification = linkIn(
    await letterWith(mailbox, /Confirm your address/),
    /\/setup\/verify#[0-9a-f]{64}/,
  );
  await send('/setup/verify', { token: verification.split('#')[1] });
  await send('/setup/workspace', { name: 'Acme Engineering', slug: 'acme-engineering' });
  await send('/setup/invite');
  await send('/setup/finish');
  // Turned on as `two-factor.e2e.ts` does through the screen; here it is only where the tests begin.
  const enrolment = JSON.parse(await send('/auth/two-factor/enable', { password: PASSWORD })) as {
    totpURI: string;
    backupCodes: string[];
  };
  backupCodes = enrolment.backupCodes;
  authenticatorKey = new URL(enrolment.totpURI).searchParams.get('secret') ?? '';
  await send('/auth/two-factor/verify-totp', { code: codeFor(authenticatorKey) });
});

test.afterAll(async () => {
  await administrator?.close();
  fresh?.stop();
});

/** A browser with nobody in it asks for a link, opens the `nth` one mailed, and presses Sign in. */
const pressedLink = async (browser: Browser, nth: number): Promise<Page> => {
  if (fresh === null) throw new Error('the server did not start');
  const page = await (await newBrowser(browser, fresh.manifest.origin)).newPage();
  await page.goto('/sign-in');
  await page.getByRole('textbox', { name: 'Email address' }).fill(EMAIL);
  await page.getByRole('button', { name: 'Email me a sign-in link instead' }).click();
  await expect(page.getByText(/a link is on its way/)).toBeVisible();
  await page.goto(
    linkIn(await letterWith(fresh.manifest.mailbox, /Your sign-in link/, nth), SIGN_IN_LINK),
  );
  await expect(page.getByText(`You are signing in as ${EMAIL}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  return page;
};

const codeStep = (page: Page): Locator => page.getByRole('form', { name: 'Two-step verification' });

test('a mailed link asks for the code on its own page, and only the right one signs in', async ({
  browser,
}) => {
  const page = await pressedLink(browser, 0);
  await expect(codeStep(page)).toBeVisible();
  await expect(page.getByLabel('Code')).toBeFocused();
  expect((await page.request.get('/api/me')).status()).toBe(401);

  await page.getByLabel('Code').fill(codeFor(authenticatorKey, 5));
  await expect(codeStep(page).getByText('That code is not right. Try again.')).toBeVisible();
  expect((await page.request.get('/api/me')).status()).toBe(401);

  // The next period's, which the server takes already: this one's turned the step on, and a code is used once.
  await page.getByLabel('Code').fill(codeFor(authenticatorKey, 1));
  await expect(page).toHaveURL(/\/w\/acme-engineering/);
  expect((await page.request.get('/api/me')).status()).toBe(200);
  await page.context().close();
});

test('GitHub is linked by a code the first time, says what it links, and signs in without one after', async ({
  browser,
}) => {
  if (fresh === null) throw new Error('the server did not start');
  const { origin, mailbox } = fresh.manifest;
  const page = await (await newBrowser(browser, origin)).newPage();
  const press = async (on: Page): Promise<void> => {
    await on.goto('/sign-in');
    await on.getByRole('link', { name: 'Continue with GitHub' }).click();
  };
  await press(page);
  await expect(page).toHaveURL(/\/sign-in\?link=github$/);
  await expect(
    codeStep(page).getByText(/This code links the GitHub account ayse to/),
  ).toBeVisible();
  await expect(page.getByLabel('Code')).toBeFocused();
  expect((await page.request.get('/api/me')).status()).toBe(401);

  await page.getByRole('button', { name: 'Use a backup code instead' }).click();
  await page.getByLabel('Backup code').fill(backupCodes[1] ?? '');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/w\/acme-engineering/);
  const letter = await letterWith(mailbox, /GitHub now signs in to your Purlay account/);
  expect(letter.to).toEqual([EMAIL]);
  await page.context().close();

  const again = await (await newBrowser(browser, origin)).newPage();
  await press(again);
  await expect(again).toHaveURL(/\/w\/acme-engineering/);
  await again.context().close();
});

test('GitHub is removed with the password and a code, by the keyboard alone; the other browser is signed out', async ({
  browser,
}) => {
  if (fresh === null || administrator === null) throw new Error('the server did not start');
  const { origin, mailbox } = fresh.manifest;
  // A browser of its own each time: Playwright's WebKit server ended itself (`assert(!this._provisionalPage)`, 1.65.1) when
  // one page went the round by GitHub's address twice, and every test after it was refused a connection. 1.66 no longer has
  // that assertion; one page for both has not been tried with it.
  const withGitHub = async (): Promise<Page> => {
    const another = await (await newBrowser(browser, origin)).newPage();
    await another.goto('/sign-in');
    await another.getByRole('link', { name: 'Continue with GitHub' }).click();
    return another;
  };
  const elsewhere = await withGitHub();
  await expect(elsewhere).toHaveURL(/\/w\/acme-engineering/);

  const page = await administrator.newPage();
  await page.goto('/w/acme-engineering/settings/account');
  const card = page.getByRole('region', { name: 'How you sign in' });
  await expect(
    card.getByText(/^You can sign in with this GitHub account\. Linked on /),
  ).toBeVisible();
  await card.getByRole('button', { name: 'Remove GitHub…' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Remove GitHub?' });
  await expect(dialog.getByLabel('Your password')).toBeFocused();
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Tab');
  const code = dialog.getByLabel('Code from the app, or a backup code');
  await expect(code).toBeFocused();
  await page.keyboard.type(codeFor(authenticatorKey, 5));
  await page.keyboard.press('Enter');
  await expect(dialog.getByText(/That code is not right, or it was used already/)).toBeVisible();

  await code.fill(backupCodes[2] ?? '');
  await code.press('Enter');
  await expect(
    page.getByText('GitHub was removed. Your other devices were signed out.'),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(card.getByText('GitHub', { exact: true })).toHaveCount(0);
  await expect(card.getByRole('group', { name: 'How you sign in' })).toBeFocused();
  expect((await page.request.get('/api/me')).status()).toBe(200);
  const letter = await letterWith(mailbox, /GitHub no longer signs in to your Purlay account/);
  expect(letter.to).toEqual([EMAIL]);
  await page.close();

  await expect(elsewhere).toHaveURL(/\/sign-in\?reason=ended$/);
  expect((await elsewhere.request.get('/api/me')).status()).toBe(401);
  await elsewhere.context().close();
  const later = await withGitHub();
  await expect(later).toHaveURL(/\/sign-in\?link=github$/);
  expect((await later.request.get('/api/me')).status()).toBe(401);
  await later.context().close();
});

test('turning it off takes the password and a code; a letter says so, and a link then signs in alone', async ({
  browser,
}) => {
  if (fresh === null || administrator === null) throw new Error('the server did not start');
  const page = await administrator.newPage();
  await page.goto('/w/acme-engineering/settings/account');
  const card = page.getByRole('region', { name: 'Two-step verification' });
  await expect(card.getByText('On', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Turn off…' }).click();
  await expect(card.getByLabel('Your password')).toBeFocused();
  await card.getByLabel('Your password').fill(PASSWORD);
  const code = card.getByLabel('Code from the app, or a backup code');
  await code.fill(codeFor(authenticatorKey, 5));
  await card.getByRole('button', { name: 'Continue' }).click();
  await expect(card.getByText(/That code is not right, or it was used already/)).toBeVisible();

  await code.fill(backupCodes[0] ?? '');
  await card.getByRole('button', { name: 'Continue' }).click();
  await expect(card.getByText('Off', { exact: true })).toBeVisible();
  // The tab that turned it off is still signed in, on the same session.
  expect((await page.request.get('/api/me')).status()).toBe(200);
  const letter = await letterWith(fresh.manifest.mailbox, /Two-step verification is off/);
  expect(letter.to).toEqual([EMAIL]);

  const alone = await pressedLink(browser, 1);
  await expect(alone).toHaveURL(/\/w\/acme-engineering/);
  await expect(codeStep(alone)).toHaveCount(0);
  await alone.context().close();
});
