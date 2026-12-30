/**
 * Acting on items, end to end (G1.2, G1.3, G1.8, G1.9): the one item menu moves a task to a stage, said with the stage's words
 * and undone; single keys assign, set a status and open the next item; the bar gives chosen items a due date at once and one Undo
 * takes it back; and on a phone, with the item panel over the page, Tab reaches a toast's Undo.
 *
 * Each test makes its own project through the API, and every claim of the page is held against the server's snapshot.
 */
import type { Locator, Page } from '@playwright/test';
import { WORK_ITEMS_PER_REQUEST_MAX } from '@purlay/types';
import { expect, test } from './fixtures';
import {
  addItem,
  copiesOf,
  itemRow,
  keyOf,
  makeProject,
  projectReady,
  snapshotOf,
  stageRow,
} from './projects-world';
import { WEBKIT_TAB, isNarrow, onEngine, uniqueName } from './support';

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');
const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

test.describe('acting on items', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the flows are the same at every width; the phone has its own below');
  });

  test('a row’s menu moves a task to a stage, the toast names the stage, and Undo puts it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Menü taşıma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Iğdır şubesi ölçüsü', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Iğdır şubesi ölçüsü');
    await row.hover();
    await row.getByRole('button', { name: 'More' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText([
      /^Open/,
      /^Assign to me/,
      /^Change due date/,
      'Copy ID',
      'Copy link',
      'Copy branch name',
      'Copy as Markdown',
      'Duplicate',
      'Repeat…',
      'Remind me…',
      'Save as a template…',
      'Add sub-item',
      'Move to stage…',
      /^Move up/,
      /^Move down/,
      'Delete',
    ]);
    await menu.getByRole('menuitem', { name: 'Move to stage…' }).click();
    const picker = page.getByRole('listbox', { name: 'Move to stage…' });
    await expect(picker.getByRole('option')).toHaveText([
      'No stage',
      'Plan',
      'Prepare',
      'Trial',
      'Approval',
      'Handover',
    ]);
    await picker.getByRole('option', { name: 'Prepare' }).click();
    const said = toasts(page).getByText(`Moved ${keyOf(made.detail, task)} to Prepare`);
    await expect(said).toBeVisible();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.parentId,
      )
      .toBe(prepare.id);
    await toasts(page).getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.parentId,
      )
      .toBe(plan.id);
  });

  test('Undo of an edited title and of a move leaves what somebody else changed since, and names the item', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Geç geri alma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare, trial] = made.stages;
    if (plan === undefined || prepare === undefined || trial === undefined)
      throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Vitrin ölçüsü', {
      parentId: plan.id,
    });
    /** Somebody else's change, and the window taking the focus back, which reads the items again. */
    const theyChange = async (change: Readonly<Record<string, unknown>>): Promise<void> => {
      await api('carol').patch(
        `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`,
        change,
      );
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
      });
    };
    const stored = async (): Promise<{ title: string; parentId: string | null }> => {
      const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
      const found = items.find((item) => item.id === task.id);
      return { title: found?.title ?? '', parentId: found?.parentId ?? null };
    };
    /** Undo pressed on the toast that says `words`: no change leaves the page, and the item is named. */
    const undoLeavesIt = async (words: string): Promise<void> => {
      const sent: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'PATCH') sent.push(request.url());
      });
      await toasts(page)
        .locator(':scope > div', { hasText: words })
        .getByRole('button', { name: 'Undo' })
        .click();
      await expect(
        toasts(page).getByText(
          `${keyOf(made.detail, task)} was not put back: it changed meanwhile`,
        ),
      ).toBeVisible();
      expect(sent).toEqual([]);
    };
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = page.locator(`[data-item-id="${task.id}"]`);
    await row.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('F2');
    await page.keyboard.type('Benim başlığım');
    await page.keyboard.press('Enter');
    await expect(toasts(page).getByText('set to “Benim başlığım”')).toBeVisible();
    await theyChange({ title: 'Onların başlığı' });
    await expect(row).toContainText('Onların başlığı');
    await undoLeavesIt('set to “Benim başlığım”');
    expect((await stored()).title).toBe('Onların başlığı');

    await row.hover();
    await row.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Move to stage…' }).click();
    await page
      .getByRole('listbox', { name: 'Move to stage…' })
      .getByRole('option', { name: 'Prepare' })
      .click();
    const moved = `Moved ${keyOf(made.detail, task)} to Prepare`;
    await expect(toasts(page).getByText(moved)).toBeVisible();
    await theyChange({ parentId: trial.id });
    await expect(stageRow(page, 'Trial')).toContainText('0/1 done');
    await undoLeavesIt(moved);
    expect((await stored()).parentId).toBe(trial.id);
  });

  test('I assigns the focused row to me, a number sets its status with Undo, D opens its date, J the next item', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Tek tuş');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Birinci iş', {
      parentId: plan.id,
    });
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'İkinci iş', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Birinci iş');
    await row.focus();
    await page.keyboard.press('i');
    const itemNow = async (
      id: string,
    ): Promise<{ assigneeId: string | null; statusId: string }> => {
      const found = (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
        (item) => item.id === id,
      );
      return { assigneeId: found?.assigneeId ?? null, statusId: found?.statusId ?? '' };
    };
    await expect.poll(async () => (await itemNow(first.id)).assigneeId).not.toBeNull();
    // Said with Undo, as a status is (r3 S4).
    await expect(
      toasts(page).getByText(`Assigned ${keyOf(made.detail, first)} to you`),
    ).toBeVisible();
    const inProgress = made.detail.statuses[1];
    if (inProgress === undefined) throw new Error('no second status');
    await row.focus();
    await page.keyboard.press('2');
    await expect.poll(async () => (await itemNow(first.id)).statusId).toBe(inProgress.id);
    const movedWords = `Moved ${keyOf(made.detail, first)} to ${inProgress.name}`;
    await expect(toasts(page).getByText(movedWords)).toBeVisible();
    await toasts(page)
      .locator(':scope > div', { hasText: movedWords })
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect.poll(async () => (await itemNow(first.id)).statusId).toBe(first.statusId);

    // D: the due date's day picker in the row's Due cell (D-448), the focus on its day; Escape gives the cell the focus.
    await row.focus();
    await page.keyboard.press('d');
    await expect(page.locator('[data-cell-editor] [data-day]:focus')).toHaveCount(1);
    await expect(page).not.toHaveURL(/[?&]item=/);
    await page.keyboard.press('Escape');
    await expect(row.locator('[data-cell="due"]')).toBeFocused();
    // Enter on the row opens the item; J and K walk the view's order in the panel.
    await row.focus();
    await page.keyboard.press('Enter');
    const panel = panelOf(page);
    await panel.getByRole('textbox', { name: 'Title' }).focus();
    await panel.getByRole('textbox', { name: 'Title' }).blur();
    await page.keyboard.press('j');
    await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue(second.title);
    await page.keyboard.press('k');
    await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue(first.title);
  });

  test('the bar gives two chosen rows a due date at once, and one Undo takes it back from both', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Toplu tarih');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const one = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çay ocağı', {
      parentId: plan.id,
    });
    const two = await addItem(owner, tenant.workspaceId, made.detail.id, 'Şömine', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, 'Çay ocağı').hover();
    await itemRow(page, 'Çay ocağı').getByRole('checkbox').click();
    await itemRow(page, 'Şömine')
      .getByRole('checkbox')
      .click({ modifiers: ['Shift'] });
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await expect(bar.getByText('2 selected', { exact: true }).first()).toBeVisible();
    await bar.getByRole('button', { name: 'Due date' }).click();
    // The item's own day picker: the day typed with the day first, taken with Enter.
    const typed = page
      .getByRole('dialog', { name: 'Due date' })
      .getByRole('textbox', { name: 'Due date' });
    await typed.fill('24.12.2026');
    await typed.press('Enter');
    const dues = async (): Promise<(string | null)[]> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
        .filter((item) => item.id === one.id || item.id === two.id)
        .map((item) => item.dueOn);
    await expect.poll(dues).toEqual(['2026-12-24', '2026-12-24']);
    await expect(toasts(page).getByText('Due date set to Dec 24 on 2 items')).toBeVisible();
    await toasts(page).getByRole('button', { name: 'Undo' }).click();
    await expect.poll(dues).toEqual([null, null]);
  });
});

