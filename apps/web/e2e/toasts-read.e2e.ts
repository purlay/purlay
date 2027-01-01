/**
 * The toast being read when a fourth comes (#2499, D-494), by the keyboard in a real browser: it stays with its Undo, the next
 * oldest goes, and as it is used the focus goes back where it came from.
 */
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

test('after a click, the first Tab onto a toast’s button beside a sheet wears the ring (#2592) @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Vitrin');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);

  await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'New item' });
  const title = sheet.getByRole('textbox', { name: 'Title' });
  await title.fill(uniqueName('Raf'));
  await sheet.getByRole('button', { name: 'Create and add another' }).click();
  const open = page.locator('[data-work-toasts]').getByRole('button', { name: 'Open' });
  await expect(open).toBeVisible();
  await title.fill(uniqueName('Zemin'));
  await title.click();
  await expect(page.locator('html')).toHaveAttribute('data-pointer', '');

  // Placed, not typed: the Tab below is the first key since the click.
  await sheet.getByRole('button', { name: 'Create', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(open).toBeFocused();
  await expect(open).toHaveCSS('outline-style', 'solid');

  // And a click alone asks for no ring.
  await title.click();
  await open.focus();
  await expect(open).toHaveCSS('outline-style', 'none');
});

test('a fourth toast takes the next oldest, not the one with the focus, whose Undo gives the focus back', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Depo');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const titles = ['Raf', 'Sayım', 'Etiket', 'Sevk'].map((title) => uniqueName(title));
  for (const title of titles)
    await addItem(owner, tenant.workspaceId, made.detail.id, title, {
      parentId: made.stages[0]?.id,
    });
  const [first = '', second = '', third = '', fourth = ''] = titles;
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);

  // A toast is said once the server took the act: the fourth's answer is held until the first is being read.
  const answered = Promise.withResolvers<undefined>();
  let deletes = 0;
  await page.route('**/work-items/*', async (route) => {
    if (route.request().method() === 'DELETE') {
      deletes += 1;
      if (deletes === 4) await answered.promise;
    }
    await route.fallback();
  });

  const toasts = page.locator('[data-work-toasts] [data-toast]:not(.animate-work-toast-out)');
  const askToDelete = async (title: string): Promise<void> => {
    await itemRow(page, title).click({ button: 'right' });
    // The row's menu is over the toasts that stand where it opens: a press that waited for one to leave would find fewer of
    // them standing (#2749).
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click({ timeout: 3_000 });
  };
  for (const title of [first, second, third]) {
    await askToDelete(title);
    await expect(itemRow(page, title)).toHaveCount(0);
  }
  await expect(toasts).toHaveCount(3);
  await askToDelete(fourth);
  // Left where the menu was, the pointer would rest on a toast, which then is being read too.
  await page.mouse.move(0, 0);

  const from = page.getByRole('main').getByRole('button').first();
  await from.focus();
  await expect(from).toBeFocused();
  const undo = toasts.filter({ hasText: first }).getByRole('button', { name: 'Undo' });
  await undo.focus();
  const taken = page.waitForResponse((response) => response.request().method() === 'DELETE');
  answered.resolve(undefined);
  await taken;

  // Under 900 px what is drawn stays and the fourth waits its turn (D-494); at a desk the next oldest makes way at once.
  const waits = isNarrow(page);
  await expect(toasts.filter({ hasText: fourth })).toHaveCount(waits ? 0 : 1);
  await expect(toasts).toHaveCount(3);
  await expect(toasts.filter({ hasText: second })).toHaveCount(waits ? 1 : 0);
  await expect(undo).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(itemRow(page, first)).toHaveCount(1);
  await expect(from).toBeFocused();
  // The one that waited is drawn once there is room; at a desk it is there already.
  await expect(toasts.filter({ hasText: fourth })).toHaveCount(1);
});
