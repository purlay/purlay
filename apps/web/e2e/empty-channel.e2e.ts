/**
 * Nothing here yet, in Chat's own places (#2351): an empty channel as each person who can stand before one meets it, a channel
 * archived while it is open, and the channels to browse with none left. Over real people and the real server, at a desk's size
 * and a phone's, because who may write and who may make a channel are the server's to say.
 */
import type { Locator, Page } from '@playwright/test';
import type { Channel } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { openNav, skipReleaseNotes } from './support';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

/** The longest name the server takes. */
const LONGEST_CHANNEL_NAME = 64;

const pageOf = async (person: Newcomer): Promise<Page> => {
  const page = await person.page();
  await skipReleaseNotes(page.context());
  return page;
};

const makeChannel = (owner: Newcomer, workspaceId: string, name: string): Promise<Channel> =>
  owner.api.post(`/api/workspaces/${workspaceId}/channels`, { name });

/** From the keyboard: Safari does not focus a button that is clicked, so after a click there is no focus to give back. */
const pressEnterOn = async (opener: Locator): Promise<void> => {
  await opener.focus();
  await opener.press('Enter');
};

const expectNoSidewaysScroll = async (page: Page): Promise<void> => {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
};

/** Someone who meets a channel with nothing to read, and the empty channel made for them. */
interface Arrival {
  readonly person: Newcomer;
  readonly slug: string;
  readonly channelId: string;
}

/** A channel only its owners and admins post in, with a member who has joined it. */
const announcementsWithMember = async (
  newcomer: (label: string) => Promise<Newcomer>,
  label: string,
): Promise<Arrival & { readonly owner: Newcomer }> => {
  const owner = await newcomer(`${label}-owner`);
  const person = await newcomer(`${label}-member`);
  const workspace = await workspaceFor(owner, person);
  const news = await makeChannel(owner, workspace.id, 'news');
  await owner.api.patch(`/api/channels/${news.id}`, { onlyAdminsPost: true });
  await person.api.join(news.id);
  return { owner, person, slug: workspace.slug, channelId: news.id };
};

// One test for each, so that no one test has all their pages and audits to fit into its time.
for (const { who, words, composer, unseen, arrive } of [
  {
    who: 'its owner',
    words: /^This channel is new\./,
    composer: true,
    unseen: null,
    arrive: async (newcomer: (label: string) => Promise<Newcomer>): Promise<Arrival> => {
      const person = await newcomer('empty-owner');
      const workspace = await workspaceFor(person);
      const fresh = await makeChannel(person, workspace.id, 'fresh');
      return { person, slug: workspace.slug, channelId: fresh.id };
    },
  },
  {
    who: 'a member who has not joined',
    words: /^Join the channel to write/,
    composer: false,
    unseen: null,
    arrive: async (newcomer: (label: string) => Promise<Newcomer>): Promise<Arrival> => {
      const owner = await newcomer('unjoined-owner');
      const person = await newcomer('unjoined-member');
      const workspace = await workspaceFor(owner, person);
      const fresh = await makeChannel(owner, workspace.id, 'fresh');
      return { person, slug: workspace.slug, channelId: fresh.id };
    },
  },
  {
    who: 'a member where only admins post',
    words: /^What the owners and admins post/,
    composer: false,
    unseen: null,
    arrive: (newcomer: (label: string) => Promise<Newcomer>): Promise<Arrival> =>
      announcementsWithMember(newcomer, 'announced'),
  },
  {
    who: 'a guest',
    words: /^As a guest you see only what is/,
    composer: true,
    unseen: 'Written before the guest came',
    arrive: async (
      newcomer: (label: string) => Promise<Newcomer>,
      database: string,
    ): Promise<Arrival> => {
      const owner = await newcomer('empty-host');
      const person = await newcomer('empty-guest');
      const workspace = await workspaceFor(owner);
      const shared = await makeChannel(owner, workspace.id, 'shared-with-guests');
      await owner.api.say(shared.id, 'Written before the guest came');
      await admitGuest(database, workspace.id, owner.userId, person.userId, [shared.id]);
      return { person, slug: workspace.slug, channelId: shared.id };
    },
  },
]) {
  test(`an empty channel says to ${who} what they can do there @look`, async ({
    newcomer,
    world,
    expectNoAxe,
  }) => {
    const { person, slug, channelId } = await arrive(newcomer, world.database);
    const page = await pageOf(person);
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.goto(`/w/${slug}/c/${channelId}`);
      await expect(page.getByRole('heading', { level: 2, name: 'No messages yet' })).toBeVisible();
      await expect(page.getByText(words)).toBeVisible();
      await expect(page.getByRole('textbox', { name: /^Message / })).toHaveCount(composer ? 1 : 0);
      await expectNoSidewaysScroll(page);
      await expectNoAxe(page.getByRole('main'));
    }
    if (unseen !== null) await expect(page.getByText(unseen)).toHaveCount(0);
  });
}

