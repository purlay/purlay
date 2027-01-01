/**
 * The List's second grouping (D-542, #2286), end to end against the real API: chosen in the Group menu, kept in the address, over
 * a reload and in a saved view, let go by Reset and by its own grouping chosen as the first; its folds kept on the device; the
 * menu by the keys and on a phone; and axe with both levels drawn, both headings held and the menu open.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { uniqueName, type ApiClient, type Tenant } from './support';
import { addItem, makeProject, populate, projectReady, type MadeProject } from './projects-world';

test.use({ ownPeople: { per: 'file' } });

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const asked = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const headings = (page: Page, level: 1 | 2): Locator =>
  page.getByRole('main').locator(`[data-group-row][aria-level="${String(level)}"]`);
const groupButton = (page: Page): Locator =>
  page.getByRole('main').getByRole('button', { name: /^Group\b/ });
const subMenu = (page: Page): Locator => page.getByRole('menu', { name: 'Sub-group' });

const chooseSub = async (page: Page, name: string): Promise<void> => {
  await groupButton(page).click();
  await page.getByRole('menuitem', { name: 'Sub-group' }).click();
  await subMenu(page).getByRole('menuitemradio', { name }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
};

test.describe('a List’s sub-groups (D-542)', () => {
  const aProject = async (
    {
      signIn,
      api,
      tenant,
    }: {
      readonly signIn: () => Promise<void>;
      readonly api: (persona: 'dogancan') => ApiClient;
      readonly tenant: Tenant;
    },
    more = 0,
  ): Promise<{ readonly made: MadeProject; readonly name: string }> => {
    const owner = api('dogancan');
    const name = uniqueName('Sulama hattı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    for (let at = 1; at <= more; at += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Vana ${String(at)}`, {
        parentId: made.stages[0]?.id,
      });
    await signIn();
    return { made, name };
  };

  test('chosen in the menu, it is in the address and over a reload; its folds too; a view keeps it and Reset brings it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize(DESK);
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=status`);
    await projectReady(page, name);
    await expect(headings(page, 2)).toHaveCount(0);

    await chooseSub(page, 'Assignee');
    expect(asked(page, 'subgroup')).toBe('assignee');
    await expect(headings(page, 2).first()).toBeVisible();
    await expect(groupButton(page)).toHaveText(/Status\s*\+1$/);
    await expect(groupButton(page)).toBeFocused();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /^Grouped by Status, then Assignee\. \d+ groups?$/ }),
    ).toHaveCount(1);

    // Folded under one group, it is folded there after a reload, and the group above it is open.
    await headings(page, 2).first().locator('[data-group-name]').click();
    await expect(headings(page, 2).first()).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await projectReady(page, name);
    await expect(headings(page, 1).first()).toHaveAttribute('aria-expanded', 'true');
    await expect(headings(page, 2).first()).toHaveAttribute('aria-expanded', 'false');

    await page.getByRole('main').getByRole('button', { name: 'Save as new view…' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('textbox', { name: 'Name' }).fill('Kim ne yapıyor');
    await form.getByRole('button', { name: 'Create view' }).click();
    await expect(form).toBeHidden();
    // The view's own now: nothing of it is left in the address.
    await expect.poll(() => asked(page, 'subgroup')).toBeNull();
    await expect(headings(page, 2).first()).toBeVisible();

    await chooseSub(page, 'None');
    await expect(headings(page, 2)).toHaveCount(0);
    await page.reload();
    await projectReady(page, name);
    await expect(headings(page, 2)).toHaveCount(0);
    await page.getByRole('main').getByRole('button', { name: 'Reset' }).click();
    await expect(headings(page, 2).first()).toBeVisible();
    expect(asked(page, 'subgroup')).toBeNull();
  });

  test('its grouping chosen as the first lets it go; another keeps it; by the keys alone', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize(DESK);
    const { made, name } = await aProject({ signIn, api, tenant });
    // An address that says one thing twice opens by one level.
    await page.goto(`${made.path}?group=status&subgroup=status`);
    await projectReady(page, name);
    await expect(headings(page, 2)).toHaveCount(0);

    await groupButton(page).focus();
    await page.keyboard.press('Enter');
    const item = page.getByRole('menuitem', { name: 'Sub-group' });
    await expect(page.getByRole('menuitemradio').first()).toBeFocused();
    // Up from the end. Each step is waited for: the menu moves the focus a moment after the key.
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: 'Open every group' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitem', { name: 'Fold every group' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(item).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(subMenu(page).getByRole('menuitemradio', { name: 'None' })).toBeFocused();
    await expect(subMenu(page).getByRole('menuitemradio', { name: 'Status' })).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(subMenu(page)).toBeHidden();
    await expect(item).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(subMenu(page).getByRole('menuitemradio', { name: 'None' })).toBeFocused();
    await page.keyboard.type('Pri');
    await expect(subMenu(page).getByRole('menuitemradio', { name: 'Priority' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => asked(page, 'subgroup')).toBe('priority');
    await expect(groupButton(page)).toBeFocused();

    const chooseGroup = async (grouping: string): Promise<void> => {
      await groupButton(page).click();
      await page.getByRole('menuitemradio', { name: grouping }).click();
      await expect(page.getByRole('menu')).toHaveCount(0);
    };
    await chooseGroup('Assignee');
    expect([asked(page, 'group'), asked(page, 'subgroup')]).toEqual(['assignee', 'priority']);
    await chooseGroup('Priority');
    expect([asked(page, 'group'), asked(page, 'subgroup')]).toEqual(['priority', null]);
    await expect(headings(page, 2)).toHaveCount(0);
  });

  test('axe finds nothing with two levels, both headings held, nor with the menu and its sub-menu open @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name } = await aProject({ signIn, api, tenant }, 16);
    for (const two of ['group=status&subgroup=assignee', 'group=assignee&subgroup=due']) {
      await page.goto(`${made.path}?${two}`);
      await projectReady(page, name);
      await expect(headings(page, 2).first()).toBeVisible();
      await expectNoAxe(page.getByRole('main'));
    }
    await page.goto(`${made.path}?group=status&subgroup=assignee`);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .locator('.contain-strict:has([role="treegrid"]), [role="treegrid"].contain-strict')
      .first()
      .evaluate((element) => {
        element.scrollTop = 200;
      });
    const held = page.getByRole('main').locator('[data-stuck-heading]');
    await expect(held.locator('button')).toHaveCount(2);
    await expectNoAxe(page.getByRole('main'));

    await groupButton(page).click();
    await page.getByRole('menuitem', { name: 'Sub-group' }).click();
    await expect(subMenu(page)).toBeVisible();
    await expectNoAxe(page.getByRole('menu').first());
    await expectNoAxe(subMenu(page));
  });

  test('on a phone it is in Display options, inside the window, every choice a finger’s size @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    await page.setViewportSize(PHONE);
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=status`);
    await projectReady(page, name);
    await page.getByRole('main').getByRole('button', { name: 'Display options' }).click();
    await page.getByRole('menuitem', { name: 'Sub-group' }).click();
    const box = await subMenu(page).boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(PHONE.height);
    for (const choice of await subMenu(page).getByRole('menuitemradio').all())
      expect((await choice.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expectNoAxe(subMenu(page));
    await subMenu(page).getByRole('menuitemradio', { name: 'Priority' }).click();
    await expect(headings(page, 2).first()).toBeVisible();
    expect(asked(page, 'subgroup')).toBe('priority');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
