/**
 * One day picker for every day of Projects (F9, UX §13), in the browser: New project's and Edit project's start and due date
 * and More filters' Before… are the item panel's picker, typed as a person types a day, kept by the server and read back after
 * a reload; a start after the due date is refused in the picker with the reason; in Turkish the day reads as Turkish writes it;
 * and Today is the workspace's day, past its midnight while the browser's is not. The bar's Due date for chosen rows is driven by
 * `projects-item-actions.e2e.ts`.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectDetail } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { wallClock } from './support';

/** A day `days` after `day`. */
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The field named `label` opened by the keyboard, `typed` written in its picker and taken with Enter; the picker returned. */
const typeDay = async (page: Page, label: string, typed: string): Promise<Locator> => {
  const field = page.getByRole('button', { name: new RegExp(`^${label}: `) });
  await field.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: label, exact: true });
  const text = picker.getByRole('textbox', { name: label, exact: true });
  await text.fill(typed);
  await text.press('Enter');
  return picker;
};

/** The picker wholly inside a window `height` tall, its text box at the top reached by scrolling inside it. */
const expectWithinWindow = async (
  picker: Locator,
  label: string,
  height: number,
): Promise<void> => {
  await expect(picker).toBeVisible();
  await expect
    .poll(
      async () => {
        const box = await picker.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= height;
      },
      { message: `${label}: the picker within the window` },
    )
    .toBe(true);
  const typed = picker.getByRole('textbox', { name: label, exact: true });
  await typed.scrollIntoViewIfNeeded();
  await expect(typed).toBeInViewport();
};

