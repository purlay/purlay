/**
 * The item picker, through the real API in a real browser (D-393): a member types `#` and Turkish words, or a key's start, in
 * chat's composer, chooses with the keyboard, and sends a message that holds the item's id and key and never its title; the
 * chip in the composer is one unit Backspace takes whole. A guest let into chat alone is offered nothing and asks nothing. A
 * message the server refuses as busy (a `409 REFERENCED_ITEM_BUSY`, answered here at the socket's route) comes back into the
 * composer with Send again, its words kept. Photographed open at 1440 and as the phone's sheet at 390, in the light, the dark
 * and the midnight themes.
 */
import type { Page, Request } from '@playwright/test';
import type { Channel, Message, WorkItem } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { addItem, makeProject, type MadeProject } from './projects-world';
import { isNarrow, skipReleaseNotes, wallClock } from './support';

interface Picking {
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly made: MadeProject;
  readonly channel: Channel;
  readonly items: readonly WorkItem[];
}

const TITLES = [
  'Ödeme sayfası çift tıklanıyor',
  'İade akışı yeniden yazılacak',
  'Giriş ekranında şifre unutuldu bağlantısı',
];

const aWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  ...others: readonly Newcomer[]
): Promise<Picking> => {
  const owner = await newcomer('pick-owner');
  const workspace = await workspaceFor(owner, ...others);
  const made = await makeProject(owner.api, workspace, 'Seçici projesi');
  const items: WorkItem[] = [];
  for (const title of TITLES)
    items.push(
      await addItem(owner.api, workspace.id, made.detail.id, title, {
        parentId: made.stages[0]?.id,
      }),
    );
  const channel = await owner.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'secici',
    type: 'public',
  });
  for (const other of others)
    await owner.api.post(`/api/channels/${channel.id}/members`, { userId: other.userId });
  return { owner, workspace, made, channel, items };
};

const keyOf = (world: Picking, item: WorkItem): string =>
  `${world.made.detail.key}-${String(item.number)}`;

const composer = (page: Page): ReturnType<Page['locator']> => page.locator('[data-composer]');
const picker = (page: Page): ReturnType<Page['getByRole']> =>
  page.getByRole('listbox', { name: 'Items to refer to' });

/** The picker's list answers what is typed now: Enter and Tab are held until it does. */
const answered = async (page: Page): Promise<void> => {
  await expect(picker(page)).toBeVisible();
  await expect(picker(page)).not.toHaveAttribute('aria-busy', 'true');
};

/** Every ask of the picker's search, as it leaves. */
const searchesOf = (page: Page): Request[] => {
  const seen: Request[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/work-item-reference-candidates')) seen.push(request);
  });
  return seen;
};

const latestMessage = async (world: Picking): Promise<Message | undefined> =>
  (
    await world.owner.api.get<{ data: Message[] }>(
      `/api/channels/${world.channel.id}/messages?limit=1`,
    )
  ).data[0];

