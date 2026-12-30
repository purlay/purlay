/**
 * A project made from a template that carries fields starts with them on the web (D-523): in the List's head after its own
 * columns, and in an item's panel, empty, where the first value is written. One from a template that carries none has none.
 */
import type { ProjectSnapshot } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

const TEMPLATES = [
  { templateId: 'software-team', fields: ['Environment'] },
  { templateId: 'staged-delivery', fields: ['Waiting for', 'Document link'] },
  { templateId: 'simple-list', fields: [] },
  { templateId: 'blank', fields: [] },
] as const;

for (const { templateId, fields } of TEMPLATES) {
  test(`a project made from ${templateId} shows ${fields.length === 0 ? 'no field' : fields.join(' and ')}`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Şablondan');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId,
      locale: 'en',
      templateFields: true,
    });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Rampa ölçümü');
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    // A phone's List has no head: its fields are in the panel.
    if (!isNarrow(page)) {
      const heads = await page
        .getByRole('main')
        .getByRole('treegrid')
        .getByRole('columnheader')
        .allTextContents();
      const known = ['Environment', 'Waiting for', 'Document link'];
      expect(heads.filter((head) => known.includes(head))).toEqual([...fields]);
    }

    await page.goto(`${made.path}?item=${item.id}`);
    const panel = page.locator('[data-item-panel]');
    await expect(panel.getByRole('textbox', { name: 'Title' })).toBeVisible();
    for (const field of fields)
      await expect(panel.getByRole('button', { name: new RegExp(`^${field}:`) })).toBeVisible();
    if (templateId !== 'software-team') return;

    // The first value, chosen in the panel, is the item's.
    await panel.getByRole('button', { name: /^Environment:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Production' }).click();
    await expect(panel.getByRole('button', { name: 'Environment: Production' })).toBeVisible();
    await expect
      .poll(async () => {
        const snapshot = await owner.get<ProjectSnapshot>(
          `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/items`,
        );
        return snapshot.items.find((each) => each.id === item.id)?.values;
      })
      .toEqual({ '0': 0 });
  });
}
