/**
 * An item that repeats, end to end (D-521): it is set from its menu, says so on its page, and is changed, paused and deleted there; by
 * the keyboard alone, over a lost answer, over somebody else's change, in Turkish and in the narrowest window. Every day the window
 * promises is held against the one the server gives.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { messageId, type ItemRepeat, type ItemRepeats, type WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, snapshotOf, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

const REPORT = 'Haftalık rapor';
const EVERY_DAY = { unit: 'day', every: 1 } as const;

interface Kept {
  readonly made: MadeProject;
  readonly item: WorkItem;
  readonly at: string;
}

const aReport = async (owner: ApiClient, tenant: Tenant, name: string): Promise<Kept> => {
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, REPORT, {
    parentId: made.stages[0]?.id,
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Sayıları topla', { parentId: item.id });
  const at = `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/item-repeats`;
  return { made, item, at };
};

const setToRepeat = (owner: ApiClient, { at, item }: Kept): Promise<ItemRepeat> =>
  owner.post<ItemRepeat>(at, {
    id: messageId(wallClock()),
    fromItemId: item.id,
    rule: EVERY_DAY,
  });

const repeatsNow = async (owner: ApiClient, { at }: Kept): Promise<ItemRepeats['repeats']> =>
  (await owner.get<ItemRepeats>(at)).repeats;

/** A day as the window names it, here within half a year. */
const inWords = (locale: string, day: string | null | undefined): string =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day ?? ''}T00:00:00Z`),
  );

/** The worker's own pass over the test's workspace, as the server would make it at that moment. */
const passAt = (database: string, workspaceId: string, moment: string): void => {
  execFileSync(
    'bun',
    ['--no-env-file', 'run', 'apps/api/src/testing/repeat-pass.ts', workspaceId, moment],
    {
      cwd: join(import.meta.dirname, '../../..'),
      env: { ...process.env, DATABASE_URL: database },
      encoding: 'utf8',
    },
  );
};

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');
const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

const openPanel = async (page: Page, { made, item }: Kept): Promise<Locator> => {
  await page.goto(`${made.path}?item=${item.id}`);
  await expect(panelOf(page).getByText(REPORT).first()).toBeVisible();
  return panelOf(page);
};

/** The window, from the line of an item that repeats. */
const fromLine = async (page: Page, kept: Kept): Promise<Locator> => {
  await (await openPanel(page, kept)).getByRole('button', { name: /^Every day/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Repeat', exact: true });
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  return dialog;
};

// One after another: the worker's pass makes what the others of the workspace have due too.
test.describe.configure({ mode: 'default' });

test.describe('an item that repeats', () => {
  test('set in the window, made by the worker on its day, and the item says the day after it', async ({
    page,
    signIn,
    api,
    tenant,
    world,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Uçtan uca'));
    await signIn();
    const panel = await openPanel(page, kept);
    await panel.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Repeat…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Repeat', exact: true });
    await dialog.getByRole('button', { name: 'day', exact: true }).click();
    const promised = await dialog.getByText(/^Next: /).textContent();
    await dialog.getByRole('button', { name: 'Set repeat' }).click();
    await expect(dialog).toBeHidden();
    const [set] = await repeatsNow(owner, kept);
    const first = set?.nextOn ?? '';

    passAt(world.database, tenant.workspaceId, `${first}T12:00:00.000Z`);
    const [next] = await repeatsNow(owner, kept);
    // The day the window promised second is the one it has now.
    expect(promised).toContain(`${inWords('en', first)}, ${inWords('en', next?.nextOn)}`);
    const items = await snapshotOf(owner, tenant.workspaceId, kept.made.detail.id);
    const reports = items.filter(({ title }) => title === REPORT);
    expect(reports).toHaveLength(2);
    expect(items.filter(({ title }) => title === 'Sayıları topla')).toHaveLength(2);
    const made = reports.find(({ id }) => id !== kept.item.id);

    // Both say it: the one it was set on, and the one the worker made.
    for (const id of [kept.item.id, made?.id ?? '']) {
      await page.goto(`${kept.made.path}?item=${id}`);
      await expect(
        panel.getByRole('button', { name: `Every day, next ${inWords('en', next?.nextOn)}` }),
      ).toBeVisible();
    }
  });

  test('is set from its menu, changed, paused, resumed and deleted, its days the server’s @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Yinelenen'));
    await signIn();
    const panel = await openPanel(page, kept);
    await expect(panel.getByText('Repeats', { exact: true })).toHaveCount(0);
    await panel.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Repeat…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Repeat', exact: true });
    await dialog.getByRole('button', { name: 'month', exact: true }).click();
    await dialog.getByRole('textbox', { name: 'Day of the month' }).fill('31');
    await expect(dialog).toContainText(
      'Every month on the 31st, or on the last day of a shorter month',
    );
    await expect(dialog).toContainText('With 1 sub-item');
    await expectNoAxe(dialog);
    const promised = await dialog.getByText(/^Next: /).textContent();
    await dialog.getByRole('button', { name: 'Set repeat' }).click();
    await expect(dialog).toBeHidden();
    const [set] = await repeatsNow(owner, kept);
    const next = inWords('en', set?.nextOn);
    expect(promised).toContain(`Next: ${next}`);
    await expect(toasts(page)).toContainText(`“${REPORT}” repeats. Next: ${next}`);

    const line = panel.getByRole('button', { name: /^Every month on the 31st/ });
    await expect(line).toContainText(`next ${next}`);
    await line.click();
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await expect(dialog).toContainText('Paused since');
    await expectNoAxe(dialog);
    const resumed = await dialog.getByText(/^If it is resumed today: /).textContent();
    await dialog.getByRole('button', { name: 'Resume' }).click();
    await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
    const [on] = await repeatsNow(owner, kept);
    expect(resumed).toBe(`If it is resumed today: ${inWords('en', on?.nextOn)}`);

    await dialog.getByRole('button', { name: 'Delete repeat…' }).click();
    await page
      .getByRole('dialog', { name: 'Delete this repeat?' })
      .getByRole('button', { name: 'Delete repeat' })
      .click();
    await expect(dialog).toBeHidden();
    await expect(line).toHaveCount(0);
    // What opened the window has gone with the repeat: the focus stays on the item's page.
    await expect(panel.locator(':focus')).toHaveCount(1);
    expect(await repeatsNow(owner, kept)).toEqual([]);
  });

  test('paused on a day that is made already, it goes on with the next', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Bugünkü'));
    const set = await setToRepeat(owner, kept);
    // The item it was set on is today's, so today is not promised though the rhythm falls on it.
    expect(set.madeOn).toBe(set.startsOn);
    await owner.patch<ItemRepeat>(`${kept.at}/${set.id}`, {
      expectedUpdatedAt: set.updatedAt,
      paused: true,
    });
    await signIn();
    const dialog = await fromLine(page, kept);
    const words = await dialog.getByText(/^If it is resumed today: /).textContent();
    await dialog.getByRole('button', { name: 'Resume' }).click();
    await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
    const [now] = await repeatsNow(owner, kept);
    expect(now?.nextOn).toBe(set.nextOn);
    expect(words).toBe(`If it is resumed today: ${inWords('en', now?.nextOn)}`);
  });

  test('by the keyboard alone: set, and the focus goes back to where it came from', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Tuşlarla'));
    await signIn();
    const panel = await openPanel(page, kept);
    const more = panel.getByRole('button', { name: 'More', exact: true });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('r');
    await expect(page.getByRole('menuitem', { name: 'Repeat…' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Repeat', exact: true });
    await expect(dialog.getByRole('heading', { name: 'Repeat', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    const every = dialog.getByRole('textbox', { name: 'Every how many' });
    await expect(every).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('3');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'days', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await every.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
    const [now] = await repeatsNow(owner, kept);
    expect(now?.rule).toEqual({ unit: 'day', every: 3 });
  });

  test('a lost answer: pressed again there is one repeat, and the window closes', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Kopan'));
    await signIn();
    const panel = await openPanel(page, kept);
    let lost = 0;
    await page.route(`**${kept.at}`, async (route) => {
      if (route.request().method() !== 'POST' || lost > 0) {
        await route.fallback();
        return;
      }
      lost += 1;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await panel.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Repeat…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Repeat', exact: true });
    await dialog.getByRole('button', { name: 'Set repeat' }).click();
    await expect(dialog.getByRole('alert')).toContainText('It wasn’t set to repeat.');
    await dialog.getByRole('button', { name: 'Set repeat' }).click();
    await expect(dialog).toBeHidden();
    expect(lost).toBe(1);
    expect(await repeatsNow(owner, kept)).toHaveLength(1);
  });

  test('changed by somebody else meanwhile: theirs is replaced only by a second press', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Birlikte'));
    const set = await setToRepeat(owner, kept);
    await signIn();
    const dialog = await fromLine(page, kept);
    await dialog.getByRole('textbox', { name: 'Every how many' }).fill('2');
    await owner.patch<ItemRepeat>(`${kept.at}/${set.id}`, {
      expectedUpdatedAt: set.updatedAt,
      rule: { unit: 'day', every: 5 },
    });
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toContainText('Somebody changed it since you opened this.');
    expect((await repeatsNow(owner, kept))[0]?.rule).toEqual({ unit: 'day', every: 5 });
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect((await repeatsNow(owner, kept))[0]?.rule).toEqual({ unit: 'day', every: 2 });
  });

  test('in Turkish at 320 pixels nothing is cut, and every control is a finger’s @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Dar'));
    await page.addInitScript(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn();
    const panel = await openPanel(page, kept);
    await panel.getByRole('button', { name: 'Daha fazla', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Tekrarla…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tekrarla' });
    await expect(dialog.getByRole('button', { name: 'Tekrarı kur' })).toBeInViewport();
    await expect
      .poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    const small = await dialog
      .getByRole('button', { pressed: false })
      .evaluateAll((buttons) =>
        buttons
          .filter((button) => button.getBoundingClientRect().height < 40)
          .map((button) => button.textContent),
      );
    expect(small).toEqual([]);
    await expectNoAxe(dialog);
  });
});

test.describe('in a browser far from the workspace', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  test('the days are the workspace’s', async ({ page, signIn, api, tenant }) => {
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Uzak'));
    const set = await setToRepeat(owner, kept);
    await signIn();
    const dialog = await fromLine(page, kept);
    await expect(dialog.getByText(/^Next: /)).toContainText(`Next: ${inWords('en', set.nextOn)}`);
  });
});
