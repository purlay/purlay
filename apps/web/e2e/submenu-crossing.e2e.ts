/**
 * A submenu is still there for a pointer that goes to it in one step, whichever way it went before (#2273): a quick hand, or a page
 * that hears of the pointer seldom. At a desk the "+" of a List opens its submenu to the left; on a narrow window a submenu opens
 * over its own menu, just under its item.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor } from './fixtures';
import { makeProject } from './projects-world';
import { isNarrow, shellReady, uniqueName } from './support';

/** The middle of `part`, once the menu it is in has come to rest. */
const middleOf = async (part: Locator): Promise<{ readonly x: number; readonly y: number }> => {
  await part.evaluate(async (node) => {
    const motions = node.closest('[role="menu"]')?.getAnimations() ?? [];
    await Promise.all(motions.map(async (motion) => await motion.finished));
  });
  const box = await part.boundingBox();
  if (box === null) throw new Error('not drawn');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The page has drawn what the pointer's last event made of it: a submenu lost is closed in that event's own turn. */
const drawn = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

test('a submenu to the left is reached in one step after a move to the right', async ({
  newcomer,
}) => {
  const viewer = await newcomer('submenu');
  const made = await makeProject(viewer.api, await workspaceFor(viewer), uniqueName('Şube'));
  const page = await viewer.page();
  test.skip(isNarrow(page), 'the List’s "+" is a desk’s');
  await page.goto(made.path);
  await shellReady(page);
  await page.getByRole('button', { name: 'Add column' }).first().click();
  const item = page.getByRole('menuitem', { name: 'New field' });
  await item.click();
  const text = page.getByRole('menuitem', { name: /^Text/ });
  const [from, to] = [await middleOf(item), await middleOf(text)];
  expect(to.x).toBeLessThan(from.x);
  await page.mouse.move(from.x + 8, from.y);
  await page.mouse.move(to.x, to.y);
  await drawn(page);
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'New field' })).toBeVisible();
});

test('a submenu over its own menu is reached in one step to the left', async ({
  page,
  signIn,
  tenant,
  world,
}) => {
  test.skip(!isNarrow(page), 'a submenu opens over its menu where there is no room beside it');
  await page.setViewportSize({ width: 420, height: 800 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/c/${world.channels.api}`);
  await shellReady(page);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page
    .getByRole('button', { name: /account|menu/i })
    .last()
    .click();
  const item = page.getByRole('menuitem', { name: /^Theme/ });
  await item.click();
  const first = page.getByRole('menu').last().getByRole('menuitemradio').first();
  const [from, to] = [await middleOf(item), await middleOf(first)];
  await page.mouse.move(from.x - 8, from.y);
  await page.mouse.move(from.x - 60, to.y);
  await drawn(page);
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  await expect(first).toBeVisible();
});
