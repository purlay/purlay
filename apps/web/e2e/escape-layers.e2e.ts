/**
 * One Escape closes the newest layer that is open, whatever is still fading out over it (`ui/closing-layers.ts`, #2599): a tip, a
 * menu, a popover and a second window, each over a window. The fade is held by the test, never raced.
 */
import type { Locator, Page } from '@playwright/test';
import { holdClosing, letGo } from './closing';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { openNav, skipReleaseNotes } from './support';

const LAYERS = ':is([role="dialog"], [role="menu"], [role="tooltip"])';

const pageOf = async (
  newcomer: (name: string) => Promise<Newcomer>,
): Promise<{ readonly page: Page; readonly root: string }> => {
  const owner = await newcomer('escape-owner');
  const workspace = await workspaceFor(owner);
  const page = await owner.page();
  await skipReleaseNotes(page.context());
  // A desk's size in every project: on a phone the sidebar's overlay stays under a window, and no tip opens while it does.
  await page.setViewportSize({ width: 1440, height: 900 });
  return { page, root: `/w/${workspace.slug}` };
};

const openNewChannel = async (page: Page, root: string): Promise<Locator> => {
  await page.goto(root);
  // Its code comes late and asks for the focus: behind an open window that costs the window's tip.
  await expect(page.getByRole('textbox', { name: 'Message general' })).toBeFocused();
  const opener = (await openNav(page)).getByRole('button', { name: 'New channel' });
  await opener.focus();
  await opener.press('Enter');
  const form = page.getByRole('dialog', { name: 'New channel' });
  await expect(form.getByRole('textbox', { name: 'Name' })).toBeFocused();
  return form;
};

/** `over` fades, held, and `under` is open: one Escape closes it, and takes the fading one off the page. */
const expectOneEscapeCloses = async (page: Page, under: Locator, over: Locator): Promise<void> => {
  await expect(over).toHaveAttribute('data-state', 'closed');
  await expect(under).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expect(over).toHaveCount(0);
  await expect(under.and(page.locator('[data-state="open"]'))).toHaveCount(0);
  await letGo(page);
  await expect(under).toHaveCount(0);
};

test('a window closes while the tip of its Close, which the focus has left, still fades', async ({
  newcomer,
}) => {
  const { page, root } = await pageOf(newcomer);
  await holdClosing(page, LAYERS);
  const form = await openNewChannel(page, root);
  const tip = page.locator('[role="tooltip"]').filter({ hasText: 'Close' });
  await form.getByRole('button', { name: 'Close' }).focus();
  await expect(tip).toBeVisible();
  await form.getByRole('textbox', { name: 'Name' }).focus();
  await expectOneEscapeCloses(page, form, tip);
});

test('a window closes while the second window over it still fades', async ({ newcomer }) => {
  const { page, root } = await pageOf(newcomer);
  await holdClosing(page, LAYERS);
  await openNewChannel(page, root);
  await page.keyboard.press('ControlOrMeta+/');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  // By what is in them: a window under another has no name for a screen reader.
  const windowOf = (title: string): Locator =>
    page.locator('[role="dialog"]').filter({ has: page.locator('h2', { hasText: title }) });
  await page.keyboard.press('Escape');
  await expectOneEscapeCloses(page, windowOf('New channel'), windowOf('Keyboard shortcuts'));
});

test('a window closes while the popover over it still fades', async ({ newcomer }) => {
  const { page, root } = await pageOf(newcomer);
  await holdClosing(page, LAYERS);
  await page.goto(`${root}/projects/new`);
  const dialog = page.locator('[role="dialog"]').filter({ hasText: 'New project' });
  const opener = dialog.getByRole('button', { name: /^Start: / });
  await opener.focus();
  await opener.press('Enter');
  const picker = page.locator('[role="dialog"][aria-label="Start"]');
  await expect(picker).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expectOneEscapeCloses(page, dialog, picker);
});

test('on a phone the sidebar closes while the menu over it still fades', async ({ newcomer }) => {
  const { page, root } = await pageOf(newcomer);
  await page.setViewportSize({ width: 390, height: 844 });
  await holdClosing(page, LAYERS);
  await page.goto(root);
  // The workspace's address goes on to its channel, and going somewhere closes the sidebar.
  await expect(page.getByRole('textbox', { name: 'Message general' })).toBeVisible();
  const opener = (await openNav(page)).getByRole('button', { name: 'Sidebar options' });
  await opener.focus();
  await opener.press('Enter');
  const menu = page.locator('[role="menu"]');
  await expect(menu).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expectOneEscapeCloses(page, page.locator('[role="dialog"]'), menu);
});

test('with less motion too: two presses before the next frame close the tip, then its window', async ({
  newcomer,
}) => {
  const { page, root } = await pageOf(newcomer);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const form = await openNewChannel(page, root);
  await form.getByRole('button', { name: 'Close' }).focus();
  // Its tip alone: the tip of the button that opened the window may still be fading out.
  await expect(page.locator('[role="tooltip"]')).toHaveText(['Close']);
  // No frame comes between them: a fade of no length ends with the next one, and until then the tip is still a layer.
  const after = await page.evaluate(async () => {
    const stateOf = (role: string): string | null =>
      document.querySelector(`[role="${role}"]`)?.getAttribute('data-state') ?? null;
    const press = async (): Promise<{ tip: string | null; window: string | null }> => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      // React draws what a key changed in a microtask.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      return { tip: stateOf('tooltip'), window: stateOf('dialog') };
    };
    return [await press(), await press()];
  });
  expect(after).toEqual([
    { tip: 'closed', window: 'open' },
    { tip: null, window: 'closed' },
  ]);
  await expect(form).toHaveCount(0);
});
