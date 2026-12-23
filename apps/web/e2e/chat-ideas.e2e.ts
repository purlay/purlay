/**
 * A chat message becomes an idea of Fikirler through the real server (D-450 §11.5, D-460): two taps save it, the toast's Edit
 * changes the same idea and its Undo takes it away, the note under the message says it for the person who did it, the next
 * opening of the menu offers "Open idea", F chooses the item in the open menu (in English and in Turkish), and a guest is offered
 * neither the item nor the note and asks nothing. The server's answer is checked beside each step; nothing of the item is loaded
 * before a message's bar is shown.
 *
 * Each test is a newcomer in a workspace of their own (`workspaceFor`), so the ideas it counts are its own.
 */
import type { Browser, Locator, Page } from '@playwright/test';
import type { Idea } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { shellReady, skipReleaseNotes } from './support';

const SAID = 'Taşınan işin alt işleri de gitsin. Geçen hafta 6 alt iş eski projede kaldı.';
const FIRST_SENTENCE = 'Taşınan işin alt işleri de gitsin.';

interface Place {
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly channelId: string;
  readonly messageId: string;
}

/** Either item of the ideas, and not a menu item that names a person whose name has the word in it (Block chat-ideas-…). */
const IDEA_ITEM = /^(Turn into|Open) idea/;

/** An owner, a channel of their workspace (public unless asked) and a message in it. */
const aPlace = async (
  newcomer: (label: string) => Promise<Newcomer>,
  type: 'public' | 'private' | 'direct_message' = 'public',
): Promise<Place> => {
  const owner = await newcomer('chat-ideas-owner');
  if (type === 'direct_message') {
    const peer = await newcomer('chat-ideas-peer');
    const workspace = await workspaceFor(owner, peer);
    const dm = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
      userId: peer.userId,
    });
    const message = await owner.api.say(dm.id, SAID);
    return { owner, workspace, channelId: dm.id, messageId: message.id };
  }
  const workspace = await workspaceFor(owner);
  const channel = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
    name: `fikir-${crypto.randomUUID().slice(0, 8)}`,
    type,
  });
  const message = await owner.api.say(channel.id, SAID);
  return { owner, workspace, channelId: channel.id, messageId: message.id };
};

/** The idea the message became, as the server says. */
const ideaOf = async (place: Place): Promise<Idea | null> =>
  (
    await place.owner.api.get<{ data: Idea[] }>(
      `/api/workspaces/${place.workspace.id}/ideas?messageId=${place.messageId}`,
    )
  ).data[0] ?? null;

const openChannel = async (page: Page, place: Place): Promise<Locator> => {
  await skipReleaseNotes(page.context());
  await page.goto(`/w/${place.workspace.slug}/c/${place.channelId}`);
  await shellReady(page);
  return page.locator(`[data-message-id="${place.messageId}"]`);
};

const openMenu = async (page: Page, row: Locator): Promise<void> => {
  await row.hover();
  await row.getByRole('button', { name: /^(More|Daha fazla)$/ }).click();
  await expect(page.getByRole('menu')).toBeVisible();
};

/** A page of the same person in Turkish. */
const inTurkish = async (browser: Browser, page: Page): Promise<Page> => {
  const turkish = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    reducedMotion: 'reduce',
    locale: 'tr-TR',
    storageState: await page.context().storageState(),
  });
  await skipReleaseNotes(turkish);
  return await turkish.newPage();
};

