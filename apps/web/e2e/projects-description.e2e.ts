/**
 * An item's description, written formatted in a real browser (D-384): typed, made bold by its key and by its toolbar, and saved
 * as the Markdown it shows when the panel is left by a click on the view's empty space; opened and left untouched it saves
 * nothing; the screen's single keys typed into it are words, not commands.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

test.describe('an item’s description, written formatted', () => {
  test('typed, made bold by ⌘B and by its toolbar, saved as Markdown when a click outside closes the panel', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'a click outside the panel needs the view beside it');
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Biçimli açıklama');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Vitrin camı', {
      parentId: made.stages[0]?.id,
    });
    await signIn();
    const patches: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes(`/work-items/${task.id}`))
        patches.push(request.postDataJSON());
    });

    // Opened and left untouched: nothing is saved.
    await page.goto(`${made.path}?item=${task.id}`);
    await projectReady(page, name);
    const panel = panelOf(page);
    const description = panel.getByRole('textbox', { name: 'Description' });
    await expect(description).toHaveAttribute('contenteditable', 'true');
    await description.click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    expect(patches).toEqual([]);

    await page.goto(`${made.path}?item=${task.id}`);
    await expect(description).toHaveAttribute('contenteditable', 'true');
    await description.click();
    // The screen's single keys are words here.
    await page.keyboard.type('jk d c 1 ');
    await expect(panel).toBeVisible();
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type('kalın');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type(' ve ');
    await panel.getByRole('toolbar').getByRole('button', { name: 'Italic' }).click();
    await page.keyboard.type('eğik');
    await expect(description.locator('strong')).toHaveText('kalın');
    await expect(description.locator('em')).toHaveText('eğik');

    // A click on the view's empty space closes the panel and saves what was written.
    const main = page.getByRole('main');
    const box = await main.boundingBox();
    if (box === null) throw new Error('no main');
    await page.mouse.click(box.x + box.width / 4, box.y + box.height - 8);
    await expect(panel).toBeHidden();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).toMatchObject({ body: 'jk d c 1 **kalın** ve _eğik_' });
  });
});
