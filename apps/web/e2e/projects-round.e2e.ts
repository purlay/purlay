/** The small defects the check before v0.21.0 found in Projects (#3048), each held where a person meets it. */
import type { Locator, Page } from '@playwright/test';
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient } from './support';

test.use({ ownPeople: { per: 'file' } });

const project = async (
  owner: ApiClient,
  tenant: { readonly workspaceId: string; readonly slug: string },
  leadId?: string,
): Promise<{ readonly made: MadeProject; readonly stageId: string; readonly name: string }> => {
  const name = uniqueName('Küçük işler');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    ...(leadId === undefined ? {} : { leadId }),
  });
  const [plan] = made.stages;
  if (plan === undefined) throw new Error('no stages');
  return { made, stageId: plan.id, name };
};

test('Enter saves the title in the item panel and the focus stays in the field', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId } = await project(owner, tenant);
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', {
    parentId: stageId,
  });
  await signIn();
  await page.goto(`${made.path}?item=${item.id}`);
  const title = page.locator('[data-item-panel]').getByRole('textbox', { name: 'Title' });
  await title.click();
  await title.press('End');
  await title.pressSequentially(' alındı');
  await title.press('Enter');
  await expect(title).toBeFocused();
  const read = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
  await expect
    .poll(async () => (await owner.get<{ title: string }>(read)).title)
    .toBe('Raf ölçüsü alındı');
  // A second change in the same visit is saved too, and said to be in nobody's way.
  await title.pressSequentially(' bugün');
  await title.press('Enter');
  await expect
    .poll(async () => (await owner.get<{ title: string }>(read)).title)
    .toBe('Raf ölçüsü alındı bugün');
  await expect(page.getByText('Changed by')).toHaveCount(0);
});

test('a Retry that succeeds leaves the focus on the page’s heading', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId, name } = await project(owner, tenant);
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', { parentId: stageId });
  let refusing = true;
  await page.route(`**/api/workspaces/*/projects/${made.detail.id}/items*`, async (route) => {
    if (refusing) await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    else await route.fallback();
  });
  await signIn();
  await page.goto(made.path);
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible({ timeout: 20_000 });
  refusing = false;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(itemRow(page, 'Raf ölçüsü')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name })).toBeFocused();
});

test('under forced colours a Board card keeps an edge @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId } = await project(owner, tenant);
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', { parentId: stageId });
  await page.emulateMedia({ forcedColors: 'active' });
  await signIn();
  await page.goto(`${made.path}?view=board`);
  const card = page.locator('[data-board-card]').first();
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS('border-top-width', '1px');
  await expect(card).toHaveCSS('border-top-style', 'solid');
});

