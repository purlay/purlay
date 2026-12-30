/**
 * A phone's toasts, used (#2474): Chat's card of two lines that opens as a whole, over the composer and not on it, and any toast
 * beside an open sheet, pressed, reached by Tab and heard without the sheet closing. Only a laid out page can say it.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { addItem, itemRow, makeProject, nameAs } from './projects-world';
import { shellReady, uniqueName, wallClock } from './support';

const TOUCH = 44;
const GAP = 8;
/** Two lines and the finger's height: no taller, whatever the name. */
const HIGHEST = 72;
const SHORT = 'Ece';
const LONG = 'Şehrazat Karamanoğulları Büyükçekmeceli Yağmurdereli';

const WORDS = {
  en: { open: 'Open conversation', close: 'Close', why: 'Wrote to you' },
  tr: { open: 'Sohbeti aç', close: 'Kapat', why: 'Size yazdı' },
} as const;

const subscribed = (page: Page): Promise<void> =>
  new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && /"event":"ACK".*"channels"/.test(payload)) resolve();
      });
    });
  });

const boxOf = async (part: Locator): Promise<DOMRect> =>
  await part.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);

/** The element a finger's edge meets, 21 from the middle each way, is the control or in it. */
const pressedAll = (control: Locator): Promise<boolean> =>
  control.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const [cx, cy] = [x + width / 2, y + height / 2];
    return [
      [-21, 0],
      [21, 0],
      [0, -21],
      [0, 21],
    ].every(([dx = 0, dy = 0]) => {
      const met = document.elementFromPoint(cx + dx, cy + dy);
      return met !== null && element.contains(met);
    });
  });

/** What a press reaches round a control drawn as small as its words: its own area over and under it. */
const pressArea = (control: Locator): Promise<{ width: number; height: number }> =>
  control.evaluate((element) => {
    const area = getComputedStyle(element, '::after');
    return { width: Number.parseFloat(area.width), height: Number.parseFloat(area.height) };
  });

interface Told {
  readonly page: Page;
  readonly writer: Newcomer;
  readonly dmId: string;
  readonly path: string;
}

/** A person on a phone, and another whose message to them comes while they are at `where`. */
const phone = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
  {
    width,
    height = 844,
    name = SHORT,
    locale = 'en',
  }: {
    readonly width: number;
    readonly height?: number;
    readonly name?: string;
    readonly locale?: 'en' | 'tr';
  },
  where: (
    workspace: { readonly id: string; readonly slug: string },
    viewer: Newcomer,
  ) => Promise<string>,
): Promise<Told> => {
  const viewer = await newcomer('phone-viewer');
  const writer = await newcomer('phone-writer');
  const workspace = await workspaceFor(viewer, writer);
  nameAs(database, writer.userId, writer.username, name);
  const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
    userId: viewer.userId,
  });
  const path = await where(workspace, viewer);
  const page = await viewer.page();
  await page.addInitScript((chosen) => {
    localStorage.setItem('purlay.locale', chosen);
  }, locale);
  await page.setViewportSize({ width, height });
  const listening = subscribed(page);
  await page.goto(path);
  // `shellReady` knows the frame by its English names.
  if (locale === 'en') await shellReady(page);
  else await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await listening;
  return { page, writer, dmId: dm.id, path };
};

const aChannel = async (
  workspace: { readonly id: string; readonly slug: string },
  viewer: Newcomer,
): Promise<string> => {
  const channel = await viewer.api.post<{ id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    {
      name: uniqueName('telefon'),
      type: 'public',
    },
  );
  return `/w/${workspace.slug}/c/${channel.id}`;
};

const card = (page: Page): Locator => page.locator('[data-toast]');

