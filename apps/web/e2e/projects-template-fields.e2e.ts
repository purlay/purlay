/**
 * A project made from a template that carries fields starts with them on the web (D-523): in the List's head after its own
 * columns, and in an item's panel, empty, where the first value is written. One from a template that carries none has none.
 */
import type { ProjectDetail, ProjectSnapshot } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const TEMPLATES = [
  { templateId: 'software-team', fields: ['Environment'] },
  { templateId: 'staged-delivery', fields: ['Waiting for', 'Document link'] },
  { templateId: 'simple-list', fields: [] },
  { templateId: 'blank', fields: [] },
] as const;

test.describe('on a Turkish page', () => {
  test.use({ locale: 'tr-TR' });

  test('a project made in the dialog has its statuses in Turkish', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'Yeni proje' });
    await dialog.getByRole('radio', { name: /^Basit liste/ }).click();
    await dialog.getByRole('textbox', { name: 'Ad', exact: true }).fill(uniqueName('Iğdır deposu'));
    // A key of the test's own: one another project of the workspace holds is refused.
    await dialog
      .getByRole('textbox', { name: 'Anahtar' })
      .fill(`T${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    const answered = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/workspaces/${tenant.workspaceId}/projects`,
    );
    await dialog.getByRole('button', { name: 'Projeyi oluştur' }).click();
    const { id } = (await (await answered).json()) as ProjectDetail;
    const kept = await api('dogancan').get<ProjectDetail>(
      `/api/workspaces/${tenant.workspaceId}/projects/${id}`,
    );
    expect(kept.statuses.map((status) => status.name)).toEqual(['Yapılacak', 'Bitti']);
  });
});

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
