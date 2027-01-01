/**
 * Another address for one's account (D-565), as a browser draws it: asked for and given up from its row by the keys alone, the
 * change that waits with a long Turkish address, and the page of the letter's link, each in the three themes with nothing out of
 * the window's side.
 *
 * The suite's server sends no mail, so it offers nobody a change: what it would say is stood in for. Who may, the letters, and
 * what a link does are the API's own tests (`email-change.integration.test.ts`).
 */
import type { EmailChangeRequest, MySignIn } from '@purlay/types';
import type { Page } from '@playwright/test';
import { expect, tabTo, test } from './fixtures';
import { isNarrow, type ApiClient } from './support';

const TOKEN = 'a'.repeat(64);
const LONG = 'nursen.karaagaclioglu.yildirimoglu.satinalma@gokceyazilim-danismanlik.example.test';
const OLD = 'nursen.karaagaclioglu@cinar-tasarim-atolyesi.example.test';

const SESSION_NEEDED = {
  error: { code: 'EMAIL_CHANGE_SESSION_NEEDED', message: 'no', requestId: 'r' },
};

/** The account as the server has it, and one that keeps the change it is asked for. */
const standIn = async (page: Page, api: ApiClient, waiting?: string): Promise<unknown[]> => {
  const sent: unknown[] = [];
  const account: MySignIn = {
    ...(await api.get<MySignIn>('/api/me/sign-in')),
    email: OLD,
    canChangeEmail: true,
    emailLinks: true,
    hasPassword: true,
    twoFactor: false,
  };
  let change = waiting;
  await page.route('**/api/me/sign-in', (route) =>
    route.fulfill({
      json: {
        ...account,
        ...(change === undefined
          ? {}
          : { emailChange: { email: change, expiresAt: '2030-01-01T10:00:00.000Z' } }),
      },
    }),
  );
  await page.route('**/api/me/email-change', async (route) => {
    const request = route.request();
    const asked =
      request.method() === 'POST' ? (request.postDataJSON() as EmailChangeRequest) : null;
    sent.push(asked);
    change = asked?.email;
    await route.fulfill({ status: asked === null ? 204 : 202 });
  });
  return sent;
};

const inTurkish = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    localStorage.setItem('purlay.locale', 'tr');
  });
};

const expectInsideTheWindow = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
};

const inEachTheme = async (page: Page, look: () => Promise<void>): Promise<void> => {
  for (const theme of ['light', 'dark', 'midnight'] as const) {
    await page.evaluate((chosen) => {
      document.documentElement.dataset['theme'] = chosen;
    }, theme);
    await look();
  }
};

