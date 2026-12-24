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

/** The page asks again who is here, as it does after a lost connection. */
const askAgain = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });

/** The description written, and the panel closed on it while each try of its save is refused. */
const closeOnRefused = async (
  page: Page,
  {
    api,
    signIn,
    tenant,
  }: {
    readonly api: (persona: 'dogancan' | 'alice' | 'carol') => ApiClient;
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

interface Conflict {
  readonly panel: Locator;
  readonly description: Locator;
  /** The toast that holds the person's text. */
  readonly offer: Locator;
  readonly stored: () => Promise<string>;
  /** The person's description saved just after somebody else's, which is shown in its place. */
  readonly giveWay: (theirs: string) => Promise<void>;
}

/** An item open in its panel, beside `others` on the List. */
const openForConflict = async (
  page: Page,
  { api, signIn, tenant }: Parameters<typeof closeOnRefused>[1],
  others: readonly string[] = [],
): Promise<Conflict> => {
  const owner = api('dogancan');
  const name = uniqueName('Bekleyen açıklama');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const add = (title: string): ReturnType<typeof addItem> =>
    addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: made.stages[0]?.id });
  const task = await add(TITLE);
  for (const other of others) await add(other);
  const path = `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`;
  // The description somebody else writes just before the person's own save is taken.
  let theirs: string | null = null;
  await page.route(`**${path}`, async (route) => {
    const body = theirs;
    if (route.request().method() === 'PATCH' && body !== null) {
      theirs = null;
      await api('alice').patch(path, { body, bodyFormat: 'markdown' });
    }
    await route.fallback();
  });
  await signIn();
  await page.goto(`${made.path}?item=${task.id}`);
  await projectReady(page, name);
  const panel = page.locator('[data-item-panel]');
  const description = panel.getByRole('textbox', { name: 'Description' });
  const offer = page
    .locator('[data-work-toasts] > div')
    .filter({ has: page.getByRole('button', { name: 'Use mine' }) });
  return {
    panel,
    description,
    offer,
    stored: async () => (await owner.get<{ body: string }>(path)).body,
    giveWay: async (written): Promise<void> => {
      theirs = written;
      await description.click();
      await expect(description).toHaveAttribute('contenteditable', 'true');
      await expect(description).toBeFocused();
      await page.keyboard.type(MINE);
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(offer).toBeVisible();
      await expect(description).toHaveText(written);
    },
  };
};

test('a description that gave way to somebody else’s is offered until it is closed, and goes with the person who wrote it', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  await page.clock.install();
  const { description, offer, stored, giveWay } = await openForConflict(page, {
    api,
    signIn,
    tenant,
  });

  await giveWay('onların sözü');
  await expect(offer).toContainText(`· ${TITLE}`);
  await page.clock.runFor(60_000);
  await expect(offer).toBeVisible();
  await offer.getByRole('button', { name: 'Close' }).click();
  await expect(offer).toHaveCount(0);
  expect(await stored()).toBe('onların sözü');

  await giveWay('yine onların');
  // Another person signs in in this browser, and the page asks again who is here as it does after a lost connection: it is
  // the same page all along, never loaded again.
  await page.evaluate(() => {
    document.documentElement.dataset['samePage'] = 'yes';
  });
  await signIn('carol');
  const askedAgain = page.waitForResponse((response) => response.url().endsWith('/api/me'));
  await askAgain(page);
  expect(await (await askedAgain).json()).toMatchObject({ user: { id: tenant.userIds.carol } });
  await expect(offer).toHaveCount(0);
  await expect(description).toHaveText('yine onların');
  await expect(page.locator('html')).toHaveAttribute('data-same-page', 'yes');
  expect(await stored()).toBe('yine onların');
});

for (const width of [390, 1440])
  test(`at ${String(width)} an offer is reached by Tab from the field written in, whose own save leaves it there`, async ({
    page,
    signIn,
    api,
    tenant,
    browserName,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const { description, offer, stored, giveWay } = await openForConflict(page, {
      api,
      signIn,
      tenant,
    });
    await giveWay('onların sözü');
    await description.click();
    await expect(description).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' ve benim');
    const useMine = offer.getByRole('button', { name: 'Use mine' });
    await page.keyboard.press('Tab');
    await expect.poll(stored).toBe('onların sözü ve benim');
    await expect(offer).toBeVisible();
    // Beside the panel, which covers the page, Tab goes round both; Safari's own Tab passes the panel's buttons by, its Option+Tab
    // does not. At a desk the toast is reached from the page.
    if (width === 390)
      await expect(async () => {
        await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
        await expect(useMine).toBeFocused({ timeout: 50 });
      }).toPass({ intervals: [0], timeout: 15_000 });
    else await useMine.focus();
    await page.keyboard.press('Enter');
    await expect.poll(stored).toBe(MINE);
    await expect(offer).toHaveCount(0);
    await expect(page.locator('body')).not.toBeFocused();
  });

