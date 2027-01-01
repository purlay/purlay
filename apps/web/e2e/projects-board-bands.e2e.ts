/**
 * A Board cut across its columns by a second grouping (D-542, #2286), end to end against the real API: chosen in the Group menu and
 * kept in the address, over a reload and in a saved view; its columns' heads and a band's held while it scrolls; walked by the
 * keys with the focus never under them; a card carried into another band by the mouse and by the keys; and axe, at a desk and on a phone, with long Turkish names.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ProjectField, type WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, snapshotOf, type MadeProject } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: {} });

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** As long as an option's name may be, and a title longer than any card. */
const LONG = 'Kuzey Yamacı Pompa İstasyonu Yüklenicisi';
const LONG_TITLE = 'kuzey yamacındaki sulama hattının pompa istasyonu bağlantılarının yenilenmesi';

const asked = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const bands = (page: Page): Locator => page.getByRole('main').locator('[data-board-band]');
const head = (page: Page, at: number): Locator =>
  bands(page).nth(at).locator('[data-band-head] button').first();
const scroller = (page: Page): Locator => page.locator('[data-board-row]').locator('..');
const groupButton = (page: Page): Locator =>
  page.getByRole('main').getByRole('button', { name: /^Group\b/ });

const cardOf = (page: Page, band: number): Locator =>
  bands(page).nth(band).locator('[data-board-cell]').first().locator('[data-board-card]').first();

/** What the server holds of the two things a Board of two levels moves a card by. */
const standing = async (
  client: ApiClient,
  tenant: Tenant,
  made: MadeProject,
  itemId: string,
): Promise<{ readonly statusId: string | undefined; readonly values: object }> => {
  const items = await snapshotOf(client, tenant.workspaceId, made.detail.id);
  const item = items.find((each) => each.id === itemId);
  return { statusId: item?.statusId, values: item?.values ?? {} };
};

const chooseSub = async (page: Page, name: string): Promise<void> => {
  await groupButton(page).click();
  await page.getByRole('menuitem', { name: 'Sub-group' }).click();
  await page.getByRole('menu', { name: 'Sub-group' }).getByRole('menuitemradio', { name }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
};

/** Whether the focused element stands whole between the held heads and the foot of the Board's own scroller. */
const focusInSight = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const focused = document.activeElement;
    const box = document.querySelector('[data-board-row]')?.parentElement;
    const heads = document.querySelector('[data-board-heads]');
    if (!focused || !box || !heads) return false;
    const at = focused.getBoundingClientRect();
    return (
      at.top >= heads.getBoundingClientRect().bottom - 1 &&
      at.bottom <= box.getBoundingClientRect().bottom + 1
    );
  });

