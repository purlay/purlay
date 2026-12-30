/**
 * An item's "Mentioned in" through the real API in a real browser (D-395): the messages and the Projects places that refer to
 * it, two groups, each row a jump; and what it never says. Three readers of one item that is referred to in a public channel,
 * in a private one, in a comment and in a description: a member inside the private channel reads every place; a member of the
 * workspace outside it reads all but the private message, with no count, no gap and no word of it in the page or in what the
 * server answered; a guest let into chat alone is turned away from both routes as from a path nobody has.
 */
import type { Page, Response } from '@playwright/test';
import { itemReferenceMarkdown } from '@purlay/markdown';
import type { Channel, ItemMentionPage, MessageMentionPage, WorkItem } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { addItem, makeProject, nameAs, type MadeProject } from './projects-world';
import { skipReleaseNotes } from './support';

const PUBLIC_WORDS = 'Yayın bekliyor, ortak kanalda';
const SECRET_WORDS = 'Gizli bütçe toplantısı';
const COMMENT_WORDS = 'Aynı kök neden';
const DESCRIPTION_WORDS = 'Bulundu';

interface Mentioned {
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly made: MadeProject;
  readonly target: WorkItem;
  readonly source: WorkItem;
  readonly commentId: string;
  readonly open: Channel;
  readonly hidden: Channel;
  readonly publicMessageId: string;
  readonly secretMessageId: string;
}

const keyOf = (made: MadeProject, item: WorkItem): string =>
  `${made.detail.key}-${String(item.number)}`;

/**
 * A workspace of its own: an item with a message in a public channel, a message in a private channel only `inside` is in, a
 * comment and a description that refer to it.
 */
const aWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
  inside: Newcomer,
  ...others: readonly Newcomer[]
): Promise<Mentioned> => {
  const owner = await newcomer('mention-owner');
  const workspace = await workspaceFor(owner, inside, ...others);
  const made = await makeProject(owner.api, workspace, 'Anılma projesi');
  const stage = made.stages[0]?.id;
  const target = await addItem(
    owner.api,
    workspace.id,
    made.detail.id,
    'Ödeme sayfası çift tıklanıyor',
    {
      parentId: stage,
    },
  );
  const ref = itemReferenceMarkdown(target.id, keyOf(made, target));
  const source = await addItem(owner.api, workspace.id, made.detail.id, 'Kasa ekranı', {
    parentId: stage,
    body: `${DESCRIPTION_WORDS}: ${ref} ile aynı yerde.`,
    bodyFormat: 'markdown',
  });
  const comment = await owner.api.post<{ id: string }>(
    `/api/workspaces/${workspace.id}/work-items/${source.id}/comments`,
    { body: `${COMMENT_WORDS}, bkz. ${ref}` },
  );
  const open = await owner.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'yayin',
    type: 'public',
  });
  const hidden = await owner.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'butce-gizli',
    type: 'private',
  });
  await owner.api.post(`/api/channels/${hidden.id}/members`, { userId: inside.userId });
  for (const other of [inside, ...others])
    await owner.api.post(`/api/channels/${open.id}/members`, { userId: other.userId });
  const publicMessage = await owner.api.say(open.id, `${PUBLIC_WORDS}: ${ref}`);
  const secretMessage = await owner.api.say(hidden.id, `${SECRET_WORDS}: ${ref}`);
  return {
    owner,
    workspace,
    made,
    target,
    source,
    commentId: comment.id,
    open,
    hidden,
    publicMessageId: publicMessage.id,
    secretMessageId: secretMessage.id,
  };
};

const panelPath = (world: Mentioned): string =>
  `/w/${world.workspace.slug}/projects/p/${world.made.detail.id}?item=${world.target.id}`;

/** Every answer of the two lists the section asks, as it arrives. */
const listsOf = (page: Page): Response[] => {
  const seen: Response[] = [];
  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('/record-mentions?') || url.includes('/mentions')) seen.push(response);
  });
  return seen;
};

