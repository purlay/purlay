/**
 * Item templates, end to end (D-516): an item with what is under it is kept as a template from its own menu, New item starts from it
 * in its menu and in its window, by the pointer, by a finger and by the keyboard alone, and a make whose answer was lost is made
 * once. Each test makes its own project through the API, and what the page says is held against the server's snapshot.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ItemTemplate } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, snapshotOf, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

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

const keep = (
  owner: ApiClient,
  tenant: Tenant,
  { made, releaseId }: Kept,
  name: string,
): Promise<ItemTemplate> =>
  owner.post<ItemTemplate>(
    `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/item-templates`,
    { id: messageId(wallClock()), name, fromItemId: releaseId },
  );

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
});