test.describe('the item picker', () => {
  test('a member picks by Turkish words and by a key’s start; the message holds the id and the key, never the title @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const world = await aWorld(newcomer);
    const [payment, refund] = world.items;
    if (payment === undefined || refund === undefined) throw new Error('the items were not made');
    const page = await world.owner.page();
    await skipReleaseNotes(page.context());
    const searches = searchesOf(page);
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    const box = composer(page);
    await box.click();
    await box.pressSequentially('Bakın #ödeme');
    const list = picker(page);
    await expect(list.getByRole('option')).toHaveCount(1);
    await answered(page);
    await expect(list.getByRole('option').first()).toContainText(TITLES[0] ?? '');
    await expect(box).toHaveAttribute('aria-controls', (await list.getAttribute('id')) ?? '');
    await expectNoAxe(page.locator('[data-composer-card]'));
    // One ask for the words, after the pause: not one per letter.
    expect(searches.map((request) => new URL(request.url()).searchParams.get('q'))).toEqual([
      'ödeme',
    ]);
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    const chip = box.locator('[data-editor-reference]');
    await expect(chip).toHaveCount(1);
    await expect(chip).toContainText(keyOf(world, payment));

    // A key's start: the project's keys that start so.
    await box.pressSequentially(`ve ${world.made.detail.key}-`);
    await expect(picker(page).getByRole('option')).not.toHaveCount(0);
    await answered(page);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(2);

    // Backspace after a chip takes it whole; the history brings it back.
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(2);

    await page.keyboard.press('Enter');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(0);
    await expect
      .poll(async () => (await latestMessage(world))?.content ?? '')
      .toContain(`purlay:item/${payment.id}`);
    const sent = (await latestMessage(world))?.content ?? '';
    expect(sent).toContain(`[${keyOf(world, payment)}](purlay:item/${payment.id})`);
    for (const title of TITLES) expect(sent).not.toContain(title);
    // In the feed, the chips drawn live for the reader.
    await expect(
      page.locator('[data-message-body]').last().locator('[data-item-reference="item"]'),
    ).toHaveCount(2);
  });

  test('a guest let into chat alone is offered nothing and asks nothing; a typed key stays words', async ({
    newcomer,
    world: seeded,
  }) => {
    test.setTimeout(120_000);
    const guest = await newcomer('pick-guest');
    const world = await aWorld(newcomer);
    const [payment] = world.items;
    if (payment === undefined) throw new Error('the items were not made');
    await admitGuest(seeded.database, world.workspace.id, world.owner.userId, guest.userId, [
      world.channel.id,
    ]);
    const page = await guest.page();
    await skipReleaseNotes(page.context());
    const searches = searchesOf(page);
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    const box = composer(page);
    await box.click();
    await box.pressSequentially(`Bu #ödeme ve ${keyOf(world, payment)}`);
    // The words are sent as they are: once the message is drawn, the search's pause has long passed with nothing asked.
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-message-body]').last()).toHaveText(
      `Bu #ödeme ve ${keyOf(world, payment)}`,
    );
    await expect(picker(page)).toHaveCount(0);
    expect(searches).toEqual([]);
    expect(await page.content()).not.toContain(TITLES[0] ?? '');
  });

  test('a message refused while an item it refers to is busy comes back with Send again, its words kept', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const world = await aWorld(newcomer);
    const page = await world.owner.page();
    await skipReleaseNotes(page.context());
    // The first send that refers to an item is answered at the socket's route as the server answers a busy item.
    let refused = false;
    await page.routeWebSocket(/\/ws\?/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const frame = JSON.parse(String(message)) as {
          id?: string;
          op?: string;
          payload?: { content?: string };
        };
        if (
          !refused &&
          frame.op === 'MESSAGE_SEND' &&
          frame.payload?.content?.includes('purlay:item/') === true
        ) {
          refused = true;
          socket.send(
            JSON.stringify({
              event: 'ERROR',
              data: {
                code: 'REFERENCED_ITEM_BUSY',
                message: 'An item this refers to is being changed right now: send it again.',
              },
              refId: frame.id,
              ts: wallClock().getTime(),
            }),
          );
          return;
        }
        server.send(message);
      });
      server.onMessage((message) => {
        socket.send(message);
      });
    });
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    const box = composer(page);
    await box.click();
    await box.pressSequentially('Şuna bakın #iade');
    await expect(picker(page).getByRole('option')).toHaveCount(1);
    await answered(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const alert = page.locator('[data-composer-card]').locator('..').getByRole('alert');
    await expect(alert).toContainText('An item this refers to is being changed right now.');
    await expect(box).toContainText('Şuna bakın');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect
      .poll(async () => (await latestMessage(world))?.content ?? '')
      .toContain('Şuna bakın [');
    await expect(box.locator('[data-editor-reference]')).toHaveCount(0);
  });

  test('photographed open: the list at 1440 and the sheet at 390, in each theme @look', async ({
    newcomer,
  }, info) => {
    test.setTimeout(120_000);
    // The themes are set here, one by one: one window's run photographs them all.
    test.skip(info.project.name.includes('dark'), 'the light window’s run photographs every theme');
    const world = await aWorld(newcomer);
    // The project's stages are made in one instant, so their order by newest is not fixed; five items after them are the
    // newest, in the order they were made, and the list's eight are these and the world's three.
    for (const title of [
      'Kasa fişi',
      'Vardiya planı',
      'Stok sayımı',
      'Raf etiketi',
      'Tedarik formu',
    ])
      await addItem(world.owner.api, world.workspace.id, world.made.detail.id, title, {
        parentId: world.made.stages[0]?.id,
      });
    const page = await world.owner.page();
    test.skip(isNarrow(page), 'the picker’s baselines are the wide window’s and the phone’s');
    await skipReleaseNotes(page.context());
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    for (const width of [1440, 390] as const) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const box = composer(page);
      await box.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await box.pressSequentially('#');
      const list = picker(page);
      // The newest eight of the workspace's items.
      await expect(list.getByRole('option')).toHaveCount(8);
      await page.evaluate(() => document.fonts.ready);
      for (const theme of ['light', 'dark', 'midnight'] as const) {
        await page.evaluate((chosen) => {
          document.documentElement.dataset['theme'] = chosen;
        }, theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(list).not.toHaveAttribute('aria-busy', 'true');
        // The theme is painted before the picture is taken.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  resolve();
                });
              });
            }),
        );
        // The card and the list over it, as one picture: the list is drawn outside the card's box.
        const card = await page.locator('[data-composer-card]').boundingBox();
        const shown = await list.locator('..').boundingBox();
        if (card === null || shown === null)
          throw new Error('the composer or the picker is not drawn');
        const top = Math.min(card.y, shown.y);
        // Soft: a change to the composer changes all six, and one run then shows them all.
        await expect.soft(page).toHaveScreenshot(`item-picker-${String(width)}-${theme}.png`, {
          animations: 'disabled',
          clip: {
            x: card.x,
            y: top,
            width: card.width,
            height: card.y + card.height - top,
          },
        });
      }
      await page.keyboard.press('Escape');
    }
  });
});
