/**
 * An estimate for several rows at once, end to end (#2939, D-511): from the List bar’s “⋯” ⌘K asks for the value, what
 * is typed is read as an item's own field reads it, and Undo puts back what each had. Each change is read back from the server.
 */
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, snapshotOf } from './projects-world';
import { isNarrow, uniqueName } from './support';

test.use({ locale: 'tr-TR' });
// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

test('two rows are given an estimate from the bar, refused words say why, and Undo takes it back @look', async ({
  page,
  signIn,
  api,
  tenant,
  expectNoAxe,
}) => {
  test.setTimeout(60_000);
  const owner = api('dogancan');
  const name = uniqueName('Toplu tahmin');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çatı onarımı');
  const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Işık planı');
  const held = async (): Promise<unknown[]> => {
    const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
    return [first, second].map(({ id }) => items.find((item) => item.id === id)?.estimateMinutes);
  };
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);

  for (const title of ['Çatı onarımı', 'Işık planı']) {
    await itemRow(page, title).getByRole('checkbox').click();
  }
  const bar = page.getByRole('toolbar', { name: 'Seçili işler' });
  // The narrow project goes on to a phone's window; on the List the estimate is in the bar's “⋯” at either.
  if (isNarrow(page)) await page.setViewportSize({ width: 390, height: 844 });
  await bar.getByRole('button', { name: 'Daha fazla' }).click();
  await page.getByRole('menuitem', { name: 'Tahmin' }).click();

  const typed = page.getByRole('combobox', { name: 'Tahmin…' });
  await expect(typed).toBeFocused();
  await expectNoAxe();
  await typed.fill('yarın');
  await expect(
    page.getByRole('option', { name: 'Örneğin 6 sa ya da 1 sa 30 dk yazın' }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(typed).toBeFocused();
  await typed.fill('1,5sa');
  await expect(page.getByRole('option', { name: 'Tahmini 1 sa 30 dk yap' })).toBeVisible();
  await expectNoAxe();
  await page.keyboard.press('Enter');
  await expect.poll(held).toEqual([90, 90]);
  await expect(page.getByText('2 işe 1 sa 30 dk tahmin verildi')).toBeVisible();

  await page.getByRole('button', { name: 'Geri al' }).click();
  await expect.poll(held).toEqual([null, null]);
});