test('the first message takes the empty channel’s place, and an archived one says what happened @look', async ({
  newcomer,
  expectNoAxe,
}) => {
  const {
    owner,
    person,
    slug,
    channelId: newsId,
  } = await announcementsWithMember(newcomer, 'archived');
  const memberPage = await pageOf(person);
  await memberPage.setViewportSize(SIZES[1]);
  await memberPage.goto(`/w/${slug}/c/${newsId}`);
  await expect(
    memberPage.getByRole('heading', { level: 2, name: 'No messages yet' }),
  ).toBeVisible();

  await owner.api.say(newsId, 'The first of the news');
  await memberPage.goto(`/w/${slug}/c/${newsId}`);
  await expect(memberPage.getByText('The first of the news')).toBeVisible();
  await expect(memberPage.getByRole('heading', { name: 'No messages yet' })).toHaveCount(0);

  await owner.api.del(`/api/channels/${newsId}`);
  await expect(
    memberPage.getByRole('heading', { level: 1, name: 'This channel was archived' }),
  ).toBeVisible();
  await expectNoAxe(memberPage.getByRole('main'));
});

test('at the top of its messages a guest is told what they see, and a member that the channel begins there', async ({
  newcomer,
  world,
}) => {
  const owner = await newcomer('top-owner');
  const guest = await newcomer('top-guest');
  const workspace = await workspaceFor(owner);
  const shared = await makeChannel(owner, workspace.id, 'shared-with-guests');
  await owner.api.say(shared.id, 'Written before the guest came');
  await admitGuest(world.database, workspace.id, owner.userId, guest.userId, [shared.id]);
  await owner.api.say(shared.id, 'Written after the guest came');

  const beginning = 'This is the beginning of the channel';
  const sinceJoining = 'You see what was sent after you joined';
  for (const { person, said, unsaid } of [
    { person: owner, said: beginning, unsaid: sinceJoining },
    { person: guest, said: sinceJoining, unsaid: beginning },
  ]) {
    const page = await pageOf(person);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/w/${workspace.slug}/c/${shared.id}`);
    await expect(page.getByText('Written after the guest came')).toBeVisible();
    await expect(page.getByText(said, { exact: true })).toBeVisible();
    await expect(page.getByText(unsaid)).toHaveCount(0);

    // The row over the messages is one height whatever it says: the longer Turkish has one line there too.
    await page.addInitScript(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    await page.reload();
    const turkish = page.getByText(
      person === guest ? 'Katılmanızdan sonrasını görüyorsunuz' : 'Kanalın başı burası',
      { exact: true },
    );
    await expect(turkish).toBeVisible();
    expect(await turkish.evaluate((element) => element.getClientRects().length)).toBe(1);
  }
});

for (const width of [320, 390]) {
  test(`the longest channel name is whole in the bar to join it, ${String(width)} wide`, async ({
    newcomer,
  }) => {
    const owner = await newcomer('long-owner');
    const member = await newcomer('long-member');
    const workspace = await workspaceFor(owner, member);
    const name = 'm'.repeat(LONGEST_CHANNEL_NAME);
    const long = await makeChannel(owner, workspace.id, name);
    const page = await pageOf(member);
    await page.setViewportSize({ width, height: 640 });
    await page.goto(`/w/${workspace.slug}/c/${long.id}`);

    const notice = page.getByText(`You are reading #${name} without being a member.`);
    await expect(notice).toBeVisible();
    // Its letters, not its box: a word that does not break leaves the box as it is and runs out of it.
    const drawn = await notice.evaluate((element) => {
      const letters = document.createRange();
      letters.selectNodeContents(element);
      const { left, right } = letters.getBoundingClientRect();
      return { left, right };
    });
    expect(drawn.left).toBeGreaterThanOrEqual(0);
    expect(drawn.right).toBeLessThanOrEqual(width);
    await expectNoSidewaysScroll(page);

    const join = page.getByRole('button', { name: 'Join channel' });
    await expect(join).toBeInViewport({ ratio: 1 });
    await join.click();
    await expect(page.getByRole('textbox', { name: `Message ${name}` })).toBeVisible();
  });
}

test('in a window too low for it, the top of an empty channel can still be scrolled to', async ({
  newcomer,
}) => {
  const owner = await newcomer('low-owner');
  const workspace = await workspaceFor(owner);
  const fresh = await makeChannel(owner, workspace.id, 'fresh');
  const page = await pageOf(owner);
  await page.setViewportSize({ width: 390, height: 380 });
  await page.goto(`/w/${workspace.slug}/c/${fresh.id}`);
  const state = page.getByRole('main').locator('section').filter({ hasText: 'No messages yet' });
  await expect(state).toBeVisible();
  // The room between the header and the composer is there, and shorter than what it holds.
  const { room, needed } = await state.evaluate((section) => ({
    room: section.parentElement?.parentElement?.clientHeight ?? 0,
    needed: section.clientHeight,
  }));
  expect(room).toBeGreaterThan(40);
  expect(room).toBeLessThan(needed);
  const tile = state.locator('span').first();
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('textbox', { name: /^Message / })).toBeInViewport();
});

