/**
 * A menu opened by the keys on a row scrolled out of sight opens on the screen (#2794): the key brings the row into view and
 * the menu stands by it. The rows are a sidebar's channel and the List's item, the two kinds of menu with no button.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, populate } from './projects-world';
import { isNarrow, shellReady, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['carol'], per: 'file' } });

/** Low enough that what a list holds runs past it. */
const LOW = 360;

/** The window made low, the element focused, and the box it scrolls in moved until none of it is seen. */
const focusOutOfSight = async (element: Locator): Promise<void> => {
  await element.focus();
  await element.evaluate((node) => {
    let box = node.parentElement;
    while (
      box !== null &&
      !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))
    )
      box = box.parentElement;
    if (box === null) throw new Error('nothing round the row scrolls');
    // To the far end: a row near the top ends well above what is seen, so a menu under it has no part on the screen.
    box.scrollTop = box.scrollHeight;
  });
  await expect(element).toBeFocused();
  await expect(element).not.toBeInViewport();
};

const opensOnScreen = async (page: Page, element: Locator): Promise<void> => {
  for (const key of ['Shift+F10', 'ContextMenu']) {
    await focusOutOfSight(element);
    // The page's keyboard: `locator.press` would focus it first.
    await page.keyboard.press(key);
    const first = page.getByRole('menu').getByRole('menuitem').first();
    await expect(first, key).toBeInViewport();
    await expect(element, key).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
};

test.describe('a menu opened by the keys on a row out of sight (#2794)', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the keys walk these at a desk');
  });

  test('a channel of the sidebar @look', async ({ page, signIn, room }) => {
    // Enough of them that the first can be scrolled far out of sight.
    const opened = await room({ members: ['dogancan'] });
    for (let n = 1; n < 20; n++) await room({ members: ['dogancan'] });
    await page.setViewportSize({ width: 1280, height: LOW });
    await signIn();
    await page.goto(opened.path);
    await shellReady(page);
    // Hidden ones too: an open menu takes the page from the accessibility tree.
    const row = page
      .getByRole('navigation', { name: 'Channels', exact: true, includeHidden: true })
      .getByRole('link', { includeHidden: true })
      .first();
    await opensOnScreen(page, row);
  });

  test('an item of the List @look', async ({ page, signIn, api, tenant }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Görünüm'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    for (let n = 0; n < 20; n++)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Sayım ${String(n)}`, {
        parentId: made.stages[1]?.id,
      });
    await page.setViewportSize({ width: 1280, height: LOW });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await opensOnScreen(page, itemRow(page, 'Raf sistemi kurulumu — Iğdır').first());
  });
});
