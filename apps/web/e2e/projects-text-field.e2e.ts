/**
 * A text field's editor over its cell (D-457), in Turkish, whose key hints are the longer ones: what is typed past a
 * hundred characters and counted never pushes anything out of the popover (#2245). Layout, so only a browser can say it.
 */
import { FIELD_TEXT_MAX, messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject } from './projects-world';
import { isNarrow, uniqueName, wallClock } from './support';

test.use({ locale: 'tr-TR' });

test('a long text field’s count stands inside its editor @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  // A phone's rows have no cells: its items are edited in the panel.
  test.skip(isNarrow(page), 'edited at a desk');
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName('Sayaçlı depo'),
    { leadId: tenant.userIds.dogancan },
  );
  await owner.post(`/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`, {
    id: messageId(wallClock()),
    name: 'Teslim notu',
    kind: 'text',
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Rampa ölçümü');
  await signIn();
  await page.goto(made.path);
  await itemRow(page, 'Rampa ölçümü').locator('[data-hint]').first().click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('textbox').fill('ö'.repeat(150));

  await expect(editor.getByText(`150/${String(FIELD_TEXT_MAX)}`)).toBeVisible();
  const spilling = await editor.evaluate((dialog) => {
    const box = dialog.getBoundingClientRect();
    const room = box.right - parseFloat(getComputedStyle(dialog).paddingRight);
    return [...dialog.querySelectorAll('span, label')]
      .filter((each) => each.getBoundingClientRect().right > room + 0.5)
      .map((each) => each.textContent);
  });
  expect(spilling).toEqual([]);
});
