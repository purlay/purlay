/**
 * A read in the background that the server cannot answer just then (D-515) takes nothing off the screen: the List's rows, the
 * Board's cards and the open item stay as they were held, and are read again by themselves, showing what changed meanwhile.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { itemRow, makeProject, populate, projectReady } from './projects-world';
import { uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const REFUSAL = {
  status: 503,
  contentType: 'application/json',
  body: JSON.stringify({
    error: { code: 'DATABASE_UNAVAILABLE', message: 'The database is busy. Try again.' },
  }),
};

/** Past what a read is taken as fresh for, so the next cause to read it does. */
const STALE_MS = 31_000;

/** Refuses every read of the project, its items and one item until let go; counts what it refused. */
const refuseReads = async (
  page: Page,
  projectId: string,
  itemId: string,
): Promise<{ readonly refused: () => number; readonly letGo: () => void }> => {
  let refusing = true;
  let refused = 0;
  const reads = new RegExp(
    `/api/workspaces/[^/]+/(projects/${projectId}(/items)?|work-items/${itemId})(\\?.*)?$`,
  );
  await page.route(reads, async (route) => {
    if (!refusing || route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    refused += 1;
    await route.fulfill(REFUSAL);
  });
  return {
    refused: () => refused,
    letGo: (): void => {
      refusing = false;
    },
  };
};

const VIEWS = [
  { view: 'list', query: '' },
  { view: 'board', query: '?view=board' },
] as const;

test.describe('a read in the background that fails for a moment (D-515)', () => {
  for (const { view, query } of VIEWS)
    test(`the ${view} and the open item stay, and are read again by themselves`, async ({
      page,
      context,
      signIn,
      api,
      tenant,
    }) => {
      const owner = api('dogancan');
      const name = uniqueName('Kalan depo');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
        leadId: tenant.userIds.dogancan,
      });
      const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
      await page.clock.install();
      await signIn();
      await page.goto(`${made.path}${query}${query === '' ? '?' : '&'}item=${busy.id}`);
      await projectReady(page, name);
      const panel = page.locator('[data-item-panel]');
      await expect(panel).toContainText('Raf sistemi kurulumu');
      const card = page.getByRole('main').getByText('Forklift kiralama');
      await expect(card).toBeVisible();

      const reads = await refuseReads(page, made.detail.id, busy.id);
      await page.clock.fastForward(STALE_MS);
      // Back from offline, what is stale is read again.
      await context.setOffline(true);
      await context.setOffline(false);
      // The project and its items at the least, each asked and asked once more.
      await expect.poll(reads.refused).toBeGreaterThanOrEqual(4);
      await expect(page.getByText('The project could not be loaded')).toHaveCount(0);
      await expect(card).toBeVisible();
      await expect(panel).toContainText('Raf sistemi kurulumu');

      await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${busy.id}`, {
        title: 'Raflar kuruldu',
      });
      reads.letGo();
      await expect(
        itemRow(page, 'Raflar kuruldu')
          .or(page.getByRole('main').getByText('Raflar kuruldu'))
          .first(),
      ).toBeVisible({
        timeout: 20_000,
      });
    });
});
