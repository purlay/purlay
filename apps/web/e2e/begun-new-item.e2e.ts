/**
 * New item closed while Create waits (#2483, D-520), in a real browser on a phone's width: the title sent is there until the answer,
 * what was written since stays after it, and the line that says so fits the window. And with the server's own ids, an item made
 * whose answer was lost is made once, though it went to the trash or to another project meanwhile.
 */
import { messageId, type ItemTemplate, type WorkItemPage } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, makeProject, projectReady, snapshotOf } from './projects-world';
import { shellReady, wallClock } from './support';

test('in Turkish, whose words are the longer, New item’s three buttons stand on one line', async ({
  newcomer,
}) => {
  const maker = await newcomer('begun-foot');
  const workspace = await workspaceFor(maker);
  const page = await maker.page();
  await page.addInitScript(() => {
    localStorage.setItem('purlay.locale', 'tr');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/w/${workspace.slug}/projects`);
  await page.getByRole('button', { name: 'Yeni iş', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Yeni iş' });
  const topOf = async (name: string | RegExp): Promise<number | undefined> =>
    (await dialog.getByRole('button', { name, exact: true }).boundingBox())?.y;
  await expect(dialog.getByRole('button', { name: 'Oluştur', exact: true })).toBeVisible();
  const create = await topOf('Oluştur');
  expect(create).toBeDefined();
  expect(await topOf('Vazgeç')).toBe(create);
  expect(await topOf(/^Oluştur ve /)).toBe(create);
});

test('New item closed while Create waits keeps what was written since, and makes the first once @look', async ({
  newcomer,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('begun-item');
  const workspace = await workspaceFor(maker);
  const page = await maker.page();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route(`**/api/workspaces/${workspace.id}/work-items`, async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });

  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  const line = dialog.locator('p', { hasText: 'The draft you closed is back' });
  await page.keyboard.press('c');
  await title.fill('Tabela ölçüleri');
  await title.press('Enter');
  await expect(title).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press('c');
  await expect(title).toHaveValue('Tabela ölçüleri');
  await expect(line).toBeVisible();
  await expectNoAxe(dialog);
  const [said, around] = [await line.boundingBox(), await dialog.boundingBox()];
  if (said === null || around === null) throw new Error('nothing is drawn');
  expect(said.x).toBeGreaterThanOrEqual(around.x);
  expect(said.x + said.width).toBeLessThanOrEqual(around.x + around.width);

  await title.fill('Işıklı tabela');
  answer();
  await expect(page.getByText('“Tabela ölçüleri” added to No project')).toBeVisible();
  await expect(title).toHaveValue('Işıklı tabela');
  await title.press('Enter');
  await expect(dialog).toHaveCount(0);
  const { data } = await maker.api.get<WorkItemPage>(
    `/api/workspaces/${workspace.id}/work-items?project=none`,
  );
  expect(data.map((item) => item.title).toSorted()).toEqual(['Işıklı tabela', 'Tabela ölçüleri']);

  await page.keyboard.press('c');
  await expect(title).toHaveValue('');
  await expect(line).toHaveCount(0);
  await title.fill('Yanlış');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await title.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Clear' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
});

test('an item in the trash by the second press, the window closed before its answer, is made anew once', async ({
  newcomer,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('begun-trash');
  const workspace = await workspaceFor(maker);
  const items = `/api/workspaces/${workspace.id}/work-items`;
  const live = async (): Promise<WorkItemPage['data']> =>
    (await maker.api.get<WorkItemPage>(`${items}?project=none`)).data;
  const page = await maker.page();
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let presses = 0;
  await page.route(`**${items}`, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    presses += 1;
    if (presses === 1) {
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    if (presses === 2) await held;
    await route.continue();
  });

  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await page.keyboard.press('c');
  await title.fill('Işıklı tabela');
  await title.press('Enter');
  await expect(page.getByText(/^The item was not added/)).toBeVisible();
  await expect(title).toHaveValue('Işıklı tabela');
  const [first] = await live();
  if (first === undefined) throw new Error('the first press made nothing');
  await maker.api.del(`${items}/${first.id}`);
  await expect(dialog.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
  await title.press('Enter');
  await expect.poll(() => presses).toBe(2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  answer();
  await expect(page.getByText('“Işıklı tabela” added to No project')).toBeVisible();
  await page.keyboard.press('c');
  await expect(title).toHaveValue('');
  expect((await live()).map((item) => item.title)).toEqual(['Işıklı tabela']);
});

test('a template’s item somebody moved after a lost answer is made once, and said where it is', async ({
  newcomer,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('begun-moved');
  const workspace = await workspaceFor(maker);
  const [here, there] = [
    await makeProject(maker.api, workspace, 'Vitrin'),
    await makeProject(maker.api, workspace, 'Depo'),
  ];
  const model = await addItem(maker.api, workspace.id, here.detail.id, 'Sürüm çıkar');
  await maker.api.post<ItemTemplate>(
    `/api/workspaces/${workspace.id}/projects/${here.detail.id}/item-templates`,
    { id: messageId(wallClock()), name: 'Sürüm', fromItemId: model.id },
  );
  const page = await maker.page();
  await page.goto(here.path);
  await projectReady(page, 'Vitrin');
  await page.route(
    '**/item-templates/*/items',
    async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    },
    { times: 1 },
  );
  const menu = page.getByRole('main').getByRole('group', { name: 'New item' });
  await menu.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Sürüm' }).click();
  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Sürüm çıkar');
  await title.fill('Sürüm 2');
  await title.press('Enter');
  await expect(page.getByText(/^The item was not added/)).toBeVisible();

  const made = (await snapshotOf(maker.api, workspace.id, here.detail.id)).filter(
    (item) => item.title === 'Sürüm 2',
  );
  expect(made).toHaveLength(1);
  await maker.api.patch(`/api/workspaces/${workspace.id}/work-items/${made[0]?.id ?? ''}`, {
    projectId: there.detail.id,
  });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await menu.getByRole('button').first().click();
  await expect(title).toHaveValue('Sürüm 2');
  await title.press('Enter');
  await expect(page.getByText('It is in Depo now.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  for (const [project, count] of [
    [here, 0],
    [there, 1],
  ] as const)
    expect(
      (await snapshotOf(maker.api, workspace.id, project.detail.id)).filter(
        (item) => item.title === 'Sürüm 2',
      ),
    ).toHaveLength(count);
});

test('a template’s item whose answer was lost, asked for again in another project, is made once', async ({
  newcomer,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('begun-other');
  const workspace = await workspaceFor(maker);
  const [here, there] = [
    await makeProject(maker.api, workspace, 'Vitrin'),
    await makeProject(maker.api, workspace, 'Depo'),
  ];
  const model = await addItem(maker.api, workspace.id, here.detail.id, 'Sürüm çıkar');
  await maker.api.post<ItemTemplate>(
    `/api/workspaces/${workspace.id}/projects/${here.detail.id}/item-templates`,
    { id: messageId(wallClock()), name: 'Sürüm', fromItemId: model.id },
  );
  const page = await maker.page();
  await page.goto(here.path);
  await projectReady(page, 'Vitrin');
  await page.route(
    '**/item-templates/*/items',
    async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    },
    { times: 1 },
  );
  const menu = page.getByRole('main').getByRole('group', { name: 'New item' });
  await menu.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Sürüm' }).click();
  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Sürüm çıkar');
  await title.fill('Sürüm 3');
  await title.press('Enter');
  await expect(page.getByText(/^The item was not added/)).toBeVisible();

  await dialog.getByRole('button', { name: /^Project: / }).click();
  await page.getByRole('menuitemradio', { name: 'Depo' }).click();
  await expect(dialog.getByRole('button', { name: 'Project: Depo' })).toBeVisible();
  await expect(title).toHaveValue('Sürüm 3');
  // Create waits for the types and the items of the project just chosen, and Enter before that does nothing.
  await expect(dialog.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
  await title.press('Enter');
  await expect(page.getByText('“Sürüm 3” had been made already')).toBeVisible();
  await expect(page.getByText('It is as you first asked, in Vitrin.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  for (const [project, count] of [
    [here, 1],
    [there, 0],
  ] as const)
    expect(
      (await snapshotOf(maker.api, workspace.id, project.detail.id)).filter(
        (item) => item.title === 'Sürüm 3',
      ),
    ).toHaveLength(count);
});