test.describe('Chat’s card on a phone', () => {
  for (const width of [390, 360])
    for (const locale of ['en', 'tr'] as const)
      for (const name of [SHORT, LONG])
        test(`at ${String(width)} in ${locale}, from ${name === SHORT ? 'a short' : 'a long'} name: two lines over the composer, opened by a press anywhere @look`, async ({
          newcomer,
          world,
          expectNoAxe,
        }) => {
          test.setTimeout(60_000);
          const words = WORDS[locale];
          const { page, writer, dmId } = await phone(
            newcomer,
            world.database,
            { width, name, locale },
            aChannel,
          );
          const composer = page.locator('[data-composer-card]');
          await expect(composer).toBeVisible();
          await writer.api.say(dmId, 'Bu satır bildirimde görünmez');
          const toast = card(page);
          await expect(toast).toBeVisible();
          await expect
            .poll(async () => (await boxOf(composer)).top - (await boxOf(toast)).bottom)
            .toBeCloseTo(GAP, 0);
          const box = await boxOf(toast);
          expect(box.height).toBeLessThanOrEqual(HIGHEST);
          expect(box.width).toBeGreaterThan(width - 40);
          const title = toast.locator('strong');
          await expect(title).toHaveText(name);
          await expect(toast.getByText(words.why, { exact: true })).toBeVisible();
          await expect(toast).not.toContainText('Bu satır bildirimde görünmez');
          expect(
            await title.evaluate((line) => ({
              cut: line.scrollWidth > line.clientWidth,
              lines: Math.round(
                line.clientHeight / Number.parseFloat(getComputedStyle(line).lineHeight),
              ),
            })),
          ).toEqual({ cut: name === LONG, lines: 1 });
          const close = toast.getByRole('button', { name: words.close, exact: true });
          const area = await pressArea(close);
          expect(Math.min(area.width, area.height)).toBeGreaterThanOrEqual(TOUCH);
          expect(await pressedAll(close)).toBe(true);
          await expectNoAxe(toast);

          await close.click();
          await expect(toast).toHaveCount(0);
          await expect(page).not.toHaveURL(new RegExp(dmId));
          await writer.api.say(dmId, 'Bir daha');
          await expect(toast).toBeVisible();
          // On its words, not on a button that can be seen: a press on the name is a press on the card.
          const again = await boxOf(toast);
          await page.mouse.click(again.left + 24, again.top + again.height / 2);
          await expect(page).toHaveURL(new RegExp(`/c/${dmId}`));
          await expect(toast).toHaveCount(0);
        });

  test('it stays over the composer as the formatting row opens and closes under it', async ({
    newcomer,
    world,
  }) => {
    const { page, writer, dmId } = await phone(newcomer, world.database, { width: 390 }, aChannel);
    const composer = page.locator('[data-composer-card]');
    await writer.api.say(dmId, 'Bakar mısın?');
    const toast = card(page);
    await expect(toast).toBeVisible();
    const gap = async (): Promise<number> =>
      (await boxOf(composer)).top - (await boxOf(toast)).bottom;
    await expect.poll(gap).toBeCloseTo(GAP, 0);
    const format = composer.getByRole('button', { name: 'Formatting', exact: true });
    const closed = (await boxOf(composer)).height;
    for (const open of [true, false]) {
      await format.click();
      await expect(format).toHaveAttribute('aria-expanded', String(open));
      const { height } = await boxOf(composer);
      if (open) expect(height).toBeGreaterThan(closed);
      else expect(height).toBe(closed);
      await expect.poll(gap).toBeCloseTo(GAP, 0);
    }
  });

  test('at a desk it says the reason with the name, and a button beside it @look', async ({
    newcomer,
    world,
  }) => {
    const { page, writer, dmId } = await phone(newcomer, world.database, { width: 1440 }, aChannel);
    await writer.api.say(dmId, 'Bakar mısın?');
    const toast = card(page);
    await expect(toast.getByText(`${SHORT} wrote to you`)).toBeVisible();
    await expect(toast.getByText('Wrote to you', { exact: true })).toBeHidden();
    const open = await boxOf(toast.getByRole('button', { name: 'Open conversation' }));
    expect(open.left).toBeGreaterThan((await boxOf(toast.locator('strong'))).right);
    const action = toast.getByRole('button', { name: 'Open conversation' });
    expect((await pressArea(action)).height).toBe(32);
  });
});