test.describe('a project’s days and a filter’s, picked with the item’s day picker', () => {
  test('in Turkish, past the workspace’s midnight: the start is the workspace’s day, a day typed is kept by the server and read back', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('day-fields-tr');
    // 21:30 UTC is 00:30 the next day in Istanbul: the browser (UTC, `playwright.config.ts`) is still on the run's day.
    const today = wallClock().toISOString().slice(0, 10);
    const tomorrow = dayAfter(today, 1);
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Gece Atölyesi',
      slug: `gece-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'Europe/Istanbul',
    });
    const page = await person.page();
    await page.clock.setFixedTime(new Date(`${today}T21:30:00.000Z`));
    await page.goto(`/w/${workspace.slug}/projects`);
    await page.evaluate(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    await page.goto(`/w/${workspace.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'Yeni proje' });
    await expect(dialog).toBeVisible();
    const shown = (day: string): string =>
      new Intl.DateTimeFormat('tr', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${day}T00:00:00.000Z`));
    // The workspace's day, not the browser's.
    await expect(dialog.getByRole('button', { name: /^Başlangıç: / })).toHaveText(shown(tomorrow));
    await dialog.getByRole('textbox', { name: 'Ad' }).fill('Gece vardiyası');
    const year = Number(tomorrow.slice(0, 4)) + 1;
    await typeDay(page, 'Son tarih', `15 haziran ${String(year)}`);
    await expect(dialog.getByRole('button', { name: /^Son tarih: / })).toHaveText(
      shown(`${String(year)}-06-15`),
    );
    const made = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/api/workspaces/${workspace.id}/projects`),
    );
    await dialog.getByRole('button', { name: 'Projeyi oluştur' }).click();
    const project = (await (await made).json()) as ProjectDetail;
    const kept = await person.api.get<ProjectDetail>(
      `/api/workspaces/${workspace.id}/projects/${project.id}`,
    );
    expect({ startsOn: kept.startsOn, dueOn: kept.dueOn }).toEqual({
      startsOn: tomorrow,
      dueOn: `${String(year)}-06-15`,
    });
  });

  test('Edit refuses a start after the due date with the reason, saves days typed, and shows them again after a reload', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('day-fields-edit');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Kuzey Depo',
      slug: `kuzey-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const name = 'Depo taşıma';
    const made = await makeProject(person.api, workspace, name, {
      templateId: 'blank',
      leadId: person.userId,
      startsOn: '2027-03-01',
      dueOn: '2027-06-30',
    });
    // A project with no item draws no row to wait for.
    await addItem(person.api, workspace.id, made.detail.id, 'Rafları sök');
    const page = await person.page();
    const openEdit = async (): Promise<Locator> => {
      await page.getByRole('button', { name: 'Project actions' }).click();
      await page.getByRole('menuitem', { name: /^Edit/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit project' });
      await expect(dialog).toBeVisible();
      return dialog;
    };
    await page.goto(made.path);
    await projectReady(page, name);
    let dialog = await openEdit();
    await expect(dialog.getByRole('button', { name: /^Start: / })).toHaveText('Mar 1, 2027');
    const refused = await typeDay(page, 'Start', '1.7.2027');
    await expect(refused.getByRole('alert')).toHaveText(
      'Read as Thursday, July 1, 2027. The start can’t be after the due date.',
    );
    await page.keyboard.press('Escape');
    await expect(refused).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Start: / })).toBeFocused();
    await typeDay(page, 'Due', 'Sep 30, 2027');
    await typeDay(page, 'Start', '1.7.2027');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => {
        const kept = await person.api.get<ProjectDetail>(
          `/api/workspaces/${workspace.id}/projects/${made.detail.id}`,
        );
        return [kept.startsOn, kept.dueOn];
      })
      .toEqual(['2027-07-01', '2027-09-30']);
    await page.reload();
    await projectReady(page, name);
    dialog = await openEdit();
    await expect(dialog.getByRole('button', { name: /^Start: / })).toHaveText('Jul 1, 2027');
    await expect(dialog.getByRole('button', { name: /^Due: / })).toHaveText('Sep 30, 2027');
  });

  test('More filters’ Before… takes a day typed in the picker, keeps it in the address and shows it again after a reload', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('day-fields-filter');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Güney Depo',
      slug: `guney-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const name = 'Raf düzeni';
    const made = await makeProject(person.api, workspace, name, {
      templateId: 'blank',
      leadId: person.userId,
    });
    await addItem(person.api, workspace.id, made.detail.id, 'Erken iş', { dueOn: '2027-01-10' });
    await addItem(person.api, workspace.id, made.detail.id, 'Geç iş', { dueOn: '2027-02-20' });
    const page = await person.page();
    await page.goto(made.path);
    await projectReady(page, name);
    // The view's own Filter, not the account button whose name holds the newcomer's.
    const filter = page.getByRole('main').getByRole('button', { name: /^Filter/ });
    await filter.click();
    await page.getByRole('menuitem', { name: 'More filters…' }).click();
    const panel = page.getByRole('dialog', { name: 'More filters' });
    await panel.getByRole('button', { name: 'Before…' }).click();
    await typeDay(page, 'Due before', '1.2.2027');
    await expect(page).toHaveURL(/due=before%3A2027-02-01/);
    // The picker closed, the panel under it still open.
    await expect(panel).toBeVisible();
    await expect(itemRow(page, 'Erken iş')).toBeVisible();
    await expect(itemRow(page, 'Geç iş')).toHaveCount(0);
    await page.reload();
    await projectReady(page, name);
    await expect(itemRow(page, 'Geç iş')).toHaveCount(0);
    await filter.click();
    await page.getByRole('menuitem', { name: 'More filters…' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'More filters' })
        .getByRole('button', { name: /^Due before: / }),
    ).toHaveText('Feb 1, 2027');
  });

  test('on a phone the picker stays inside the window, wherever its field sits, and scrolls inside to its first row (D-401)', async ({
    newcomer,
  }) => {
    const person = await newcomer('day-fields-phone');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Doğu Depo',
      slug: `dogu-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const page = await person.page();
    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto(`/w/${workspace.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    for (const label of ['Start', 'Due']) {
      const field = dialog.getByRole('button', { name: new RegExp(`^${label}: `) });
      await field.focus();
      await page.keyboard.press('Enter');
      const picker = page.getByRole('dialog', { name: label, exact: true });
      await expectWithinWindow(picker, label, 640);
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await expect(field).toBeFocused();
    }
  });

  test('on a phone More filters’ Between… days are a finger’s height, and their pickers stay inside the window (D-401)', async ({
    newcomer,
  }) => {
    const person = await newcomer('day-fields-phone-filter');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Batı Depo',
      slug: `bati-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const name = 'Raf sayımı';
    const made = await makeProject(person.api, workspace, name, {
      templateId: 'blank',
      leadId: person.userId,
    });
    await addItem(person.api, workspace.id, made.detail.id, 'Sayım listesi');
    const page = await person.page();
    await page.setViewportSize({ width: 390, height: 640 });
    await page.goto(made.path);
    await projectReady(page, name);
    // A phone's Filter is in Display options.
    await page
      .getByRole('button', { name: /Display options/ })
      .first()
      .click();
    await page.getByRole('menuitem', { name: 'More filters…' }).click();
    const panel = page.getByRole('dialog', { name: 'More filters' });
    await panel.getByRole('button', { name: 'Between…' }).click();
    for (const label of ['Due from', 'Due until']) {
      const field = panel.getByRole('button', { name: new RegExp(`^${label}: `) });
      expect(
        (await field.boundingBox())?.height ?? 0,
        `${label}: a finger’s height`,
      ).toBeGreaterThanOrEqual(44);
      await field.focus();
      await page.keyboard.press('Enter');
      const picker = page.getByRole('dialog', { name: label, exact: true });
      await expectWithinWindow(picker, label, 640);
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await expect(panel).toBeVisible();
    }
  });

  test('in a short window the bar’s Due date picker for chosen rows stays inside it (D-401)', async ({
    newcomer,
  }) => {
    const person = await newcomer('day-fields-short-bar');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Kuzey Atölye',
      slug: `atolye-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const name = 'Tezgâh yenileme';
    const made = await makeProject(person.api, workspace, name, {
      templateId: 'blank',
      leadId: person.userId,
    });
    await addItem(person.api, workspace.id, made.detail.id, 'Birinci tezgâh');
    await addItem(person.api, workspace.id, made.detail.id, 'İkinci tezgâh');
    const page = await person.page();
    // The bar's Due date is not on a phone: a narrow window short enough that the whole picker does not fit above the bar.
    await page.setViewportSize({ width: 800, height: 520 });
    await page.goto(made.path);
    await projectReady(page, name);
    for (const title of ['Birinci tezgâh', 'İkinci tezgâh']) {
      await itemRow(page, title).hover();
      await itemRow(page, title).getByRole('checkbox').click();
    }
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.getByRole('button', { name: 'Due date' }).click();
    const picker = page.getByRole('dialog', { name: 'Due date', exact: true });
    await expectWithinWindow(picker, 'Due date', 520);
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
  });
});

