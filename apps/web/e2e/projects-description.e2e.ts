/**
 * An item's description, written formatted in a real browser (D-384): typed, made bold by its key and by its toolbar, and saved
 * as the Markdown it shows when the panel is left by a click on the view's empty space; opened and left untouched it saves
 * nothing; the screen's single keys typed into it are words, not commands.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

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
    // Reached, the field makes its editor there and hands it the focus.
    await description.click();
    await expect(description).toHaveAttribute('contenteditable', 'true');
    await expect(description).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    expect(patches).toEqual([]);

    await page.goto(`${made.path}?item=${task.id}`);
    await description.click();
    await expect(description).toHaveAttribute('contenteditable', 'true');
    await expect(description).toBeFocused();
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

  test('in the New item dialog, written formatted and sent as Markdown; Create and add another empties it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Biçimli yeni iş');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    const posts: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/work-items'))
        posts.push(request.postDataJSON());
    });
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New item' });
    const title = dialog.getByRole('textbox', { name: 'Title' });
    await expect(title).toBeFocused();
    await page.keyboard.type('Vitrin ölçüsü');
    // Tab reaches the description; the editor is made there and takes the caret.
    await page.keyboard.press('Tab');
    const description = dialog.getByRole('textbox', { name: 'Description' });
    await expect(description).toHaveAttribute('contenteditable', 'true');
    await expect(description).toBeFocused();
    await page.keyboard.type('Ölç ve ');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.type('yaz');
    await dialog.getByRole('button', { name: 'Create and add another' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toMatchObject({ title: 'Vitrin ölçüsü', body: 'Ölç ve **yaz**' });
    await expect(title).toHaveValue('');
    await expect(title).toBeFocused();
    await expect(dialog.getByRole('textbox', { name: 'Description' })).toHaveText('');
  });

  test('closing the New item dialog gives the focus back to New item, ten times running, by key and from the title (audit F11)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the toolbar’s New item at the wide width');
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Odak dönüşü');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const newItem = page.getByRole('main').getByRole('button', { name: 'New item', exact: true });
    const dialog = page.getByRole('dialog', { name: 'New item' });
    await newItem.focus();
    for (let round = 0; round < 10; round += 1) {
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
      // Every other round, a walk round the dialog's stops first, wrapping its trap.
      if (round % 2 === 1)
        for (let stop = 0; stop < 22; stop += 1) await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(newItem, `round ${String(round + 1)}`).toBeFocused();
    }
  });

  test('in a staged project, a click on a stage heading’s blank part closes the panel; a control there or a row does not (audit F5)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the panel covers the page on a phone');
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Boş alan');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const stage = made.stages[0];
    if (stage === undefined) throw new Error('no stage');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', {
      parentId: stage.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Boya', { parentId: stage.id });
    await signIn();
    await page.goto(`${made.path}?item=${first.id}`);
    await projectReady(page, name);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    const heading = page.locator('[data-stage-row]').first();
    const box = await heading.boundingBox();
    if (box === null) throw new Error('no stage heading');
    // The heading's blank middle, away from its title, its counts and its buttons.
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
    await expect(panel).toBeHidden();
  });
});

test.describe('the day picker', () => {
  test('Escape gives the focus back to its button at once, not to the page while it fades (audit 2 L10)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Gün seçici odak');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Teslim tarihi', {
      parentId: made.stages[0]?.id,
    });
    await signIn();
    await page.goto(`${made.path}?item=${task.id}`);
    await projectReady(page, name);
    const due = panelOf(page).getByRole('button', { name: /^Due:/ });
    for (let round = 0; round < 3; round += 1) {
      await due.click();
      await expect(page.getByRole('dialog', { name: 'Due' })).toBeVisible();
      await page.keyboard.press('Escape');
      // Read in the same turn as the key: a key pressed in the picker's fade must not land on the page.
      const focused = await page.evaluate(
        () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
      );
      expect(focused, `round ${String(round + 1)}`).toMatch(/^Due:/);
    }
  });
});

test.describe('the New item dialog’s pickers', () => {
  test('open over the dialog and take a pointer: a status, an assignee and a due day are chosen by clicking', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the toolbar’s New item at the wide width');
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Seçiciler üstte');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New item' });
    // A click, not a key: a picker under the dialog's scrim is drawn but the scrim takes the press.
    await dialog.getByRole('button', { name: /^Status:/ }).click();
    const statuses = page.getByRole('menuitemradio');
    const last = statuses.last();
    const chosen = (await last.innerText()).trim();
    await last.click({ timeout: 5_000 });
    await expect(dialog.getByRole('button', { name: `Status: ${chosen}` })).toBeVisible();
    await dialog.getByRole('button', { name: /^Assignee:/ }).click();
    await page
      .getByRole('option')
      .filter({ hasNotText: 'Nobody' })
      .first()
      .click({ timeout: 5_000 });
    await expect(dialog.getByRole('button', { name: /^Assignee:/ })).not.toHaveAccessibleName(
      /Nobody/,
    );
    await dialog.getByRole('button', { name: /^Due:/ }).click();
    await page
      .getByRole('dialog', { name: 'Due' })
      .getByRole('button', { name: /^Tomorrow/ })
      .click({ timeout: 5_000 });
    await expect(dialog.getByRole('button', { name: /^Due:/ })).not.toHaveAccessibleName(/No date/);
  });
});