const section = (page: Page): ReturnType<Page['getByRole']> =>
  page.getByRole('region', { name: 'Mentioned in' });

test.describe('an item’s “Mentioned in”', () => {
  test('lists the messages and the places in Projects, and each row jumps to where the item was named @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const inside = await newcomer('mention-inside');
    const world = await aWorld(newcomer, inside);
    const page = await inside.page();
    await skipReleaseNotes(page.context());
    await page.goto(panelPath(world));
    const mentioned = section(page);
    await expect(mentioned).toBeVisible();
    const messages = mentioned.getByRole('list', { name: 'Messages' });
    await expect(messages.getByRole('link')).toHaveCount(2);
    await expect(messages).toContainText(PUBLIC_WORDS);
    await expect(messages).toContainText(SECRET_WORDS);
    // The words are read, never the address.
    await expect(mentioned).not.toContainText('purlay:item');
    const places = mentioned.getByRole('list', { name: 'In Projects' });
    await expect(places.getByRole('link')).toHaveCount(2);
    await expect(places).toContainText(COMMENT_WORDS);
    await expect(places).toContainText(DESCRIPTION_WORDS);
    await expect(mentioned.getByText('Only places you can open are listed.')).toBeVisible();
    await expectNoAxe(mentioned);

    // A comment row opens its item at the comment, which is marked, and the address drops it.
    await places.getByRole('link', { name: new RegExp(COMMENT_WORDS) }).click();
    await expect(page).toHaveURL(new RegExp(`item=${world.source.id}`));
    const landed = page.locator(`#comment-${world.commentId}`);
    await expect(landed).toHaveAttribute('data-landed');
    await expect(landed).toBeInViewport();
    await expect(page).not.toHaveURL(/comment=/);

    // A message row opens the message in its channel.
    await page.goto(panelPath(world));
    await section(page)
      .getByRole('list', { name: 'Messages' })
      .getByRole('link', { name: new RegExp(PUBLIC_WORDS) })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/c/${world.open.id}\\?message=${world.publicMessageId}`),
    );
    await expect(page.locator(`[data-message-id="${world.publicMessageId}"]`)).toBeVisible();
  });

  test('says nothing of a place the reader may not open: no row, no count, no gap, for a member outside a private channel and a guest of chat alone', async ({
    newcomer,
    world: seeded,
  }) => {
    test.setTimeout(120_000);
    const inside = await newcomer('mention-inside');
    const outside = await newcomer('mention-outside');
    const guest = await newcomer('mention-guest');
    const world = await aWorld(newcomer, inside, outside);
    await admitGuest(seeded.database, world.workspace.id, world.owner.userId, guest.userId, [
      world.open.id,
    ]);

    // A member outside the private channel: the public message, the comment and the description only.
    const page = await outside.page();
    await skipReleaseNotes(page.context());
    const answers = listsOf(page);
    await page.goto(panelPath(world));
    const mentioned = section(page);
    const messages = mentioned.getByRole('list', { name: 'Messages' });
    await expect(messages.getByRole('link')).toHaveCount(1);
    await expect(messages).toContainText(PUBLIC_WORDS);
    await expect(
      mentioned.getByRole('list', { name: 'In Projects' }).getByRole('link'),
    ).toHaveCount(2);
    // The heading carries no count, and nothing is said of what is not listed.
    await expect(mentioned.getByRole('heading', { level: 3 })).toHaveText('Mentioned in');
    await expect(mentioned).not.toContainText(/hidden|private|cannot|can’t|show more/i);
    for (const text of [await page.content(), await mentioned.innerText()]) {
      expect(text).not.toContain(SECRET_WORDS);
      expect(text).not.toContain(world.secretMessageId);
      expect(text).not.toContain(world.hidden.id);
      expect(text).not.toContain('butce-gizli');
    }
    expect(answers.length).toBeGreaterThan(0);
    for (const answer of answers) {
      const body = await answer.text();
      expect(body).not.toContain(SECRET_WORDS);
      expect(body).not.toContain(world.secretMessageId);
      expect(body).not.toContain(world.hidden.id);
    }
    const chat = answers.find((answer) => answer.url().includes('/record-mentions?'));
    const read = (await chat?.json()) as MessageMentionPage;
    expect(read.data.map((message) => message.messageId)).toEqual([world.publicMessageId]);
    expect(read.nextCursor).toBeNull();

    // Asked straight as the member inside, the private message is there: the filter is the reader's, not a hiding.
    const insideRead = await inside.api.get<MessageMentionPage>(
      `/api/workspaces/${world.workspace.id}/record-mentions?module=projects&type=work_item&id=${world.target.id}`,
    );
    expect(insideRead.data.map((message) => message.messageId).sort()).toEqual(
      [world.publicMessageId, world.secretMessageId].sort(),
    );
    const places = await outside.api.get<ItemMentionPage>(
      `/api/workspaces/${world.workspace.id}/work-items/${world.target.id}/mentions`,
    );
    expect(places.data).toHaveLength(2);

    // A guest let into chat alone: both routes are a path nobody has, and say nothing of the item.
    for (const route of [
      `/api/workspaces/${world.workspace.id}/work-items/${world.target.id}/mentions`,
      `/api/workspaces/${world.workspace.id}/record-mentions?module=projects&type=work_item&id=${world.target.id}`,
    ]) {
      const asked = await guest.api.get(route).then(
        () => 'answered',
        (error: unknown) => String(error),
      );
      expect(asked).toContain('404');
      for (const word of [SECRET_WORDS, PUBLIC_WORDS, COMMENT_WORDS, world.target.title]) {
        expect(asked).not.toContain(word);
      }
    }
    // Nor does the panel open for the guest: projects is not theirs.
    const guestPage = await guest.page();
    await skipReleaseNotes(guestPage.context());
    await guestPage.goto(panelPath(world));
    await expect(section(guestPage)).toHaveCount(0);
    expect(await guestPage.content()).not.toContain(SECRET_WORDS);
    expect(await guestPage.content()).not.toContain(world.target.title);
  });

  test('photographed: the section at 1440 and at 390, in each theme @look', async ({
    newcomer,
    world: seeded,
  }, info) => {
    test.setTimeout(120_000);
    // The themes and the two widths are set here: the wide light window's run photographs them all.
    test.skip(
      info.project.name !== 'chromium-light',
      'the wide light window’s run photographs every theme and width',
    );
    const inside = await newcomer('mention-inside');
    const world = await aWorld(newcomer, inside);
    // A picture holds only what the test put there: the people's names and the faces' colours follow their usernames.
    nameAs(seeded.database, world.owner.userId, 'ayse-demir', 'Ayşe Demir');
    const page = await inside.page();
    await skipReleaseNotes(page.context());
    for (const width of [1440, 390] as const) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(panelPath(world));
      const mentioned = section(page);
      await expect(mentioned.getByRole('list', { name: 'Messages' }).getByRole('link')).toHaveCount(
        2,
      );
      await expect(
        mentioned.getByRole('list', { name: 'In Projects' }).getByRole('link'),
      ).toHaveCount(2);
      await mentioned.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      for (const theme of ['light', 'dark', 'midnight'] as const) {
        await page.evaluate((chosen) => {
          document.documentElement.dataset['theme'] = chosen;
        }, theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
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
        // The times are the run's own. Soft: the test still fails, once all six were compared.
        await expect
          .soft(mentioned)
          .toHaveScreenshot(`item-mentions-${String(width)}-${theme}.png`, {
            animations: 'disabled',
            mask: [mentioned.locator('time')],
          });
      }
    }
  });
});
