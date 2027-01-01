/**
 * Item templates, end to end (D-516): an item with what is under it is kept as a template from its own menu, New item starts from it
 * in its menu and in its window, by the pointer, by a finger and by the keyboard alone, and a make whose answer was lost is made
 * once. The project's own window orders them by the keyboard, says what somebody else changed, and deletes one. Each test makes its own project through the API, and what the page says is held against the server's snapshot.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ItemTemplate, type ItemTemplates } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, snapshotOf, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const RELEASE = 'Sürüm çıkar';
const UNDER = ['Dalı kes', 'İmzala', 'Yayınla'] as const;

interface Kept {
  readonly made: MadeProject;
  readonly releaseId: string;
}

/** A project with a release and the three items under it. */
const aRelease = async (owner: ApiClient, tenant: Tenant, name: string): Promise<Kept> => {
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const release = await addItem(owner, tenant.workspaceId, made.detail.id, RELEASE, {
    parentId: made.stages[0]?.id,
    priority: 'high',
  });
  for (const title of UNDER)
    await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: release.id });
  return { made, releaseId: release.id };
};

const keep = (owner: ApiClient, tenant: Tenant, kept: Kept, name: string): Promise<ItemTemplate> =>
  owner.post<ItemTemplate>(templateAt(tenant, kept), {
    id: messageId(wallClock()),
    name,
    fromItemId: kept.releaseId,
  });

const templateAt = (tenant: Tenant, { made }: Kept, templateId = ''): string =>
  `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/item-templates${templateId === '' ? '' : `/${templateId}`}`;

const templatesNow = async (
  owner: ApiClient,
  tenant: Tenant,
  kept: Kept,
): Promise<ItemTemplates['templates']> =>
  (await owner.get<ItemTemplates>(templateAt(tenant, kept))).templates;

/** The project's Item templates window, opened from its actions. */
const templatesOf = async (page: Page): Promise<Locator> => {
  await page.getByRole('main').getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('menuitem', { name: 'Item templates…' }).click();
  return page.getByRole('dialog', { name: 'Item templates' });
};

/** How many of the project's items are called this. */
const countOf = async (
  owner: ApiClient,
  tenant: Tenant,
  { made }: Kept,
  title: string,
): Promise<number> =>
  (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).filter(
    (item) => item.title === title,
  ).length;

const newItem = (page: Page): Locator =>
  page.getByRole('main').getByRole('group', { name: 'New item' });
const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

/** Every line of a template's words in sight, across, in the window's own width. */
const fitsAcross = (dialog: Locator): Promise<boolean> =>
  dialog.evaluate((element) => element.scrollWidth <= element.clientWidth);

/** The name of the control with the focus, where the dialog's row of buttons covers some of it. */
const hiddenUnderFoot = (dialog: Element): string | null => {
  const focused = document.activeElement;
  const foot = dialog.querySelector('[data-sheet-buttons]');
  if (focused === null || foot === null || foot.contains(focused) || !dialog.contains(focused))
    return null;
  const covered = focused.getBoundingClientRect().bottom > foot.getBoundingClientRect().top + 1;
  return covered ? (focused.getAttribute('aria-label') ?? focused.textContent) : null;
};

