/**
 * A first password after a letter (D-540), in a browser: the card asks for the letter, the link's token is out of the address
 * before anything is drawn, and only the button sends the password. The letter itself, and who may, are the API's own tests
 * (`first-password-letter.integration.test.ts`).
 */
import type { MySignIn } from '@purlay/types';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TOKEN = 'a'.repeat(64);
const PASSWORD = 'uzun bir parola cümlesi 7';

/** The suite's server sends no mail, so it offers nobody a letter: what it would say of an account GitHub made is stood in for. */
const madeByGitHub = async (page: Page, now: Partial<MySignIn> = {}): Promise<void> => {
  await page.route('**/api/me/sign-in', async (route) => {
    const response = await route.fetch();
    const said = (await response.json()) as MySignIn;
    await route.fulfill({
      response,
      json: {
        ...said,
        hasPassword: false,
        canSetPassword: false,
        passwordAfterLetter: true,
        emailLinks: false,
        github: { login: 'deniz-kaya' },
        ...now,
      },
    });
  });
};

test('the card asks for the letter, and its link takes the password', async ({ newcomer }) => {
  const person = await newcomer('first-password');
  const page = await person.page();
  await madeByGitHub(page);
  let letters = 0;
  await page.route('**/api/me/password/letter', async (route) => {
    letters += 1;
    await route.fulfill({ status: 204 });
  });
  const sent: unknown[] = [];
  await page.route('**/api/me/password', async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });

  await page.goto('/account');
  const card = page.getByRole('region', { name: 'Set a password' });
  await card.getByRole('button', { name: 'Email me a link' }).click();
  await expect(card.getByRole('status')).toContainText('A link is on its way to');
  expect(letters).toBe(1);

  await page.goto(`/sign-in/first-password#${TOKEN}`);
  await expect(page).toHaveURL(/\/sign-in\/first-password$/);
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByLabel('Type it again').fill(PASSWORD);
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page.getByRole('heading', { name: 'Your password is set' })).toBeVisible();
  expect(sent).toEqual([{ password: PASSWORD, proof: TOKEN }]);
  await page.getByRole('button', { name: 'Go to your account' }).click();
  await expect(page).toHaveURL(/\/account$/);
});

test('without a session the link says to sign in, and is not used', async ({ page }) => {
  await page.goto(`/sign-in/first-password#${TOKEN}`);
  await expect(page.getByRole('heading', { name: 'Sign in first' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\/first-password$/);
  await page.getByRole('button', { name: 'Go to sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
