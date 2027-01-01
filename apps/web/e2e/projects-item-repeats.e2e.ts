/**
 * An item that repeats, end to end (D-521): it is set from its menu, says so on its page, and is changed, paused and deleted there; by
 * the keyboard alone, over a lost answer, over somebody else's change, in Turkish and in the narrowest window. All of a project's
 * stand in one window, where one whose item has gone is changed and given another copy. Every day the window promises is held
 * against the one the server gives.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  messageId,
  type ItemRepeat,
  type ItemRepeats,
  type WorkItem,
} from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, makeProject, snapshotOf, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const REPORT = 'Haftalık rapor';
const EVERY_DAY = { unit: 'day', every: 1 } as const;

interface Kept {
  readonly made: MadeProject;
  readonly item: WorkItem;
  readonly at: string;
}

const aReport = async (
  owner: ApiClient,
  tenant: Pick<Tenant, 'workspaceId' | 'slug'>,
  name: string,
): Promise<Kept> => {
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

/** What a line says; its days never break over two lines, which `inWords` says nothing of. */
const wordsOf = async (line: Locator): Promise<string> =>
  ((await line.textContent()) ?? '').replaceAll('\u00a0', ' ');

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

/** A finger's height: what every button has in a narrow window. */
const FINGER = 44;
const heightsOf = (buttons: Locator): Promise<number[]> =>
  buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect().height));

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