test.describe('a toast beside a phone’s open sheet', () => {
  const edited = async (page: Page): Promise<Locator> => {
    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: /^Edit/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit project' });
    await expect(sheet.getByRole('textbox').first()).toBeFocused();
    return sheet;
  };
  const aProject = async (
    workspace: { readonly id: string; readonly slug: string },
    viewer: Newcomer,
  ): Promise<string> => (await makeProject(viewer.api, workspace, uniqueName('Sayfalı'))).path;

  test('is heard, reached by Tab and back, and put away by Escape or its Close, the sheet as it was', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(60_000);
    const { page, writer, dmId } = await phone(newcomer, world.database, { width: 390 }, aProject);
    const sheet = await edited(page);
    const name = sheet.getByRole('textbox').first();
    await name.fill('Yarım kalan ad');
    await writer.api.say(dmId, 'Bakar mısın?');
    // By its role: a dialog hides from a screen reader what is outside it, but not this.
    const open = page.getByRole('status').getByRole('button', { name: 'Open conversation' });
    const close = page.getByRole('status').getByRole('button', { name: 'Close', exact: true });
    await expect(open).toBeVisible();

    const stops = sheet.locator('button:visible, input:visible, textarea:visible');
    const last = stops.last();
    await last.focus();
    await page.keyboard.press('Tab');
    await expect(open).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await sheet.evaluate((part) => part.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(0);
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((part) => part.contains(document.activeElement))).toBe(true);

    await name.focus();
    await writer.api.say(dmId, 'Bir daha');
    await expect(close).toBeVisible();
    await close.click();
    await expect(close).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await expect(name).toHaveValue('Yarım kalan ad');
    await expect(name).toBeFocused();
    // Its own Escape is the sheet's again.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('a press on the card goes to the conversation, and what was begun in New item is there on the way back', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(60_000);
    const { page, writer, dmId } = await phone(newcomer, world.database, { width: 390 }, aProject);
    const sheet = page.getByRole('dialog', { name: 'New item' });
    const title = sheet.getByRole('textbox', { name: 'Title' });
    await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
    await title.fill('Yarım kalan iş');
    await writer.api.say(dmId, 'Bakar mısın?');
    const toast = card(page);
    await expect(toast).toBeVisible();
    await toast.click({ position: { x: 60, y: 20 } });
    await expect(page).toHaveURL(new RegExp(`/c/${dmId}`));
    await page.goBack();
    await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
    await expect(title).toHaveValue('Yarım kalan iş');
  });

  for (const by of ['press', 'keyboard'] as const)
    test(`opened by the ${by}, the conversation is not left under New idea, which keeps what was begun`, async ({
      newcomer,
      world,
    }) => {
      test.setTimeout(60_000);
      const { page, writer, dmId } = await phone(
        newcomer,
        world.database,
        { width: 390 },
        aChannel,
      );
      const newIdea = page.getByRole('main').getByRole('button', { name: 'New idea' }).first();
      const sheet = page.getByRole('dialog', { name: 'New idea' });
      const title = sheet.getByRole('textbox', { name: 'Title' });
      await newIdea.click();
      await title.fill('Yarım kalan fikir');
      await writer.api.say(dmId, 'Bakar mısın?');
      const open = page.getByRole('status').getByRole('button', { name: 'Open conversation' });
      await expect(open).toBeVisible();
      if (by === 'press') await card(page).click({ position: { x: 60, y: 20 } });
      else {
        await open.focus();
        await page.keyboard.press('Enter');
      }
      await expect(page).toHaveURL(new RegExp(`/c/${dmId}`));
      await expect(sheet).toHaveCount(0);
      await newIdea.click();
      await expect(title).toHaveValue('Yarım kalan fikir');
    });

  test('a Projects toast’s action takes 44 by 44, and a press on its words leaves the sheet open', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(60_000);
    const { page } = await phone(newcomer, world.database, { width: 390 }, aProject);
    await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'New item' });
    const title = sheet.getByRole('textbox', { name: 'Title' });
    await title.fill('Vitrin');
    await sheet.getByRole('button', { name: 'Create and add another' }).click();
    const made = page.locator('[data-work-toasts] [data-toast]');
    const action = page.locator('[data-work-toasts]').getByRole('button', { name: 'Open' });
    await expect(action).toBeVisible();
    await expect.poll(() => pressedAll(action)).toBe(true);
    await title.fill('Yarım kalan');
    await made.click({ position: { x: 60, y: 20 } });
    await expect(sheet).toBeVisible();
    await expect(title).toHaveValue('Yarım kalan');
    await expect(title).toBeFocused();
  });
});

