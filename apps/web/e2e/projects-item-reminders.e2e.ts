/**
 * A reminder on an item, end to end (D-522): it is set from the item's menu, said on its page, told by the worker in the inbox, moved by
 * the due date and removed; by the keyboard alone, over a lost answer, by a guest's own clock, in Turkish and in the narrowest window; and all of the person's, listed from My work.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  messageId,
  type ItemReminders,
  type MeResponse,
  type MyItemReminders,
  type WorkItem,
} from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const DAY_MS = 86_400_000;
/** What a finger presses, in pixels (UX §13). */
const FINGER = 44;
const TITLE = 'Tadilat firmasıyla sözleşmeyi imzala';
const dayFromNow = (days: number): string =>
  new Date(wallClock().getTime() + days * DAY_MS).toISOString().slice(0, 10);

interface Kept {
  readonly path: string;
  readonly item: WorkItem;
  readonly at: string;
}

/** An item due in nine days: every choice before the due date is ahead. */
const anItem = async (owner: ApiClient, tenant: Tenant, name: string): Promise<Kept> => {
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
    parentId: made.stages[0]?.id,
  });
  const at = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
  await owner.patch(at, { dueOn: dayFromNow(9) });
  return { path: `${made.path}?item=${item.id}`, item, at };
};

const remindersNow = async (owner: ApiClient, { at }: Kept): Promise<ItemReminders['reminders']> =>
  (await owner.get<ItemReminders>(`${at}/reminders`)).reminders;

/** The worker's own pass over the test's workspace, as the server would make it at that moment. */
const passAt = (database: string, workspaceId: string, moment: string): void => {
  execFileSync(
    'bun',
    ['--no-env-file', 'run', 'apps/api/src/testing/reminder-pass.ts', workspaceId, moment],
    {
      cwd: join(import.meta.dirname, '../../..'),
      env: { ...process.env, DATABASE_URL: database },
      encoding: 'utf8',
    },
  );
};

/** Those drawn under a finger's size, said with what they measure. */
const tooSmall = (targets: Locator): Promise<string[]> =>
  targets.evaluateAll(
    (drawn, finger) =>
      drawn
        .map((target) => ({ what: target.textContent, box: target.getBoundingClientRect() }))
        .filter(({ box }) => box.height < finger || box.width < finger)
        .map(({ what, box }) => `${what} ${String(box.width)}×${String(box.height)}`),
    FINGER,
  );

const openPanel = async (page: Page, { path }: Kept): Promise<Locator> => {
  await page.goto(path);
  const panel = page.locator('[data-item-panel]');
  await expect(panel.getByText(TITLE).first()).toBeVisible();
  return panel;
};

const fromMenu = async (page: Page, kept: Kept): Promise<Locator> => {
  const panel = await openPanel(page, kept);
  await panel.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Remind me…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remind me', exact: true });
  await expect(dialog.getByRole('radio').first()).toBeFocused();
  return dialog;
};

// One after another: the worker's pass tells what the others of the workspace have due too.
test.describe.configure({ mode: 'default' });