/** All of a project's, from its own menu. */
const allOf = async (page: Page, made: MadeProject): Promise<Locator> => {
  await page.goto(made.path);
  await page.getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('menuitem', { name: 'Repeating items…' }).click();
  return page.getByRole('dialog', { name: 'Repeating items' });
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
    const promised = await wordsOf(dialog.getByText(/^Next: /));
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
    // The page is the one the worker made: nobody did.
    await expect(panel.getByText(/^Created by a repeat · /)).toBeVisible();
    await expect(panel.getByText(/created this item/)).toHaveCount(0);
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
    const promised = await wordsOf(dialog.getByText(/^Next: /));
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
    const resumed = await wordsOf(dialog.getByText(/^If it is resumed today: /));
    await dialog.getByRole('button', { name: 'Resume' }).click();
    await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();
    const [on] = await repeatsNow(owner, kept);
    expect(resumed).toBe(`If it is resumed today: ${inWords('en', on?.nextOn)}`);

    await dialog.getByRole('button', { name: 'Delete repeat' }).click();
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
    const words = await wordsOf(dialog.getByText(/^If it is resumed today: /));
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

  test('in Turkish at 320 pixels the window is not cut, and every control is a finger’s @look', async ({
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
    // The item's key ends before the buttons beside it: a project's letters may be more than fit there, and end in an ellipsis then.
    const key = panel.getByText(/^[A-Z0-9]+-\d+$/).first();
    const [keyBox, follow] = await Promise.all([
      key.boundingBox(),
      panel.getByRole('button', { name: /akip/ }).first().boundingBox(),
    ]);
    expect((keyBox?.x ?? 0) + (keyBox?.width ?? 0)).toBeLessThanOrEqual(follow?.x ?? 0);
    await panel.getByRole('button', { name: 'Daha fazla', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Tekrarla…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tekrarla' });
    await expect(dialog.getByRole('button', { name: 'Tekrarı kur' })).toBeInViewport();
    await expect
      .poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    // But the last day's, which is a field and as high as one.
    const buttons = dialog
      .getByRole('button', { pressed: false })
      .filter({ hasNotText: 'Yok, sürer' });
    const heights = await heightsOf(buttons);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(FINGER);
    await expectNoAxe(dialog);
  });
});

test.describe('all of a project’s in one window', () => {
  test('one whose item is deleted is changed, paused and given another copy, which the worker makes, and deleted @look', async ({
    page,
    signIn,
    api,
    tenant,
    world,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const kept = await aReport(owner, tenant, uniqueName('Hepsi'));
    await setToRepeat(owner, kept);
    const invoice = await addItem(owner, tenant.workspaceId, kept.made.detail.id, 'Aylık fatura');
    await owner.del<unknown>(`/api/workspaces/${tenant.workspaceId}/work-items/${kept.item.id}`);
    await signIn();
    const list = await allOf(page, kept.made);
    const more = list.getByRole('button', { name: `Actions for “${REPORT}”` });
    const act = async (entry: string): Promise<void> => {
      await more.click();
      await page.getByRole('menuitem', { name: entry }).click();
    };
    const [set] = await repeatsNow(owner, kept);
    await expect(list.getByText(`Every day, next ${inWords('en', set?.nextOn)}`)).toBeVisible();
    await expectNoAxe(list);

    await act('Edit');
    const editing = page.getByRole('dialog', { name: 'Repeat', exact: true });
    await editing.getByRole('textbox', { name: 'Every how many' }).fill('2');
    await editing.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(list.getByText(/^Every 2 days, next/)).toBeVisible();
    await expect(more).toBeFocused();

    await act('Pause');
    await expect(list.getByText('Every 2 days, paused')).toBeVisible();
    await act('Resume');
    await expect(list.getByText(/^Every 2 days, next/)).toBeVisible();
    const [resumed] = await repeatsNow(owner, kept);
    await expect(
      list.getByText(`Every 2 days, next ${inWords('en', resumed?.nextOn)}`),
    ).toBeVisible();

    // A colleague's change of it since the page was read: what is shown is what is kept.
    await addItem(owner, tenant.workspaceId, kept.made.detail.id, 'Dekontu ekle', {
      parentId: invoice.id,
    });
    await act('Replace with an item…');
    await page.getByRole('option', { name: 'Aylık fatura' }).click();
    const replacing = page.getByRole('dialog', { name: 'Replace the copy it keeps?' });
    await expect(replacing.getByText('1 sub-item')).toHaveCount(2);
    await expectNoAxe(replacing);
    await replacing.getByRole('button', { name: 'Replace copy' }).click();
    await expect(replacing).toBeHidden();
    const renamed = list.getByRole('button', { name: 'Actions for “Aylık fatura”' });
    await expect(renamed).toBeFocused();
    const [now] = await repeatsNow(owner, kept);
    expect(now).toMatchObject({ title: invoice.title, itemsUnder: 1, nextOn: resumed?.nextOn });

    passAt(world.database, tenant.workspaceId, `${now?.nextOn ?? ''}T12:00:00.000Z`);
    const items = await snapshotOf(owner, tenant.workspaceId, kept.made.detail.id);
    expect(items.filter(({ title }) => title === invoice.title)).toHaveLength(2);
    expect(items.filter(({ title }) => title === REPORT)).toHaveLength(0);

    await renamed.click();
    await page.getByRole('menuitem', { name: 'Delete repeat' }).click();
    await page
      .getByRole('dialog', { name: 'Delete this repeat?' })
      .getByRole('button', { name: 'Delete repeat' })
      .click();
    await expect(list.getByText('Nothing repeats yet')).toBeVisible();
    await expect(list.getByRole('heading', { name: 'Repeating items' })).toBeFocused();
    expect(await repeatsNow(owner, kept)).toEqual([]);
  });

  test('as many as a project keeps, in Turkish at 320 pixels: nothing is cut, every control is a finger’s, the last is reached @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    // A hundred writes and more: somebody of the test's own, whose write budget nobody waits for.
    const person = await newcomer('fifty-repeats');
    const owner = person.api;
    const { id: workspaceId, slug } = await workspaceFor(person);
    const kept = await aReport(owner, { workspaceId, slug }, uniqueName('Elli'));
    await setToRepeat(owner, kept);
    for (let at = 2; at <= ITEM_REPEATS_PER_PROJECT_MAX; at += 1) {
      const item = await addItem(
        owner,
        workspaceId,
        kept.made.detail.id,
        `Şubelerin aylık tüketim sayaçları ${String(at)}`,
      );
      await setToRepeat(owner, { ...kept, item });
    }
    const page = await person.page();
    await page.addInitScript(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(kept.made.path);
    await page.getByRole('button', { name: 'Proje işlemleri' }).click();
    await page.getByRole('menuitem', { name: 'Tekrarlayan işler…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tekrarlayan işler' });
    const rows = dialog.locator('[data-window-row]');
    await expect(rows).toHaveCount(ITEM_REPEATS_PER_PROJECT_MAX);
    await expect
      .poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    await expectNoAxe(dialog);
    const last = rows.last().getByRole('button');
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText('Kapat', { exact: true })).toBeInViewport({ ratio: 1 });
    await last.click();
    await page.getByRole('menuitem', { name: 'Düzenle' }).click();
    const editing = page.getByRole('dialog', { name: 'Tekrarla', exact: true });
    const [cancel, save] = await Promise.all(
      ['Vazgeç', 'Kaydet'].map((name) =>
        editing.getByRole('button', { name, exact: true }).boundingBox(),
      ),
    );
    const ways = editing.getByRole('button', { name: /^(Duraklat|Tekrarı sil)/ });
    await expect(ways).toHaveCount(2);
    expect(Math.min(...(await heightsOf(ways)))).toBeGreaterThanOrEqual(FINGER);
    // The two stand together though the way back takes a line of its own.
    expect(save?.y).toBe(cancel?.y);
    await editing.getByRole('button', { name: 'Tüm tekrarlayan işler' }).click();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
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
