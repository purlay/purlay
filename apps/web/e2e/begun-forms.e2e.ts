/**
 * What was typed into a form and not sent (#2483), in a real browser: left by a toast's Open, a press outside, Escape or Back,
 * Edit project, a message's edit and the forms that make something open again with the words, and say so. Another person on the same page, which is never
 * loaded again, finds none of it.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectDetail } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { makeProject } from './projects-world';
import { isNarrow, openNav, rowWith, shellReady, uniqueName } from './support';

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

/** A narrow window's navigation gone, and the focus it gives back as it goes given. */
const navigationClosed = async (page: Page): Promise<void> => {
  if (!isNarrow(page)) return;
  await expect(page.getByRole('dialog', { name: 'Workspace' })).toHaveCount(0);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
};

/** Goes by the sidebar's link, which a narrow window keeps behind its toggle. */
const goBySidebar = async (page: Page, name: string): Promise<void> => {
  const nav = await openNav(page);
  await nav
    .getByRole('link', { name: new RegExp(name) })
    .first()
    .click();
  await navigationClosed(page);
};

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
    await openNav(page);
    await expect(page.getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
      new RegExp(person.username, 'i'),
      { timeout: 2_000 },
    );
  }).toPass({ timeout: 20_000 });
  if (isNarrow(page)) await page.keyboard.press('Escape');
  await navigationClosed(page);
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
      await goBySidebar(page, made.detail.name);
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

  test('says what somebody else saved while it was open before it sends, and keeps their type', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    const viewer = await newcomer('begun-viewer');
    const workspace = await workspaceFor(viewer);
    const made = await makeProject(viewer.api, workspace, uniqueName('Şube'));
    const at = `/api/workspaces/${workspace.id}/projects/${made.detail.id}`;
    const read = (): Promise<ProjectDetail> => viewer.api.get<ProjectDetail>(at);
    /** The project's types with `added` after them, saved from elsewhere, which tells this page nothing. */
    const addTypes = async (added: readonly string[]): Promise<void> => {
      const { types } = await read();
      await viewer.api.put(`${at}/types`, {
        types: [
          ...types.map(({ id, name, glyph, contains }) => ({ id, name, glyph, contains })),
          ...added.map((name) => ({ name, glyph: 'task', contains: false })),
        ],
      });
    };
    // As many as a project takes, with one of each person’s to come: what stands above them is out of sight where Save is.
    await addTypes(Array.from({ length: 7 }, (_, at) => `Tür ${String(at + 1)}`));
    const page = await viewer.page();
    await page.goto(made.path);
    await shellReady(page);
    await openForm(page);
    const dialog = dialogOf(page);
    await dialog.getByRole('textbox', { name: 'Description' }).fill('Benim açıklamam');
    await dialog.getByRole('button', { name: 'Add', exact: true }).first().click();

    const { types } = await read();
    await viewer.api.patch(at, { description: 'Başkasının açıklaması' });
    await addTypes(['Başkasının türü']);

    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      dialog.getByText('Not saved yet: it changed meanwhile. Look it over, then save again.'),
    ).toBeInViewport();
    await expect(
      dialog.getByText(
        'Changed meanwhile: Description. Saving puts yours in its place. Changed meanwhile: Types. Saving adds your changes to it.',
      ),
    ).toBeVisible();
    expect((await read()).description).toBe('Başkasının açıklaması');

    await dialog.getByRole('button', { name: /^(Save|Try again)$/ }).click();
    await expect(dialog).toHaveCount(0);
    const saved = await read();
    expect(saved.description).toBe('Benim açıklamam');
    expect(saved.types.map((type) => type.name).sort()).toEqual(
      [...types.map((type) => type.name), 'Başkasının türü', 'New type'].sort(),
    );

    // Taken, it is no draft: theirs is there on opening again, and a save of the description alone leaves the lists be.
    await openForm(page);
    await expect(dialog.getByText(BACK)).toHaveCount(0);
    await dialog.getByRole('textbox', { name: 'Description' }).fill('Yalnız açıklama');
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT') sent.push(request.url());
    });
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const after = await read();
    expect([after.description, after.types]).toEqual(['Yalnız açıklama', saved.types]);
    expect(sent).toEqual([]);
  });

  test.describe('under a finger', () => {
    test.use({ hasTouch: true });

    test('Clear takes a finger’s height, and its line is as high as a mouse’s', async ({
      newcomer,
    }) => {
      const viewer = await newcomer('begun-finger');
      const made = await makeProject(viewer.api, await workspaceFor(viewer), uniqueName('Şube'));
      const page = await viewer.page();
      await page.goto(made.path);
      await shellReady(page);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      test.skip(!coarse, 'this engine draws a touch screen as a mouse’s');
      await openForm(page);
      await page.keyboard.type(' 2');
      await page.keyboard.press('Escape');
      await expect(dialogOf(page)).toHaveCount(0);
      await openForm(page);
      const clear = dialogOf(page).getByRole('button', { name: 'Clear' });
      const { reach, line } = await clear.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const middle = box.left + box.width / 2;
        const hits = (y: number): boolean => document.elementFromPoint(middle, y) === button;
        let [top, bottom] = [box.top + box.height / 2, box.top + box.height / 2];
        while (hits(top - 1)) top -= 1;
        while (hits(bottom + 1)) bottom += 1;
        return { reach: bottom - top + 1, line: box.height };
      });
      expect(reach).toBeGreaterThanOrEqual(43);
      expect(line).toBeLessThan(24);
    });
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

