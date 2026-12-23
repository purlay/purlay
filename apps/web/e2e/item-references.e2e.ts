/**
 * A reference to a work item in a message, sent through the real API and drawn in a real browser (D-391): the item's chip,
 * drawn live from one resolve for every reference on the screen; its hover card; its click to the item's panel. And what it
 * never says: an item deleted since is one neutral "Unavailable" chip, and a guest let into chat alone sees the label its
 * author typed, with no title anywhere in the page or in what the server answered.
 */
import type { Page, Response } from '@playwright/test';
import { itemReferenceMarkdown } from '@purlay/markdown';
import type { Channel, ReferencedItems, WorkItem } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { addItem, makeProject, type MadeProject } from './projects-world';
import { isNarrow, skipReleaseNotes } from './support';

interface Referred {
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly made: MadeProject;
  readonly channel: Channel;
  readonly items: readonly WorkItem[];
}

/** A workspace of its own: a project with items, and a channel the owner and the others are in. */
const aWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  titles: readonly string[],
  ...others: readonly Newcomer[]
): Promise<Referred> => {
  const owner = await newcomer('ref-owner');
  const workspace = await workspaceFor(owner, ...others);
  const made = await makeProject(owner.api, workspace, 'Referans projesi');
  const items: WorkItem[] = [];
  for (const title of titles)
    items.push(
      await addItem(owner.api, workspace.id, made.detail.id, title, {
        parentId: made.stages[0]?.id,
      }),
    );
  const channel = await owner.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'referanslar',
    type: 'public',
  });
  for (const other of others)
    await owner.api.post(`/api/channels/${channel.id}/members`, { userId: other.userId });
  return { owner, workspace, made, channel, items };
};

const keyOf = (made: MadeProject, item: WorkItem): string =>
  `${made.detail.key}-${String(item.number)}`;

const ref = (made: MadeProject, item: WorkItem): string =>
  itemReferenceMarkdown(item.id, keyOf(made, item));

/** Every answer of the resolve the page asks, as it arrives. */
const resolvesOf = (page: Page): Response[] => {
  const seen: Response[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/work-item-references?')) seen.push(response);
  });
  return seen;
};