/**
 * "Move to stage…" as a person reaches it (r3 M1): with the menu's motion on, which the suite turns off everywhere else, and a
 * pause before the choice, longer than the menu takes to leave. The picker opened while the menu was still sinking away, and the
 * menu's return of focus to its button at the end of that closed it: a click within 100 ms never saw it.
 */
test.describe('Move to stage… with motion on, at a person’s pace', () => {
  test.use({ reducedMotion: 'no-preference' });
  /** Longer than the menu's 100 ms exit, with room for a slow machine. */
  const PAUSE_MS = 1_000;

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(`the picker stays open from the row, the card and the panel, and its choice is taken (${String(width)})`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(90_000);
      const owner = api('dogancan');
      const name = uniqueName('Yavaş taşıma');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
      const [plan, prepare, trial, approval] = made.stages;
      if (
        plan === undefined ||
        prepare === undefined ||
        trial === undefined ||
        approval === undefined
      )
        throw new Error('no stages');
      const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Şube tabelası', {
        parentId: plan.id,
      });
      const holder = await addItem(owner, tenant.workspaceId, made.detail.id, 'Ölçü listesi', {
        parentId: trial.id,
      });
      const parentNow = async (): Promise<string | null | undefined> =>
        (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
          (item) => item.id === task.id,
        )?.parentId;
      await page.setViewportSize({ width, height });
      await signIn();

      /** From an open menu: Move to stage…, a person's pause, the picker still there with its field focused, then a stage. */
      const moveFromMenu = async (stage: {
        readonly id: string;
        readonly title: string;
      }): Promise<void> => {
        await page.waitForTimeout(PAUSE_MS / 2);
        await page.getByRole('menuitem', { name: 'Move to stage…' }).click();
        await page.waitForTimeout(PAUSE_MS);
        const picker = page.getByRole('listbox', { name: 'Move to stage…' });
        await expect(picker).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Move to stage…' })).toBeFocused();
        await picker.getByRole('option', { name: stage.title, exact: true }).click();
        await expect.poll(parentNow).toBe(stage.id);
      };

      await page.goto(made.path);
      await projectReady(page, name);
      const row = itemRow(page, 'Şube tabelası');
      if (width > 720) {
        await row.hover();
        await row.getByRole('button', { name: 'More' }).click();
        await moveFromMenu(prepare);
      }

      await page.goto(`${made.path}?item=${task.id}`);
      const panel = panelOf(page);
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'More', exact: true }).click();
      await moveFromMenu(trial);

      await page.goto(`${made.path}?view=board`);
      await projectReady(page, name);
      const card = page
        .getByRole('main')
        .getByRole('listitem', { name: `${keyOf(made.detail, task)} ${task.title}` });
      await card.hover();
      await card
        .getByRole('button', { name: `More for ${keyOf(made.detail, task)}` })
        .click({ force: true });
      await moveFromMenu(approval);

      // The panel's own Move under…, opened the same way.
      await page.goto(`${made.path}?item=${task.id}`);
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'More', exact: true }).click();
      await page.waitForTimeout(PAUSE_MS / 2);
      await page.getByRole('menuitem', { name: 'Move under…' }).click();
      await page.waitForTimeout(PAUSE_MS);
      const under = page.getByRole('listbox', { name: 'Move under…' });
      await expect(under).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Move under…' })).toBeFocused();
      await under.getByRole('option', { name: holder.title, exact: true }).click();
      await expect.poll(parentNow).toBe(holder.id);
    });
  }
});

