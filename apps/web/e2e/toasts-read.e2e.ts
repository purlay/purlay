/**
 * The toast being read when a fourth comes (#2499, D-494), by the keyboard in a real browser: it stays with its Undo, the next
 * oldest goes, and as it is used the focus goes back where it came from.
 */
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { uniqueName } from './support';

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
    if (route.request().method() !== 'DELETE') return route.fallback();
    deletes += 1;
    if (deletes === 4) await answered.promise;
    return route.fallback();
  });

  const toasts = page.locator('[data-work-toasts] [data-toast]:not(.animate-work-toast-out)');
  const askToDelete = async (title: string): Promise<void> => {
    await itemRow(page, title).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  };
  for (const title of [first, second, third]) {
    await askToDelete(title);
    await expect(itemRow(page, title)).toHaveCount(0);
  }
  await expect(toasts).toHaveCount(3);
  await askToDelete(fourth);

  const from = page.getByRole('main').getByRole('button').first();
  await from.focus();
  await expect(from).toBeFocused();
  const undo = toasts.filter({ hasText: first }).getByRole('button', { name: 'Undo' });
  await undo.focus();
  answered.resolve(undefined);

  await expect(toasts.filter({ hasText: fourth })).toHaveCount(1);
  await expect(toasts).toHaveCount(3);
  await expect(toasts.filter({ hasText: second })).toHaveCount(0);
  await expect(undo).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(itemRow(page, first)).toHaveCount(1);
  await expect(from).toBeFocused();
});
