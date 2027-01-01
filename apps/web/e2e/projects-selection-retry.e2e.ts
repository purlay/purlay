/**
 * Retry on the bar for chosen rows, by the keyboard (#2748): it keeps the focus while the change runs and where it is refused
 * again, and once it is done the bar's first action has it, or on My work, where the changed rows are let go and the bar with
 * them, a row. The List, the Board and My work, at a desk and on a phone; and beside the open panel at 1024, where Retry is in "⋯".
 */
import type { Locator, Page, Route } from '@playwright/test';
import type { ChangeWorkItemsRequest } from '@purlay/types';
import { expectFocused } from './arrows';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const TITLES = ['Kira sözleşmesi', 'Raf montajı'] as const;
const LONG_TITLE = 'Şubenin açılışı için bütün tedarikçilerin sözleşmelerini tek tek gözden geçir';
const CHANGES = '**/work-items/changes';

const barOf = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Selected items', exact: true });

const refused = (route: Route): Promise<void> => {
  const { changes } = route.request().postDataJSON() as ChangeWorkItemsRequest;
  return route.fulfill({
    status: 200,
    json: {
      results: changes.map(({ itemId }) => ({
        itemId,
        outcome: 'refused',
        error: { code: 'FORBIDDEN', message: 'refused' },
      })),
    },
  });
};

/** Holds the next change until it is let go, as `answer` ends it. */
const heldChange = async (
  page: Page,
  answer: (route: Route) => Promise<void>,
): Promise<() => void> => {
  const gate = Promise.withResolvers<undefined>();
  await page.route(CHANGES, async (route) => {
    await gate.promise;
    await answer(route);
  });
  return (): void => {
    gate.resolve(undefined);
  };
};

/** With two rows chosen: a change refused for both, then Retry from the keys, refused once more and then done. */
const retryFromTheKeys = async (
  page: Page,
  change: () => Promise<void>,
  /** What has the focus once it is done. */
  after: Locator,
): Promise<void> => {
  const bar = barOf(page);
  const retry = bar.getByRole('button', { name: 'Retry', exact: true });
  await page.route(CHANGES, refused);
  await change();
  await expect(bar).toContainText('2 could not be changed');
  await page.unroute(CHANGES);

  const refuse = await heldChange(page, refused);
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await expect(bar.getByRole('status')).toHaveText('Changing 2 items…');
  await expect(bar.getByText('Changing 2 items…').first()).toBeVisible();
  await expectFocused(page, retry);
  refuse();
  await expect(retry).not.toHaveAttribute('aria-disabled');
  await expect(bar).toContainText('2 could not be changed');
  await expectFocused(page, retry);
  await page.unroute(CHANGES);

  const letThrough = await heldChange(page, (route) => route.continue());
  await page.keyboard.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await expectFocused(page, retry);
  letThrough();
  await expect(retry).toHaveCount(0);
  await expectFocused(page, after);
  await page.unroute(CHANGES);
};

/** A Blank project of the two items, or of others. */
const projectOf = async (
  owner: ApiClient,
  tenant: Tenant,
  titles: readonly string[] = TITLES,
): Promise<{ readonly path: string; readonly name: string }> => {
  const name = uniqueName('Yeniden deneme');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  for (const title of titles) await addItem(owner, tenant.workspaceId, made.detail.id, title);
  return { path: made.path, name };
};

const chooseRows = async (page: Page, titles: readonly string[] = TITLES): Promise<void> => {
  for (const title of titles) {
    await itemRow(page, title).hover();
    await itemRow(page, title).getByRole('checkbox').click();
  }
};

const setStatus = async (page: Page): Promise<void> => {
  await barOf(page).getByRole('button', { name: 'Status', exact: true }).click();
  await page.getByRole('menuitemradio').nth(1).click();
};

test.skip(({ page }) => isNarrow(page), 'sets its own widths');

for (const size of [DESK, PHONE]) {
  for (const view of ['list', 'board'] as const)
    test(`Retry from the keys keeps the focus on the bar (${view}, ${String(size.width)})`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const made = await projectOf(api('dogancan'), tenant);
      await signIn();
      // Chosen at a desk's width, where a row has its box.
      await page.setViewportSize(DESK);
      await page.goto(view === 'list' ? made.path : `${made.path}?view=board`);
      await projectReady(page, made.name);
      if (view === 'list') await chooseRows(page);
      else
        for (const title of TITLES)
          await page
            .locator('[data-board-card]')
            .filter({ hasText: title })
            .click({ modifiers: ['ControlOrMeta'] });
      await page.setViewportSize(size);
      await retryFromTheKeys(page, () => setStatus(page), barOf(page).getByRole('button').first());
    });

  test(`Retry from the keys keeps the focus on the bar (My work, ${String(size.width)})`, async ({
    newcomer,
  }) => {
    const person = await newcomer('bar-retry');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Bar retry',
      slug: `bar-retry-${crypto.randomUUID().slice(0, 8)}`,
    });
    for (const title of TITLES)
      await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
        title,
        assigneeId: person.userId,
      });
    const page = await person.page();
    await page.setViewportSize(DESK);
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await chooseRows(page);
    await page.setViewportSize(size);
    const setDue = async (): Promise<void> => {
      await barOf(page).getByRole('button', { name: 'Due date', exact: true }).click();
      const days = page.getByRole('dialog', { name: 'Due date', exact: true });
      await expect(days.locator('[data-day]:focus')).toHaveCount(1);
      await page.keyboard.press('Enter');
    };
    await retryFromTheKeys(page, setDue, itemRow(page, TITLES[0]));
  });
}

test('the reason of an item left out is under the pointer, and nothing covers it, however long its title', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const made = await projectOf(api('dogancan'), tenant, [LONG_TITLE]);
  await signIn();
  await page.setViewportSize(DESK);
  await page.goto(made.path);
  await projectReady(page, made.name);
  await page.route(CHANGES, refused);
  await chooseRows(page, [LONG_TITLE]);
  await setStatus(page);
  const row = itemRow(page, LONG_TITLE);
  const mark = row.getByText('Not changed', { exact: true });
  await mark.hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await expect(page.getByRole('tooltip')).toContainText('permission');
  await expect(row.locator('[data-row-ground="quick"]')).toBeHidden();
});

test('beside the open panel at 1024 a number stands for the words, which head “⋯”, Retry under them', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const made = await projectOf(api('dogancan'), tenant);
  await signIn();
  await page.setViewportSize(DESK);
  await page.goto(made.path);
  await projectReady(page, made.name);
  await chooseRows(page);
  await page.route(CHANGES, refused);
  await setStatus(page);
  const bar = barOf(page);
  await expect(bar).toContainText('2 could not be changed');
  await page.setViewportSize({ width: 1024, height: 900 });
  await itemRow(page, TITLES[0])
    .getByText(TITLES[0])
    .click({ position: { x: 6, y: 6 } });
  await expect(page.locator('[data-item-panel]')).toBeVisible();
  const more = bar.getByRole('button', { name: 'More', exact: true });
  await expect(more).toBeVisible();
  // The first is drawn; the bar's ruler, out of sight, holds the other.
  await expect(bar.getByText('2', { exact: true }).first()).toBeVisible();
  await page.unroute(CHANGES);

  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'More', exact: true });
  await expect(menu).toContainText('2 could not be changed');
  const retry = menu.getByRole('menuitem', { name: 'Retry', exact: true });
  await expectFocused(page, retry);
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(bar).not.toContainText('could not be changed');
  await expectFocused(page, more);
});