test.describe('the item menu’s Change due date and Add sub-item with motion on, at a person’s pace', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('the field each opens in the panel keeps the focus once the menu has gone, from a card and from the panel', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the same menu at every width');
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Yavaş alanlar');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Vitrin camı', {
      parentId: made.stages[0]?.id,
    });
    const key = keyOf(made.detail, task);
    await signIn();
    const panel = panelOf(page);
    const fields = [
      {
        entry: /^Change due date/,
        field: page.getByRole('dialog', { name: 'Due' }).locator('[data-day][tabindex="0"]'),
      },
      {
        entry: /^Add sub-item/,
        field: panel.getByPlaceholder('Title of the sub-item'),
      },
    ];
    for (const { entry, field } of fields) {
      await page.goto(`${made.path}?view=board`);
      await projectReady(page, name);
      const card = page.getByRole('main').getByRole('listitem', { name: `${key} ${task.title}` });
      await card.hover();
      await card.getByRole('button', { name: `More for ${key}` }).click({ force: true });
      await page.waitForTimeout(500);
      await page.getByRole('menuitem', { name: entry }).click();
      await page.waitForTimeout(1_000);
      await expect(field).toBeFocused();

      await page.goto(`${made.path}?item=${task.id}`);
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'More', exact: true }).click();
      await page.waitForTimeout(500);
      await page.getByRole('menuitem', { name: entry }).click();
      await page.waitForTimeout(1_000);
      await expect(field).toBeFocused();
    }
  });
});

