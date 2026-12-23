/**
 * A description whose save the real server refuses as stale every time it is sent, another person changing another field of the
 * item just before each: the text is kept and said, it is there when the item opens again, and it never goes over a
 * description somebody else wrote meanwhile (#2490).
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, itemRow } from './projects-world';
import { uniqueName, type ApiClient } from './support';

/** How often a save is sent before it is given up (`STALE_RETRIES`, `item-description.tsx`). */
const TRIES = 3;
const TITLE = 'Vitrin camı';
const MINE = 'İğneli ışık, çöğüş şart';

interface Refused {
  /** What says the text was kept. */
  readonly toast: Locator;
  readonly panel: Locator;
  readonly description: Locator;
  readonly stored: () => Promise<string>;
  /** Somebody else's write of the item, by the API. */
  readonly theirs: (change: Readonly<Record<string, unknown>>) => Promise<unknown>;
}

/** The description written, and the panel closed on it while each try of its save is refused. */
const closeOnRefused = async (
  page: Page,
  {
    api,
    signIn,
    tenant,
  }: {
    readonly api: (persona: 'dogancan' | 'carol') => ApiClient;
    readonly signIn: () => Promise<void>;
    readonly tenant: { readonly workspaceId: string; readonly slug: string };
  },
): Promise<Refused> => {
  const owner = api('dogancan');
  const name = uniqueName('Saklanan açıklama');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const task = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
    parentId: made.stages[0]?.id,
  });
  const path = `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`;
  const theirs = (change: Readonly<Record<string, unknown>>): Promise<unknown> =>
    api('carol').patch(path, change);
  let tries = 0;
  await page.route(`**${path}`, async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH' && request.postData()?.includes('"body"') === true) {
      tries += 1;
      if (tries <= TRIES) await theirs({ priority: tries % 2 === 0 ? 'low' : 'high' });
    }
    await route.fallback();
  });
  await signIn();
  await page.goto(`${made.path}?item=${task.id}`);
  await projectReady(page, name);
  const panel = page.locator('[data-item-panel]');
  const description = panel.getByRole('textbox', { name: 'Description' });
  await description.click();
  await expect(description).toHaveAttribute('contenteditable', 'true');
  await expect(description).toBeFocused();
  await page.keyboard.type(MINE);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // Said once the last refusal is answered and the item read back: what somebody writes from here on comes after it was kept.
  const toast = page.getByRole('alert').filter({ hasText: 'Your text is kept here' });
  await expect(toast).toBeVisible();
  expect(tries).toBe(TRIES);
  return {
    toast,
    panel,
    description,
    stored: async () => (await owner.get<{ body: string }>(path)).body,
    theirs,
  };
};

test('a description refused as stale each time is said, is there when the item opens again, and saves', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const { toast, panel, description, stored } = await closeOnRefused(page, { api, signIn, tenant });
  await expect(toast.getByRole('button', { name: 'Copy it' })).toBeVisible();
  expect(await stored()).toBe('');
  await itemRow(page, TITLE).getByText(TITLE).click();
  await expect(description).toHaveText(MINE);
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(stored).toBe(MINE);
});

test('a kept description never goes over one somebody wrote since: theirs stands, and the person is asked', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const { panel, description, stored, theirs } = await closeOnRefused(page, {
    api,
    signIn,
    tenant,
  });
  await theirs({ body: 'onların sözü', bodyFormat: 'markdown' });
  await itemRow(page, TITLE).getByText(TITLE).click();
  await expect(description).toHaveText(MINE);
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use mine' })).toBeVisible();
  await expect(description).toHaveText('onların sözü');
  expect(await stored()).toBe('onların sözü');
  await page.getByRole('button', { name: 'Use mine' }).click();
  await expect.poll(stored).toBe(MINE);
});
