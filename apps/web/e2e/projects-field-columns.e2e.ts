/**
 * A project's own field is a List column like the others (D-543), end to end with real keys, a real mouse, a finger and a second
 * person: its head dragged among the columns lands where its line is, Alt+← moves it on, the menu sets its width, and the page
 * loaded again draws it so, each head over its own cells; a head carried to the frame's edge scrolls to what lies past it; a
 * field somebody else deletes takes its open menu, or its head under the pointer, with it; and a finger reaches all of it by
 * targets of 44 px.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type ProjectField } from '@purlay/types';
import { expect, test } from './fixtures';
import { makeProject, populate, projectReady } from './projects-world';
import { uniqueName, wallClock, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const grid = (page: Page): Locator => page.getByRole('main').getByRole('treegrid');
const head = (page: Page, key: string): Locator => page.locator(`[data-head-col="${key}"]`);
const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const heads = (page: Page): Promise<(string | undefined)[]> =>
  page
    .locator('[data-head-col]')
    .evaluateAll((all) => all.map((each) => (each as HTMLElement).dataset['headCol']));
const focusedHead = (page: Page): Promise<string | null> =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['headCol'] ?? null);

interface World {
  readonly path: string;
  readonly name: string;
  readonly owner: ApiClient;
  readonly fields: string;
  /** The columns' keys: the client, a select; the amount, a number. */
  readonly client: string;
  readonly amount: string;
}

