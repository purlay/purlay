/**
 * The filter card (D-542, #2285, #2387) in the browser: conditions that all hold and groups with "or" between them, made with the
 * mouse and with the keyboard alone, each applied at once, kept over a reload and counted; a relative day read on the
 * workspace's day; and the card inside a phone's window with a finger's controls and long names.
 */
import type { Page } from '@playwright/test';
import { messageId, type ProjectField } from '@purlay/types';
import { expect, test } from './fixtures';
import {
  addCondition,
  addItem,
  itemRow,
  makeProject,
  openFilterCard,
  projectReady,
  type MadeProject,
} from './projects-world';
import { wallClock, type ApiClient } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const LONG = 'Taşınacak malzemelerin sorumluluğu';

const threeItems = async (
  owner: ApiClient,
  tenant: { readonly workspaceId: string; readonly slug: string },
  name: string,
): Promise<MadeProject> => {
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  const add = async (title: string, more: Readonly<Record<string, unknown>>): Promise<void> => {
    await addItem(owner, tenant.workspaceId, made.detail.id, title, more);
  };
  await add('Raf kurulumu', { priority: 'high' });
  await add('Zemin etüdü', { priority: 'low', dueOn: '2026-01-05' });
  await add('Forklift eğitimi', { priority: 'low' });
  return made;
};

test('two groups with “or” between them, by the mouse: applied at once, kept over a reload, taken apart again @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const { path, detail } = await threeItems(api('dogancan'), tenant, 'Bandırma depo');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(path);
  await projectReady(page, detail.name);
  let card = await openFilterCard(page);
  const priorities = await addCondition(page, card, 'Priority');
  await priorities.getByRole('checkbox', { name: 'High' }).click();
  await page.keyboard.press('Escape');
  await expect(itemRow(page, 'Zemin etüdü')).toHaveCount(0);
  const due = await addCondition(page, card, 'Due', 'Add “or” group');
  await due.getByRole('radio', { name: 'Past' }).click();
  await expect(itemRow(page, 'Zemin etüdü')).toBeVisible();
  await expect(itemRow(page, 'Raf kurulumu')).toBeVisible();
  await expect(itemRow(page, 'Forklift eğitimi')).toHaveCount(0);
  await expect(card.getByRole('status')).toHaveText('2 of 3 items shown');
  await expectNoAxe(card);
  await page.reload();
  await projectReady(page, detail.name);
  await expect(itemRow(page, 'Forklift eğitimi')).toHaveCount(0);
  card = await openFilterCard(page);
  await card
    .getByRole('group', { name: 'Group 2 of 2' })
    .getByRole('button', { name: 'Remove condition: Due' })
    .click();
  await expect(itemRow(page, 'Zemin etüdü')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Priority: High' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add condition' })).toBeFocused();
});

/** The menu's row starting with `letters` taken by typing them: the menu holds the focus first, and the row before Enter. */
const typeTo = async (page: Page, letters: string, row: string): Promise<void> => {
  await expect(page.locator('[role^=menuitem]:focus')).toBeVisible();
  await page.keyboard.type(letters);
  await expect(page.getByRole('menuitem', { name: row, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
};

test('by the keyboard alone, the focus on something after every step', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  const { path, detail } = await threeItems(api('dogancan'), tenant, 'Klavyeyle filtre');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(path);
  await projectReady(page, detail.name);
  const filter = page.getByRole('main').getByRole('button', { name: /^Filter/ });
  await filter.focus();
  await page.keyboard.press('Enter');
  await typeTo(page, 'More', 'More filters…');
  const card = page.getByRole('dialog', { name: 'Filter', exact: true });
  await expect(card.getByRole('button', { name: 'Add condition' })).toBeFocused();
  await page.keyboard.press('Enter');
  await typeTo(page, 'Prio', 'Priority');
  const values = page.getByRole('dialog', { name: 'Priority', exact: true });
  await expect(values.getByRole('checkbox', { name: 'Urgent' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(card.getByRole('status')).toHaveText('1 of 3 items shown');
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Priority: High' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Remove condition: Priority' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card.getByRole('button', { name: 'Add condition' })).toBeFocused();
  await expect(card.getByRole('status')).toHaveText('3 items shown');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(filter).toBeFocused();
});

test('at 390 the card and a condition’s values stay in the window, their controls a finger’s, a long name cut inside its control @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const { path, detail } = await threeItems(owner, tenant, 'Telefonda filtre');
  await owner.post<ProjectField>(
    `/api/workspaces/${tenant.workspaceId}/projects/${detail.id}/fields`,
    {
      id: messageId(wallClock()),
      name: LONG,
      kind: 'multi_select',
      options: ['Yüklenicinin değerlendirmesi bekleniyor', 'Sözleşme görüşmeleri sürüyor'].map(
        (name) => ({ id: messageId(wallClock()), name, tone: 'amber' }),
      ),
    },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn();
  await page.goto(path);
  await projectReady(page, detail.name);
  const card = await openFilterCard(page);
  const values = await addCondition(page, card, LONG);
  for (const box of await values.getByRole('checkbox').all()) await box.click();
  const editor = await values.boundingBox();
  expect(editor !== null && editor.x >= 0 && editor.x + editor.width <= 390).toBe(true);
  await page.keyboard.press('Escape');
  const measured = await card.evaluate((element) => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    low: [...element.querySelectorAll('button')]
      .filter((button) => button.getBoundingClientRect().height < 44)
      .map((button) => button.textContent),
    spilt: [...element.querySelectorAll('button')]
      .filter((button) => button.scrollWidth > button.clientWidth + 1)
      .map((button) => button.textContent),
  }));
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(390);
  expect(measured.low, 'every control a finger’s height').toEqual([]);
  expect(measured.spilt, 'no name out of its control').toEqual([]);
  await expectNoAxe(card);
});

test('Filter… in a column’s menu opens the card on that column, Filter pressed, and the focus goes back to its head @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const { path, detail } = await threeItems(api('dogancan'), tenant, 'Başlıktan filtre');
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(path);
  await projectReady(page, detail.name);
  const head = page.locator('[data-head-col="priority"]');
  await head.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Filter…' }).click();
  const card = page.getByRole('dialog', { name: 'Filter', exact: true });
  const values = page.getByRole('dialog', { name: 'Priority', exact: true });
  await expect(values.getByRole('checkbox', { name: 'Urgent' })).toBeFocused();
  await expect(page.getByRole('main').locator('[data-filter-button]:visible')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await values.getByRole('checkbox', { name: 'High' }).click();
  await expect(itemRow(page, 'Zemin etüdü')).toHaveCount(0);
  await expectNoAxe(card);
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Priority: High' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(head).toBeFocused();
  // By the keyboard, the condition it holds already is the one that opens.
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Priority column' })).toBeFocused();
  // The menu moves its focus a turn after the key, so each row is waited for before the next press.
  for (const row of ['Sort ascending', 'Sort descending', 'Filter…']) {
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: row, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(values.getByRole('checkbox', { name: 'High' })).toBeChecked();
  await expect(card.locator('[data-filter-value]')).toHaveCount(1);
});
