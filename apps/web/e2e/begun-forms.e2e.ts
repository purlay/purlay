/**
 * What was typed into a form and not sent (#2483), in a real browser: left by a toast's Open, a press outside, Escape or Back,
 * Edit project and a message's edit open again with the words, and say so. Another person on the same page, which is never
 * loaded again, finds none of it.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { makeProject } from './projects-world';
import { rowWith, shellReady, uniqueName } from './support';

const BACK = 'The draft you closed is back';
const WAYS = ['a toast', 'a press outside', 'Escape', 'Back'] as const;

const subscribed = (page: Page): Promise<void> =>
  new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && /"event":"ACK".*"channels"/.test(payload)) resolve();
      });
    });
  });

const sidebar = (page: Page, name: string): Locator =>
  page.getByRole('link', { name: new RegExp(name) }).first();

/** Presses Open on the toast of a message `writer` sends now. */
const byToast = async (page: Page, writer: Newcomer, dmId: string): Promise<void> => {
  await writer.api.say(dmId, 'Bakar mısın?');
  // Not by its role: a modal dialog hides what is outside it from the accessibility tree.
  await page.locator('[role="status"] button', { hasText: 'Open conversation' }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${dmId}`));
};

/**
 * The page is `person`'s from here on, without being loaded again: it has their session's cookie, and a change of the workspace,
 * told to every open page, has it read the identity once more.
 */
const becomes = async (
  page: Page,
  person: Newcomer,
  workspace: { readonly id: string; readonly owner: Newcomer },
): Promise<void> => {
  const theirs = await person.page();
  await page.context().addCookies(await theirs.context().cookies());
  // Told again until it is heard: the page's socket may be between two connections.
  await expect(async () => {
    await workspace.owner.api.patch(`/api/workspaces/${workspace.id}`, { name: uniqueName('Ağ') });
    await expect(page.getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
      new RegExp(person.username, 'i'),
      { timeout: 2_000 },
    );
  }).toPass({ timeout: 20_000 });
};

test.describe('Edit project', () => {
  const dialogOf = (page: Page): Locator => page.getByRole('dialog', { name: 'Edit project' });
  const openForm = async (page: Page): Promise<Locator> => {
    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: /^Edit/ }).click();
    await expect(dialogOf(page)).toBeVisible();
    return dialogOf(page).getByRole('textbox', { name: 'Name', exact: true });
  };

  for (const way of WAYS)
    test(`left by ${way} opens again with the words`, async ({ newcomer }) => {
      test.setTimeout(60_000);
      const viewer = await newcomer('begun-viewer');
      const writer = await newcomer('begun-writer');
      const workspace = await workspaceFor(viewer, writer);
      const made = await makeProject(viewer.api, workspace, uniqueName('Şube'));
      const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
        userId: viewer.userId,
      });
      const page = await viewer.page();
      const listening = subscribed(page);
      // From the projects' own page, so that Back has one of this page's life to go to.
      await page.goto(`/w/${workspace.slug}/projects`);
      await shellReady(page);
      await listening;
      await sidebar(page, made.detail.name).click();
      await expect(page).toHaveURL(new RegExp(made.detail.id));

      const name = await openForm(page);
      await expect(name).toBeFocused();
      await page.keyboard.type(' — Iğdır');
      if (way === 'a toast') await byToast(page, writer, dm.id);
      else if (way === 'a press outside') await page.mouse.click(4, 4);
      else if (way === 'Escape') await page.keyboard.press('Escape');
      else await page.goBack();
      await expect(dialogOf(page)).toHaveCount(0);

      if (way === 'a toast') await page.goBack();
      if (way === 'Back') await page.goForward();
      const again = await openForm(page);
      await expect(again).toHaveValue(`${made.detail.name} — Iğdır`);
      await expect(dialogOf(page).getByText(BACK)).toBeVisible();
      // Its exit ended, the menu gives the focus to its button and the dialog takes it back: the first key still adds to the words.
      await expect(page.locator('[role="menu"]')).toHaveCount(0);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
              setTimeout(resolve, 0);
            });
          }),
      );
      await page.keyboard.type('!');
      await expect(again).toHaveValue(`${made.detail.name} — Iğdır!`);
      await dialogOf(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(await openForm(page)).toHaveValue(made.detail.name);
      await expect(dialogOf(page).getByText(BACK)).toHaveCount(0);
    });

  test('left by one person holds nothing of it for the next one on the page', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    const first = await newcomer('begun-first');
    const second = await newcomer('begun-second');
    const workspace = await workspaceFor(first, second);
    const made = await makeProject(first.api, workspace, uniqueName('Depo'));
    const page = await first.page();
    await page.goto(made.path);
    await shellReady(page);
    await openForm(page);
    await page.keyboard.type(' gizli kalsın');
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await becomes(page, second, { id: workspace.id, owner: first });
    await expect(await openForm(page)).toHaveValue(made.detail.name);
    await expect(dialogOf(page).getByText(BACK)).toHaveCount(0);
  });
});

test.describe('a message’s edit', () => {
  const editor = (page: Page): Locator => page.getByRole('textbox', { name: 'Edit your message' });
  const openEditor = async (page: Page, text: string): Promise<void> => {
    await rowWith(page, text).focus();
    await page.keyboard.press('e');
    await expect(editor(page)).toBeFocused();
  };

  for (const way of WAYS)
    test(`left by ${way} opens again with the words`, async ({ newcomer }) => {
      test.setTimeout(60_000);
      const viewer = await newcomer('begun-author');
      const writer = await newcomer('begun-other');
      const workspace = await workspaceFor(viewer, writer);
      const [here, elsewhere] = [uniqueName('duzen'), uniqueName('baska')];
      const [channel, another] = [
        await viewer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
          name: here,
          type: 'public',
        }),
        await viewer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
          name: elsewhere,
          type: 'public',
        }),
      ];
      await viewer.api.say(channel.id, 'toplantı öğlen');
      const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
        userId: viewer.userId,
      });
      const page = await viewer.page();
      const listening = subscribed(page);
      await page.goto(`/w/${workspace.slug}/c/${another.id}`);
      await shellReady(page);
      await listening;
      await sidebar(page, here).click();

      await openEditor(page, 'toplantı öğlen');
      await page.keyboard.type(' ikide');
      if (way === 'a toast') await byToast(page, writer, dm.id);
      // The editor stands in the page: what is outside it is another place.
      else if (way === 'a press outside') await sidebar(page, elsewhere).click();
      else if (way === 'Escape') await page.keyboard.press('Escape');
      else await page.goBack();
      await expect(editor(page)).toHaveCount(0);

      if (way === 'Back') await page.goForward();
      else if (way !== 'Escape') await page.goBack();
      await openEditor(page, 'toplantı öğlen');
      await expect(editor(page)).toHaveValue('toplantı öğlen ikide');
      const row = page.locator('[data-message-row]', { has: editor(page) });
      await expect(row.getByText(BACK)).toBeVisible();
      await row.getByRole('button', { name: 'Clear' }).click();
      await expect(editor(page)).toHaveValue('toplantı öğlen');
      await expect(editor(page)).toBeFocused();
    });

  test('is gone once another person has been on the page', async ({ newcomer }) => {
    test.setTimeout(60_000);
    const first = await newcomer('begun-first');
    const second = await newcomer('begun-second');
    const workspace = await workspaceFor(first, second);
    const channel = await first.api.post<{ id: string }>(
      `/api/workspaces/${workspace.id}/channels`,
      { name: uniqueName('duzen'), type: 'public' },
    );
    await second.api.post(`/api/channels/${channel.id}/join`);
    await first.api.say(channel.id, 'toplantı öğlen');
    const page = await first.page();
    await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
    await shellReady(page);
    await openEditor(page, 'toplantı öğlen');
    await page.keyboard.type(' gizli kalsın');
    await page.keyboard.press('Escape');
    // Nobody else edits it: what is asked is whether it outlived their time on the page.
    await becomes(page, second, { id: workspace.id, owner: first });
    await becomes(page, first, { id: workspace.id, owner: first });
    await openEditor(page, 'toplantı öğlen');
    await expect(editor(page)).toHaveValue('toplantı öğlen');
  });
});