test('a stage heading’s counts and dates each stay on one line at 1024', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId, name } = await project(owner, tenant);
  // A stage with a long name, as the finding's had: the heading's words are then short of room.
  await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${stageId}`, {
    title: 'Hazırlık, keşif ve belediye izinlerinin toplanması — Iğdır şubesi',
    dueOn: '2020-01-06',
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', { parentId: stageId });
  await page.setViewportSize({ width: 1024, height: 768 });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);
  const heading = page.locator('main [data-stage-row]').first();
  for (const words of [/done$/, /^Due /, /late$/]) {
    const lines = await heading.getByText(words).evaluate((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect(lines, String(words)).toBe(1);
  }
});

test('a long title on the Overview’s cards starts at the left, as it wraps @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId } = await project(owner, tenant, tenant.userIds.dogancan);
  await addItem(
    owner,
    tenant.workspaceId,
    made.detail.id,
    'Raf sistemi kurulumu ve yangın tüpü denetimi için belediyeden beklenen izin — Iğdır şubesi',
    {
      parentId: stageId,
      priority: 'urgent',
      dueOn: '2020-01-06',
      assigneeId: tenant.userIds.dogancan,
    },
  );
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
  const link = page.locator('#w-att [data-d~="nx"]').first();
  await expect(link).toBeVisible();
  await expect(link).toHaveCSS('text-align', 'start');
});

test('a row just made is washed over its pinned box and name too', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const { made, stageId, name } = await project(owner, tenant);
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', { parentId: stageId });
  await page.setViewportSize({ width: 900, height: 768 });
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);
  await expect(page.locator('main [data-pinned]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add item to Plan' }).click();
  await page.keyboard.type('Yeni raf');
  await page.keyboard.press('Enter');
  const washed = (row: Locator): Promise<number> =>
    row.evaluate(
      (each) =>
        each.getAnimations({ subtree: true }).filter((animation) => {
          const effect = animation.effect as KeyframeEffect | null;
          return (
            effect?.pseudoElement === '::before' &&
            effect.target?.getAttribute('data-row-ground') === 'pinned'
          );
        }).length,
    );
  await expect.poll(() => washed(itemRow(page, 'Yeni raf')), { intervals: [50] }).toBe(2);
});

/** Which controls a finger cannot reach over 44 px of height, hit by a point 21 px above and below their middle. */
const unreached = async (controls: Locator): Promise<readonly string[]> => {
  const short: string[] = [];
  for (const control of await controls.filter({ visible: true }).all()) {
    await control.scrollIntoViewIfNeeded();
    const reach = await control.evaluate((each) => {
      const box = each.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const middle = box.top + box.height / 2;
      let tall = 0;
      for (let y = middle - 30; y <= middle + 30; y += 1) {
        const hit = document.elementFromPoint(x, y);
        if (hit !== null && each.contains(hit)) tall += 1;
      }
      return { tall, name: each.getAttribute('aria-label') ?? each.textContent };
    });
    if (reach.tall < 43) short.push(`${reach.name}: ${String(reach.tall)}`);
  }
  return short;
};

test.describe('under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const reaches = async (controls: Locator): Promise<void> => {
    await expect(controls.first()).toBeVisible();
    expect(await unreached(controls)).toEqual([]);
  };

  test('a project’s view tabs, its trash’s crumb and Edit project’s tick take a finger', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const { made, name } = await project(owner, tenant, tenant.userIds.dogancan);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await reaches(page.locator('main [data-view-tabs] a'));
    await page.goto(`${made.path}/trash`);
    await reaches(page.getByRole('main').getByRole('navigation').getByRole('link'));
    await page.goto(`${made.path}?edit=1`);
    await page.getByRole('main').getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: /Edit project/ }).click();
    const holds = page.getByRole('dialog').locator('label', { hasText: 'Holds others' }).first();
    await reaches(holds);
  });

  test('Ideas’ filters, votes and decisions, and the forms’ Save and Cancel take a finger', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const { made, stageId } = await project(owner, tenant);
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü', {
      parentId: stageId,
    });
    const idea = await owner.post<{ readonly id: string }>(
      `/api/workspaces/${tenant.workspaceId}/ideas`,
      {
        id: messageId(wallClock()),
        title: uniqueName('Bir fikir'),
        detail: { kind: 'idea' },
        source: 'web',
      },
    );
    await signIn();
    const ideas = `/w/${tenant.slug}/projects/ideas`;
    await page.goto(ideas);
    const main = page.getByRole('main');
    await reaches(main.getByRole('button', { name: /^(Type|Source|Sort)/ }));
    await page.goto(`${ideas}?idea=${idea.id}`);
    const panel = page.locator('[data-idea-panel]');
    await reaches(panel.getByRole('button', { name: /vote|^Follow|^(Do|Later|No)/ }));
    await page.goto(ideas);
    await main.getByRole('button', { name: 'New idea' }).click();
    const form = page.getByRole('dialog', { name: 'New idea' });
    await reaches(form.getByRole('button', { name: /^(Cancel|Save)$/ }));
    await page.goto(`${made.path}?item=${item.id}`);
    await page.locator('[data-item-panel] [data-labels]').first().click();
    await page.getByText(/Manage labels/).click();
    const labels = page.getByRole('dialog').last();
    await reaches(labels.getByRole('button', { name: /^(Add label|Cancel|Save)$/ }));
    // A phone has no ⌥ and arrows, so is not told of them; what the order does is still said.
    await expect(labels.getByText(/Drag to reorder/)).toBeHidden();
    await expect(labels.getByText(/group by label in this order/)).toBeVisible();
  });
});

const phoneSheet = async (page: Page, slug: string, dialog: string): Promise<Locator> => {
  await page.goto(`/w/${slug}/projects?new=item`);
  const sheet = page.getByRole('dialog', { name: dialog });
  await expect(sheet).toBeVisible();
  return sheet;
};

for (const [locale, words] of [
  ['en', { dialog: 'New item', buttons: ['Cancel', /^Create and|^Create \+/, 'Create'] }],
  ['tr', { dialog: 'Yeni iş', buttons: ['Vazgeç', /^Oluştur(?!$)/, 'Oluştur'] }],
] as const) {
  test(`New item’s buttons stand in one row on a phone (${locale})`, async ({
    page,
    signIn,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => {
      localStorage.setItem('purlay.locale', value);
    }, locale);
    await signIn();
    const sheet = await phoneSheet(page, tenant.slug, words.dialog);
    const tops: number[] = [];
    for (const name of words.buttons) {
      const box = await sheet
        .getByRole('button', { name, exact: typeof name === 'string' })
        .boundingBox();
      tops.push(Math.round(box?.y ?? -1));
    }
    expect(new Set(tops).size).toBe(1);
  });
}