test.describe('what is being made in a project', () => {
  const back = (dialog: Locator): Locator => dialog.getByText(BACK);

  test('New project left by Back is there again on Forward, and gone once it is made', async ({
    newcomer,
  }) => {
    const viewer = await newcomer('begun-maker');
    const workspace = await workspaceFor(viewer);
    const page = await viewer.page();
    await page.goto(`/w/${workspace.slug}/projects`);
    await shellReady(page);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    const open = async (): Promise<Locator> => {
      await page.getByRole('main').getByRole('link', { name: 'New project' }).first().click();
      await expect(dialog).toBeVisible();
      return dialog.getByRole('textbox', { name: 'Name', exact: true });
    };
    const name = uniqueName('Iğdır şubesi');
    await (await open()).fill(name);
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await page.goForward();
    await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(name);
    await expect(back(dialog)).toBeVisible();
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(await open()).toHaveValue('');
    await expect(back(dialog)).toHaveCount(0);
  });

  test('a project made though its answer was lost is answered by the next Create, not made twice', async ({
    newcomer,
  }) => {
    const viewer = await newcomer('begun-lost');
    const workspace = await workspaceFor(viewer);
    const page = await viewer.page();
    const projects = `/api/workspaces/${workspace.id}/projects`;
    // The server makes it; the first time the connection goes before the answer is there.
    let lost = false;
    await page.route(
      (url) => url.pathname === projects,
      async (route) => {
        if (route.request().method() !== 'POST' || lost) {
          await route.fallback();
          return;
        }
        lost = true;
        await route.fetch();
        await route.abort('connectionreset');
      },
    );
    await page.goto(`/w/${workspace.slug}/projects`);
    await shellReady(page);
    await page.getByRole('main').getByRole('link', { name: 'New project' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    const name = uniqueName('Iğdır şubesi');
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog.getByText(/The project was not made/)).toBeVisible();
    await dialog.getByRole('button', { name: /Create project|Try again/ }).click();
    await expect(page.getByText(`“${name}” had been made already`)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const { data } = await viewer.api.get<{ data: readonly { name: string }[] }>(projects);
    expect(data.filter((each) => each.name === name)).toHaveLength(1);
  });

  test('a field left by a press outside is there again, and the next key adds to its name', async ({
    newcomer,
  }) => {
    const viewer = await newcomer('begun-field');
    const made = await makeProject(viewer.api, await workspaceFor(viewer), uniqueName('Şube'));
    const page = await viewer.page();
    test.skip(isNarrow(page), 'a field is made from the List’s head, a desk’s');
    await page.goto(made.path);
    await shellReady(page);
    const dialog = page.getByRole('dialog', { name: 'New field' });
    const open = async (): Promise<Locator> => {
      // The standard List hides columns, so the "+" offers them first and the kinds under New field (D-545).
      await page.getByRole('button', { name: 'Add column' }).first().click();
      await page.getByRole('menuitem', { name: 'New field' }).click();
      await page.getByRole('menuitem', { name: /^Text/ }).click();
      await expect(dialog).toBeVisible();
      // The menu's exit ends with the focus on its button, and the dialog takes it back.
      await expect(page.locator('[role="menu"]')).toHaveCount(0);
      return dialog.getByRole('textbox', { name: 'Name', exact: true });
    };
    await expect(await open()).toBeFocused();
    await page.keyboard.type('Bölge');
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);
    const again = await open();
    await expect(again).toHaveValue('Bölge');
    await expect(back(dialog)).toBeVisible();
    await expect(again).toBeFocused();
    await page.keyboard.type('!');
    await expect(again).toHaveValue('Bölge!');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(await open()).toHaveValue('');
  });

  test('a view left by Escape is there again with its name, seen by the person alone', async ({
    newcomer,
  }) => {
    const viewer = await newcomer('begun-view');
    const made = await makeProject(viewer.api, await workspaceFor(viewer), uniqueName('Şube'));
    const page = await viewer.page();
    test.skip(isNarrow(page), 'the view bar’s form is a desk’s');
    await page.goto(made.path);
    await shellReady(page);
    const form = page.getByRole('dialog', { name: 'New view' });
    const open = async (): Promise<Locator> => {
      await page.getByRole('main').getByRole('button', { name: 'Add view' }).click();
      await page.getByRole('menuitem', { name: 'New view…' }).click();
      await expect(form).toBeVisible();
      return form.getByRole('textbox', { name: /^Name/ });
    };
    await (await open()).fill('Geciken işler');
    await form.getByRole('radio', { name: /Everyone in this project/ }).click();
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);
    const again = await open();
    await expect(again).toHaveValue('Geciken işler');
    await expect(back(form)).toHaveText(/Choose again: Who sees it/);
    await expect(form.getByRole('radio', { name: /Only me/ })).toBeChecked();
    await expect(again).toBeFocused();
    await page.keyboard.type('!');
    await expect(again).toHaveValue('Geciken işler!');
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
      await goBySidebar(page, here);

      await openEditor(page, 'toplantı öğlen');
      await page.keyboard.type(' ikide');
      if (way === 'a toast') await byToast(page, writer, dm.id);
      // The editor stands in the page: what is outside it is another place.
      else if (way === 'a press outside') await goBySidebar(page, elsewhere);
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
