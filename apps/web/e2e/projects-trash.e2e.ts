/**
 * The trash of a project (D-508) through the real server: an item deleted without a question and taken back from the toast, the
 * page behind the project's menu, what it puts back, deletes for good and empties, and its boxes at the widths it is used at.
 */
import type { Page } from '@playwright/test';
import { expect, test, type Persona } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, type MadeProject } from './projects-world';
import { shellReady, uniqueName, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const LONG =
  'Alsancak şubesinin açılış günü için davetli listesi, karşılama ekibi, ikram ve yedek jeneratör planının tek belgede toplanması';
/** What a finger's target is at least, in CSS pixels. */
const TOUCH_PX = 44;

interface Trashed {
  readonly name: string;
  readonly made: MadeProject;
  readonly title: string;
}

/** A project with an item that has one under it, and one with a long title. */
const projectWithItems = async (
  api: (persona: Persona) => ApiClient,
  tenant: Tenant,
): Promise<Trashed & { readonly ids: readonly string[] }> => {
  const owner = api('dogancan');
  const name = uniqueName('Şube');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const stage = made.stages[0]?.id;
  const title = uniqueName('Işık keşfi');
  const parent = await addItem(owner, tenant.workspaceId, made.detail.id, title, {
    parentId: stage,
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, uniqueName('Ölçü'), {
    parentId: parent.id,
  });
  const long = await addItem(owner, tenant.workspaceId, made.detail.id, LONG, { parentId: stage });
  return { name, made, title, ids: [parent.id, long.id] };
};

const deletedProject = async (
  api: (persona: Persona) => ApiClient,
  tenant: Tenant,
): Promise<Trashed> => {
  const { ids, ...rest } = await projectWithItems(api, tenant);
  for (const itemId of ids)
    await api('dogancan').del(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`);
  return rest;
};

const openTrash = async (page: Page, made: MadeProject): Promise<void> => {
  await page.goto(`${made.path}/trash`);
  await shellReady(page);
  await expect(page.locator('[data-deletion]')).toHaveCount(2);
};

test.describe('the trash of a project', () => {
  test('an item deleted from the List goes at once and comes back from the toast, with what is under it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { name, made, title } = await projectWithItems(api, tenant);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, title).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    const toasts = page.locator('[data-work-toasts]');
    await expect(toasts).toContainText(title);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(itemRow(page, title)).toHaveCount(0);
    await toasts.getByRole('button', { name: 'Undo' }).click();
    await expect(itemRow(page, title)).toHaveCount(1);
  });

  test('is behind the project’s menu; restores by the keyboard, and asks before it deletes for good', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const { name, made, title } = await deletedProject(api, tenant);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: 'Trash' }).click();
    const rows = page.locator('[data-deletion]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(LONG);

    await page.getByRole('button', { name: `Delete “${LONG}” for good` }).click();
    const question = page.getByRole('dialog');
    await expect(question).toContainText(LONG);
    await expect(question).toContainText('cannot be undone');
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(2);

    await page.getByRole('button', { name: `Restore “${LONG}”` }).focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(page.getByRole('button', { name: `Restore “${title}”` })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'The trash is empty' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('emptied after a question that names the number of items, those under a deleted one with it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { made } = await deletedProject(api, tenant);
    await signIn();
    await page.setViewportSize({ width: 390, height: 844 });
    await openTrash(page, made);
    const empty = page.getByRole('button', { name: 'Empty the trash' });
    expect((await empty.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_PX);
    await empty.click();
    const question = page.getByRole('dialog');
    await expect(question).toContainText('3 items');
    for (const name of ['Cancel', 'Empty the trash']) {
      const box = await question.getByRole('button', { name }).boundingBox();
      expect(box?.height, name).toBeGreaterThanOrEqual(TOUCH_PX);
    }
    await question.getByRole('button', { name: 'Empty the trash' }).click();
    await expect(page.getByRole('heading', { name: 'The trash is empty' })).toBeVisible();
  });

  test('the page, its question, the way to it from an item’s link, an archived project’s and the empty page @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const { made, ids } = await projectWithItems(api, tenant);
    const [under = '', long = ''] = ids;
    const at = `/api/workspaces/${tenant.workspaceId}`;
    await signIn();
    await page.goto(made.path);
    await itemRow(page, LONG).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    const toasts = page.locator('[data-work-toasts]');
    await expect(toasts).toContainText('Moved to the trash');
    await expectNoAxe(toasts);
    await api('dogancan').del(`${at}/work-items/${under}`);

    await openTrash(page, made);
    await expectNoAxe(undefined, ['region']);
    await page.getByRole('button', { name: `Delete “${LONG}” for good` }).click();
    await expectNoAxe(page.getByRole('dialog'));
    await page.keyboard.press('Escape');

    await api('dogancan').patch(`${at}/projects/${made.detail.id}`, { archived: true });
    await openTrash(page, made);
    await expect(page.getByText(/^This project is archived/)).toBeVisible();
    await expect(page.locator('[data-act]')).toHaveCount(0);
    await expectNoAxe(undefined, ['region']);
    await api('dogancan').patch(`${at}/projects/${made.detail.id}`, { archived: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/w/${tenant.slug}/projects/i/${long}`);
    await expect(page.getByText('is in the trash')).toBeVisible();
    await expectNoAxe(undefined, ['region']);
    for (const act of [
      page.getByRole('button', { name: 'Restore' }),
      page.getByRole('button', { name: 'Open the trash' }),
    ])
      expect((await act.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_PX);

    await openTrash(page, made);
    for (const left of [1, 0]) {
      await page.locator('[data-act="restore"]').first().click();
      await expect(page.locator('[data-deletion]')).toHaveCount(left);
    }
    await expect(page.getByRole('heading', { name: 'The trash is empty' })).toBeVisible();
    await expectNoAxe(undefined, ['region']);
    const back = page.getByRole('link', { name: 'Back to the project' });
    expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_PX);
  });

  test('every title is read at 1440, 1024 and 820, and at 390 every act is a finger’s', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const { made, title } = await deletedProject(api, tenant);
    await signIn();
    for (const width of [1440, 1024, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await openTrash(page, made);
      const boxes = await page.evaluate((said) => {
        const row = [...document.querySelectorAll('[data-deletion]')].find((one) =>
          one.textContent.includes(said),
        );
        const words = row?.querySelector(`[title="${said}"]`);
        return {
          over: document.documentElement.scrollWidth - window.innerWidth,
          cut: (words?.scrollHeight ?? 0) - (words?.clientHeight ?? 0),
          width: words?.getBoundingClientRect().width ?? 0,
          acts: [...document.querySelectorAll('[data-deletion] [data-act]')].map((act) => {
            const { height, width: across } = act.getBoundingClientRect();
            return Math.min(height, across);
          }),
        };
      }, title);
      expect(boxes.over, `overflow at ${String(width)}`).toBeLessThanOrEqual(0);
      expect(boxes.cut, `the title cut at ${String(width)}`).toBeLessThanOrEqual(1);
      expect(boxes.width, `the title's room at ${String(width)}`).toBeGreaterThan(100);
      if (width === 390) for (const act of boxes.acts) expect(act).toBeGreaterThanOrEqual(TOUCH_PX);
    }
  });

  test('an item opened by its own address while it is there has its acts in one line, all of one height', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { ids } = await projectWithItems(api, tenant);
    const [itemId = ''] = ids;
    await api('dogancan').del(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`);
    await signIn();
    for (const [width, height] of [
      [1440, 32],
      [390, TOUCH_PX],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/w/${tenant.slug}/projects/i/${itemId}`);
      const main = page.getByRole('main');
      await expect(main.getByRole('status')).toContainText('is in the trash');
      const boxes = await main
        .getByRole('button', { name: /^(Restore|Open the trash)$/ })
        .evaluateAll((all) =>
          all.map((button) => {
            const { top, height } = button.getBoundingClientRect();
            return { top, height };
          }),
        );
      expect(boxes.map((box) => box.height)).toEqual([height, height]);
      expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
    }
  });

  test('the address an item had over the Overview leads to the item, and says it is there once it is', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { made, title, ids } = await projectWithItems(api, tenant);
    const [itemId = ''] = ids;
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects?item=${itemId}`);
    await expect(page.locator('[data-item-panel]')).toContainText(title);
    await expect(page).toHaveURL(new RegExp(`${made.path}\\?item=${itemId}$`));
    await api('dogancan').del(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`);
    await page.goto(`/w/${tenant.slug}/projects?item=${itemId}`);
    await expect(page.locator('[data-work-toasts]')).toContainText('It is in the trash');
    await expect(page).toHaveURL(/\/projects\/none$/);
  });

  test('an item opened from My work and deleted in its panel is not among the work on the way back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { made } = await projectWithItems(api, tenant);
    const title = uniqueName('Kira sözleşmesi');
    await addItem(api('dogancan'), tenant.workspaceId, made.detail.id, title, {
      parentId: made.stages[0]?.id,
      assigneeId: tenant.userIds.dogancan,
    });
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/mine`);
    await itemRow(page, title).focus();
    await page.keyboard.press('Enter');
    const panel = page.locator('[data-item-panel]');
    await panel.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.locator('[data-work-toasts]')).toContainText('Moved to the trash');
    const readAgain = page.waitForResponse(/\/my-work\?/);
    await page.goBack();
    await readAgain;
    await expect(page.getByRole('heading', { level: 1, name: 'My work' })).toBeVisible();
    await expect(itemRow(page, title)).toHaveCount(0);
  });

  test('an item opened by its link while it is there says so, and Restore brings it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { name, made, title, ids } = await projectWithItems(api, tenant);
    const [itemId = ''] = ids;
    await api('dogancan').del(`/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`);
    await signIn();
    await page.goto(`${made.path}?item=${itemId}`);
    await projectReady(page, name);
    const toasts = page.locator('[data-work-toasts]');
    await expect(toasts).toContainText('It is in the trash');
    await toasts.getByRole('button', { name: 'Restore' }).click();
    await expect(itemRow(page, title)).toHaveCount(1);
  });
});