test('set before the due date it moves with it, is told by the worker in the inbox, and is said on the page', async ({
  page,
  signIn,
  api,
  tenant,
  world,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const kept = await anItem(owner, tenant, uniqueName('Uçtan uca'));
  await signIn();
  const dialog = await fromMenu(page, kept);
  await dialog.getByText('2 days before the due date').click();
  await dialog.getByRole('button', { name: 'Set reminder' }).click();
  await expect(dialog).toBeHidden();
  const line = page
    .locator('[data-item-panel]')
    .getByRole('button', { name: /^2 days before the due date/ });
  await expect(line).toBeVisible();
  const before = await line.textContent();

  const later = dayFromNow(12);
  await page
    .locator('[data-item-panel]')
    .getByRole('button', { name: /^Due: / })
    .click();
  await page.getByRole('textbox', { name: 'Due', exact: true }).fill(later);
  await page.keyboard.press('Enter');
  // The page says the new moment, without being opened again.
  await expect(line).not.toHaveText(before ?? '');
  const [set] = await remindersNow(owner, kept);
  expect(set).toMatchObject({ daysBefore: 2 });
  expect(set?.tellsAt?.slice(0, 10)).toBe(dayFromNow(10));

  passAt(world.database, tenant.workspaceId, set?.tellsAt ?? '');
  await page.goto(`/w/${tenant.slug}/inbox?category=updates`);
  await expect(page.getByRole('main').getByText(TITLE).first()).toBeVisible();
  await openPanel(page, kept);
  await expect(line).toContainText('Told for this due date');
});

test('by the keyboard alone: set, removed, and the focus goes back to where it came from', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const kept = await anItem(owner, tenant, uniqueName('Tuşlarla'));
  await signIn();
  const panel = await openPanel(page, kept);
  const more = panel.getByRole('button', { name: 'More', exact: true });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.type('rem');
  await expect(page.getByRole('menuitem', { name: 'Remind me…' })).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Remind me', exact: true });
  await expect(dialog.getByRole('radio', { name: /^Tomorrow/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
  expect(await remindersNow(owner, kept)).toHaveLength(1);

  await panel.getByRole('button', { name: /^Tomorrow at/ }).focus();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: /^Remove: / }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Your reminders')).toBeHidden();
  await expect(dialog.getByRole('heading', { name: 'Remind me' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The line it was opened from has gone: the panel's head has the focus.
  await expect(page.locator(`#panel-${kept.item.id}`)).toBeFocused();
  expect(await remindersNow(owner, kept)).toEqual([]);
});

test('a lost answer: pressed again there is one reminder', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const kept = await anItem(owner, tenant, uniqueName('Kopan'));
  await signIn();
  const dialog = await fromMenu(page, kept);
  let lost = 0;
  await page.route(`**${kept.at}/reminders`, async (route) => {
    // The reading after it is lost too, so the window still offers what was set.
    if (lost === 0) {
      lost += 1;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    if (route.request().method() === 'GET') await route.abort('connectionreset');
    else await route.fallback();
  });
  await dialog.getByRole('button', { name: 'Set reminder' }).click();
  await expect(dialog.getByRole('alert')).toContainText('The reminder was not set.');
  await dialog.getByRole('button', { name: 'Set reminder' }).click();
  await expect(dialog).toBeHidden();
  expect(lost).toBe(1);
  expect(await remindersNow(owner, kept)).toHaveLength(1);
});

test('in Turkish at 320 pixels nothing is cut, and every control is a finger’s @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  const owner = api('dogancan');
  const kept = await anItem(owner, tenant, uniqueName('Dar'));
  await owner.post(`${kept.at}/reminders`, { id: messageId(wallClock()), daysBefore: 2 });
  await page.addInitScript(() => {
    localStorage.setItem('purlay.locale', 'tr');
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn();
  const panel = await openPanel(page, kept);
  await panel.getByRole('button', { name: 'Daha fazla', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Bana hatırlat…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bana hatırlat' });
  await expect(dialog.getByRole('radio').first()).toBeFocused();
  await dialog
    .locator('label', { has: page.getByRole('radio') })
    .last()
    .click();
  await expect(dialog.getByRole('button', { name: 'Hatırlatma kur' })).toBeInViewport();
  await expect
    .poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth))
    .toBe(true);
  // The day is read whole: it is what is chosen.
  const day = dialog.getByRole('button', { name: /^Gün: / });
  expect(
    await day.evaluate((field) =>
      [field, ...field.querySelectorAll('*')].every(
        (part) => part.scrollWidth <= part.clientWidth + 1 || part.clientWidth === 0,
      ),
    ),
  ).toBe(true);
  expect(await tooSmall(dialog.locator('label:has(input), button, input[type="time"]'))).toEqual(
    [],
  );
  await expectNoAxe(dialog);
});

test('all of them from My work: by the keyboard one is taken away, and a title opens its item', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const project = uniqueName('Hepsi');
  const kept = await anItem(owner, tenant, project);
  const mine = `/api/workspaces/${tenant.workspaceId}/item-reminders`;
  const before = (await owner.get<MyItemReminders>(mine)).reminders.length;
  for (const daysBefore of [7, 2])
    await owner.post(`${kept.at}/reminders`, { id: messageId(wallClock()), daysBefore });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects/mine`);
  const button = page.getByRole('main').getByRole('button', { name: 'Reminders', exact: true });
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Your reminders' });
  // The week before comes first, whichever was set first.
  const ofItem = dialog.getByRole('listitem').filter({ hasText: project });
  await expect(dialog.getByRole('listitem')).toHaveCount(before + 2);
  await expect(ofItem.first()).toContainText('1 week before the due date');

  const removers = dialog.getByRole('button', { name: /^Remove: / });
  // The other tests' reminders are in the list too: the next one's place is counted, not taken to be the last.
  const names = await removers.evaluateAll((all) =>
    all.map((each) => each.getAttribute('aria-label') ?? ''),
  );
  const week = names.findIndex((name) => name.includes('1 week before'));
  await expect(dialog.getByRole('listitem').nth(week)).toContainText(project);
  await removers.nth(week).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('listitem')).toHaveCount(before + 1);
  await expect(removers.nth(Math.min(week, before))).toBeFocused();
  expect((await remindersNow(owner, kept)).map(({ daysBefore }) => daysBefore)).toEqual([2]);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();

  await button.click();
  await ofItem.last().getByRole('button', { name: TITLE, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(`#panel-${kept.item.id}`)).toBeVisible();
});

test('in a list longer than the window a removal refused is said by its row, in sight', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  for (const name of ['Uzun bir', 'Uzun iki', 'Uzun üç']) {
    const { at } = await anItem(owner, tenant, uniqueName(name));
    for (const daysBefore of [0, 1, 2, 3, 4])
      await owner.post(`${at}/reminders`, { id: messageId(wallClock()), daysBefore });
  }
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects/mine`);
  await page.getByRole('main').getByRole('button', { name: 'Reminders', exact: true }).click();
  const row = page.getByRole('dialog', { name: 'Your reminders' }).getByRole('listitem').first();
  await expect(row).toBeVisible();
  await page.route('**/reminders/*', (route) => route.abort('connectionreset'));
  await row.getByRole('button', { name: /^Remove: / }).click();
  await expect(row.getByRole('alert')).toContainText('The reminder was not removed.');
  await expect(row.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

test('My work’s list in Turkish at 320 pixels: beside the search, nothing cut, every control a finger’s @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  const owner = api('dogancan');
  const kept = await anItem(owner, tenant, uniqueName('Dar liste'));
  const { user } = await owner.get<MeResponse>('/api/me');
  await owner.patch(kept.at, { assigneeId: user.id });
  await owner.post(`${kept.at}/reminders`, { id: messageId(wallClock()), daysBefore: 2 });
  await page.addInitScript(() => {
    localStorage.setItem('purlay.locale', 'tr');
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects/mine`);
  const main = page.getByRole('main');
  const button = main.getByRole('button', { name: 'Hatırlatmalar', exact: true });
  const search = await main.getByRole('searchbox').boundingBox();
  const beside = await button.boundingBox();
  expect(beside?.y).toBe(search?.y);
  expect(beside?.height).toBe(search?.height);
  expect(await tooSmall(button)).toEqual([]);
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Hatırlatmalarınız' });
  await expect(dialog.getByRole('listitem').first()).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await tooSmall(dialog.locator('[aria-pressed], li > button'))).toEqual([]);
  await expectNoAxe(dialog);
});