const aProject = async (
  { api, tenant }: { api: (persona: 'dogancan') => ApiClient; tenant: Tenant },
  more: number,
): Promise<World> => {
  const owner = api('dogancan');
  const name = uniqueName('Sütunlu depo');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.dogancan,
  });
  const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
  const fields = `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`;
  const option = messageId(wallClock());
  const client = await owner.post<ProjectField>(fields, {
    id: messageId(wallClock()),
    name: 'İlgili müşteri şirketi',
    kind: 'select',
    options: [{ id: option, name: 'Çınar Lojistik', tone: 'blue' }],
  });
  const amount = await owner.post<ProjectField>(fields, {
    id: messageId(wallClock()),
    name: 'Bütçe',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 0 },
  });
  for (let at = 0; at < more; at += 1)
    await owner.post(fields, {
      id: messageId(wallClock()),
      name: `Ölçüm ${String(at + 1)}`,
      kind: 'text',
    });
  await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${busy.id}`, {
    fieldValues: { [client.id]: option, [amount.id]: 184_500 },
  });
  return {
    path: made.path,
    name,
    owner,
    fields,
    client: `f:${client.id}`,
    amount: `f:${amount.id}`,
  };
};

/** Presses on a head and carries it, not yet let go. */
const carry = async (page: Page, key: string, toX: number): Promise<void> => {
  // By the start of its name, which the frame shows of a column cut by its edge too.
  const box = await head(page, key).locator('span.truncate').boundingBox();
  if (box === null) throw new Error(`no head ${key}`);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 4, y);
  await page.mouse.down();
  await page.mouse.move(toX, y, { steps: 8 });
};

/** The columns whose head does not stand over their own cells. */
const offCells = (page: Page): Promise<(string | undefined)[]> =>
  page.locator('[data-head-col]').evaluateAll((all) =>
    all.flatMap((each) => {
      const key = (each as HTMLElement).dataset['headCol'];
      const cell = document.querySelector(`[data-item-row] [data-cell="${key ?? ''}"]`);
      const off =
        cell === null ||
        Math.abs(cell.getBoundingClientRect().left - each.getBoundingClientRect().left) > 1;
      return off ? [key] : [];
    }),
  );

test('a field goes among the columns by the mouse, the keys and the menu, and stands there when the page is loaded again', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { path, name, client, amount } = await aProject({ api, tenant }, 0);
  await signIn();
  await page.goto(path);
  await projectReady(page, name);
  const assignee = await head(page, 'assignee').boundingBox();
  if (assignee === null) throw new Error('no assignee');
  await carry(page, client, assignee.x + 10);
  await page.mouse.up();
  const between = ['title', 'status', client, 'assignee', 'due', 'priority', 'estimate', amount];
  await expect.poll(() => heads(page)).toEqual(between);
  // The press that ended the drag sorted nothing.
  expect(param(page, 'sort')).toBeNull();

  await head(page, amount).focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await page.keyboard.press('Alt+ArrowLeft');
  const placed = ['title', 'status', client, 'assignee', 'due', amount, 'priority', 'estimate'];
  await expect.poll(() => heads(page)).toEqual(placed);
  expect(await focusedHead(page)).toBe(amount);
  await expect(page.getByRole('status').filter({ hasText: 'Bütçe moved to place 6' })).toHaveCount(
    1,
  );

  const before = Math.round((await head(page, amount).boundingBox())?.width ?? 0);
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Width' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Wider' }).press('Enter');
  await expect
    .poll(async () => Math.round((await head(page, amount).boundingBox())?.width ?? 0))
    .toBe(before + 32);
  await page.keyboard.press('Escape');
  await expect.poll(() => focusedHead(page)).toBe(amount);
  expect(await offCells(page)).toEqual([]);

  await page.reload();
  await projectReady(page, name);
  await expect.poll(() => heads(page)).toEqual(placed);
  expect(Math.round((await head(page, amount).boundingBox())?.width ?? 0)).toBe(before + 32);
  expect(await offCells(page)).toEqual([]);
});

test('a head carried to the edge of a full frame scrolls to the columns past it, and lands among them', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  const { path, name } = await aProject({ api, tenant }, 6);
  await signIn();
  await page.goto(path);
  await projectReady(page, name);
  const frame = await grid(page).boundingBox();
  if (frame === null) throw new Error('no frame');
  const scrolled = (): Promise<number> => grid(page).evaluate((element) => element.scrollLeft);
  await carry(page, 'status', frame.x + frame.width - 4);
  const most = await grid(page).evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(most).toBeGreaterThan(200);
  await expect.poll(scrolled).toBeGreaterThan(most - 2);
  await page.mouse.up();
  await expect.poll(async () => (await heads(page)).indexOf('status')).toBeGreaterThan(9);
  // Back at the start edge, which the pinned columns stand over.
  const pinned = await head(page, 'title').boundingBox();
  if (pinned === null) throw new Error('Item is not drawn');
  await carry(page, 'status', pinned.x + pinned.width + 6);
  await expect.poll(scrolled).toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await heads(page)).indexOf('status')).toBe(1);

  // By the keys from far off: at each place the head is in sight, never under the pinned columns nor past the frame.
  const far = (await heads(page)).at(-1) ?? '';
  await head(page, far).focus();
  for (let place = 0; place < 8; place += 1) {
    await page.keyboard.press('Alt+ArrowLeft');
    await expect.poll(() => focusedHead(page)).toBe(far);
    const [at, edge] = [
      await head(page, far).boundingBox(),
      await head(page, 'title').boundingBox(),
    ];
    if (at === null || edge === null) throw new Error('no heads');
    expect(at.x, `place ${String(place)}`).toBeGreaterThanOrEqual(edge.x + edge.width - 1);
    expect(at.x + at.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  }
});

test('a field another person deletes takes its open menu, and its head under the pointer, with it', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { path, name, owner, fields, client, amount } = await aProject({ api, tenant }, 1);
  await signIn('alice');
  await page.goto(path);
  await projectReady(page, name);
  await head(page, client).focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu')).toBeVisible();
  await owner.del(`${fields}/${client.slice(2)}`);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect.poll(() => focusedHead(page)).toBe(amount);

  const assignee = await head(page, 'assignee').boundingBox();
  if (assignee === null) throw new Error('no assignee');
  await carry(page, amount, assignee.x + 10);
  await expect(head(page, 'assignee').locator('.bg-focus-ring')).toHaveCount(1);
  await owner.del(`${fields}/${amount.slice(2)}`);
  await expect(head(page, amount)).toHaveCount(0);
  await expect(grid(page).locator('.bg-focus-ring')).toHaveCount(0);
  await page.mouse.up();
  expect(param(page, 'cols')).toBeNull();
  // The next click on a head is a sort: nothing of the drag is left.
  await head(page, 'due').click();
  await expect.poll(() => param(page, 'sort')).toBe('due');
});

/**
 * Where the open menu stands: what is wrong with it against its column's head, nothing where it hangs under the head's lower edge,
 * from the edge of the column in sight or, short of room, from the frame's, whole inside the frame's sides.
 */
const menuAstray = (page: Page, key: string): Promise<readonly string[]> =>
  page.evaluate((column) => {
    const rectOf = (selector: string): DOMRect => {
      const found = document.querySelector(selector);
      if (found === null) throw new Error(`no ${selector}`);
      return found.getBoundingClientRect();
    };
    const [menu, frame] = [rectOf('[role="menu"]'), rectOf('[data-list-frame]')];
    const [own, item] = [rectOf(`[data-head-col="${column}"]`), rectOf('[data-head-col="title"]')];
    const pinned = column !== 'title' && document.querySelector('[data-pinned]') !== null;
    const start = Math.max(own.left, pinned ? item.right : frame.left);
    const wanted = Math.min(start, frame.right - menu.width);
    return [
      ...(menu.top >= own.bottom && menu.top <= own.bottom + 8 ? [] : [`top ${String(menu.top)}`]),
      ...(Math.abs(menu.left - wanted) <= 1.5 ? [] : [`left ${String(menu.left - wanted)}`]),
      ...(menu.left >= frame.left - 1 && menu.right <= frame.right + 1 ? [] : ['out of the frame']),
    ];
  }, key);

// Three ways to open it at each place, and each closing is waited for: two halves, a test each, and the finger's a third, so that a
// slow engine has its time for every one of them.
for (const [where, places] of [
  [
    'first, and half under the pinned one',
    [
      ['title', 0],
      ['status', 0],
      // Half of it under the pinned Item.
      ['status', 64],
    ],
  ],
  [
    'scrolled, and last',
    [
      ['title', 640],
      ['field', 640],
      ['last', 9999],
    ],
  ],
] as const)
  test(`a column’s menu hangs under its head however it is opened, and covers no head: ${where}`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { path, name, client } = await aProject({ api, tenant }, 6);
    await signIn();
    await page.goto(path);
    await projectReady(page, name);
    const last = (await heads(page)).at(-1) ?? '';
    const menu = page.getByRole('menu');
    // Closed, its head has the focus back, which the keys then open it from.
    const closed = async (key: string): Promise<void> => {
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect.poll(() => focusedHead(page)).toBe(key);
    };
    const scrollTo = async (left: number): Promise<void> => {
      await grid(page).evaluate((element, to) => {
        element.scrollLeft = to;
      }, left);
    };
    for (const [place, left] of places) {
      const key = { title: 'title', status: 'status', field: client, last }[place];
      const at = `${key} at ${String(left)}`;
      await scrollTo(left);
      // The part of the head in sight, a few px in from its end.
      const box = await head(page, key).boundingBox();
      const frame = await grid(page).boundingBox();
      if (box === null || frame === null) throw new Error('no head');
      const x = Math.min(box.x + box.width, frame.x + frame.width) - 24;
      await page.mouse.click(x, box.y + box.height / 2, { button: 'right' });
      await expect(menu).toBeVisible();
      await expect.poll(() => menuAstray(page, key), `${at}, a right press`).toEqual([]);
      await closed(key);
      await scrollTo(left);
      await page.keyboard.press('Shift+F10');
      await expect(menu).toBeVisible();
      await expect.poll(() => menuAstray(page, key), `${at}, the keys`).toEqual([]);
      await closed(key);
      await scrollTo(left);
      await head(page, key).locator('[data-head-menu]').click();
      await expect(menu).toBeVisible();
      await expect.poll(() => menuAstray(page, key), `${at}, its button`).toEqual([]);
      await closed(key);
    }
  });

test('a column’s menu hangs under its head opened by a finger, and covers no head', async ({
  browser,
  page,
  signIn,
  api,
  tenant,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { path, name, client } = await aProject({ api, tenant }, 6);
  await signIn();
  await page.goto(path);
  await projectReady(page, name);
  const last = (await heads(page)).at(-1) ?? '';
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    ...(baseURL === undefined ? {} : { baseURL }),
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    locale: 'en-US',
  });
  try {
    const tablet = await context.newPage();
    await tablet.goto(path);
    await projectReady(tablet, name);
    for (const key of ['title', 'assignee', client, last]) {
      await head(tablet, key).scrollIntoViewIfNeeded();
      await head(tablet, key).locator('[data-head-menu]').tap();
      await expect(tablet.getByRole('menu')).toBeVisible();
      await expect.poll(() => menuAstray(tablet, key), `${key}, a finger`).toEqual([]);
      await tablet.keyboard.press('Escape');
      await expect(tablet.getByRole('menu')).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});

test('a finger moves a field and sets its width from the menu, on targets of 44 px', async ({
  browser,
  page,
  signIn,
  api,
  tenant,
}) => {
  const { path, name, client } = await aProject({ api, tenant }, 0);
  await signIn();
  const { baseURL } = test.info().project.use;
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    ...(baseURL === undefined ? {} : { baseURL }),
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    locale: 'en-US',
  });
  try {
    const tablet = await context.newPage();
    await tablet.goto(path);
    await projectReady(tablet, name);
    const open = async (): Promise<void> => {
      await head(tablet, client).scrollIntoViewIfNeeded();
      await head(tablet, client).locator('[data-head-menu]').tap();
      await expect(tablet.getByRole('menuitem', { name: 'Move left' })).toBeVisible();
    };
    await open();
    const heights = await tablet
      .getByRole('menuitem')
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(8);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    await tablet.getByRole('menuitem', { name: 'Move left' }).tap();
    await expect.poll(async () => (await heads(tablet)).indexOf(client)).toBe(5);
    await open();
    const before = (await head(tablet, client).boundingBox())?.width ?? 0;
    await tablet.getByRole('menuitem', { name: 'Width' }).tap();
    await tablet.getByRole('menuitem', { name: 'Wider' }).tap();
    await expect
      .poll(async () => (await head(tablet, client).boundingBox())?.width ?? 0)
      .toBe(before + 32);
  } finally {
    await context.close();
  }
});