for (const [width, height, undos] of [
  // Room for one, and too low for what is drawn: the offer is what goes under the foot, until the others have gone.
  [360, 180, 1],
  [390, 400, 2],
  [1440, 900, 2],
] as const)
  test(`at ${String(width)} by ${String(height)} an offer takes no place from what comes after it, nor is it thrown away`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const others = ['Raf sistemi', 'Zemin etüdü', 'Işık ölçümü'];
    await page.setViewportSize({ width, height: 844 });
    const { panel, offer, stored, giveWay } = await openForConflict(
      page,
      { api, signIn, tenant },
      others,
    );
    await giveWay('onların sözü');
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(panel).toBeHidden();
    await page.setViewportSize({ width, height });
    const passing = page
      .locator('[data-work-toasts] [data-toast]:not(.animate-work-toast-out)')
      .filter({ hasNotText: 'Use mine' });
    // The number of a status, on the row with the focus: its toast has the Undo.
    const change = async (title: string): Promise<void> => {
      await itemRow(page, title).focus();
      await page.keyboard.press('4');
    };
    for (const title of others.slice(0, undos)) await change(title);
    await expect(passing.getByRole('button', { name: 'Undo' })).toHaveCount(undos);

    await page.route('**/work-items/*', async (route) => {
      if (route.request().method() === 'PATCH') await route.fulfill({ status: 500, json: {} });
      else await route.fallback();
    });
    await change('Işık ölçümü');
    await expect(passing).toHaveCount(undos + 1);
    await expect(page.locator('[data-work-toasts] [role="alert"]')).toHaveCount(1);
    await expect(offer).toHaveCount(1);
    for (const toast of await passing.all()) await expect(toast).toBeInViewport({ ratio: 1 });
    if (undos > 1) await expect(offer).toBeInViewport({ ratio: 1 });

    const close = offer.getByRole('button', { name: 'Close' });
    await close.focus();
    await page.keyboard.press('Enter');
    await expect(offer).toHaveCount(0);
    await expect(itemRow(page, 'Işık ölçümü')).toBeFocused();
    expect(await stored()).toBe('onların sözü');
  });

for (const back of ['dogancan', 'carol'] as const)
  test(`a kept description when the session ends by itself and ${back === 'dogancan' ? 'the same person comes back: it is there' : 'another person signs in: nothing of it is'}`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { panel, description, stored } = await closeOnRefused(page, { api, signIn, tenant });
    const item = page.url();
    await page.evaluate(() => {
      document.documentElement.dataset['samePage'] = 'yes';
    });
    await page.context().clearCookies();
    await askAgain(page);
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole('button', { name: 'Copy it' })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(MINE);

    // The sign-in screen reads who is here, as after a password, and goes on by itself.
    await signIn(back);
    await askAgain(page);
    await expect(page).not.toHaveURL(/\/sign-in/);
    // Back at the project in the page as it stands, never loaded again.
    await page.evaluate((path) => {
      history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, item);
    await itemRow(page, TITLE).getByText(TITLE).click();
    await expect(description).toHaveText(back === 'dogancan' ? MINE : 'Add a description');
    await expect(page.locator('html')).toHaveAttribute('data-same-page', 'yes');
    if (back === 'dogancan') {
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(stored).toBe(MINE);
      return;
    }
    await description.click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    expect(await stored()).toBe('');
  });

test('the panel closed and opened again while a save is out shows theirs as the toast says, and offers the text once', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Yolda kalan');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const task = await addItem(owner, tenant.workspaceId, made.detail.id, TITLE, {
    parentId: made.stages[0]?.id,
  });
  const path = `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`;
  const reopened = Promise.withResolvers<undefined>();
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() === 'PATCH') await reopened.promise;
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
  await itemRow(page, TITLE).getByText(TITLE).click();
  await expect(description).toHaveText(MINE);

  await api('alice').patch(path, { body: 'onların sözü', bodyFormat: 'markdown' });
  reopened.resolve(undefined);
  const offer = page.getByRole('button', { name: 'Use mine' });
  await expect(offer).toBeVisible();
  await expect(description).toHaveText('onların sözü');
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(offer).toHaveCount(1);
  await offer.click();
  await expect.poll(async () => (await owner.get<{ body: string }>(path)).body).toBe(MINE);
});
