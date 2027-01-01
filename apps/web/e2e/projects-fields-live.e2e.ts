/**
 * Two people and one project (D-514): the fields and options one of them changes show in the other's open project, with no
 * reload and no change of focus, and an editor left open follows them. Only real sockets and a real server say so.
 */
import { messageId, type ProjectField } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject } from './projects-world';
import { uniqueName, wallClock } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

test('a field and its options changed by another person show in the open project', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName('Canlı depo'),
    { leadId: tenant.userIds.dogancan },
  );
  const fields = `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`;
  const [green, red] = [messageId(wallClock()), messageId(wallClock())];
  const stage = await owner.post<ProjectField>(fields, {
    id: messageId(wallClock()),
    name: 'Aşama',
    kind: 'select',
    options: [
      { id: green, name: 'Yeşil', tone: 'green' },
      { id: red, name: 'Kırmızı', tone: 'red' },
    ],
  });
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Rampa ölçümü');
  await signIn('alice');
  await page.goto(`${made.path}?item=${item.id}`);
  const panel = page.locator('[data-item-panel]');
  const value = panel.getByRole('button', { name: /^Aşama:/ });
  const editor = page.locator('[data-cell-editor]');
  await value.click();
  await expect(editor.getByRole('menuitemradio', { name: 'Kırmızı' })).toBeVisible();

  // The editor stays open while the other person works.
  await owner.patch(`${fields}/${stage.id}/options/${red}`, { name: 'Mor' });
  await expect(editor.getByRole('menuitemradio', { name: 'Mor' })).toHaveCount(0);
  const yellow = messageId(wallClock());
  await owner.post(`${fields}/${stage.id}/options`, { id: yellow, name: 'Sarı' });
  await owner.del(`${fields}/${stage.id}/options/${green}`);
  await expect(editor.getByRole('menuitemradio', { name: 'Yeşil' })).toHaveCount(0);
  await expect(page.getByText('“Yeşil” was removed from Aşama.')).toBeVisible();
  await page.keyboard.press('Escape');

  // Opened again, it offers what the field holds now.
  await value.click();
  await expect(editor.getByRole('menuitemradio', { name: 'Mor' })).toBeVisible();
  await expect(editor.getByRole('menuitemradio', { name: 'Sarı' })).toBeVisible();
  await page.keyboard.press('Escape');

  const note = await owner.post<ProjectField>(fields, {
    id: messageId(wallClock()),
    name: 'Not',
    kind: 'text',
  });
  await expect(panel.getByRole('button', { name: /^Not:/ })).toBeVisible();
  await owner.patch(`${fields}/${note.id}`, { name: 'Açıklama' });
  await expect(panel.getByRole('button', { name: /^Açıklama:/ })).toBeVisible();
  await owner.del(`${fields}/${note.id}`);
  await expect(panel.getByRole('button', { name: /^Açıklama:/ })).toHaveCount(0);
});