test.describe('a Board column’s Add item here with motion on, at a person’s pace', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('its field stays open and focused once the menu has gone, and takes an item', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the same column menu at every width');
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Sütun ekle');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    await page.getByRole('button', { name: 'More for Not started' }).click();
    await page.waitForTimeout(500);
    await page.getByRole('menuitem', { name: 'Add item here' }).click();
    await page.waitForTimeout(1_000);
    const field = page.locator('[data-board-column] input').first();
    await expect(field).toBeFocused();
    await field.fill('Sütundan gelen iş');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () =>
        (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).some(
          (item) => item.title === 'Sütundan gelen iş',
        ),
      )
      .toBe(true);
  });
});

/** The places of a project's items under one parent, first to last, as the server ranks them. */
const orderUnder = async (
  owner: Parameters<typeof snapshotOf>[0],
  workspaceId: string,
  projectId: string,
  parentId: string,
): Promise<string[]> =>
  (await snapshotOf(owner, workspaceId, projectId))
    .filter((item) => item.parentId === parentId)
    // Byte by byte, ties by id, as the database compares them.
    .toSorted((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
    .map((item) => item.title);

test.describe('round 3: the bar and a move’s Undo', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the bar is the same at every width; the phone has its own below');
  });

  test('a toast after a change from the bar never covers the bar’s controls (M2)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Toplu tost');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    for (const title of ['Birinci', 'İkinci'])
      await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, 'Birinci').hover();
    await itemRow(page, 'Birinci').getByRole('checkbox').click();
    await itemRow(page, 'İkinci').getByRole('checkbox').click();
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.getByRole('button', { name: 'Due date' }).click();
    const typed = page
      .getByRole('dialog', { name: 'Due date' })
      .getByRole('textbox', { name: 'Due date' });
    await typed.fill('24.12.2026');
    await typed.press('Enter');
    await expect(toasts(page).getByText('Due date set to Dec 24 on 2 items')).toBeVisible();
    // Every control of the bar is what a press at its centre reaches.
    for (const button of await bar.getByRole('button').all()) {
      const reached = await button.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return hit !== null && element.contains(hit);
      });
      expect(reached, `${(await button.textContent()) ?? ''} is reached`).toBe(true);
    }
    // The next step is taken while the toast is still up.
    await bar.getByRole('button', { name: 'Status' }).click();
    await expect(page.getByRole('menu', { name: 'Status' })).toBeVisible();
  });

  test('Undo of a move from a row’s menu puts the task back in its place, and of a move from the bar, all in their order (M8)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Sıra geri al');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined) throw new Error('no stages');
    const titles = ['Sıra 1', 'Sıra 2', 'Sıra 3', 'Sıra 4', 'Sıra 5'];
    for (const title of titles)
      await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
    const planOrder = (): Promise<string[]> =>
      orderUnder(owner, tenant.workspaceId, made.detail.id, plan.id);
    expect(await planOrder()).toEqual(titles);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const row = itemRow(page, 'Sıra 2');
    await row.hover();
    await row.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Move to stage…' }).click();
    await page
      .getByRole('listbox', { name: 'Move to stage…' })
      .getByRole('option', { name: 'Prepare' })
      .click();
    await expect.poll(planOrder).toEqual(['Sıra 1', 'Sıra 3', 'Sıra 4', 'Sıra 5']);
    await toasts(page).getByRole('button', { name: 'Undo' }).click();
    await expect.poll(planOrder).toEqual(titles);

    for (const title of ['Sıra 2', 'Sıra 3', 'Sıra 4']) {
      await itemRow(page, title).hover();
      await itemRow(page, title).getByRole('checkbox').click();
    }
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.getByRole('button', { name: 'Move' }).click();
    await page
      .getByRole('listbox', { name: 'Move' })
      .getByRole('option', { name: 'Prepare' })
      .click();
    await expect.poll(planOrder).toEqual(['Sıra 1', 'Sıra 5']);
    await toasts(page).getByRole('button', { name: 'Undo' }).last().click();
    await expect.poll(planOrder).toEqual(titles);
  });
});

