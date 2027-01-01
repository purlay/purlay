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

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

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
  /** Who makes it, where that is a plain member: only its lead may set a project up. */
  leadId?: string,
): Promise<Two> => {
  const name = uniqueName('Alan tuşları');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    name,
    leadId === undefined ? {} : { leadId },
  );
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

  test('a field opened with the panel is drawn in its place from the first, never off the window (#2963)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const two = await twoItems(api('dogancan'), tenant);
    await signIn();
    await page.goto(`${two.path}?view=board`);
    await page.locator(`[data-board-card][data-item-id="${two.ids[0]}"]`).focus();
    // Every place the menu is drawn at, frame by frame, until it has stood in one for half a second.
    const drawn = page.evaluate(
      () =>
        new Promise<{ readonly places: readonly number[]; readonly window: number }>((resolve) => {
          const places: number[] = [];
          let since = 0;
          const look = (now: number): void => {
            const menu = document.querySelector<HTMLElement>('[role="menu"]');
            // By its right edge: it is scaled about its corner as it opens.
            const right = menu?.parentElement?.getBoundingClientRect().right;
            if (right !== undefined && places.at(-1) !== Math.round(right)) {
              places.push(Math.round(right));
              since = now;
            }
            if (places.length > 0 && now - since > 500)
              resolve({ places, window: document.documentElement.clientWidth });
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        }),
    );
    await page.keyboard.press('p');
    const { places, window } = await drawn;
    expect(places).toHaveLength(1);
    expect(places[0]).toBeLessThanOrEqual(window);
  });

  test('a digit sets the status of a Timeline bar and a Calendar chip (#2963)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    // Made by a colleague: the one at the keys has their writes to spend.
    const owner = api('alice');
    const two = await twoItems(owner, tenant, tenant.userIds.alice);
    await signIn();
    // The day both views open on.
    const dueOn = '2026-11-18';
    await page.clock.setFixedTime(new Date(`${dueOn}T09:00:00Z`));
    await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${two.ids[0]}`, { dueOn });
    for (const [view, digit] of [
      ['timeline', 2],
      ['calendar', 1],
    ] as const) {
      await page.goto(`${two.path}?view=${view}`);
      await page.getByRole('main').locator(`[data-item-id="${two.ids[0]}"]`).first().focus();
      await page.keyboard.press(String(digit));
      await expect
        .poll(async () => (await two.held())[0]?.statusId, { message: view })
        .toBe(two.statuses[digit - 1]);
    }
  });

  test('the row and the card in focus are never under the toasts or the bar (#2963)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    // Made by a colleague: so many writes would leave the one at the keys none to spend.
    const owner = api('alice');
    const name = uniqueName('Altta kalmaz');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId: 'blank',
    });
    for (let count = 1; count <= 14; count += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Kalem ${String(count)}`);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 600 });
    /** How far the row in focus reaches under the highest of them, in px. */
    const under = (): Promise<number> =>
      page.evaluate(() => {
        const row = document.activeElement?.closest('[data-item-id]')?.getBoundingClientRect();
        const over = [...document.querySelectorAll('[data-toast], [role="toolbar"][aria-label]')]
          .filter((each) => each.matches('[data-toast], [aria-label="Selected items"]'))
          .map((each) => each.getBoundingClientRect().top);
        if (row === undefined || over.length === 0) throw new Error('nothing to measure');
        return Math.max(0, Math.round(row.bottom - Math.min(...over)));
      });
    for (const [view, rows] of [
      ['list', '[data-item-row]'],
      ['board', '[data-board-card]'],
    ] as const) {
      await page.goto(`${made.path}?view=${view}`);
      await page.getByRole('main').locator(rows).first().focus();
      await page.keyboard.press('Space');
      await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeVisible();
      // On the List a toast too, over the bar; the Board's cards meet the bar alone.
      if (view === 'list') {
        await page.keyboard.press('i');
        await expect(page.locator('[data-toast]').first()).toBeVisible();
      }
      for (let step = 1; step < 14; step += 1) {
        await page.keyboard.press('ArrowDown');
        await expect.poll(under, { message: `${view}, step ${String(step)}` }).toBe(0);
      }
      // The key held down, up and down again: the row it ends on is as clear.
      for (const key of ['ArrowUp', 'ArrowDown']) {
        for (let step = 1; step < 14; step += 1) await page.keyboard.down(key);
        await page.keyboard.up(key);
      }
      await expect.poll(under, { message: `${view}, held down` }).toBe(0);
      // Scrolled by hand in the frame that answers a focus (a dialog closed, then the wheel), it stays where the hand left it:
      // the row out of sight, or a little further under what stands there (#2990).
      for (const by of ['to the top', 'a little'] as const) {
        const after = await page.evaluate(async (far) => {
          const row = document.activeElement?.closest<HTMLElement>('[data-item-id]');
          if (!row) throw new Error('no row in focus');
          let scroller = row.closest<HTMLElement>('[data-scrolls-rows]');
          while (scroller !== null && scroller.scrollHeight <= scroller.clientHeight)
            scroller = scroller.parentElement?.closest<HTMLElement>('[data-scrolls-rows]') ?? null;
          if (scroller === null) throw new Error('nothing scrolls');
          const focused = document.activeElement as HTMLElement;
          focused.blur();
          focused.focus({ preventScroll: true });
          // A task of its own, as a person's scroll is.
          await new Promise((resolve) => {
            setTimeout(resolve);
          });
          const left = far ? 0 : scroller.scrollTop - 20;
          scroller.scrollTop = left;
          for (let frame = 0; frame < 20; frame += 1)
            await new Promise((resolve) => {
              requestAnimationFrame(resolve);
            });
          return { left, now: scroller.scrollTop };
        }, by === 'to the top');
        expect(after.now, `${view}, ${by}`).toBe(after.left);
        // The next key brings its row in, clear again.
        await page.keyboard.press('ArrowUp');
        await expect.poll(under, { message: `${view}, the key after` }).toBe(0);
        await page.keyboard.press('ArrowDown');
        await expect.poll(under, { message: `${view}, and back` }).toBe(0);
      }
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
    await expect(palette.getByText('2 selected', { exact: true })).toBeVisible();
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
    await expect(page.getByRole('combobox', { name: 'Estimate…' })).toBeFocused();
    await page.keyboard.type('2h');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await two.held()).map((item) => item?.estimateMinutes))
      .toEqual([120, 120]);
    await expect(row).toBeFocused();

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