test.describe('a day typed and left by a press that does something', () => {
  /** The picker of the field named `label` with `typed` written in it and not taken: what comes next leaves it. */
  const leaveTyped = async (
    page: Page,
    field: Locator,
    label: string,
    typed: string,
  ): Promise<void> => {
    await field.click();
    const picker = page.getByRole('dialog', { name: label, exact: true });
    await picker.getByRole('textbox', { name: label, exact: true }).fill(typed);
  };

  test('New project’s Create, pressed straight after, makes the project with the day', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('day-fields-kept-form');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Batı Depo',
      slug: `bati-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Raf sayımı');
    await leaveTyped(page, dialog.getByRole('button', { name: /^Due: / }), 'Due', '15.6.2027');
    const made = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/api/workspaces/${workspace.id}/projects`),
    );
    await dialog.getByRole('button', { name: 'Create project' }).click();
    const project = (await (await made).json()) as ProjectDetail;
    expect(project.dueOn).toBe('2027-06-15');
  });

  test('the item panel’s Close, pressed straight after, keeps the item’s day', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('day-fields-kept-panel');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Doğu Depo',
      slug: `dogu-${crypto.randomUUID().slice(0, 8)}`,
      timeZone: 'UTC',
    });
    const made = await makeProject(person.api, workspace, 'Raf sayımı', {
      templateId: 'blank',
      leadId: person.userId,
    });
    const item = await addItem(person.api, workspace.id, made.detail.id, 'Rafları say');
    const page = await person.page();
    await page.goto(`${made.path}?item=${item.id}`);
    const panel = page.locator('[data-item-panel]');
    await leaveTyped(page, panel.getByRole('button', { name: /^Due: / }), 'Due', '1.6.2027');
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect
      .poll(async () => {
        const kept = await person.api.get<{ dueOn: string | null }>(
          `/api/workspaces/${workspace.id}/work-items/${item.id}`,
        );
        return kept.dueOn;
      })
      .toBe('2027-06-01');
  });
});