test.describe('a long change from the bar (M9)', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the bar is the same at every width');
  });

  test('shows how far it is, asks before the page is left, and goes on to the end when another screen is opened', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(120_000);
    // A person of this test alone, in a workspace of their own: the run below is held to the real write budget, which is
    // per person (`WRITE_BUDGET`), and the seeded people are every parallel test's at once.
    const person = await newcomer('long-bar');
    const owner = person.api;
    const workspace = await owner.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Toplu Değişim',
      slug: `toplu-${crypto.randomUUID().slice(0, 8)}`,
    });
    const name = uniqueName('Uzun toplu');
    const made = await makeProject(owner, workspace, name);
    const elsewhere = uniqueName('Başka proje');
    await makeProject(owner, workspace, elsewhere);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const task = await addItem(owner, workspace.id, made.detail.id, 'Toplu 01', {
      parentId: plan.id,
    });
    // One more than a request holds, so the run is two requests and says how far it is between them.
    copiesOf(world.database, task, WORK_ITEMS_PER_REQUEST_MAX, 'Toplu ', 2);
    const count = WORK_ITEMS_PER_REQUEST_MAX + 1;
    const waiting = made.detail.statuses.find((status) => status.name === 'Waiting');
    if (waiting === undefined) throw new Error('no Waiting status');
    const page = await person.page();
    // The second request waits until the other screen is open, so all that is looked at here is mid-run.
    let asked = 0;
    let goOn = (): void => undefined;
    const elsewhereOpen = new Promise<void>((resolve) => {
      goOn = resolve;
    });
    await page.route('**/work-items/changes', async (route) => {
      asked += 1;
      if (asked > 1) await elsewhereOpen;
      await route.fallback();
    });
    await page.goto(made.path);
    await projectReady(page, name);
    // So long a List opens with its stages closed.
    await stageRow(page, plan.title).getByRole('button', { name: /^Plan/ }).click();
    await itemRow(page, 'Toplu 01').focus();
    await page.keyboard.press('ControlOrMeta+a');
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await expect(bar.getByText(`${String(count)} selected`, { exact: true }).first()).toBeVisible();
    await bar.getByRole('button', { name: 'Status' }).click();
    await page.getByRole('menuitemradio', { name: /^Waiting/ }).click();
    await expect(
      toasts(page).getByText(
        `Changing ${String(WORK_ITEMS_PER_REQUEST_MAX)} of ${String(count)} items…`,
      ),
    ).toBeVisible();
    // While it runs, leaving the page is asked about.
    expect(
      await page.evaluate(() => {
        const leaving = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(leaving);
        return leaving.defaultPrevented;
      }),
    ).toBe(true);
    // Another screen opened mid-run: the rest is still sent. The other project is a row of the sidebar's projects.
    await page.getByRole('link', { name: elsewhere }).first().click();
    await projectReady(page, elsewhere);
    goOn();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, workspace.id, made.detail.id)).filter(
            (item) => item.statusId === waiting.id,
          ).length,
        { timeout: 15_000 },
      )
      .toBe(count);
    await expect(toasts(page).getByText(`Moved ${String(count)} items to Waiting`)).toBeVisible();
    expect(asked).toBe(2);
  });
});

