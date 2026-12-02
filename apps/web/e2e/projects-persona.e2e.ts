/**
 * What four people found using Projects for a day (G0c), held in a real browser:
 *
 * - over a slow network (every write waits 300 ms), titles typed one after another into a quick-add line all arrive whole,
 *   in the item panel's sub-item line and in a Board column (CO-P1);
 * - the header's progress follows a status changed in the List (PM-9).
 */
import type { Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, snapshotOf } from './projects-world';
import { shellReady, uniqueName } from './support';

/** Every write waits 300 ms before it reaches the server: a deployment over the internet or a VPN. */
const slowWrites = async (page: Page): Promise<void> => {
  await page.route('**/api/workspaces/**', async (route) => {
    if (route.request().method() !== 'GET') await new Promise((done) => setTimeout(done, 300));
    await route.continue();
  });
};

/** Three titles typed as a person types them: 100 ms a key, a breath after each Enter. */
const typeThree = async (page: Page, titles: readonly string[]): Promise<void> => {
  for (const title of titles) {
    await page.keyboard.type(title, { delay: 100 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
  }
};

test.describe('projects, as four people used them (G0c)', () => {
  test('over a slow network, titles typed one after another into the panel’s sub-item line and a Board column all arrive whole (CO-P1)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const name = uniqueName('Hızlı ekleme');
    const client = api('dogancan');
    const made = await makeProject(client, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stage');
    const parent: WorkItem = await addItem(client, tenant.workspaceId, made.detail.id, 'Marka', {
      parentId: plan.id,
    });
    await signIn();
    await slowWrites(page);
    await page.goto(`${made.path}?item=${parent.id}`);
    await shellReady(page);
    await projectReady(page, name);
    const panel = page.locator('[data-item-panel]');
    await panel.getByRole('button', { name: 'Add sub-item' }).click();
    await typeThree(page, ['Renk paleti', 'Tipografi', 'Logo dosyası']);
    await panel.getByRole('button', { name: 'Close' }).first().click();
    await page.getByRole('main').getByRole('tab', { name: 'Board' }).click();
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Add an item to / })
      .first()
      .click();
    await typeThree(page, ['Teklif', 'Kilo', 'November']);
    const typed = ['Renk paleti', 'Tipografi', 'Logo dosyası', 'Teklif', 'Kilo', 'November'];
    await expect
      .poll(async () => {
        const titles = (await snapshotOf(client, tenant.workspaceId, made.detail.id)).map(
          (item) => item.title,
        );
        return typed.filter((title) => !titles.includes(title));
      })
      .toEqual([]);
    const children = (await snapshotOf(client, tenant.workspaceId, made.detail.id)).filter(
      (item) => item.parentId === parent.id,
    );
    expect(children.map((child) => child.title).toSorted()).toEqual([
      'Logo dosyası',
      'Renk paleti',
      'Tipografi',
    ]);
  });

  test('the header’s progress follows a status changed in the List (PM-9)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('İlerleme');
    const client = api('dogancan');
    const made = await makeProject(client, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stage');
    for (const title of ['Birinci', 'İkinci', 'Üçüncü', 'Dördüncü']) {
      await addItem(client, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
    }
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    const progress = page.getByRole('main').getByRole('progressbar', { name: 'Progress' });
    await expect(progress).toHaveAttribute('aria-valuenow', '0');
    await itemRow(page, 'Birinci')
      .getByRole('button', { name: /^Status of Birinci/ })
      .click();
    await page.getByRole('menuitemradio', { name: /Done/ }).click();
    await expect(progress).toHaveAttribute('aria-valuenow', '25');
  });
});
