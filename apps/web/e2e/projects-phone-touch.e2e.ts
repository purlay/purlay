/**
 * What only a finger finds, and a phone's width (#2590, #2591, #2663, #2772): offered descriptions that begin alike share one
 * card that leaves the field in sight; My work's row menu is drawn on a wide touch screen; why an item was not changed is read
 * by pressing its mark; and no tip of the bar for chosen items lies over its Clear on a phone.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ChangeWorkItemsRequest } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { others: ['carol'], per: 'file' } });

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 800 };
const DESK = { width: 1440, height: 900 };
const TITLES = ['Kira sözleşmesi', 'Raf montajı'] as const;

/** What a card of offered descriptions is called by, in a language. */
interface Words {
  readonly description: string;
  readonly next: (at: number, of: number) => string;
  readonly useMine: string;
  readonly close: string;
}
const ENGLISH: Words = {
  description: 'Description',
  next: (at, of) => `Next (${String(at)} of ${String(of)})`,
  useMine: 'Use mine',
  close: 'Close',
};
const TURKISH: Words = {
  description: 'Açıklama',
  next: (at, of) => `Sonraki (${String(at)}/${String(of)})`,
  useMine: 'Benimkini kullan',
  close: 'Kapat',
};

test.skip(({ page }) => isNarrow(page), 'sets its own widths');

/** Where a control is drawn; it has to be. */
const boxOf = async (
  control: Locator,
): Promise<NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>> => {
  const box = await control.boundingBox();
  if (box === null) throw new Error('not drawn');
  return box;
};

/** How far across and down a finger presses the control, in one piece through its middle; what lies over that is named. */
const reachOf = (control: Locator): Promise<{ readonly across: number; readonly down: number }> =>
  control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const met = document.elementFromPoint(x, y);
    if (!element.contains(met)) {
      const tag = (met?.cloneNode(false) as Element | undefined)?.outerHTML ?? 'nothing';
      throw new Error(`at the control's middle, ${String(x)} by ${String(y)}, lies ${tag}`);
    }
    const run = (stepX: number, stepY: number): number => {
      let far = 0;
      while (
        far < 100 &&
        element.contains(
          document.elementFromPoint(x + stepX * (far + 0.5), y + stepY * (far + 0.5)),
        )
      )
        far += 1;
      return far;
    };
    return { across: run(-1, 0) + run(1, 0), down: run(0, -1) + run(0, 1) };
  });

const projectOfTwo = async (
  owner: ApiClient,
  tenant: Tenant,
): Promise<{ readonly path: string; readonly name: string }> => {
  const name = uniqueName('Dokunuş');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  for (const title of TITLES) await addItem(owner, tenant.workspaceId, made.detail.id, title);
  return { path: made.path, name };
};

/** Every change of the two is refused. */
const leftOut = async (page: Page): Promise<Locator> => {
  await page.route('**/work-items/changes', (route) => {
    const { changes } = route.request().postDataJSON() as ChangeWorkItemsRequest;
    return route.fulfill({
      status: 200,
      json: {
        results: changes.map(({ itemId }) => ({
          itemId,
          outcome: 'refused',
          error: { code: 'FORBIDDEN', message: 'refused' },
        })),
      },
    });
  });
  const bar = page.getByRole('toolbar', { name: 'Selected items', exact: true });
  await bar.getByRole('button', { name: 'Status', exact: true }).click();
  await page.getByRole('menuitemradio').nth(1).click();
  await expect(bar).toContainText('2 could not be changed');
  return bar;
};