test('asked for and given up by the keys alone, and the focus is never lost', async ({
  newcomer,
}) => {
  const person = await newcomer('address-keys');
  const page = await person.page();
  const sent = await standIn(page, person.api);
  await page.goto('/account');
  const change = page.getByRole('button', { name: 'Change the email address…' });
  await expect(change).toBeVisible();
  await tabTo(page, change);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change your email address' });
  await expect(dialog.getByLabel('New address')).toBeFocused();
  await page.keyboard.type('nursen@new.example.test');
  await page.keyboard.press('Tab');
  await page.keyboard.type('uzun bir parola 7');
  // The form is sent by Enter, though its button stands outside it.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([{ email: 'nursen@new.example.test', password: 'uzun bir parola 7' }]);

  const again = page.getByRole('button', { name: 'Send a new link…' });
  await expect(again).toBeFocused();
  await expect(page.getByText('nursen@new.example.test', { exact: true })).toBeVisible();
  // On a phone the buttons are a finger tall.
  if (isNarrow(page)) expect((await again.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Give the change up' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(change).toBeFocused();
  expect(sent).toHaveLength(2);
});

for (const width of [1440, 390] as const) {
  test(`in Turkish at ${String(width)} px, the change that waits and the link’s page pass the audit in every theme @look`, async ({
    newcomer,
    expectNoAxe,
  }) => {
    const person = await newcomer('address-look', 'Nurşen Karaağaçlıoğlu Yıldırımoğlu');
    const page = await person.page();
    await page.setViewportSize({ width, height: 900 });
    await inTurkish(page);
    await standIn(page, person.api, LONG);
    await page.goto('/account');
    const box = page.getByRole('group', { name: 'Onay bekleyen adres değişikliği' });
    await expect(box.getByText(LONG)).toBeVisible();
    await expect(box.getByText('Onay bekliyor')).toBeVisible();
    await expectInsideTheWindow(page);
    await inEachTheme(page, async () => {
      await expectNoAxe(box);
    });

    await box.getByRole('button', { name: 'Yeni bağlantı gönder…' }).click();
    const dialog = page.getByRole('dialog', { name: 'E-posta adresinizi değiştirin' });
    await expect(dialog.getByLabel('Yeni adres')).toHaveValue(LONG);
    await inEachTheme(page, async () => {
      await expectNoAxe(dialog);
    });

    await page.route('**/api/auth/email-change/preview', (route) =>
      route.fulfill({ json: { email: LONG, currentEmail: OLD, signsIn: true } }),
    );
    await page.goto(`/sign-in/address#${TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Yeni adresiniz bu mu?' })).toBeVisible();
    await expect(page.getByText(LONG, { exact: true })).toBeVisible();
    await expectInsideTheWindow(page);
    await inEachTheme(page, async () => {
      await expectNoAxe(page.locator('body'));
    });

    await page.route('**/api/auth/email-change/preview', (route) =>
      route.fulfill({ status: 403, json: SESSION_NEEDED }),
    );
    await page.goto('/account');
    await page.goto(`/sign-in/address#${TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Önce oturum açın' })).toBeVisible();
    await expect(page.getByText(LONG)).toHaveCount(0);
    await expect(page.getByText(OLD)).toHaveCount(0);
    await expectInsideTheWindow(page);
    await inEachTheme(page, async () => {
      await expectNoAxe(page.locator('body'));
    });
  });
}

test('the letter’s link: the token leaves the address, and the button alone uses it', async ({
  newcomer,
}) => {
  const page = await (await newcomer('address-link')).page();
  const used: unknown[] = [];
  await page.route('**/api/auth/email-change/preview', (route) =>
    route.fulfill({ json: { email: LONG, currentEmail: OLD, signsIn: true } }),
  );
  await page.route('**/api/auth/email-change/confirm', async (route) => {
    used.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await page.goto(`/sign-in/address#${TOKEN}`);
  await expect(page).toHaveURL(/\/sign-in\/address$/);
  await expect(page.getByText(LONG, { exact: true })).toBeVisible();
  await expect(page.getByText(`${OLD} no longer works`)).toBeVisible();
  expect(used).toEqual([]);
  await page.getByRole('button', { name: 'Change my address' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Your address was changed' })).toBeVisible();
  expect(used).toEqual([{ token: TOKEN }]);
  await expect(page.getByRole('button', { name: 'Back to Purlay' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/sign-in/);
});

test('the letter’s link with nobody signed in: to sign in first, and nothing named', async ({
  page,
}) => {
  await page.route('**/api/auth/email-change/preview', (route) =>
    route.fulfill({ status: 403, json: SESSION_NEEDED }),
  );
  await page.goto(`/sign-in/address#${TOKEN}`);
  await expect(page.getByRole('heading', { name: 'Sign in first' })).toBeVisible();
  await expect(page.getByText('It has not been used.')).toBeVisible();
  const toSignIn = page.getByRole('button', { name: 'Go to sign in' });
  await expect(toSignIn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a link the server does not know says so, and leads to the account’s page', async ({
  newcomer,
}) => {
  const page = await (await newcomer('address-gone')).page();
  // The suite's own server answers: it made no such link.
  await page.goto(`/sign-in/address#${TOKEN}`);
  await expect(page.getByRole('heading', { name: 'This link is no longer valid' })).toBeVisible();
  await page.getByRole('button', { name: 'Go to the account page' }).click();
  await expect(page).toHaveURL(/\/account$/);
});