test.describe('item templates', () => {
  test('an item kept as a template from its menu starts the next one with all that is under it @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Şablonlu');
    const kept = await aRelease(owner, tenant, name);
    await signIn();
    await page.goto(`${kept.made.path}?item=${kept.releaseId}`);
    const panel = page.locator('[data-item-panel]');
    await expect(panel.getByText(RELEASE).first()).toBeVisible();
    await panel.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Save as a template…' }).click();
    const saving = page.getByRole('dialog', { name: 'Save as a template' });
    await expect(saving.getByRole('textbox', { name: 'Template name' })).toHaveValue(RELEASE);
    await expect(saving.getByRole('listitem')).toHaveText([
      'Title, type, status, and priority',
      '3 sub-items',
    ]);
    await expectNoAxe(saving);
    await saving.getByRole('textbox', { name: 'Template name' }).fill('Sürüm');
    await saving.getByRole('button', { name: 'Save template' }).click();
    await expect(toasts(page)).toContainText('“Sürüm” is saved as a template');
    await expect(saving).toBeHidden();

    await page.goto(kept.made.path);
    await projectReady(page, name);
    await newItem(page).getByRole('button').last().click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Sürüm' })).toContainText('3 sub-items');
    await expectNoAxe(menu);
    await menu.getByRole('menuitem', { name: 'Sürüm' }).click();
    const making = page.getByRole('dialog', { name: 'New item' });
    await expect(making.getByRole('textbox', { name: 'Title' })).toHaveValue(RELEASE);
    // What the window has no field for is in sight before Create is pressed, on a phone too.
    await expect(making.getByText('Also from the template: 3 sub-items')).toBeInViewport();
    await expect.poll(() => fitsAcross(making)).toBe(true);
    await expectNoAxe(making);
    await making.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(toasts(page)).toContainText('and 3 sub-items added');
    for (const title of [RELEASE, ...UNDER])
      await expect.poll(() => countOf(owner, tenant, kept, title)).toBe(2);
  });

  test('by the keyboard alone: a template is found by its first letter, fills the window, and gives the focus back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Klavyeyle');
    const kept = await aRelease(owner, tenant, name);
    for (const each of ['Hata kaydı', 'Müşteri görüşmesi', 'Sürüm'])
      await keep(owner, tenant, kept, each);
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    const main = newItem(page).getByRole('button').first();
    await main.focus();
    await page.keyboard.press('Enter');
    const making = page.getByRole('dialog', { name: 'New item' });
    const title = making.getByRole('textbox', { name: 'Title' });
    await expect(title).toBeFocused();
    await page.keyboard.type('Benim başlığım');
    const choice = making.getByRole('button', { name: 'Use a template' });
    await choice.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemradio', { name: 'No template' })).toBeFocused();
    await page.keyboard.press('s');
    await expect(page.getByRole('menuitemradio', { name: 'Sürüm' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(making.getByRole('button', { name: 'Template: Sürüm' })).toBeFocused();
    await expect(making.getByRole('status').first()).toContainText(
      'The fields are filled from “Sürüm”.',
    );
    // What the person wrote is theirs; what they did not is the template's.
    await expect(title).toHaveValue('Benim başlığım');
    await expect(making.getByRole('button', { name: 'Priority: High' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(making).toBeHidden();
    await expect(main).toBeFocused();
  });

  test('a template chosen in New item’s menu by the keys: Escape gives the focus back to the menu’s button, and no draft stays', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Odakla');
    const kept = await aRelease(owner, tenant, name);
    await keep(owner, tenant, kept, 'Sürüm');
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    const more = newItem(page).getByRole('button').last();
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('s');
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: 'Sürüm' })).toBeFocused();
    await page.keyboard.press('Enter');
    const making = page.getByRole('dialog', { name: 'New item' });
    await expect(making.getByRole('textbox', { name: 'Title' })).toHaveValue(RELEASE);
    await page.keyboard.press('Escape');
    await expect(making).toBeHidden();
    await expect(more).toBeFocused();
    await newItem(page).getByRole('button').first().click();
    await expect(making.getByRole('textbox', { name: 'Title' })).toHaveValue('');
    await expect(making.getByRole('button', { name: 'Use a template' })).toBeVisible();
  });

  test('a make whose answer was lost, sent again, is made once', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Yanıtsız');
    const kept = await aRelease(owner, tenant, name);
    await keep(owner, tenant, kept, 'Sürüm');
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    await page.route(
      '**/item-templates/*/items',
      async (route) => {
        await route.fetch();
        await route.abort('connectionreset');
      },
      { times: 1 },
    );
    await newItem(page).getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'Sürüm' }).click();
    const making = page.getByRole('dialog', { name: 'New item' });
    await expect(making.getByRole('textbox', { name: 'Title' })).toHaveValue(RELEASE);
    const create = making.getByRole('button', { name: 'Create', exact: true });
    await create.click();
    await expect.poll(() => countOf(owner, tenant, kept, RELEASE)).toBe(2);
    await expect(create).toHaveAttribute('data-phase', 'failed');
    await expect(making.getByRole('textbox', { name: 'Title' })).toHaveValue(RELEASE);
    await create.click();
    await expect(toasts(page)).toContainText('and 3 sub-items added');
    await expect(making).toBeHidden();
    for (const title of [RELEASE, ...UNDER])
      expect(await countOf(owner, tenant, kept, title)).toBe(2);
  });

  test('the project’s own window orders its templates by the keyboard, and one is replaced and deleted there @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Düzenli');
    const kept = await aRelease(owner, tenant, name);
    for (const each of ['Hata kaydı', 'Müşteri görüşmesi', 'Sürüm'])
      await keep(owner, tenant, kept, each);
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    const dialog = await templatesOf(page);
    const rows = dialog.locator('[data-window-row]');
    await expect(rows).toContainText(['Hata kaydı', 'Müşteri görüşmesi', 'Sürüm']);
    await expectNoAxe(dialog);
    const use = dialog.getByRole('button', { name: 'Use “Sürüm”' });
    await use.focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(rows).toContainText(['Hata kaydı', 'Sürüm', 'Müşteri görüşmesi']);
    await expect(dialog.getByText('“Sürüm” moved to place 2 of 3')).toBeAttached();
    await expect(use).toBeFocused();
    await expect
      .poll(async () => (await templatesNow(owner, tenant, kept)).map((each) => each.name))
      .toEqual(['Hata kaydı', 'Sürüm', 'Müşteri görüşmesi']);

    await dialog.getByRole('button', { name: 'Actions for “Hata kaydı”' }).click();
    await page.getByRole('menuitem', { name: 'Replace with an item…' }).click();
    const picker = page.getByRole('listbox', { name: 'Item to replace “Hata kaydı” with' });
    await picker.getByRole('option', { name: 'İmzala' }).click();
    const replacing = page.getByRole('dialog', { name: 'Replace “Hata kaydı”?' });
    await expect(replacing.getByText('What goes')).toBeVisible();
    await expect(replacing.getByText('What comes in its place')).toBeVisible();
    await expectNoAxe(replacing);
    await replacing.getByRole('button', { name: 'Replace template' }).click();
    await expect(replacing).toBeHidden();
    await expect.poll(async () => (await templatesNow(owner, tenant, kept))[0]?.itemsUnder).toBe(0);

    await dialog.getByRole('button', { name: 'Actions for “Hata kaydı”' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const asked = page.getByRole('dialog', { name: 'Delete this template?' });
    await asked.getByRole('button', { name: 'Delete template' }).click();
    await expect(rows).toHaveCount(2);
    await expect(dialog.getByRole('heading', { name: 'Item templates' })).toBeFocused();
    expect((await templatesNow(owner, tenant, kept)).map((each) => each.name)).toEqual([
      'Sürüm',
      'Müşteri görüşmesi',
    ]);
  });

  test('somebody else’s change of a template being edited is said, and what was typed stays, saved or not @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('İki kişi');
    const kept = await aRelease(owner, tenant, name);
    const sürüm = await keep(owner, tenant, kept, 'Sürüm');
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    // A page beside it in the browser's history, for its arrows to go to.
    await page.getByRole('main').getByRole('link', { name: 'Projects' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeHidden();
    await page.goBack();
    await projectReady(page, name);
    const dialog = await templatesOf(page);
    await dialog.getByRole('button', { name: 'Actions for “Sürüm”' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const editing = page.getByRole('dialog', { name: 'Edit template' });
    const nameField = editing.getByRole('textbox', { name: 'Template name' });
    await expect(nameField).toHaveValue('Sürüm');
    await expectNoAxe(editing);
    await nameField.fill('Benim adım');
    // The browser takes the project's page away, and the window with it.
    await page.goForward();
    await expect(editing).toBeHidden();
    await page.goBack();
    await projectReady(page, name);
    const again = await templatesOf(page);
    await again.getByRole('button', { name: 'Actions for “Sürüm”' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(editing.getByText('The draft you closed is back')).toBeVisible();
    await expect(nameField).toHaveValue('Benim adım');
    await owner.patch(templateAt(tenant, kept, sürüm.id), {
      name: 'Onların adı',
      expectedUpdatedAt: sürüm.updatedAt,
    });
    await editing.getByRole('button', { name: 'Save template' }).click();
    await expect(editing.getByText('What you wrote is still here')).toBeVisible();
    await expect(nameField).toHaveValue('Benim adım');
    await expect(editing.getByText('Changed meanwhile: Template name.')).toBeVisible();
    await expectNoAxe(editing);
    await editing.getByRole('button', { name: 'Save template' }).click();
    await expect(page.getByRole('dialog', { name: 'Item templates' })).toContainText('Benim adım');
    expect((await templatesNow(owner, tenant, kept)).map((each) => each.name)).toEqual([
      'Benim adım',
    ]);
  });

  test('a press in a text beside the pinned buttons moves nothing under the pointer, in this window and in New item', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Basış');
    const kept = await aRelease(owner, tenant, name);
    await keep(owner, tenant, kept, 'Sürüm');
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);

    const staysUnderThePointer = async (dialog: Locator, width: number): Promise<void> => {
      const field = dialog.getByRole('textbox', { name: 'Description' });
      const foot = dialog.locator('[data-sheet-buttons]');
      // The first height that leaves some of the description behind the buttons.
      const beside = async (height: number): Promise<{ x: number; y: number }> => {
        await page.setViewportSize({ width, height });
        await dialog.evaluate((element) => {
          element.scrollTop = 0;
        });
        const text = await field.boundingBox();
        const buttons = await foot.boundingBox();
        if (text === null || buttons === null || height < 200) throw new Error('never beside');
        return text.y + text.height > buttons.y + 8 && text.y < buttons.y - 16
          ? { x: text.x + 40, y: buttons.y - 6 }
          : await beside(height - 20);
      };
      const press = await beside(700);
      await page.mouse.move(press.x, press.y);
      await page.mouse.down();
      await expect(field).toBeFocused();
      expect(await dialog.evaluate((element) => element.scrollTop)).toBe(0);
      await page.mouse.up();
      await expect(dialog.locator('[contenteditable="true"]')).toBeFocused();
      expect(await dialog.evaluate((element) => element.scrollTop)).toBe(0);
      await page.setViewportSize({ width: 1440, height: 900 });
    };

    await templatesOf(page);
    await page.getByRole('button', { name: 'Actions for “Sürüm”' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    const editing = page.getByRole('dialog', { name: 'Edit template' });
    await staysUnderThePointer(editing, 1440);
    await page.keyboard.press('Escape');
    await expect(editing).toBeHidden();
    await newItem(page).getByRole('button', { name: 'New item' }).click();
    // New item's buttons are pinned in a phone's width.
    await staysUnderThePointer(page.getByRole('dialog', { name: 'New item' }), 390);
  });

  test('the list of items to choose from stays inside a phone’s screen, however long a title is', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Uzunad');
    const kept = await aRelease(owner, tenant, name);
    const long = 'Yeni müşteri kurulumunda yapılacakların hepsi, baştan sona sırasıyla '.repeat(2);
    await addItem(owner, tenant.workspaceId, kept.made.detail.id, long.trim());
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      const dialog = await templatesOf(page);
      await dialog.getByRole('button', { name: 'New from an item' }).click();
      const card = page.getByRole('dialog', { name: 'Item to make a template from' });
      await expect(card.getByRole('option', { name: long.trim() })).toBeVisible();
      await expect
        .poll(async () => {
          const box = await card.boundingBox();
          return box !== null && box.x >= 0 && box.x + box.width <= width;
        })
        .toBe(true);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });

  test('what the keyboard reaches in a long window is never behind its buttons', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Uzun');
    const kept = await aRelease(owner, tenant, name);
    for (let n = 1; n <= 20; n += 1) await keep(owner, tenant, kept, `Şablon ${String(n)}`);
    await signIn();
    await page.goto(kept.made.path);
    await projectReady(page, name);
    const dialog = await templatesOf(page);
    await expect(dialog.locator('[data-window-row]')).toHaveCount(20);
    // A desk, and the same at 400 per cent.
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 360, height: 225 },
    ]) {
      await page.setViewportSize(viewport);
      await dialog.getByRole('button', { name: 'Close', exact: true }).last().focus();
      for (let n = 0; n < 40; n += 1) {
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate(hiddenUnderFoot)).toBeNull();
      }
    }
  });
});
