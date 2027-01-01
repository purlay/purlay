/**
 * An item moved to another project from its panel, through the real server: it leaves this project, so its panel closes and Back
 * goes to where the person was before it, never to an address that names it here; and while the answer is awaited, the project
 * read again without it (the server has moved it already) says nothing of it being missing.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Persona } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, type MadeProject } from './projects-world';
import { shellReady, uniqueName, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

const MISSING = 'isn’t in this project';
const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

declare global {
  interface Window {
    /** The frames asked for while they are held; none are held while it is not set. */
    heldFrames?: FrameRequestCallback[] | undefined;
  }
}

/** Runs in the page: lets a test hold every frame asked for (`heldFrames`), as a machine too busy to draw does. */
const holdableFrames = (): void => {
  const ask = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback): number =>
    window.heldFrames === undefined ? ask(callback) : -window.heldFrames.push(callback);
};

interface Moving {
  readonly name: string;
  readonly made: MadeProject;
  readonly destination: string;
  readonly title: string;
  readonly next: string;
}

/** Two projects, and in the first an item of the signed-in person's to move, with another after it. */
const twoProjects = async (
  api: (persona: Persona) => ApiClient,
  tenant: Tenant,
): Promise<Moving> => {
  const owner = api('dogancan');
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  const name = uniqueName('Şube');
  const made = await makeProject(owner, workspace, name);
  const destination = uniqueName('Depo');
  await makeProject(owner, workspace, destination);
  const under = { parentId: made.stages[0]?.id, assigneeId: tenant.userIds.dogancan };
  const title = uniqueName('Kira sözleşmesi');
  const next = uniqueName('Kurulum');
  await addItem(owner, tenant.workspaceId, made.detail.id, title, under);
  await addItem(owner, tenant.workspaceId, made.detail.id, next, under);
  return { name, made, destination, title, next };
};

const moveTo = async (page: Page, destination: string): Promise<void> => {
  await panelOf(page).getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Move to project…' }).press('ArrowRight');
  await page.getByRole('menuitem', { name: destination, exact: true }).press('Enter');
};

const deleteOpen = async (page: Page): Promise<void> => {
  await panelOf(page).getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
};

/** The move said, and nothing said to be missing; the panel gone from the screen and from the address. */
const expectMoved = async (page: Page, destination: string): Promise<void> => {
  const toasts = page.locator('[data-work-toasts] > div');
  await expect(toasts.filter({ hasText: `Moved to ${destination}` })).toHaveCount(1);
  await expect(toasts.filter({ hasText: MISSING })).toHaveCount(0);
  await expect(panelOf(page)).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('item')).toBe(false);
};