/** A project with two rows on its List, and nothing pressed yet. */
const aList = async (
  workspace: { readonly id: string; readonly slug: string },
  viewer: Newcomer,
): Promise<string> => {
  const made = await makeProject(viewer.api, workspace, uniqueName('Çubuklu'));
  for (const title of ['Raf sistemi', 'Zemin etüdü'])
    await addItem(viewer.api, workspace.id, made.detail.id, title, {
      parentId: made.stages[0]?.id,
    });
  return made.path;
};

test.describe('what is being written in keeps the focus', () => {
  for (const width of [390, 1440])
    test(`at ${String(width)}, in a New item just opened, through a press on a toast’s words and on its Undo`, async ({
      newcomer,
      world,
    }) => {
      test.setTimeout(60_000);
      const { page, writer, dmId } = await phone(newcomer, world.database, { width }, aList);
      // The number of a status, on the row with the focus: its toast has the Undo.
      await itemRow(page, 'Raf sistemi').focus();
      await page.keyboard.press('4');
      const work = page.locator('[data-work-toasts] [data-toast]');
      const undo = work.getByRole('button', { name: 'Undo', includeHidden: true });
      await expect(undo).toBeVisible();
      await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'New item' });
      const title = sheet.getByRole('textbox', { name: 'Title' });
      await expect(title).toBeFocused();
      await page.keyboard.type('Vit');
      await work.click({ position: { x: 60, y: 20 } });
      await page.keyboard.type('rin');
      await expect(title).toHaveValue('Vitrin');
      await undo.click();
      await expect(undo).toHaveCount(0);
      await page.keyboard.type(' öl');
      await expect(title).toHaveValue('Vitrin öl');
      if (width === 390) return;
      // At a desk Chat's words are words, and open nothing.
      await writer.api.say(dmId, 'Bakar mısın?');
      await card(page).getByText(`${SHORT} wrote to you`).click();
      await page.keyboard.type('çüsü');
      await expect(title).toHaveValue('Vitrin ölçüsü');
    });
});

test.describe('a window narrower than a desk', () => {
  for (const [width, height] of [
    [721, 390],
    [844, 390],
    [899, 390],
    // So low that the screen itself scrolls, and the bar with it (D-492).
    [844, 300],
  ] as const)
    test(`at ${String(width)} by ${String(height)} Chat’s toast stands over the selection bar, and Projects’ over Chat’s`, async ({
      newcomer,
      world,
    }) => {
      test.setTimeout(60_000);
      const { page, writer, dmId } = await phone(newcomer, world.database, { width }, aList);
      const row = itemRow(page, 'Raf sistemi');
      await row.focus();
      await page.keyboard.press('4');
      const work = page.locator('[data-work-toasts] [data-toast]');
      await expect(work).toBeVisible();
      await row.getByRole('checkbox').click();
      const bar = page.getByRole('toolbar', { name: 'Selected items' });
      await expect(bar).toBeVisible();
      // Turned on its side only now: the row is under the toast there.
      await page.setViewportSize({ width, height });
      // The screen scrolls there, and the bar is under the window's foot until it is reached (D-492): the toasts follow it.
      await bar.evaluate((element) => {
        element.scrollIntoView({ block: 'nearest' });
      });
      await expect.poll(async () => (await boxOf(bar)).bottom).toBeLessThanOrEqual(height);
      await writer.api.say(dmId, 'Bakar mısın?');
      const chat = page.getByRole('status').locator('[data-toast]');
      await expect(chat).toBeVisible();
      // The line round the List's frame, a pixel, is not counted into the bar's place.
      await expect
        .poll(async () => {
          const over = Math.round((await boxOf(bar)).top - (await boxOf(chat)).bottom);
          return over === GAP || over === GAP + 1;
        })
        .toBe(true);
      await expect
        .poll(async () => (await boxOf(chat)).top - (await boxOf(work)).bottom)
        .toBeCloseTo(GAP, 0);
    });
});