for (const size of SIZES) {
  test(`with no channel left to join, New channel opens, and leaving it returns to Browse channels, ${String(size.width)} wide`, async ({
    newcomer,
  }) => {
    const owner = await newcomer('browse-owner');
    const workspace = await workspaceFor(owner);
    const fresh = await makeChannel(owner, workspace.id, 'fresh');
    const page = await pageOf(owner);
    await page.setViewportSize(size);
    await page.goto(`/w/${workspace.slug}/c/${fresh.id}`);
    // The composer takes the focus once its editor has come; coming after Enter, it would be what the dialog gives it back to.
    await expect(page.getByRole('textbox', { name: 'Message fresh' })).toBeFocused();
    const opener = (await openNav(page)).getByRole('button', { name: 'Browse channels' });
    const browser = page.getByRole('dialog', { name: 'Browse channels' });
    const form = page.getByRole('dialog', { name: 'New channel' });
    const name = form.getByRole('textbox', { name: 'Name' });

    // Left by anything but Cancel, the form opens again with the name that was begun (D-520).
    let begun = '';
    const toTheForm = async (): Promise<void> => {
      await pressEnterOn(opener);
      await expect(browser.getByRole('heading', { name: 'Nothing to join' })).toBeVisible();
      await pressEnterOn(browser.getByRole('button', { name: 'New channel' }));
      await expect(name).toBeFocused();
      await expect(browser).toHaveCount(0);
      await expect(name).toHaveValue(begun);
      // Typed at once: the dialog that closed has nothing left to take from it.
      await name.pressSequentially('from-browse'.slice(begun.length));
      await expect(name).toHaveValue('from-browse');
    };

    for (const { leave, kept } of [
      { leave: (): Promise<void> => page.keyboard.press('Escape'), kept: 'from-browse' },
      {
        leave: (): Promise<void> => pressEnterOn(form.getByRole('button', { name: 'Cancel' })),
        kept: '',
      },
      {
        leave: (): Promise<void> =>
          pressEnterOn(form.getByRole('button', { name: 'Close', exact: true })),
        kept: 'from-browse',
      },
    ]) {
      await toTheForm();
      await leave();
      begun = kept;
      await expect(form).toHaveCount(0);
      await expect(opener).toBeFocused();
    }

    await toTheForm();
    await name.press('Enter');
    await expect(
      page.getByRole('heading', { level: 1 }).getByRole('button', { name: 'from-browse' }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message from-browse' })).toBeVisible();
  });
}

test('a guest is offered no channel to make, and a long search with no match stays in the window @look', async ({
  newcomer,
  world,
  expectNoAxe,
}) => {
  const owner = await newcomer('match-owner');
  const member = await newcomer('match-member');
  const guest = await newcomer('match-guest');
  const workspace = await workspaceFor(owner, member);
  const shared = await makeChannel(owner, workspace.id, 'shared-with-guests');
  // Past eight there is a field to find one in.
  for (let index = 0; index < 9; index++) {
    await makeChannel(owner, workspace.id, `region-${String(index)}`);
  }
  await member.api.join(shared.id);
  await admitGuest(world.database, workspace.id, owner.userId, guest.userId, [shared.id]);

  const guestPage = await pageOf(guest);
  await guestPage.goto(`/w/${workspace.slug}/c/${shared.id}`);
  const guestNav = await openNav(guestPage);
  await expect(guestNav.getByRole('button', { name: 'Browse channels' })).toBeVisible();
  await expect(guestNav.getByRole('button', { name: 'New channel' })).toHaveCount(0);
  await pressEnterOn(guestNav.getByRole('button', { name: 'Browse channels' }));
  const none = guestPage.getByRole('dialog', { name: 'Browse channels' });
  await expect(none.getByText(/^As a guest you see only the channels/)).toBeVisible();
  await expect(none.getByRole('button', { name: 'New channel' })).toHaveCount(0);
  await expectNoAxe(none);

  const page = await pageOf(member);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/w/${workspace.slug}/c/${shared.id}`);
  await pressEnterOn((await openNav(page)).getByRole('button', { name: 'Browse channels' }));
  const dialog = page.getByRole('dialog', { name: 'Browse channels' });
  await dialog.getByRole('searchbox', { name: 'Find a channel' }).fill('nowhere'.repeat(30));
  await expect(dialog.getByRole('status')).toContainText('No channel matches');
  expect(await dialog.evaluate((root) => root.scrollWidth - root.clientWidth)).toBe(0);
  await expectNoAxe(dialog);
});