test.describe('a reference to a work item in a message', () => {
  test('is the item’s chip, from one resolve for the whole page; its card on hover; its click opens the item @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const titles = ['Ödeme sayfası çift tıklanıyor', 'İade akışı', 'Fatura PDF’i', 'Giriş ekranı'];
    const world = await aWorld(newcomer, titles);
    const [first, second, third, fourth] = world.items;
    if (first === undefined || second === undefined || third === undefined || fourth === undefined)
      throw new Error('the items were not made');
    // Twenty references over ten messages, four items: one request with each id once.
    await world.owner.api.say(world.channel.id, 'A line with no reference.');
    for (let n = 0; n < 9; n++)
      await world.owner.api.say(
        world.channel.id,
        `Tur ${String(n + 1)}: ${ref(world.made, first)} ve ${ref(world.made, second)}`,
      );
    await world.owner.api.say(
      world.channel.id,
      `${ref(world.made, third)} bekliyor, ${ref(world.made, fourth)} da.`,
    );
    const live = await world.owner.api.get<ReferencedItems>(
      `/api/workspaces/${world.workspace.id}/work-item-references?ids=${first.id}`,
    );
    const status = live.data[0]?.statusName ?? '';

    const page = await world.owner.page();
    const resolves = resolvesOf(page);
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    const chip = page
      .getByRole('link', { name: `${keyOf(world.made, first)}, ${titles[0] ?? ''}, ${status}` })
      .first();
    await expect(chip).toBeVisible();
    await expect(page.locator('[data-item-reference="item"]')).toHaveCount(20);
    expect(resolves).toHaveLength(1);
    const asked = new URL(resolves[0]?.url() ?? '').searchParams.get('ids')?.split(',') ?? [];
    expect(asked.toSorted()).toEqual(world.items.map((item) => item.id).toSorted());

    // 20px in the 24px line: a line that holds a chip is as tall as one that holds none.
    const lineOf = async (text: string): Promise<number> =>
      (await page.locator('[data-message-body] p', { hasText: text }).first().boundingBox())
        ?.height ?? 0;
    expect(await lineOf('bekliyor')).toBe(await lineOf('A line with no reference.'));
    expect((await chip.boundingBox())?.height).toBe(20);
    await expectNoAxe(page.locator('main'));

    if (!isNarrow(page)) {
      // A resting pointer shows the card; Escape takes it away.
      await chip.hover();
      const card = page.getByRole('group', { name: titles[0] ?? '' });
      await expect(card).toBeVisible();
      await expect(card).toContainText(status);
      await expect(card.getByRole('link', { name: 'Open' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(card).toBeHidden();
      await page.mouse.move(0, 0);

      // Opened by the keyboard and used with the mouse: a press on Open leaves the focus on the chip, so the card stays for
      // the click, which opens the item.
      await chip.focus();
      await page.keyboard.press('Tab');
      const next = page.getByRole('group', { name: titles[1] ?? '' });
      await expect(next).toBeVisible();
      await next.getByRole('link', { name: 'Open' }).click();
      await expect(page).toHaveURL(new RegExp(`\\?item=${second.id}$`));
      await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
      await expect(chip).toBeVisible();
    }

    await chip.click();
    await expect(page).toHaveURL(new RegExp(`\\?item=${first.id}$`));
    await expect(page.locator('[data-item-panel]')).toContainText(titles[0] ?? '');

    // A description that refers: its chip opens the item, not the editor, and the panel holding it is clean.
    await world.owner.api.patch(`/api/workspaces/${world.workspace.id}/work-items/${third.id}`, {
      body: `Önce ${ref(world.made, fourth)} bitsin.`,
      bodyFormat: 'markdown',
    });
    await page.goto(`${world.made.path}?item=${third.id}`);
    const panel = page.locator('[data-item-panel]');
    const described = panel.locator('[data-description-stand-in] a[data-item-reference]');
    await expect(described).toBeVisible();
    await expectNoAxe(panel);
    await described.click();
    await expect(page).toHaveURL(new RegExp(`\\?item=${fourth.id}$`));
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(0);
  });

  test('photographed: a chip in each of the project’s statuses, one with no project, “Unavailable”, and the hover card @look', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const titles = ['Kurulum planı', 'Tedarikçi teklifleri', 'Kabul testi', 'Teslim tutanağı'];
    const world = await aWorld(newcomer, [...titles, 'Silinen iş']);
    const statuses = world.made.detail.statuses;
    const shown = world.items.slice(0, titles.length);
    for (const [index, item] of shown.entries()) {
      const status = statuses[Math.min(index, statuses.length - 1)];
      if (status !== undefined)
        await world.owner.api.patch(`/api/workspaces/${world.workspace.id}/work-items/${item.id}`, {
          status: status.id,
        });
    }
    const loose = await world.owner.api.post<WorkItem>(
      `/api/workspaces/${world.workspace.id}/work-items`,
      { title: 'Projesiz bir iş' },
    );
    const gone = world.items[titles.length];
    if (gone === undefined) throw new Error('the items were not made');
    await world.owner.api.say(
      world.channel.id,
      `${shown.map((item) => ref(world.made, item)).join(' ')} ${itemReferenceMarkdown(loose.id, 'iş')} ${ref(world.made, gone)}`,
    );
    await world.owner.api.del(`/api/workspaces/${world.workspace.id}/work-items/${gone.id}`);
    const page = await world.owner.page();
    test.skip(isNarrow(page), 'the chip’s baselines are the wide window’s');
    await page.goto(`/w/${world.workspace.slug}/c/${world.channel.id}`);
    const body = page
      .locator('[data-message-body]')
      .filter({ has: page.locator('[data-item-reference]') });
    await expect(body.locator('[data-item-reference="item"]')).toHaveCount(titles.length + 1);
    await expect(body.locator('[data-item-reference="unavailable"]')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    // Soft: a difference fails the test all the same, and the card's picture below is still taken and compared.
    await expect.soft(body).toHaveScreenshot('item-reference-chips.png');
    await body.locator('[data-item-reference="item"]').first().hover();
    const card = page.getByRole('group', { name: titles[0] ?? '' });
    await expect(card).toBeVisible();
    await expect(card.locator('[data-avatar], .tabular-nums')).not.toHaveCount(0);
    await expect(card).toHaveScreenshot('item-reference-card.png', { animations: 'disabled' });
  });

  test('never says what the reader may not see: a deleted item is “Unavailable”, a guest of chat alone reads the label', async ({
    newcomer,
    world: seeded,
  }) => {
    test.setTimeout(120_000);
    const member = await newcomer('ref-member');
    const guest = await newcomer('ref-guest');
    const secret = 'Gizli satın alma kalemi';
    const world = await aWorld(newcomer, [secret, 'Silinecek iş'], member);
    const [kept, doomed] = world.items;
    if (kept === undefined || doomed === undefined) throw new Error('the items were not made');
    await admitGuest(seeded.database, world.workspace.id, world.owner.userId, guest.userId, [
      world.channel.id,
    ]);
    await world.owner.api.say(
      world.channel.id,
      `Bakın ${ref(world.made, kept)} ve ${ref(world.made, doomed)}`,
    );
    await world.owner.api.del(`/api/workspaces/${world.workspace.id}/work-items/${doomed.id}`);
    const path = `/w/${world.workspace.slug}/c/${world.channel.id}`;

    // A member: the item kept is its chip, the one deleted since is "Unavailable" and names nothing of it.
    const memberPage = await member.page();
    await skipReleaseNotes(memberPage.context());
    const memberResolves = resolvesOf(memberPage);
    await memberPage.goto(path);
    await expect(memberPage.locator('[data-item-reference="item"]')).toHaveCount(1);
    const unavailable = memberPage.locator('[data-item-reference="unavailable"]');
    await expect(unavailable).toHaveText(`${keyOf(world.made, doomed)} Unavailable`);
    await expect(memberPage.getByText('Silinecek iş')).toHaveCount(0);
    const answered = (await memberResolves[0]?.json()) as ReferencedItems;
    expect(answered.data.map((item) => item.id)).toEqual([kept.id]);

    // A guest let into the channel alone: no chip, the labels, and no title anywhere.
    const guestPage = await guest.page();
    await skipReleaseNotes(guestPage.context());
    const guestResolves = resolvesOf(guestPage);
    await guestPage.goto(path);
    const body = guestPage.locator('[data-message-body]').filter({ hasText: 'Bakın' });
    await expect(body).toHaveText(
      `Bakın ${keyOf(world.made, kept)} ve ${keyOf(world.made, doomed)}`,
    );
    await expect(guestPage.locator('[data-item-reference]')).toHaveCount(0);
    // Projects is not this guest's: nothing is asked, or what is asked is the route nobody has, and says nothing of it.
    for (const answer of guestResolves) {
      expect(answer.status()).toBe(404);
      expect(await answer.text()).not.toContain(secret);
    }
    // Asked straight, the resolve is the route nobody has, and says nothing of the item.
    const asked = await guest.api
      .get(`/api/workspaces/${world.workspace.id}/work-item-references?ids=${kept.id}`)
      .then(
        () => 'answered',
        (error: unknown) => String(error),
      );
    expect(asked).toContain('answered 404');
    expect(asked).not.toContain(secret);
    expect(await guestPage.content()).not.toContain(secret);
  });
});