test.describe('a chat message becomes an idea', () => {
  test('in two taps; Edit changes the same idea, and the next opening offers it @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const page = await place.owner.page();
    const loaded: string[] = [];
    page.on('request', (request) => {
      loaded.push(request.url());
    });
    const row = await openChannel(page, place);
    // Nothing of the item before a message's bar is shown.
    expect(loaded.filter((url) => url.includes('capture-from-message'))).toEqual([]);

    await openMenu(page, row);
    const item = page.getByRole('menuitem', { name: /^Turn into idea/ });
    await expect(item).toBeEnabled();
    await item.click();
    const toast = page.getByRole('status').filter({ hasText: 'F-1 added to Ideas' });
    await expect(toast).toBeVisible();
    await expect(row.locator('[data-message-note]')).toHaveText('F-1 added to Ideas');
    const made = await ideaOf(place);
    expect(made?.title).toBe(FIRST_SENTENCE);
    expect(made?.origin).toEqual({ source: 'chat', messageId: place.messageId });
    await expectNoAxe(page.locator('html'));

    await toast.getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit F-1' });
    const title = dialog.getByRole('textbox', { name: 'Title' });
    await expect(title).toHaveValue(FIRST_SENTENCE);
    await expectNoAxe(page.locator('html'));
    await title.fill('Alt işler de taşınsın');
    await title.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'F-1 updated' })).toBeVisible();
    await expect.poll(async () => (await ideaOf(place))?.title).toBe('Alt işler de taşınsın');
    expect((await ideaOf(place))?.id).toBe(made?.id);

    await openMenu(page, row);
    await page.getByRole('menuitem', { name: /^Open idea: F-1/ }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/ideas\\?idea=${made?.id ?? ''}`));
  });

  test('Undo takes the idea away, and the note with it', async ({ newcomer }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const page = await place.owner.page();
    const row = await openChannel(page, place);
    await openMenu(page, row);
    await page.getByRole('menuitem', { name: /^Turn into idea/ }).click();
    const toast = page.getByRole('status').filter({ hasText: 'F-1 added to Ideas' });
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'F-1 removed from Ideas' }),
    ).toBeVisible();
    await expect(row.locator('[data-message-note]')).toHaveCount(0);
    await expect.poll(async () => await ideaOf(place)).toBeNull();
    await openMenu(page, row);
    await expect(page.getByRole('menuitem', { name: /^Turn into idea/ })).toBeEnabled();
  });

  test('F chooses it in the open menu, in English and in Turkish', async ({
    newcomer,
    browser,
  }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const english = await place.owner.page();
    const row = await openChannel(english, place);
    await openMenu(english, row);
    await expect(english.getByRole('menuitem', { name: /^Turn into idea/ })).toBeEnabled();
    await english.keyboard.press('f');
    await expect(row.locator('[data-message-note]')).toHaveText('F-1 added to Ideas');

    const second = await place.owner.api.say(place.channelId, 'Panoda sütun sınırı olsun. Lütfen.');
    const turkish = await inTurkish(browser, english);
    await turkish.goto(`/w/${place.workspace.slug}/c/${place.channelId}`);
    // shellReady reads the shell's English names; the row is enough here.
    const turkishRow = turkish.locator(`[data-message-id="${second.id}"]`);
    await expect(turkishRow).toBeVisible();
    await openMenu(turkish, turkishRow);
    await expect(turkish.getByRole('menuitem', { name: /^Fikre dönüştür/ })).toBeEnabled();
    await turkish.keyboard.press('f');
    await expect(turkishRow.locator('[data-message-note]')).toHaveText(
      'F-2 olarak fikirlere eklendi',
    );
    // The first message, turned already, offers its idea; F opens it.
    const firstRow = turkish.locator(`[data-message-id="${place.messageId}"]`);
    await openMenu(turkish, firstRow);
    await expect(turkish.getByRole('menuitem', { name: /^Fikri aç: F-1/ })).toBeVisible();
    await turkish.keyboard.press('f');
    await expect(turkish).toHaveURL(/\/projects\/ideas\?idea=/);
    await turkish.context().close();
  });

  test('a guest is offered neither the item nor the note, and asks nothing', async ({
    newcomer,
    world,
  }) => {
    test.setTimeout(120_000);
    const before = await aPlace(newcomer);
    const guest = await newcomer('chat-ideas-guest');
    await admitGuest(
      world.database,
      before.workspace.id,
      before.owner.userId,
      guest.userId,
      [before.channelId],
      ['projects'],
    );
    // A guest reads a channel from the day they came in: the message is said after.
    const said = await before.owner.api.say(before.channelId, SAID);
    const place = { ...before, messageId: said.id };
    // The owner's idea exists: a guest still sees no note and no "Open idea".
    const owner = await place.owner.page();
    const ownerRow = await openChannel(owner, place);
    await openMenu(owner, ownerRow);
    await owner.getByRole('menuitem', { name: /^Turn into idea/ }).click();
    await expect(ownerRow.locator('[data-message-note]')).toBeVisible();

    const page = await guest.page();
    const asked: string[] = [];
    page.on('request', (request) => {
      asked.push(request.url());
    });
    const row = await openChannel(page, place);
    await openMenu(page, row);
    await expect(page.getByRole('menuitem', { name: /^Copy text/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: IDEA_ITEM })).toHaveCount(0);
    await expect(row.locator('[data-message-note]')).toHaveCount(0);
    expect(asked.filter((url) => url.includes('messageId='))).toEqual([]);
    expect(asked.filter((url) => url.includes('capture-from-message'))).toEqual([]);
  });

  for (const type of ['private', 'direct_message'] as const) {
    test(`a ${type} message stays where it was said: no item, F does nothing, nothing asked`, async ({
      newcomer,
    }) => {
      test.setTimeout(120_000);
      const place = await aPlace(newcomer, type);
      const page = await place.owner.page();
      const asked: string[] = [];
      page.on('request', (request) => {
        asked.push(request.url());
      });
      const row = await openChannel(page, place);
      await openMenu(page, row);
      await expect(page.getByRole('menuitem', { name: /^Copy text/ })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: IDEA_ITEM })).toHaveCount(0);
      await page.keyboard.press('f');
      await expect(page.getByRole('status').filter({ hasText: 'Ideas' })).toHaveCount(0);
      expect(await ideaOf(place)).toBeNull();
      expect(
        asked.filter(
          (url) => url.includes('messageId=') || url.endsWith(`/${place.messageId}/idea`),
        ),
      ).toEqual([]);
      expect(asked.filter((url) => url.includes('capture-from-message'))).toEqual([]);
    });
  }
});