test.describe('a Board cut across (D-542)', () => {
  /** Two of the project's own choices, one with a long name, and items of each and of none, in the first two statuses. */
  const aProject = async ({
    signIn,
    api,
    tenant,
  }: {
    readonly signIn: () => Promise<void>;
    readonly api: (persona: 'dogancan') => ApiClient;
    readonly tenant: Tenant;
  }): Promise<{
    readonly made: MadeProject;
    readonly name: string;
    readonly by: string;
    readonly option: string;
  }> => {
    const owner = api('dogancan');
    const name = uniqueName('Sulama hattı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const field = await owner.post<ProjectField>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`,
      {
        id: messageId(wallClock()),
        name: 'Yüklenici',
        kind: 'select',
        options: [
          { id: messageId(wallClock()), name: LONG, tone: 'blue' },
          { id: messageId(wallClock()), name: 'Çınar ekibi', tone: 'green' },
        ],
      },
    );
    if (field.kind !== 'select') throw new Error('not a select field');
    const [first, second] = made.detail.statuses;
    for (let at = 0; at < 18; at += 1) {
      const item = await addItem(
        owner,
        tenant.workspaceId,
        made.detail.id,
        `Vana ${String(at)}: ${at % 4 === 0 ? LONG_TITLE : 'conta değişimi'}`,
        { statusId: at % 3 === 0 ? second?.id : first?.id },
      );
      const option = field.options[at % 3]?.id;
      if (option !== undefined)
        await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`, {
          fieldValues: { [field.id]: option },
        });
    }
    await signIn();
    return { made, name, by: `f:${field.id}`, option: field.options[0]?.id ?? '' };
  };

  test('chosen in the menu, it is in the address and over a reload; its folds too; a view keeps it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize(DESK);
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    await expect(bands(page)).toHaveCount(0);

    await chooseSub(page, 'Yüklenici');
    await expect(bands(page)).toHaveCount(3);
    await expect(groupButton(page)).toHaveText(/Status\s*\+1$/);
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /^Grouped by Status, then Yüklenici\. 3 groups$/ }),
    ).toHaveCount(1);
    expect(asked(page, 'subgroup')).toMatch(/^f:/);

    await head(page, 0).click();
    await expect(head(page, 0)).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await projectReady(page, name);
    await expect(head(page, 0)).toHaveAttribute('aria-expanded', 'false');
    await expect(head(page, 1)).toHaveAttribute('aria-expanded', 'true');

    await page.getByRole('main').getByRole('button', { name: 'Save as new view…' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('textbox', { name: 'Name' }).fill('Kim ne yapıyor');
    await form.getByRole('button', { name: 'Create view' }).click();
    await expect(form).toBeHidden();
    await expect.poll(() => asked(page, 'subgroup')).toBeNull();
    await expect(bands(page)).toHaveCount(3);
    await page.reload();
    await projectReady(page, name);
    await expect(bands(page)).toHaveCount(3);
  });

  test('the heads are held while it scrolls, and the keys never leave the focus under them @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name, by } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=board&subgroup=${encodeURIComponent(by)}`);
    await projectReady(page, name);
    const top = async (): Promise<number> =>
      Math.round((await page.locator('[data-board-heads]').boundingBox())?.y ?? -1);
    const atFirst = await top();
    await scroller(page).evaluate((element) => {
      element.scrollTop = 260;
    });
    await expect.poll(top).toBe(atFirst);
    // At its end the wheel goes on to what is around it, as on any page.
    expect(
      await scroller(page).evaluate((element) => getComputedStyle(element).overscrollBehaviorY),
    ).toBe('auto');
    await scroller(page).evaluate((element) => {
      element.scrollTop = 0;
    });

    await page.locator('[data-board-card]').first().focus();
    // Down the column to the last band, over every head on the way, then back up to the first.
    const walk = async (key: string, end: Locator): Promise<void> => {
      await expect(async () => {
        await page.keyboard.press(key);
        await expect.poll(() => focusInSight(page)).toBe(true);
        await expect(end).toBeFocused({ timeout: 100 });
        // Each turn is a step, not a wait: the pauses of a retry, a second each, would come near the test's own limit.
      }).toPass({ intervals: [0] });
    };
    await walk('ArrowDown', head(page, 2));
    await walk('ArrowUp', head(page, 0));
    await page.keyboard.press('ArrowLeft');
    await expect(head(page, 0)).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowDown');
    await expect(head(page, 1)).toBeFocused();
  });

  test('an item made by somebody else in a band above leaves what is seen where it stands', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    const { made, name, by, option } = await aProject({ signIn, api, tenant });
    const [, second] = made.detail.statuses;
    await page.goto(`${made.path}?view=board&subgroup=${encodeURIComponent(by)}`);
    await projectReady(page, name);
    // Into the third band, whose cards are then what is seen.
    await scroller(page).evaluate((element) => {
      const last = element.querySelectorAll('[data-board-band]')[2];
      element.scrollTop +=
        (last?.getBoundingClientRect().top ?? 0) - element.getBoundingClientRect().top;
    });
    const seen = bands(page).nth(2).locator('[data-board-card]').first();
    const top = async (): Promise<number> => Math.round((await seen.boundingBox())?.y ?? -1);
    // Its cards are measured, and the scroll at rest.
    const count = head(page, 0);
    await expect(count).toContainText('6');
    const before = await top();
    const scrolled = await scroller(page).evaluate((element) => element.scrollTop);
    const owner = api('dogancan');
    // The fullest well of the first band grows by two.
    for (const title of ['Yeni vana', 'Yeni conta']) {
      const item = await addItem(owner, tenant.workspaceId, made.detail.id, title, {
        statusId: second?.id,
      });
      await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`, {
        fieldValues: { [by.slice(2)]: option },
      });
    }
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(count).toContainText('8');
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBeGreaterThan(scrolled);
    await expect.poll(top).toBe(before);
  });

  test('a card carried by the mouse into another band and column takes both values at once, and one Undo gives both back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize(DESK);
    const { made, name, by } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=board&subgroup=${encodeURIComponent(by)}`);
    await projectReady(page, name);
    // The first band folded away, the third still stands under the window's foot: held just inside it, the Board brings it.
    await head(page, 0).click();
    const card = cardOf(page, 1);
    const itemId = String(await card.getAttribute('data-item-id'));
    const was = await standing(api('dogancan'), tenant, made, itemId);
    const from = await card.boundingBox();
    const third = String(made.detail.statuses[2]?.id);
    const column = await page.locator(`section[data-board-column="${third}"]`).boundingBox();
    if (from === null || column === null) throw new Error('nothing to carry');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(column.x + column.width / 2, DESK.height - 5, { steps: 12 });
    await expect(bands(page).nth(2).locator('[data-board-landing]')).toHaveCount(1);
    await expect(bands(page).nth(1).locator('[data-board-landing]')).toHaveCount(0);
    const changes: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH') changes.push(request.url());
    });
    await page.mouse.up();
    const landed = bands(page)
      .nth(2)
      .locator(`[data-board-cell="${third}"] [data-item-id="${itemId}"]`);
    await expect(landed).toBeVisible();
    await expect
      .poll(() => standing(api('dogancan'), tenant, made, itemId))
      .toEqual({ statusId: third, values: {} });
    expect(changes).toHaveLength(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => standing(api('dogancan'), tenant, made, itemId)).toEqual(was);
    await expect(landed).toHaveCount(0);
  });

  test('the Board scrolls under a card held still: its landing moves the bands, and it falls where the landing shows', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize(DESK);
    const owner = api('dogancan');
    const name = uniqueName('Sulama hattı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [first, second] = made.detail.statuses;
    const add = (title: string, priority: string, status = first): Promise<WorkItem> =>
      addItem(owner, tenant.workspaceId, made.detail.id, title, { priority, statusId: status?.id });
    const carried = await add('Conta değişimi', 'urgent', second);
    await add('Vana 1', 'urgent');
    await add('Vana 2', 'urgent');
    // Its first column is the shorter by a line, so a landing there makes the band taller by less than a card.
    await add('Vana 3', 'high');
    await add(LONG_TITLE, 'high', second);
    await add('Vana 4', 'medium');
    await add('Vana 5', 'low');
    for (const title of ['Vana 6', 'Vana 7', 'Vana 8', 'Vana 9', 'Vana 10'])
      await add(title, 'none');
    await signIn();
    await page.goto(`${made.path}?view=board&subgroup=priority`);
    await projectReady(page, name);
    await expect(bands(page)).toHaveCount(5);
    await head(page, 2).click();
    await expect(head(page, 2)).toHaveAttribute('aria-expanded', 'false');
    // Folding it may have brought its head into sight.
    await scroller(page).evaluate((box) => {
      box.scrollTop = 0;
    });

    const boxOf = async (
      what: Locator,
    ): Promise<NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>> => {
      const box = await what.boundingBox();
      if (box === null) throw new Error('not drawn');
      return box;
    };
    const from = await boxOf(page.locator(`[data-item-id="${carried.id}"]`));
    const column = await boxOf(page.locator(`section[data-board-column="${String(first?.id)}"]`));
    const pointer = { x: column.x + column.width / 2, y: from.y + from.height / 2 };
    await page.mouse.move(from.x + from.width / 2, pointer.y);
    await page.mouse.down();
    await page.mouse.move(pointer.x, pointer.y, { steps: 8 });
    /** The band under the pointer, and the one that shows the landing, read at one moment; -1 for none. */
    const places = (): Promise<{ readonly under: number; readonly shown: number }> =>
      bands(page).evaluateAll(
        (drawn, y) => ({
          under: drawn.findLastIndex((band) => band.getBoundingClientRect().top <= y),
          shown: drawn.findIndex((band) => band.querySelector('[data-board-landing]') !== null),
        }),
        pointer.y,
      );
    await expect.poll(places).toEqual({ under: 0, shown: 0 });
    // So far that the second band's foot comes under the pointer: the landing gone from the first, what is below comes up.
    const next = await boxOf(bands(page).nth(1));
    // By script, as the rule is the same whoever scrolls it: a wheel turned here once left the Board at 0 in CI's WebKit.
    await scroller(page).evaluate(
      (box, by) => {
        box.scrollTop += by;
      },
      next.y + next.height - 8 - pointer.y,
    );
    await expect
      .poll(async () => {
        const { under, shown } = await places();
        return under > 0 && shown === under;
      }, 'the landing is in the band under the pointer, another than before')
      .toBe(true);
    const { shown } = await places();
    await page.mouse.up();
    await expect(bands(page).nth(shown).locator(`[data-item-id="${carried.id}"]`)).toBeVisible();
    await expect
      .poll(async () => {
        const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
        const item = items.find((each) => each.id === carried.id);
        return [item?.priority, item?.statusId];
      })
      .toEqual([['urgent', 'high', 'medium', 'low', 'none'][shown], first?.id]);
  });

  test('carried by the keys it goes to another band with the focus; Escape puts it back; axe finds nothing meanwhile @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    await page.setViewportSize(DESK);
    const { made, name, by } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=board&subgroup=${encodeURIComponent(by)}`);
    await projectReady(page, name);
    await head(page, 0).click();
    const card = cardOf(page, 1);
    const itemId = String(await card.getAttribute('data-item-id'));
    const was = await standing(api('dogancan'), tenant, made, itemId);
    await card.focus();
    await page.keyboard.press('m');
    await page.keyboard.press('ArrowDown');
    const landing = page.locator('[data-board-landing]');
    await expect(landing).toBeInViewport({ ratio: 1 });
    await expectNoAxe(page.getByRole('main'));
    await page.keyboard.press('Escape');
    await expect(landing).toHaveCount(0);
    await expect(page.locator(`[data-item-id="${itemId}"]`)).toBeFocused();
    expect(await standing(api('dogancan'), tenant, made, itemId)).toEqual(was);
    await page.keyboard.press('m');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(bands(page).nth(2).locator(`[data-item-id="${itemId}"]`)).toBeFocused();
    await expect
      .poll(() => standing(api('dogancan'), tenant, made, itemId))
      .toEqual({ ...was, values: {} });
  });

  for (const size of [DESK, PHONE])
    test(`axe finds nothing at ${String(size.width)}, a band folded and the heads held; nothing is wider than the page @look`, async ({
      page,
      signIn,
      api,
      tenant,
      expectNoAxe,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(size);
      const { made, name, by } = await aProject({ signIn, api, tenant });
      await page.goto(`${made.path}?view=board&subgroup=${encodeURIComponent(by)}`);
      await projectReady(page, name);
      await expect(bands(page)).toHaveCount(3);
      await expectNoAxe(page.getByRole('main'));
      await head(page, 1).click();
      await scroller(page).evaluate((element) => {
        element.scrollTop = 200;
      });
      await expectNoAxe(page.getByRole('main'));
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      // The long name is cut within what is seen, never past it.
      const words = await head(page, 0).boundingBox();
      expect((words?.x ?? 0) + (words?.width ?? 0)).toBeLessThanOrEqual(size.width);
    });
});
