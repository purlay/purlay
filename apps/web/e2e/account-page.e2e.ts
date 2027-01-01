/**
 * The page of one's account (D-562), as a browser draws it: the ways in and the places signed in with long Turkish names, in
 * the three themes, with nothing out of the window's side; and the password changed from its row by the keys alone.
 *
 * What the server would say of an account with every way in is stood in for, so the page is full; who may do what, and what is
 * written when somebody signs in, are the API's own tests (`last-sign-in.integration.test.ts`).
 */
import type { DeviceSessionList, MySignIn } from '@purlay/types';
import type { Page } from '@playwright/test';
import { expect, tabTo, test } from './fixtures';
import { isNarrow } from './support';

const LINKED = { removable: true, leavesOnlyEmailLink: false } as const;

const WAYS_IN: MySignIn = {
  email: 'sukru.can.gokceoglu.yildirimoglu@tasarim-atolyesi.example.test',
  emailLinks: true,
  emailLastSignInAt: '2026-10-14T08:00:00.000Z',
  hasPassword: true,
  canSetPassword: false,
  passwordSignIn: true,
  passwordChosenAt: '2026-11-12T08:00:00.000Z',
  passwordLastSignInAt: '2026-12-19T18:04:00.000Z',
  google: true,
  github: { login: 'sukru-can-gokceoglu-yildirimoglu-ist' },
  oidc: false,
  linked: [
    { ...LINKED, provider: 'google', linkedAt: '2026-11-18T08:00:00.000Z' },
    {
      ...LINKED,
      provider: 'github',
      linkedAt: '2026-06-18T08:00:00.000Z',
      lastSignInAt: '2026-12-08T08:00:00.000Z',
    },
  ],
  twoFactor: true,
  twoFactorRequired: false,
  backupCodesLeft: 2,
};

const SESSION = {
  kind: 'browser',
  name: null,
  expiresAt: '2027-02-01T08:00:00.000Z',
  current: false,
} as const;

const SESSIONS: DeviceSessionList = {
  data: [
    {
      ...SESSION,
      id: '0199a000-0000-7000-8000-000000000001',
      openedBy: 'password',
      createdAt: '2026-12-19T18:04:00.000Z',
      lastUsedAt: '2026-12-30T10:00:00.000Z',
      current: true,
    },
    {
      ...SESSION,
      id: '0199a000-0000-7000-8000-000000000002',
      kind: 'native',
      name: 'Şükrü Can Gökçeoğlu Yıldırımoğlu’nun iş için kullandığı MacBook Pro',
      createdAt: '2026-12-01T07:30:00.000Z',
      lastUsedAt: '2026-12-29T15:00:00.000Z',
    },
    {
      ...SESSION,
      id: '0199a000-0000-7000-8000-000000000003',
      openedBy: 'github',
      createdAt: '2026-12-08T08:00:00.000Z',
      lastUsedAt: '2026-12-10T09:00:00.000Z',
    },
  ],
};

const standIn = async (page: Page): Promise<void> => {
  await page.route('**/api/me/sign-in', (route) => route.fulfill({ json: WAYS_IN }));
  await page.route('**/api/me/sessions', (route) => route.fulfill({ json: SESSIONS }));
};

for (const width of [1440, 390] as const) {
  test(`in Turkish at ${String(width)} px, long names are whole and every theme passes the audit @look`, async ({
    newcomer,
    expectNoAxe,
  }) => {
    const person = await newcomer('reads-account', 'Şükrü Can Gökçeoğlu Yıldırımoğlu');
    const page = await person.page();
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    await standIn(page);
    await page.goto('/account');
    const ways = page.getByRole('region', { name: 'Nasıl oturum açıyorsunuz' });
    await expect(ways.getByRole('listitem')).toHaveCount(4);
    await expect(ways.getByText(WAYS_IN.email)).toBeVisible();
    const places = page.getByRole('region', { name: 'Oturum açık olan yerler' });
    await expect(places.getByText(/^Parolayla açıldı, 19 Ara 2026/)).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // A row's words and its button never lie over each other, and no word is cut.
    const broken = await page.getByRole('main').evaluate((main) =>
      [...main.querySelectorAll('li')].flatMap((row) => {
        const button = row.querySelector('button')?.getBoundingClientRect();
        return [...row.querySelectorAll('span')]
          .filter((words) => {
            const box = words.getBoundingClientRect();
            const over =
              button !== undefined &&
              words.closest('button') === null &&
              box.right > button.left &&
              box.left < button.right &&
              box.bottom > button.top &&
              box.top < button.bottom;
            return over || words.scrollWidth > words.clientWidth + 1;
          })
          .filter((words) => getComputedStyle(words).display !== 'inline')
          .map((words) => words.textContent);
      }),
    );
    expect(broken).toEqual([]);

    for (const theme of ['light', 'dark', 'midnight'] as const) {
      await page.evaluate((chosen) => {
        document.documentElement.dataset['theme'] = chosen;
      }, theme);
      await expectNoAxe(page.getByRole('main'));
    }
  });
}

test('the password is changed from its row by the keys alone, and the focus comes back to it', async ({
  newcomer,
}) => {
  const person = await newcomer('keys-account');
  const page = await person.page();
  if (isNarrow(page)) await page.setViewportSize({ width: 390, height: 844 });
  await standIn(page);
  await page.goto('/account');
  const change = page.getByRole('button', { name: 'Change password…' });
  await expect(change).toBeVisible();
  await tabTo(page, change);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change password' });
  await expect(dialog.getByLabel('Current password')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(change).toBeFocused();
  // On a phone the button is a finger tall.
  if (isNarrow(page)) expect((await change.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});
