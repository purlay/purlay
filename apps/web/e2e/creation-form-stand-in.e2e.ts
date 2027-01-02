/**
 * The creation form is loaded after the page, and what stands in for it is as tall as it (#3200): nothing under it
 * moves as it arrives, so a press made at that moment lands where it was aimed.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';

const FORM_CHUNK = '**/assets/create-workspace-*.js';
const PHONE_PX = 320;
const WIDE_PX = 1280;
/** A place may differ by a sub-pixel rounding, never by a line. */
const SAME_PLACE_PX = 1;

const LANGUAGES = [
  {
    locale: 'en-US',
    loading: 'Loading',
    account: 'Sessions & account',
    signOut: 'Sign out',
    openNav: 'Open navigation',
    switchWorkspace: 'Switch workspace',
    entry: 'Create workspace…',
    dialog: 'Create a workspace',
    submit: 'Create workspace',
  },
  {
    locale: 'tr-TR',
    loading: 'Yükleniyor',
    account: 'Oturumlar ve hesap',
    signOut: 'Oturumu kapat',
    openNav: 'Gezinmeyi aç',
    switchWorkspace: 'Çalışma alanını değiştir',
    entry: 'Çalışma alanı oluştur…',
    dialog: 'Çalışma alanı oluştur',
    submit: 'Çalışma alanı oluştur',
  },
] as const;

/** Keeps the form's chunk from arriving until it is let go. */
const holdForm = async (page: Page): Promise<() => void> => {
  let letGo = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(FORM_CHUNK, async (route) => {
    await held;
    await route.continue();
  });
  return letGo;
};

const placeOf = async (target: Locator): Promise<{ y: number; height: number }> => {
  const box = await target.boundingBox();
  if (box === null) throw new Error('nothing drawn to take the place of');
  return { y: box.y, height: box.height };
};

const expectSamePlace = (
  after: { y: number; height: number },
  before: { y: number; height: number },
): void => {
  const moved = (what: 'y' | 'height'): void => {
    expect(
      Math.abs(after[what] - before[what]),
      `${what} ${String(before[what])} → ${String(after[what])}`,
    ).toBeLessThanOrEqual(SAME_PLACE_PX);
  };
  moved('y');
  moved('height');
};

/** One sentence for a screen reader, and nothing to reach by Tab: a loading shape, not a form. */
const expectLoadingShape = async (status: Locator, sentence: string): Promise<void> => {
  await expect(status).toMatchAriaSnapshot(`- status: ${sentence}`);
  await expect(status.locator('input, button, a, [tabindex]')).toHaveCount(0);
};

for (const words of LANGUAGES) {
  for (const width of [PHONE_PX, WIDE_PX]) {
    test.describe(`${words.locale} at ${String(width)} px`, () => {
      test.use({ locale: words.locale, viewport: { width, height: 900 } });

      const signedIn = async (page: Page, person: Newcomer): Promise<void> => {
        const theirs = await person.page();
        await page.context().addCookies(await theirs.context().cookies());
      };

      test('the buttons under the form stay where they are as it arrives', async ({
        page,
        newcomer,
      }) => {
        await signedIn(page, await newcomer('stand-in-page'));
        const letGo = await holdForm(page);
        await page.goto('/');
        const status = page.getByRole('status').filter({ hasText: words.loading });
        const account = page.getByRole('button', { name: words.account, exact: true });
        const signOut = page.getByRole('button', { name: words.signOut, exact: true });
        await expect(status).toBeVisible();
        await expectLoadingShape(status, words.loading);
        const before = { account: await placeOf(account), signOut: await placeOf(signOut) };

        letGo();
        await expect(page.getByRole('button', { name: words.submit, exact: true })).toBeVisible();
        expectSamePlace(await placeOf(account), before.account);
        expectSamePlace(await placeOf(signOut), before.signOut);
      });

      test('the dialog keeps its height, and so its footer, as the form arrives', async ({
        page,
        newcomer,
      }) => {
        const person = await newcomer('stand-in-dialog');
        const workspace = await workspaceFor(person);
        await signedIn(page, person);
        const letGo = await holdForm(page);
        await page.goto(`/w/${workspace.slug}`);
        // The channel first: its arrival closes a drawer that was opened on the way to it.
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        if (width === PHONE_PX) {
          await page.getByRole('button', { name: words.openNav }).click();
        }
        await page.getByRole('button', { name: words.switchWorkspace }).click();
        await page.getByRole('menuitem', { name: words.entry }).click();
        const dialog = page.getByRole('dialog', { name: words.dialog });
        const status = dialog.getByRole('status').filter({ hasText: words.loading });
        await expect(status).toBeVisible();
        await expectLoadingShape(status, words.loading);
        const before = await placeOf(dialog);

        letGo();
        await expect(dialog.getByRole('button', { name: words.submit })).toBeVisible();
        expectSamePlace(await placeOf(dialog), before);
      });
    });
  }
}
