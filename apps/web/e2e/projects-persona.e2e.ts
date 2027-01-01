/**
 * What four people found using Projects for a day (G0c), held in a real browser:
 *
 * - over a slow network (every write waits 300 ms), titles typed one after another into a quick-add line all arrive whole,
 *   in the item panel's sub-item line and in a Board column (CO-P1);
 * - the header's progress follows a status changed in the List (PM-9);
 * - a stage with items still open closes by marking the rest Not needed, a sub-task before its task (UX-H5).
 */
import type { Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import {
  addItem,
  chooseView,
  itemRow,
  makeProject,
  projectReady,
  snapshotOf,
} from './projects-world';
import { shellReady, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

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
    await chooseView(page, 'Board');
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

  test('a stage with items open closes by marking the rest Not needed, a sub-task before its task (UX-H5)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Kalanlar');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stage');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Vida sayımı', {
      parentId: task.id,
    });
    const notNeeded = made.detail.statuses.find((status) => status.name === 'Not needed');
    if (notNeeded === undefined) throw new Error('Staged delivery has no Not needed');
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    const stage = page
      .getByRole('main')
      .locator('[data-stage-row]')
      .filter({ hasText: 'Plan' })
      .first();
    await stage.hover();
    await stage.getByRole('button', { name: 'Close stage' }).click();
    await page
      .getByRole('dialog', { name: 'Close “Plan”?' })
      .getByRole('button', { name: 'Mark the rest “Not needed” and close' })
      .click();
    await expect
      .poll(async () =>
        (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
          .filter((item) => item.id === plan.id || item.parentId !== null)
          .map((item) => [item.title, item.state, item.statusId === notNeeded.id]),
      )
      .toEqual([
        ['Plan', 'done', false],
        ['Raf montajı', 'done', true],
        ['Vida sayımı', 'done', true],
      ]);
    await expect(page.getByText('Closed Plan')).toBeVisible();
  });
});
