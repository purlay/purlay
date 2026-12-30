/**
 * An item's fields by a key each, end to end (D-531): W, P, A, L and G on a focused List row open the field's own picker in its
 * cell, on a Board card in the panel; with two rows chosen a key opens ⌘K on the field's choices for them both, Escape closes it
 * and gives the focus back to the row, and D, I and a digit change them both. Each change is read back from the server.
 *
 * Each test makes its own project through the API. The keyboard is a desk's.
 */
import type { SnapshotItem } from '@purlay/types';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, snapshotOf } from './projects-world';
import { isNarrow, uniqueName, type ApiClient } from './support';

const FIRST = 'Çatı onarımı';
const SECOND = 'Işık planı';

interface Two {
  readonly path: string;
  readonly name: string;
  /** The two items as the server holds them now. */
  readonly held: () => Promise<readonly (SnapshotItem | undefined)[]>;
  readonly ids: readonly [string, string];
  readonly statuses: readonly string[];
}

const twoItems = async (
  owner: ApiClient,
  tenant: { readonly workspaceId: string; readonly slug: string },
): Promise<Two> => {
  const name = uniqueName('Alan tuşları');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const first = await addItem(owner, tenant.workspaceId, made.detail.id, FIRST);
  const second = await addItem(owner, tenant.workspaceId, made.detail.id, SECOND);
  const ids = [first.id, second.id] as const;
  return {
    path: made.path,
    name,
    ids,
    statuses: made.detail.statuses.map((status) => status.id),
    held: async (): ReturnType<Two['held']> => {
      const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
      return ids.map((id) => items.find((item) => item.id === id));
    },
  };
};

const chooseBoth = async (page: Page): Promise<void> => {
  for (const title of [FIRST, SECOND]) {
    await itemRow(page, title).focus();
    await page.keyboard.press('Space');
  }
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeVisible();
};

test.describe('an item’s fields by their keys', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the keyboard is a desk’s');
  });

  test('on a List row W, P and G open their field in its cell, and what is chosen there is the server’s', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const two = await twoItems(api('dogancan'), tenant);
    await signIn();
    await page.goto(`${two.path}?cols=status,priority,estimate`);
    await projectReady(page, two.name);
    const row = itemRow(page, FIRST);

    await row.focus();
    await page.keyboard.press('w');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('2');
    await expect.poll(async () => (await two.held())[0]?.statusId).toBe(two.statuses[1]);

    await row.focus();
    await page.keyboard.press('p');
    await expect(page.getByRole('menuitemradio', { name: 'Urgent' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await row.focus();
    await page.keyboard.press('g');
    await expect(page.getByRole('textbox', { name: /^Estimate of / })).toBeFocused();
    await page.keyboard.type('2h');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await two.held())[0]?.estimateMinutes).toBe(120);
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
  });

  test('on a Board card a key opens the field in the panel, the focus in it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const two = await twoItems(api('dogancan'), tenant);
    await signIn();
    for (const [key, focused] of [
      ['p', page.getByRole('menu')],
      ['a', page.getByRole('combobox', { name: 'Assignee' })],
      ['g', page.getByRole('textbox', { name: 'Estimate' })],
    ] as const) {
      await page.goto(`${two.path}?view=board`);
      const card = page.locator(`[data-board-card][data-item-id="${two.ids[0]}"]`);
      await card.focus();
      await page.keyboard.press(key);
      await expect(page.locator('[data-item-panel]')).toBeVisible();
      await expect(focused, key).toBeVisible();
      await expect
        .poll(
          () =>
            focused.evaluate(
              (element) =>
                element === document.activeElement || element.contains(document.activeElement),
            ),
          { message: `${key}: the focus is in it` },
        )
        .toBe(true);
    }
  });

  test('with two rows chosen P opens ⌘K on the priorities for both; Escape goes straight back to the row', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const two = await twoItems(api('dogancan'), tenant);
    await signIn();
    await page.goto(two.path);
    await projectReady(page, two.name);
    await chooseBoth(page);
    const row = itemRow(page, SECOND);
    const palette = page.getByRole('dialog', { name: 'Command palette' });

    await page.keyboard.press('p');
    await expect(palette.getByRole('combobox', { name: 'Priority…' })).toBeFocused();
    await expect(palette.getByText('2 selected')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(row).toBeFocused();
    await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeVisible();

    await page.keyboard.press('p');
    await expect(palette.getByRole('combobox', { name: 'Priority…' })).toBeFocused();
    await page.keyboard.type('high');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await two.held()).map((item) => item?.priority))
      .toEqual(['high', 'high']);
    await expect(row).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => (await two.held()).map((item) => item?.priority))
      .toEqual(['none', 'none']);
  });

  test('with two chosen I, a digit and D change both, on the List and on the Board', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const two = await twoItems(api('dogancan'), tenant);
    await signIn();
    await page.goto(two.path);
    await projectReady(page, two.name);
    await chooseBoth(page);
    const row = itemRow(page, SECOND);

    await page.keyboard.press('i');
    await expect
      .poll(async () => (await two.held()).every((item) => item?.assigneeId != null))
      .toBe(true);
    await expect(row).toBeFocused();
    await page.keyboard.press('d');
    // The picker stands at the row, on today; Enter picks it for both.
    await expect(page.getByRole('grid').locator('button:focus')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await two.held()).every((item) => item?.dueOn != null))
      .toBe(true);
    await expect(row).toBeFocused();
    await page.keyboard.press('g');
    await expect(page.getByText('An estimate is given to one item at a time')).toBeVisible();

    await page.goto(`${two.path}?view=board`);
    const card = (at: 0 | 1): ReturnType<Page['locator']> =>
      page.locator(`[data-board-card][data-item-id="${two.ids[at]}"]`);
    for (const at of [0, 1] as const) {
      await card(at).focus();
      await page.keyboard.press('Space');
    }
    await page.keyboard.press('2');
    await expect
      .poll(async () => (await two.held()).map((item) => item?.statusId))
      .toEqual([two.statuses[1], two.statuses[1]]);
    // The keys carry on from the card, in its new column.
    await expect(card(1)).toBeFocused();
  });
});
