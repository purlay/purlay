/**
 * The item panel opened by its address keeps room for the project's fields while the items are read (#2179): the count comes
 * with the project, before the fields do, so the description does not drop when they land.
 */
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { uniqueName, wallClock } from './support';
import { addItem, makeProject } from './projects-world';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const KINDS = ['text', 'person', 'checkbox'] as const;

for (const width of [1280, 390] as const) {
  test(`at ${String(width)} a project’s fields have their room before they come`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Alan yeri'),
    );
    for (const kind of KINDS)
      await owner.post(`/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`, {
        id: messageId(wallClock()),
        name: `Alan ${kind}`,
        kind,
      });
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Rampa ölçümü');
    await signIn();
    // The project's items are held, so the panel stays in its waiting shape long enough to be measured.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/projects\/[^/?]+\/items(\?.*)?$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`${made.path}?item=${item.id}`);
    const description = page.getByRole('region', { name: 'Description' });
    await expect(page.locator('[data-fields-waiting]')).toBeVisible();
    const waiting = await description.boundingBox();
    release();
    await expect(page.locator('[data-description-waiting]')).toHaveCount(0);
    await expect(page.getByRole('region', { name: /^Fields/ })).toBeVisible();
    const read = await description.boundingBox();
    if (waiting === null || read === null) throw new Error('the description is not drawn');
    expect(read.y).toBe(waiting.y);
  });
}
