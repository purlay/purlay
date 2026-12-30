/**
 * A computer whose clock is a day ahead of the server's, in a real browser: what it makes is listed by its id, one from the future
 * is refused (D-33), and it still makes an item, a project and an item out of a template.
 */
import { messageId, messageIdTime, type ItemTemplate, type WorkItem } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { projectReady } from './projects-world';
import { shellReady, wallClock } from './support';

const DAY = 24 * 60 * 60 * 1000;
/** Of the page's time and the server's, and of the test's own steps. */
const NEAR = 60_000;

test('with the clock a day ahead an item, a project and an item from a template are made', async ({
  newcomer,
}) => {
  test.setTimeout(60_000);
  const maker = await newcomer('clock-ahead');
  const workspace = await workspaceFor(maker);
  const api = `/api/workspaces/${workspace.id}`;
  const page = await maker.page();
  await page.clock.install({ time: new Date(wallClock().getTime() + DAY) });
  const madeUnder: string[] = [];
  page.on('response', (response) => {
    if (response.status() === 201 && response.request().method() === 'POST') {
      const { id } = response.request().postDataJSON() as { id?: string };
      if (id !== undefined) madeUnder.push(id);
    }
  });
  await page.goto(`/w/${workspace.slug}/projects`);
  await shellReady(page);
  expect(await page.evaluate('Date.now()')).toBeGreaterThan(wallClock().getTime() + DAY / 2);

  const dialog = page.getByRole('dialog', { name: 'New item' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await page.keyboard.press('c');
  await title.fill('Tabela ölçüleri');
  await title.press('Enter');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('main').getByRole('link', { name: 'New project' }).first().click();
  const project = page.getByRole('dialog', { name: 'New project' });
  await project.getByRole('textbox', { name: 'Name' }).fill('Iğdır şubesi');
  await project.getByRole('button', { name: 'Create project' }).click();
  await expect(project).toHaveCount(0);

  expect(madeUnder).toHaveLength(2);
  const projectId = madeUnder[1] ?? '';
  const source = await maker.api.post<WorkItem>(`${api}/work-items`, {
    title: 'Açılış',
    projectId,
  });
  await maker.api.post<ItemTemplate>(`${api}/projects/${projectId}/item-templates`, {
    id: messageId(wallClock()),
    name: 'Açılış listesi',
    fromItemId: source.id,
  });
  await page.goto(`/w/${workspace.slug}/projects/p/${projectId}`);
  await projectReady(page, 'Iğdır şubesi');
  const start = page.getByRole('main').getByRole('group', { name: 'New item' });
  await start.getByRole('button').last().click();
  await page.getByRole('menuitem', { name: 'Açılış listesi' }).click();
  await title.fill('Van açılışı');
  await title.press('Enter');
  await expect(dialog).toHaveCount(0);

  expect(madeUnder).toHaveLength(3);
  for (const id of madeUnder)
    expect(Math.abs(messageIdTime(id) - wallClock().getTime())).toBeLessThan(NEAR);
});