test.describe('an item from New item', () => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(`lands in sight in a long current stage, folded first, the focus kept in the add line (${String(width)})`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(90_000);
      const owner = api('dogancan');
      const name = uniqueName('Uzun aşama');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
      const [plan] = made.stages;
      if (plan === undefined) throw new Error('no stages');
      for (let at = 1; at <= 20; at += 1)
        await addItem(owner, tenant.workspaceId, made.detail.id, `Görev ${String(at)}`, {
          parentId: plan.id,
        });
      await page.setViewportSize({ width, height });
      await signIn();
      await page.goto(made.path);
      await projectReady(page, name);
      // The current stage folded: the new item must open it to be seen.
      await page
        .getByRole('main')
        .locator('[data-stage-row]', { hasText: 'Plan' })
        .locator('button[aria-expanded="true"]')
        .first()
        .click();
      await page.goto(`${made.path}?new=item`);
      const field = page.getByRole('main').getByPlaceholder('Add an item and press Enter');
      await expect(field).toBeFocused();
      await field.fill('Yeni gelen iş — İzmir');
      await page.keyboard.press('Enter');
      await expect(toasts(page).getByText(/^[A-Z0-9]+-[0-9]+ added$/)).toBeVisible();
      await expect(itemRow(page, 'Yeni gelen iş — İzmir')).toBeInViewport();
      await expect(field).toBeFocused();
    });
  }
});

test.describe('at a phone’s width', () => {
  test('with the item panel over the page, Tab reaches the toast’s Undo, and Undo puts the status back', async ({
    page,
    signIn,
    api,
    tenant,
  }, info) => {
    test.skip(onEngine(info, 'webkit'), WEBKIT_TAB);
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon geri al');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kapı kilidi', {
      parentId: plan.id,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(`${made.path}?item=${task.id}`);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: /^Status of Kapı kilidi/ }).click();
    const done = made.detail.statuses.find((status) => status.category === 'done');
    if (done === undefined) throw new Error('no done status');
    await page.getByRole('menuitemradio', { name: new RegExp(`^${done.name}`) }).click();
    const undo = toasts(page).getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    // Tab, as many times as it takes, from the panel's Close: the round goes through the toast's Undo.
    await panel.getByRole('button', { name: 'Close' }).focus();
    let reached = false;
    for (let press = 0; press < 60 && !reached; press += 1) {
      await page.keyboard.press('Tab');
      reached = await undo.evaluate((button) => document.activeElement === button);
    }
    expect(reached).toBe(true);
    await page.keyboard.press('Enter');
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (item) => item.id === task.id,
          )?.statusId,
      )
      .toBe(task.statusId);
  });

  test('the Board’s column heads draw their keyboard ring whole, light and dark (M12) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon sütun');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kart', {
      parentId: made.stages[0]?.id,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    // The head's buttons a finger reaches: Add and the menu, which folds a column (D-418).
    const heads = page.locator('[data-board-column] header button:visible');
    await expect(heads.first()).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.keyboard.press('Shift+Tab');
      for (const button of await heads.all()) {
        await button.focus();
        const cut = await button.evaluate((element) => {
          const style = getComputedStyle(element);
          const reach = Math.max(
            0,
            Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
          );
          const box = element.getBoundingClientRect();
          const ring = { top: box.top - reach, bottom: box.bottom + reach };
          const cuts: string[] = [];
          for (let up = element.parentElement; up !== null; up = up.parentElement) {
            const clip = getComputedStyle(up);
            if (clip.overflowY === 'visible' && clip.overflowX === 'visible') continue;
            const edge = up.getBoundingClientRect();
            if (edge.top - ring.top > 0.5) cuts.push(`top ${(edge.top - ring.top).toFixed(1)}`);
            if (ring.bottom - edge.bottom > 0.5)
              cuts.push(`bottom ${(ring.bottom - edge.bottom).toFixed(1)}`);
          }
          return { cuts, drawn: style.outlineStyle !== 'none' };
        });
        const label = (await button.getAttribute('aria-label')) ?? '';
        expect(cut.drawn, `${scheme}: ${label} draws a ring`).toBe(true);
        expect(cut.cuts, `${scheme}: ${label}`).toEqual([]);
      }
    }
  });
});
