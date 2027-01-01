/**
 * The Overview's Items (#2386) in the browser: the items of every project in one list, filtered from a chip, kept over a reload,
 * saved as a view, opened in its panel; items of two projects changed together (D-563); and the same list on a phone.
 */
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject } from './projects-world';

// A workspace of the test's own: the list is of every project there is, and the seeded one has many.
test.use({ ownPeople: {} });

test('lists every project’s open items, filters from a chip, saves the view and opens an item @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  for (const [name, title, priority] of [
    ['Bandırma depo', 'Raf kurulumu', 'high'],
    ['Gebze hattı', 'Forklift eğitimi', 'low'],
  ] as const) {
    const made = await makeProject(owner, workspace, name, { templateId: 'blank' });
    await addItem(owner, tenant.workspaceId, made.detail.id, title, { priority });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=items`);
  const main = page.getByRole('main');
  const rows = main.locator('[data-item-row]');
  await expect(rows).toHaveCount(2);
  await expect(main.locator('[data-d="sub"]')).toContainText('2 open items');
  await expectNoAxe(main);

  await main.getByRole('button', { name: /^Priority/ }).click();
  await page.getByRole('checkbox', { name: 'High' }).click();
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);

  await main.getByRole('button', { name: /^View / }).click();
  await page.getByRole('menuitem', { name: 'Save as a new view…' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Acil olanlar');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(main.getByRole('button', { name: /^View Acil olanlar/ })).toBeVisible();

  await rows.first().click();
  const panel = page.locator('[data-item-panel]');
  await expect(panel.getByText('Raf kurulumu').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(rows.first()).toBeFocused();
});

test('changes chosen items of two projects at once, with one Undo @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  const owner = api('dogancan');
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  for (const [name, title] of [
    ['Bandırma depo', 'Raf kurulumu'],
    ['Gebze hattı', 'Forklift eğitimi'],
  ] as const) {
    const made = await makeProject(owner, workspace, name, { templateId: 'blank' });
    await addItem(owner, tenant.workspaceId, made.detail.id, title);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=items`);
  const main = page.getByRole('main');
  const rows = main.locator('[data-item-row]');
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole('checkbox').click();
  await rows
    .last()
    .getByRole('checkbox')
    .click({ modifiers: ['Shift'] });
  const bar = page.getByRole('toolbar', { name: 'Selected items' });
  await expect(bar.getByRole('status')).toHaveText('2 selected');
  // Two projects, two sets of statuses: it says so to whoever reaches it.
  await bar.getByRole('button', { name: 'Status' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('Each project has its own statuses.');
  await expectNoAxe(main);

  // On a phone it is in "⋯": the arrows reach it, its reason is its description, and Enter leaves it where it is.
  await page.setViewportSize({ width: 390, height: 844 });
  await bar.getByRole('button', { name: 'More' }).focus();
  await page.keyboard.press('Enter');
  const off = page.getByRole('menuitem', { name: 'Status' });
  await page.keyboard.press('Home');
  await expect(off).toBeFocused();
  await expect(off).toHaveAttribute('aria-disabled', 'true');
  await expect(off).toHaveAccessibleDescription(/^Each project has its own statuses\./);
  await page.keyboard.press('Enter');
  await expect(off).toBeFocused();
  await expectNoAxe(page.getByRole('menu'));
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  await bar.getByRole('button', { name: 'Mark done' }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByText('Marked 2 items done')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveCount(2);
});

test('scrolls its own rows and reads a further page only as their end comes near', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    'Bandırma depo',
    { templateId: 'blank' },
  );
  for (const from of [0, 80]) {
    await owner.post(`/api/workspaces/${tenant.workspaceId}/work-items/batch`, {
      items: Array.from({ length: 80 }, (_, at) => ({
        // Any moment: the id's own random part keeps them apart.
        id: messageId(new Date('2026-12-01T00:00:00Z')),
        title: `Koli ${String(from + at + 1)}`,
        projectId: made.detail.id,
      })),
    });
  }
  const pages: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/all-items?')) pages.push(request.url());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=items`);
  const main = page.getByRole('main');
  await expect(main.locator('[data-item-row]').first()).toBeVisible();
  // The first page is shorter than what a list draws in windows, so it is drawn whole; nothing more is asked while its end is
  // far off.
  await expect(main.locator('[data-d="sub"]')).not.toContainText('160');
  expect(pages).toHaveLength(1);
  await main.getByRole('grid').evaluate((grid) => {
    grid.scrollTop = grid.scrollHeight;
  });
  await expect(main.locator('[data-d="sub"]')).toContainText('160 open items');
  expect(pages).toHaveLength(2);
});

test('keeps inside a phone’s window, a row in two lines @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    'Bandırma depo',
    { templateId: 'blank' },
  );
  await addItem(
    owner,
    tenant.workspaceId,
    made.detail.id,
    'Sorumlulukların kararlaştırılamayanlarının yeniden değerlendirilmesi',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=items`);
  const row = page.getByRole('main').locator('[data-item-row]');
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Bandırma depo').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // A title of long words takes its second line, and the row still holds all of it.
  const title = row.getByText(/^Sorumlulukların/).first();
  const lines = await title.evaluate(
    (element) => element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight),
  );
  expect(Math.round(lines)).toBe(2);
  expect(await row.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  await expectNoAxe(page.getByRole('main'));

  // Held, the row is chosen: its box comes, its words move aside for it, and the page is no wider.
  const at = await title.boundingBox();
  if (at === null) throw new Error('the title is not drawn');
  await page.mouse.move(at.x + 20, at.y + 10);
  await page.mouse.down();
  const sheet = page.getByRole('toolbar', { name: 'Selected items' });
  await expect(sheet).toBeVisible();
  await page.mouse.up();
  await expect(row.getByRole('checkbox')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoAxe(page.getByRole('main'));
});

test('a row takes a List row’s keys and menu; a held finger chooses it @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  const owner = api('dogancan');
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  for (const [name, title] of [
    ['Bandırma depo', 'Raf kurulumu'],
    ['Gebze hattı', 'Forklift eğitimi'],
  ] as const) {
    const made = await makeProject(owner, workspace, name, { templateId: 'blank' });
    await addItem(owner, tenant.workspaceId, made.detail.id, title);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects?view=items`);
  const rows = page.getByRole('main').locator('[data-item-row]');
  await expect(rows).toHaveCount(2);

  await rows.first().click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: /^Change due date/ })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Move/ })).toHaveCount(0);
  await expectNoAxe(menu);
  await page.keyboard.press('Escape');
  await expect(rows.first()).toBeFocused();

  await page.keyboard.press('Shift+F10');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(rows.first()).toBeFocused();

  await page.keyboard.press('i');
  await expect(page.getByText('Assigned 1 item to you').first()).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  const row = rows.first();
  const box = await row.boundingBox();
  if (box === null) throw new Error('no row');
  const at = {
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: box.x + 60,
    clientY: box.y + 14,
  };
  await row.dispatchEvent('pointerdown', at);
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeVisible();
  await row.dispatchEvent('pointerup', at);
  await expect(row.getByRole('checkbox')).toBeChecked();
  await expect(page.getByRole('menu')).toHaveCount(0);
});