/** People each of whom writes in their own conversation: a second message in one brings no second toast. */
const someWriters = async (
  newcomer: (label: string) => Promise<Newcomer>,
  database: string,
  size: { readonly width: number; readonly height: number },
  names: readonly string[] = ['Çağla', 'Işık'],
): Promise<{
  readonly page: Page;
  readonly writers: readonly {
    readonly name: string;
    readonly writer: Newcomer;
    readonly dmId: string;
  }[];
}> => {
  const others: { readonly name: string; readonly writer: Newcomer }[] = [];
  for (const [index, name] of names.entries())
    others.push({ name, writer: await newcomer(`phone-other-${String(index)}`) });
  const more: { readonly name: string; readonly writer: Newcomer; readonly dmId: string }[] = [];
  const { page, writer, dmId } = await phone(
    newcomer,
    database,
    size,
    async (workspace, viewer) => {
      for (const other of others) {
        nameAs(database, other.writer.userId, other.writer.username, other.name);
        const { token } = await viewer.api.post<{ token: string }>(
          `/api/workspaces/${workspace.id}/invitations`,
        );
        await other.writer.api.post('/api/invitations/accept', { token });
        const dm = await other.writer.api.post<{ id: string }>(
          `/api/workspaces/${workspace.id}/dms`,
          { userId: viewer.userId },
        );
        more.push({ ...other, dmId: dm.id });
      }
      return await aChannel(workspace, viewer);
    },
  );
  await expect(page.locator('[data-composer-card]')).toBeVisible();
  return { page, writers: [{ name: SHORT, writer, dmId }, ...more] };
};

/**
 * Each writes once the tab counts the one before: two heard in one drawing of the page are said by one toast, "2 conversations
 * need you" (D-148), and these tests are about a toast for each.
 */
const writeInTurn = async (
  page: Page,
  writers: readonly { readonly writer: Newcomer; readonly dmId: string }[],
  already = 0,
): Promise<void> => {
  for (const [index, { writer, dmId }] of writers.entries()) {
    await writer.api.say(dmId, 'Bakar mısın?');
    await expect(page).toHaveTitle(new RegExp(`^\\(${String(already + index + 1)}\\)`));
  }
};

/** The titles of the toasts put into the live region, in turn: each is what a screen reader says once. */
const listen = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const said: string[] = [];
    const heard = { said, most: 0 };
    Object.assign(window, { heard });
    const region = document.querySelector('[role="status"][data-toasts]');
    if (region === null) throw new Error('no live region');
    new MutationObserver((changes) => {
      heard.most = Math.max(heard.most, region.querySelectorAll('[data-toast]').length);
      for (const { addedNodes } of changes)
        for (const node of addedNodes)
          if (node instanceof Element)
            for (const title of node.querySelectorAll('strong')) said.push(title.textContent);
    }).observe(region, { childList: true, subtree: true });
  });
/** What `listen` heard, and the most toasts that were drawn at once. */
interface Heard {
  readonly said: readonly string[];
  readonly most: number;
}
const heard = (page: Page): Promise<Heard> =>
  page.evaluate(() => (window as unknown as { readonly heard: Heard }).heard);