test.describe('under a finger', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const size of [PHONE, TABLET])
    test(`why an item was not changed is read by pressing its mark, at ${String(size.width)}`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const made = await projectOfTwo(api('dogancan'), tenant);
      await page.setViewportSize(DESK);
      await signIn();
      await page.goto(made.path);
      await projectReady(page, made.name);
      for (const title of TITLES) await itemRow(page, title).getByRole('checkbox').click();
      await page.setViewportSize(size);
      await leftOut(page);
      const row = itemRow(page, TITLES[0]);
      const mark = row.getByRole('button', { name: /permission/ });
      // The run's toast stands over the last rows for its time.
      await expect(page.locator('[data-work-toasts] [data-toast]')).toHaveCount(0, {
        timeout: 20_000,
      });
      // A phone's card has the room; a tablet's row is 40 with its line, and nothing reaches onto the next one (D-444).
      const reach = await reachOf(mark);
      expect(reach.across).toBeGreaterThanOrEqual(44);
      expect(reach.down).toBeGreaterThanOrEqual(size === PHONE ? 44 : 39);
      await mark.tap();
      const reason = page.getByRole('dialog', { name: 'Not changed', exact: true });
      await expect(reason).toContainText('You don’t have permission to do this here');
      await expect(page.locator('[data-item-panel]')).toHaveCount(0);
      await reason.tap();
      await expect(page.locator('[data-item-panel]')).toHaveCount(0);
      await mark.tap();
      await expect(reason).toHaveCount(0);
    });

  test('on a phone no tip of the bar is left over its Clear, its focus given back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const made = await projectOfTwo(api('dogancan'), tenant);
    await page.setViewportSize(DESK);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, made.name);
    for (const title of TITLES) await itemRow(page, title).getByRole('checkbox').click();
    await page.setViewportSize(PHONE);
    const bar = page.getByRole('toolbar', { name: 'Selected items', exact: true });
    const more = bar.getByRole('button', { name: 'More', exact: true });
    await more.tap();
    await expect(page.getByRole('menu')).toBeVisible();
    // Given back to the keys, which a tip answers at once.
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await bar.getByRole('button', { name: 'Clear selection' }).tap();
    await expect(bar).toHaveCount(0);
  });

  test('on a phone each tick row of the export window takes a finger', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await projectOfTwo(api('dogancan'), tenant);
    await page.setViewportSize(PHONE);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await expect(page.getByRole('region', { name: 'Portfolio health' })).toBeVisible();
    await page.getByRole('button', { name: 'Export', exact: true }).tap();
    const rows = page.getByRole('dialog').locator('label[data-d="chk"]');
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all())
      expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44);
  });

  test('My work draws its row menu and a section’s button on a wide touch screen @look', async ({
    newcomer,
  }) => {
    const person = await newcomer('touch-mine');
    const workspace = await workspaceFor(person);
    const mine = [...TITLES, 'Tabela baskısı'];
    for (const title of mine)
      await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
        title,
        assigneeId: person.userId,
      });
    const page = await person.page();
    await page.setViewportSize(TABLET);
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    for (const title of mine) {
      const more = itemRow(page, title).getByRole('button', { name: /^More for/ });
      await expect(more).toBeVisible();
      const reach = await reachOf(more);
      expect(reach.across).toBeGreaterThanOrEqual(44);
      expect(reach.down).toBeGreaterThanOrEqual(44);
    }
    // The menu takes its glyph's room alone: a short title is whole beside it, and no finger's press on its end opens the menu.
    const short = itemRow(page, 'Tabela baskısı').getByText('Tabela baskısı', { exact: true });
    expect(await short.evaluate((words) => words.scrollWidth <= words.clientWidth)).toBe(true);
    expect(
      await short.evaluate((words) => {
        const box = words.getBoundingClientRect();
        const hit = document.elementFromPoint(box.right - 1, box.y + box.height / 2);
        return words.contains(hit);
      }),
    ).toBe(true);
    const add = page
      .locator('[data-section="plan"]')
      .first()
      .getByRole('button', { name: /^Add item to/ });
    await expect(add).toHaveCSS('opacity', '1');
    expect((await reachOf(add)).down).toBeGreaterThanOrEqual(44);
    expect((await reachOf(add)).across).toBeGreaterThanOrEqual(44);
    await itemRow(page, TITLES[0])
      .getByRole('button', { name: /^More for/ })
      .tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Open item' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Due date/ })).toBeVisible();
  });

  const offers = (words: Words, width: number): void => {
    test(`on a phone of ${String(width)} three offered descriptions share one card, its Close in its corner`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const items = `/api/workspaces/${tenant.workspaceId}/work-items`;
      const shared =
        'Kemeraltı şubesinin açılışından önce tedarikçilerle yapılan görüşmelerin tutanakları';
      const made = await api('dogancan').post<{ id: string }>(items, {
        title: `Tutanaklar ${messageId(wallClock()).slice(-6)}`,
        body: shared,
        bodyFormat: 'markdown',
      });
      await page.setViewportSize({ width, height: PHONE.height });
      await signIn();
      await page.goto(`/w/${tenant.slug}/projects/none?item=${made.id}`);
      const panel = page.locator('[data-item-panel]');
      const field = panel.getByRole('textbox', { name: words.description });
      const cards = page.locator('[data-work-toasts] [data-toast]');
      const endings = ['dosyalandı', 'imzalandı', 'onaylandı'];
      for (const [at, ending] of endings.entries()) {
        await field.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type(`${shared} ${ending}`);
        await api('carol').patch(`${items}/${made.id}`, {
          body: `${shared} ${String(at + 1)}. kez`,
          bodyFormat: 'markdown',
        });
        await panel.getByRole('heading', { name: words.description }).tap();
        await expect(field).toContainText(`${String(at + 1)}. kez`);
        if (at > 0)
          await expect(cards.getByRole('button', { name: words.next(1, at + 1) })).toBeVisible();
      }
      await expect(cards).toHaveCount(1);
      for (const [at, ending] of endings.entries()) {
        await expect(cards).toContainText(`“…${ending}”`);
        await cards.getByRole('button', { name: words.next(at + 1, 3) }).tap();
      }
      // The Close stays in the card's corner beside the title, the two ways on under it; the Tab goes as before.
      const next = cards.getByRole('button', { name: words.next(1, 3) });
      const use = cards.getByRole('button', { name: words.useMine });
      const close = cards.getByRole('button', { name: words.close, exact: true });
      const card = await boxOf(cards);
      const title = await boxOf(cards.locator('strong'));
      const corner = await boxOf(close);
      const way = await boxOf(use);
      const middle = corner.y + corner.height / 2;
      expect(middle).toBeGreaterThan(title.y - 4);
      expect(middle).toBeLessThan(title.y + title.height + 4);
      expect(corner.x).toBeGreaterThanOrEqual(title.x + title.width - 1);
      expect(card.x + card.width - (corner.x + corner.width)).toBeLessThanOrEqual(16);
      expect(way.y).toBeGreaterThanOrEqual(corner.y + corner.height);
      const reach = await reachOf(close);
      expect(reach.across).toBeGreaterThanOrEqual(44);
      expect(reach.down).toBeGreaterThanOrEqual(44);
      await next.focus();
      await page.keyboard.press('Tab');
      await expect(use).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      // The field is not under the card, and is written in.
      await field.tap();
      await page.keyboard.type(' ve bitti');
      await expect(field).toContainText('ve bitti');
      await expect
        .poll(async () => {
          const [written, card] = [await field.boundingBox(), await cards.boundingBox()];
          return written !== null && card !== null && written.y + written.height <= card.y;
        })
        .toBe(true);
      await cards.getByRole('button', { name: words.next(1, 3) }).tap();
      await cards.getByRole('button', { name: words.useMine }).tap();
      await expect(field).toContainText('imzalandı');
      // Saved, not only shown until the server refuses it (#3126).
      await expect
        .poll(async () => (await api('dogancan').get<{ body: string }>(`${items}/${made.id}`)).body)
        .toBe(`${shared} imzalandı`);
      await expect(field).toContainText('imzalandı');
    });
  };
  for (const width of [390, 360]) {
    offers(ENGLISH, width);
    test.describe('in Turkish', () => {
      test.use({ locale: 'tr-TR' });
      offers(TURKISH, width);
    });
  }
});

test('under a mouse at a desk My work’s rows keep their quick actions alone @look', async ({
  newcomer,
}) => {
  const person = await newcomer('mouse-mine');
  const workspace = await workspaceFor(person);
  await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
    title: TITLES[0],
    assigneeId: person.userId,
  });
  const page = await person.page();
  await page.setViewportSize(DESK);
  await page.goto(`/w/${workspace.slug}/projects/mine`);
  await expect(itemRow(page, TITLES[0])).toBeVisible();
  await expect(itemRow(page, TITLES[0]).getByRole('button', { name: /^More for/ })).toBeHidden();
  // The head's plus, not the add line under the rows, which has the same words.
  await expect(
    page
      .locator('[data-section="plan"]')
      .first()
      .getByRole('button', { name: /^Add item to/ }),
  ).toHaveCSS('opacity', '0');
});
