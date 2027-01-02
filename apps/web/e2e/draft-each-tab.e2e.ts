/**
 * What was begun in one tab and not sent, beside another tab of the same browser on the same place (#3089): a tab writes only
 * the words its person changed there, and takes away only words of its own, so the newest stay.
 */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject } from './projects-world';
import { uniqueName } from './support';

test.use({ ownPeople: { others: ['alice', 'carol'], per: 'file' } });

const boxOf = (page: Page): Locator => page.getByRole('textbox', { name: /^Message / });
const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');
const replyOf = (page: Page): Locator =>
  page.getByRole('textbox', { name: /^Message a thread in/ });

const aTab = async (
  context: BrowserContext,
  path: string,
  box: (page: Page) => Locator = boxOf,
): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(path);
  await expect(box(page)).toBeEnabled();
  return page;
};

/** The words the browser keeps for whatever was begun, under whichever entries. */
const kept = async (page: Page): Promise<readonly (string | null)[]> =>
  await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('purlay.draft.'))
      .map((key) => localStorage.getItem(key)),
  );
/** Writes in a box and waits until the browser keeps it. */
const begin = async (page: Page, text: string, box: Locator = boxOf(page)): Promise<void> => {
  await box.fill(text);
  await expect.poll(() => kept(page)).toEqual([text]);
};

test.describe('a draft of one place, with two tabs of the browser on it', () => {
  test('is there after its tab was closed, although the other, where nothing was written, is loaded again and closed', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const idle = await aTab(page.context(), made.path);
    const writer = await aTab(page.context(), made.path);
    await begin(writer, 'Yarım kalan düşünce');
    await writer.close();

    await idle.reload();
    await expect(boxOf(idle)).toHaveValue('Yarım kalan düşünce');
    await idle.close();
    await expect(boxOf(await aTab(page.context(), made.path))).toHaveValue('Yarım kalan düşünce');
  });

  test('is there in a thread as well', async ({ page, signIn, room, api }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    const root = await api('alice').say(made.id, 'Depo ne durumda?');
    await signIn();
    const path = `${made.path}?thread=${root.id}`;
    const idle = await aTab(page.context(), path, replyOf);
    const writer = await aTab(page.context(), path, replyOf);
    await begin(writer, 'sayım sürüyor', replyOf(writer));
    await writer.close();
    await idle.reload();
    await expect(replyOf(idle)).toHaveValue('sayım sürüyor');
  });

  test('is the newest where both wrote, and what one sends takes nothing of the other’s away', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const first = await aTab(page.context(), made.path);
    const second = await aTab(page.context(), made.path);
    await begin(first, 'the older words');
    await begin(second, 'the newer words');
    // Sent from the tab whose words are no longer the ones kept.
    await boxOf(first).press('Enter');
    await expect(first.getByRole('main').getByText('the older words')).toBeVisible();
    await expect(boxOf(first)).toHaveValue('');
    await second.close();
    await first.reload();
    await expect(boxOf(first)).toHaveValue('the newer words');
  });

  test('is not brought back, once it was sent, by a tab that still shows it', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const writer = await aTab(page.context(), made.path);
    await begin(writer, 'sent only once');
    const showing = await aTab(page.context(), made.path);
    await expect(boxOf(showing)).toHaveValue('sent only once');
    await boxOf(writer).press('Enter');
    await expect.poll(() => kept(writer)).toEqual([]);
    // Open, it would take them away a second time, a moment later, and hide that they had come back.
    await writer.close();
    await showing.reload();
    await expect(boxOf(showing)).toHaveValue('');
    expect(await kept(showing)).toEqual([]);
  });
});

test('a comment sent in one tab leaves the newer one begun on the same item in another', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName('Taslak'),
  );
  const task = await addItem(owner, tenant.workspaceId, made.detail.id, uniqueName('Sayım'), {
    parentId: made.stages[0]?.id,
  });
  await signIn();
  const comment = (tab: Page): Locator =>
    panelOf(tab).getByRole('textbox', { name: 'Comment', exact: true });
  const path = `${made.path}?item=${task.id}`;
  const first = await aTab(page.context(), path, comment);
  const second = await aTab(page.context(), path, comment);
  await comment(first).fill('the older comment');
  await comment(second).fill('the newer comment');
  await comment(first).press('ControlOrMeta+Enter');
  await expect(comment(first)).toHaveValue('');
  await second.close();
  await first.reload();
  await expect(comment(first)).toHaveValue('the newer comment');
});