test.describe('a low window', () => {
  for (const [width, height] of [
    [360, 400],
    [844, 390],
  ] as const)
    for (const held of ['the focus', 'the pointer'] as const)
      test(`at ${String(width)} by ${String(height)} a toast with ${held} on it stays as two more come, which wait and are said once each`, async ({
        newcomer,
        world,
      }) => {
        test.setTimeout(60_000);
        const { page, writers } = await someWriters(newcomer, world.database, { width, height });
        await listen(page);
        const titles = card(page).locator('strong');
        const [first, ...next] = writers;
        await first?.writer.api.say(first.dmId, 'Bakar mısın?');
        await expect(titles).toHaveText([SHORT]);
        const open = card(page).first().getByRole('button', { name: 'Open conversation' });
        if (held === 'the focus') await open.focus();
        else await card(page).first().hover();
        // The tab counts all three; the third has no room.
        await writeInTurn(page, next, 1);
        await expect(titles.first()).toHaveText(SHORT);
        expect(await titles.count()).toBeLessThan(3);
        if (held === 'the focus') await expect(open).toBeFocused();
        const composer = page.locator('[data-composer-card]');
        await expect
          .poll(async () => (await boxOf(composer)).top - (await boxOf(card(page).last())).bottom)
          .toBeCloseTo(GAP, 0);
        expect((await boxOf(card(page).first())).top).toBeGreaterThanOrEqual(0);

        for (const { name } of writers) {
          await expect(titles.first()).toHaveText(name);
          await card(page).first().getByRole('button', { name: 'Close', exact: true }).click();
        }
        await expect(card(page)).toHaveCount(0);
        expect((await heard(page)).said).toEqual(writers.map(({ name }) => name));
      });

  for (const width of [700, 844, 899])
    test(`at ${String(width)} by 390 a long name’s card is as low as a phone’s, over the composer`, async ({
      newcomer,
      world,
    }) => {
      test.setTimeout(60_000);
      const { page, writers } = await someWriters(
        newcomer,
        world.database,
        { width, height: 390 },
        [LONG],
      );
      await writeInTurn(page, writers);
      const long = card(page).filter({ hasText: LONG });
      await expect(long).toBeVisible();
      expect((await boxOf(long)).height).toBeLessThanOrEqual(HIGHEST);
      const composer = page.locator('[data-composer-card]');
      await expect
        .poll(async () => (await boxOf(composer)).top - (await boxOf(card(page).last())).bottom)
        .toBeCloseTo(GAP, 0);
      expect((await boxOf(card(page).first())).top).toBeGreaterThanOrEqual(0);
    });

  test('at 390 by 844 no more than three of five are drawn at once, and each has its turn', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(60_000);
    const { page, writers } = await someWriters(
      newcomer,
      world.database,
      { width: 390, height: 844 },
      ['Çağla', 'Işık', 'Umut', 'Gökçe'],
    );
    await listen(page);
    await writeInTurn(page, writers);
    await expect.poll(async () => (await heard(page)).said).toHaveLength(3);
    // The last two are drawn as the first ones' time ends.
    await expect.poll(async () => (await heard(page)).said, { timeout: 20_000 }).toHaveLength(5);
    const { said, most } = await heard(page);
    expect(most).toBe(3);
    expect([...said].sort()).toEqual(writers.map(({ name }) => name).sort());
  });

  test('an Undo that waited has its whole twelve seconds from when it is drawn', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(60_000);
    const { page } = await phone(newcomer, world.database, { width: 360 }, aList);
    const row = itemRow(page, 'Zemin etüdü');
    const work = page.locator('[data-work-toasts] [data-toast]');
    await itemRow(page, 'Raf sistemi').focus();
    await page.setViewportSize({ width: 360, height: 180 });
    await page.clock.install();
    await page.clock.pauseAt(new Date(wallClock().getTime() + 1_000));
    await page.keyboard.press('4');
    await expect(work).toHaveText(/Done/);
    await page.clock.runFor(8_000);
    const taken = page.waitForResponse(
      (answer) => answer.request().method() === 'PATCH' && answer.url().includes('/work-items/'),
    );
    // Another item: a second change of the first would say itself in the same toast.
    await row.focus();
    await page.keyboard.press('2');
    await page.clock.runFor(200);
    await (await taken).finished();
    // Its toast is asked for once the server's answer is read, a turn or two later.
    await expect(row).toContainText('In progress');
    await page.clock.runFor(200);
    await expect(work).toHaveText(/Done/);
    // The first one's time ends, and it sinks.
    await page.clock.runFor(4_500);
    await expect(work).toHaveText(/In progress/);
    const undo = work.getByRole('button', { name: 'Undo' });
    await page.clock.runFor(11_000);
    await expect(undo).toBeVisible();
    await undo.click();
    await expect(row).toContainText('Not started');
    // The page is asked for what its policy refused as the test ends, which takes a clock that runs.
    await page.clock.resume();
  });
});

