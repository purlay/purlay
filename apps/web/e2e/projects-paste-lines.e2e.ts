/**
 * A list pasted into an add line (D-535), against the real API: it is asked about in the room under the field, made in one request
 * in the list's order, and taken back by one press but for what a colleague has worked on since; an answer that was lost makes
 * nothing twice; and in every add line, at a desk and on a phone, the answers are seen whole and hold what a finger needs.
 */
import type { Locator, Page } from '@playwright/test';
import type { SnapshotItem } from '@purlay/types';
import { expect, test } from './fixtures';
import {
  addItem,
  itemRow,
  makeProject,
  populate,
  projectReady,
  snapshotOf,
} from './projects-world';
import { isNarrow, onEngine, uniqueName } from './support';

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const LIST = '- Iğdır şubesi\r\n- [ ] İzmir çatısı\r\n\r\n- Şube açılışı\r\n';
const TITLES = ['Iğdır şubesi', 'İzmir çatısı', 'Şube açılışı'];
const ASKS = '3 lines pasted. Make 3 items?';
const PHONE = { width: 390, height: 844 };
const TOUCH = 44;

const pasteHere = async (page: Page, text: string): Promise<void> => {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData('text/plain', pasted);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
};

const toasts = (page: Page): Locator => page.locator('[data-work-toasts]');

/** The question and its answers are in the window whole and nothing is drawn over them; on a phone each answer is a finger's. */
const seenWhole = async (page: Page, words = ASKS): Promise<void> => {
  const make = page.getByRole('button', { name: 'Make 3', exact: true });
  const cancel = make.locator('xpath=following-sibling::button');
  for (const part of [page.getByText(words, { exact: true }), make, cancel]) {
    await expect(part).toBeInViewport({ ratio: 1 });
    // Read as often as it takes: the lines below move to make the room.
    await expect
      .poll(
        async () =>
          await part.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return [0.02, 0.5, 0.98].every((across) => {
              const at = document.elementFromPoint(
                box.left + box.width * across,
                box.top + box.height / 2,
              );
              return at !== null && (element.contains(at) || at.contains(element));
            });
          }),
      )
      .toBe(true);
  }
  if (page.viewportSize()?.width !== PHONE.width) return;
  for (const answer of [make, cancel])
    expect((await answer.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TOUCH);
};

test.describe('a list pasted into an add line', () => {
  test.beforeEach(({}, info) => {
    test.skip(
      onEngine(info, 'firefox'),
      "Firefox gives a synthetic ClipboardEvent no data, so the test's paste reaches the field empty (docs/spikes/cross-browser.md)",
    );
  });

  test('is made in one request and in its order, and one Undo takes back what nobody has worked on since', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Yapıştırma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Depo rafları', {
      parentId: made.stages[0]?.id,
    });
    const theirs = async (): Promise<readonly SnapshotItem[]> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).filter((each) =>
        TITLES.includes(each.title),
      );
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/work-items'))
        posts.push(new URL(request.url()).pathname.split('/work-items')[1] ?? '');
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('button', { name: 'Add item to Plan' }).click();
    await pasteHere(page, LIST);
    await expect(page.getByText(ASKS, { exact: true })).toBeVisible();
    expect(posts).toEqual([]);
    await page.keyboard.press('Enter');
    await expect(toasts(page).getByText('3 items added')).toBeVisible();
    for (const title of TITLES) await expect(itemRow(page, title)).toBeVisible();
    expect(posts).toEqual(['/batch']);
    const items = await theirs();
    expect(items.map((each) => each.title)).toEqual(TITLES);
    expect(items.every((each) => each.parentId === made.stages[0]?.id)).toBe(true);

    // A colleague works on one of them before the Undo.
    const [touched] = items;
    await api('alice').patch(
      `/api/workspaces/${tenant.workspaceId}/work-items/${touched?.id ?? ''}`,
      {
        priority: 'high',
      },
    );
    await toasts(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toasts(page).getByText('Took back 2 items')).toBeVisible();
    await expect.poll(async () => (await theirs()).map((each) => each.title)).toEqual([TITLES[0]]);
    await expect(itemRow(page, 'İzmir çatısı')).toHaveCount(0);
    await expect(itemRow(page, 'Iğdır şubesi')).toBeVisible();
  });

  test('whose answer was lost is asked about again, and makes nothing twice', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Yanıtsız');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Depo rafları', {
      parentId: made.stages[0]?.id,
    });
    let isLost = true;
    // The server makes them, and the connection goes before it can say so.
    await page.route('**/work-items/batch', async (route) => {
      if (!isLost) {
        await route.continue();
        return;
      }
      isLost = false;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('button', { name: 'Add item to Plan' }).click();
    await pasteHere(page, LIST);
    await page.getByRole('button', { name: 'Make 3', exact: true }).click();
    await expect(toasts(page).getByText(/^No answer came/u)).toBeVisible();
    await page.getByRole('button', { name: 'Make 3', exact: true }).click();
    await expect(toasts(page).getByText('3 items added')).toBeVisible();
    const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
    expect(items.filter((each) => TITLES.includes(each.title))).toHaveLength(3);
  });

  test('is asked about in full view wherever an item is added @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Her yerde');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // As many as a column and a stage are long: the line is past the foot, and the question under it.
    for (let at = 1; at <= 12; at += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Koli ${String(at)}`, {
        parentId: made.stages[0]?.id,
      });
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Depo rafları', {
      parentId: made.stages[0]?.id,
    });
    if (isNarrow(page)) await page.setViewportSize(PHONE);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.getByRole('button', { name: 'Add item to Plan' }).click();
    await pasteHere(page, LIST);
    await seenWhole(page);
    await expectNoAxe();

    await page.goto(`${made.path}?view=board`);
    await page
      .getByRole('main')
      .getByRole('button', { name: 'Add item', exact: true })
      .first()
      .click();
    await pasteHere(page, LIST);
    await seenWhole(page);

    await page.goto(`${made.path}?item=${task.id}`);
    await page
      .locator('[data-item-panel]')
      .getByRole('button', { name: 'Add sub-item', exact: true })
      .click();
    await pasteHere(page, LIST);
    await seenWhole(page, '3 lines pasted. Make 3 sub-items?');

    await page.goto(`/w/${tenant.slug}/projects/mine`);
    const addHere = page.getByRole('main').locator('[data-line="add"] button').first();
    await expect(addHere).toBeVisible();
    // A window that ends where the line does: the list has to be scrolled for the question under it.
    const line = await addHere.boundingBox();
    const desk = page.viewportSize();
    if (!isNarrow(page) && line !== null && desk !== null)
      await page.setViewportSize({ ...desk, height: Math.ceil(line.y + line.height) + 1 });
    await addHere.click();
    await pasteHere(page, LIST);
    await seenWhole(page);
  });

  test('is asked about in full view in a day of the Calendar, its last week too', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'a phone’s Calendar has no add line');
    const owner = api('dogancan');
    const name = uniqueName('Takvimde');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    await signIn();
    await page.goto(`${made.path}?view=calendar`);
    const days = page.getByRole('main').getByRole('grid').getByRole('gridcell');
    await expect(days.first()).toBeVisible();
    for (const day of [days.nth(10), days.last()]) {
      await day.focus();
      await page.keyboard.press('n');
      await expect(page.getByPlaceholder(/^New item due /u)).toBeFocused();
      await pasteHere(page, LIST);
      await seenWhole(page);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });
});