test.describe('an item moved to another project from its panel', () => {
  test('leaves nothing for Back to stop at: from the List to the List, from My work to My work', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const inList = await twoProjects(api, tenant);
    const inMyWork = await twoProjects(api, tenant);
    await signIn();
    await page.goto(inList.made.path);
    await projectReady(page, inList.name);
    await itemRow(page, inList.title).getByText(inList.title).click();
    await expect(panelOf(page)).toBeVisible();
    await moveTo(page, inList.destination);
    await expectMoved(page, inList.destination);
    await expect(itemRow(page, inList.next)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${inList.made.path}$`));
    await expect(panelOf(page)).toHaveCount(0);
    await expect(page.getByText(MISSING)).toHaveCount(0);

    const myWork = `/w/${tenant.slug}/projects/mine`;
    await page.goto(myWork);
    await shellReady(page);
    await page.getByRole('main').getByText(inMyWork.title, { exact: true }).last().click();
    await expect(panelOf(page)).toBeVisible();
    await moveTo(page, inMyWork.destination);
    await expectMoved(page, inMyWork.destination);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${myWork}$`));
    await expect(page.getByText(MISSING)).toHaveCount(0);
  });

  test('on a phone, leaves nothing for Back to stop at but My work, where its row was opened', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { destination, title } = await twoProjects(api, tenant);
    await signIn();
    await page.setViewportSize({ width: 390, height: 844 });
    const myWork = `/w/${tenant.slug}/projects/mine`;
    await page.goto(myWork);
    await shellReady(page);
    await itemRow(page, title).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Open' }).click();
    await expect(panelOf(page)).toBeVisible();
    await moveTo(page, destination);
    await expectMoved(page, destination);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${myWork}$`));
    await expect(page.getByText(MISSING)).toHaveCount(0);
  });

  test('is held in its panel until the move is answered, though the window comes back and the panel is opened again meanwhile, and the page draws no frame', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const { name, made, destination, title, next } = await twoProjects(api, tenant);
    await signIn();
    // A busy machine draws no frame for half a second: held here from the first close to the answer, so both closes wait for one.
    await page.addInitScript(holdableFrames);
    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, title).getByText(title).click();
    await expect(panelOf(page)).toBeVisible();

    // The server moves it at once; its answer waits for the test.
    const answer = Promise.withResolvers<undefined>();
    const moved = Promise.withResolvers<undefined>();
    await page.route('**/work-items/*', async (route) => {
      if (route.request().method() !== 'PATCH') {
        await route.fallback();
        return;
      }
      const response = await route.fetch();
      moved.resolve(undefined);
      await answer.promise;
      await route.fulfill({ response });
    });
    await moveTo(page, destination);
    await moved.promise;
    await page.evaluate(() => {
      window.heldFrames = [];
    });
    // Sent, not pressed: Playwright's own press waits for the frames held here.
    await panelOf(page).getByRole('button', { name: 'Close' }).dispatchEvent('click');
    await expect(itemRow(page, title)).toBeFocused();
    await page.goBack();
    await expect(panelOf(page)).toBeVisible();

    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
    // Read again without it: its row is gone, and its panel is not.
    await expect(itemRow(page, title)).toHaveCount(0);
    await expect(panelOf(page).getByRole('textbox', { name: 'Title' })).toHaveValue(title);
    await expect(page.getByText(MISSING)).toHaveCount(0);

    answer.resolve(undefined);
    await expectMoved(page, destination);
    const held = await page.evaluate(() => {
      const waiting = window.heldFrames ?? [];
      window.heldFrames = undefined;
      requestAnimationFrame((at) => {
        for (const callback of waiting) callback(at);
      });
      return waiting.length;
    });
    // Both closes were waiting, or this shows nothing.
    expect(held).toBeGreaterThanOrEqual(2);
    await expect(itemRow(page, next)).toBeFocused();
  });
});

test.describe('an item deleted from its panel', () => {
  test('leaves nothing for Back to stop at: from the List to the List, from My work to My work', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const inList = await twoProjects(api, tenant);
    const inMyWork = await twoProjects(api, tenant);
    const expectGone = async (): Promise<void> => {
      await expect(panelOf(page)).toHaveCount(0);
      expect(new URL(page.url()).searchParams.has('item')).toBe(false);
      await expect(page.getByText(MISSING)).toHaveCount(0);
    };
    await signIn();
    await page.goto(inList.made.path);
    await projectReady(page, inList.name);
    await itemRow(page, inList.title).getByText(inList.title).click();
    await deleteOpen(page);
    await expectGone();
    await expect(itemRow(page, inList.next)).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${inList.made.path}$`));
    await expectGone();

    const myWork = `/w/${tenant.slug}/projects/mine`;
    await page.goto(myWork);
    await shellReady(page);
    await page.getByRole('main').getByText(inMyWork.title, { exact: true }).last().click();
    await deleteOpen(page);
    await expectGone();
    // Said as it is from a project, with the way back.
    await expect(itemRow(page, inMyWork.title)).toHaveCount(0);
    await page.locator('[data-work-toasts]').getByRole('button', { name: 'Undo' }).click();
    await expect(itemRow(page, inMyWork.title)).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${myWork}$`));
    await expectGone();
  });
});

test.describe('a delete from the panel that the server does not answer as asked', () => {
  const toasts = (page: Page): Locator => page.locator('[data-work-toasts] > div');

  /** The panel open on the item, from the project's List or from My work. */
  const openOn = async (
    page: Page,
    tenant: Tenant,
    moving: Moving,
    from: 'List' | 'My work',
  ): Promise<void> => {
    if (from === 'List') {
      await page.goto(moving.made.path);
      await projectReady(page, moving.name);
      await itemRow(page, moving.title).getByText(moving.title).click();
    } else {
      await page.goto(`/w/${tenant.slug}/projects/mine`);
      await shellReady(page);
      await page.getByRole('main').getByText(moving.title, { exact: true }).last().click();
    }
    await expect(panelOf(page)).toBeVisible();
  };

  for (const from of ['List', 'My work'] as const)
    test(`whose answer is lost is said as any other, with Undo, once the item is in the trash, from the ${from}`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const moving = await twoProjects(api, tenant);
      await signIn();
      await openOn(page, tenant, moving, from);
      // The server deletes it; its answer never arrives.
      await page.route('**/work-items/*', async (route) => {
        if (route.request().method() !== 'DELETE') {
          await route.fallback();
          return;
        }
        await route.fetch();
        await route.abort('failed');
      });
      await deleteOpen(page);
      await expect(panelOf(page)).toHaveCount(0);
      await expect(itemRow(page, moving.title)).toHaveCount(0);
      await expect(toasts(page)).toHaveText([/Moved to the trash/]);
      await expect(toasts(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    });

  test('of an item somebody else has deleted meanwhile is said in one sentence', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const moving = await twoProjects(api, tenant);
    await signIn();
    await openOn(page, tenant, moving, 'List');
    await page.route('**/work-items/*', async (route) => {
      if (route.request().method() !== 'DELETE') {
        await route.fallback();
        return;
      }
      const item = new URL(route.request().url()).pathname;
      await api('dogancan').del(item);
      await route.continue();
    });
    await deleteOpen(page);
    await expect(panelOf(page)).toHaveCount(0);
    await expect(toasts(page)).toHaveText([/already gone/]);
  });
});