test('at a desk Chat’s notice is Projects’ dark strip, in the page’s middle over the composer (#3012) @look', async ({
  newcomer,
  world,
  expectNoAxe,
}) => {
  const { page, writer, dmId } = await phone(
    newcomer,
    world.database,
    { width: 1440, height: 900 },
    aChannel,
  );
  const composer = page.locator('[data-composer-card]');
  await expect(composer).toBeVisible();
  await writer.api.say(dmId, 'Bu satır bildirimde görünmez');
  const toast = card(page);
  await expect(toast).toBeVisible();
  const strip = await toast.evaluate((element) => {
    const probe = element.appendChild(document.createElement('i'));
    probe.style.backgroundColor = 'var(--toast-bg)';
    const wanted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { wanted, drawn: getComputedStyle(element).backgroundColor };
  });
  expect(strip.drawn).toBe(strip.wanted);
  // It has risen into its place.
  await expect
    .poll(async () => (await boxOf(composer)).top - (await boxOf(toast)).bottom)
    .toBeGreaterThanOrEqual(GAP);
  const box = await boxOf(toast);
  const main = await boxOf(page.locator('#main'));
  expect(Math.abs(box.left + box.width / 2 - (main.left + main.width / 2))).toBeLessThanOrEqual(2);
  await expectNoAxe(toast);
});

test('at a desk a Projects notice stands over Chat’s, neither on the other (#3012)', async ({
  newcomer,
  world,
}) => {
  test.setTimeout(60_000);
  const title = uniqueName('Raf');
  const { page, writer, dmId } = await phone(
    newcomer,
    world.database,
    { width: 1440, height: 900 },
    async (workspace, viewer) => {
      const made = await makeProject(viewer.api, workspace, uniqueName('Yığın'));
      await addItem(viewer.api, workspace.id, made.detail.id, title, {
        parentId: made.stages[0]?.id,
      });
      return made.path;
    },
  );
  await itemRow(page, title).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  const work = page.locator('[data-work-toasts] [data-toast]');
  await expect(work).toBeVisible();
  await writer.api.say(dmId, 'Bakar mısın?');
  const shell = page.getByRole('status').locator('[data-toast]');
  await expect(shell).toBeVisible();
  // Each has risen into its place.
  await expect
    .poll(async () => (await boxOf(shell)).top - (await boxOf(work)).bottom)
    .toBeGreaterThanOrEqual(GAP - 1);
});

test('at a desk Chat’s notice stands over a message field grown as tall as it gets (#3012)', async ({
  newcomer,
  world,
}) => {
  const { page, writer, dmId } = await phone(
    newcomer,
    world.database,
    { width: 1440, height: 900 },
    aChannel,
  );
  const composer = page.locator('[data-composer-card]');
  const short = (await boxOf(composer)).height;
  await composer
    .getByRole('textbox')
    .fill(Array.from({ length: 60 }, () => 'Bir satır').join('\n'));
  await expect.poll(async () => (await boxOf(composer)).height).toBeGreaterThan(short * 2);
  await writer.api.say(dmId, 'Bakar mısın?');
  const toast = card(page);
  await expect(toast).toBeVisible();
  await expect
    .poll(async () => (await boxOf(composer)).top - (await boxOf(toast)).bottom)
    .toBeGreaterThanOrEqual(GAP);
  expect((await boxOf(toast)).top).toBeGreaterThanOrEqual(0);
});
