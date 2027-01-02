/**
 * A channel on a phone (D-500): its name has the header's room, what the header did is in its one menu, the composer opens its
 * formatting on request, and a message's bar and reactions fit a finger. A phone in the hand: a touch screen, 360 and 390 wide.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { apiAs, rowWith, shellReady, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { others: ['alice', 'bob'], per: 'file' } });

interface Place {
  readonly workspaceId: string;
  readonly path: string;
  readonly channelId: string;
  readonly alice: ApiClient;
  readonly bob: ApiClient;
}

/** A workspace of the test's own, Alice and Bob in one channel of the given name. */
const aPlace = async (tenant: Tenant, name: string): Promise<Place> => {
  const alice = apiAs(tenant, 'alice');
  const bob = apiAs(tenant, 'bob');
  const slug = `phone-${crypto.randomUUID().slice(0, 8)}`;
  const workspace = await bob.post<{ id: string }>('/api/workspaces', { name: 'Phone', slug });
  const { token } = await bob.post<{ token: string }>(
    `/api/workspaces/${workspace.id}/invitations`,
  );
  await alice.post('/api/invitations/accept', { token });
  const channel = await bob.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
    name,
  });
  await alice.post(`/api/channels/${channel.id}/join`);
  return {
    workspaceId: workspace.id,
    path: `/w/${slug}`,
    channelId: channel.id,
    alice,
    bob,
  };
};

const open = async (page: Page, path: string): Promise<void> => {
  await page.goto(path);
  await shellReady(page);
};

const menuButton = (page: Page): Locator => page.getByRole('button', { name: 'Channel menu' });
const nameOf = (page: Page): Locator => page.getByRole('heading', { level: 1 }).getByRole('button');
const composer = (page: Page): Locator => page.getByRole('textbox', { name: /^Message / });
const card = (page: Page): Locator => page.locator('[data-composer-card]');

const boxOf = async (
  target: Locator,
): Promise<{
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}> => {
  const box = await target.boundingBox();
  if (box === null) throw new Error('nothing drawn to measure');
  return box;
};

const isCut = async (name: Locator): Promise<boolean> =>
  await name.evaluate((element) => element.scrollWidth > element.clientWidth);

/**
 * A finger set down and kept there, until the answer is called. Chromium's own touch where it can be driven; elsewhere the
 * events a finger sends, for no other engine offers a touch that lasts.
 */
const holdFinger = async (
  on: Locator,
  { x, y }: { readonly x: number; readonly y: number },
): Promise<() => Promise<void>> => {
  const page = on.page();
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    return async () => {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
  }
  const finger = { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y };
  await on.dispatchEvent('pointerdown', { ...finger, buttons: 1 });
  return async () => {
    await on.dispatchEvent('pointerup', finger);
    await on.dispatchEvent('click', { clientX: x, clientY: y });
  };
};

for (const width of [360, 390]) {
  test.describe(`a channel on a phone ${String(width)} wide`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

    test('its name is whole; its level is chosen in its menu, and one that tells nothing says so beside the name', async ({
      page,
      signIn,
      tenant,
    }) => {
      const place = await aPlace(tenant, 'mobil-uygulama');
      await signIn('alice');
      await open(page, `${place.path}/c/${place.channelId}`);
      expect(await isCut(nameOf(page))).toBe(false);
      const mark = page.getByRole('img', { name: /^Notifications: nothing/ });
      await expect(mark).toBeHidden();

      await menuButton(page).tap();
      await page.getByRole('menuitem', { name: 'Notifications: mentions and replies' }).tap();
      await page.getByRole('menuitemradio', { name: 'Nothing' }).tap();
      await expect(mark).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await place.alice.get<{ notificationLevel: string }>(
                `/api/channels/${place.channelId}`,
              )
            ).notificationLevel,
        )
        .toBe('none');
      const [name, drawn] = [await boxOf(nameOf(page)), await boxOf(mark)];
      expect(drawn.width).toBe(16);
      expect(drawn.x).toBeGreaterThanOrEqual(name.x + name.width);

      // Muted for a while, the mark says until when.
      await menuButton(page).tap();
      await page.getByRole('menuitem', { name: 'Notifications: nothing' }).tap();
      await page.getByRole('menuitem', { name: /^For 1 hour/ }).tap();
      await expect(page.getByRole('img', { name: /^Notifications: nothing until/ })).toBeVisible();
    });

    test('a bookmark’s chip draws no × on a finger’s screen, and is removed from what a long press opens @look', async ({
      page,
      signIn,
      tenant,
    }) => {
      const place = await aPlace(tenant, 'nöbet');
      await place.alice.post(`/api/channels/${place.channelId}/bookmarks`, {
        url: 'https://example.com/nobet',
        title: 'Nöbet defteri',
      });
      await signIn('alice');
      await open(page, `${place.path}/c/${place.channelId}`);
      const bar = page.getByRole('navigation', { name: 'Bookmarks' });
      const chip = bar.getByRole('link', { name: 'Nöbet defteri' });
      await expect(chip).toBeVisible();
      // Kept for a screen reader, not drawn, and a finger on it meets the link under it.
      const cross = bar.getByRole('button', { name: /^Remove the bookmark/ });
      await expect(cross).toHaveCSS('opacity', '0');
      const hidden = await boxOf(cross);
      expect(
        await page.evaluate(
          ([px, py]) => document.elementFromPoint(px, py)?.closest('a')?.textContent,
          [hidden.x + hidden.width / 2, hidden.y + hidden.height / 2] as const,
        ),
      ).toBe('Nöbet defteri');
      const drawn = await boxOf(chip);
      const middle = { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 };
      for (const y of [middle.y - 21, middle.y + 21]) {
        expect(
          await page.evaluate(
            ([px, py]) => document.elementFromPoint(px, py)?.closest('a')?.textContent,
            [middle.x, y] as const,
          ),
        ).toBe('Nöbet defteri');
      }

      // Found by its words: under the open sheet the link has no role, and the finger is still on it.
      const pressed = page.locator('a', { hasText: 'Nöbet defteri' });
      const letGo = await holdFinger(pressed, { x: drawn.x + 16, y: middle.y });
      const sheet = page.getByRole('dialog', { name: 'Nöbet defteri' });
      await expect(sheet).toBeVisible();
      await letGo();
      await expect(sheet).toBeVisible();
      const remove = sheet.getByRole('button', { name: 'Remove the bookmark Nöbet defteri' });
      expect((await boxOf(remove)).height).toBeGreaterThanOrEqual(44);
      await remove.tap();
      await expect(chip).toHaveCount(0);
      expect(page.context().pages()).toHaveLength(1);
    });

    test.describe('in Turkish, which says it at greater length', () => {
      test.use({ locale: 'tr-TR' });

      test('a thread’s line shows when it was last replied to, whole', async ({
        page,
        signIn,
        tenant,
      }) => {
        const place = await aPlace(tenant, 'yayın');
        const root = await place.alice.say(place.channelId, 'yayın akşama kaldı mı?');
        for (let reply = 1; reply <= 7; reply += 1) {
          await place.bob.say(place.channelId, `yanıt ${String(reply)}`, { parentId: root.id });
        }
        await signIn('alice');
        await page.goto(`${place.path}/c/${place.channelId}`);
        const status = page.locator('[data-thread-summary]').getByText(/^Açık · 7 yanıt · son: /);
        await expect(status).toBeVisible();
        expect(await isCut(status)).toBe(false);
      });
    });

    test('a long name gives way, and the mark beside it stays whole', async ({
      page,
      signIn,
      tenant,
    }) => {
      const place = await aPlace(tenant, 'altyapı-ve-güvenlik-operasyonları-nöbeti');
      await place.alice.put(`/api/channels/${place.channelId}/notification-level`, {
        level: 'none',
      });
      await signIn('alice');
      await open(page, `${place.path}/c/${place.channelId}`);
      const mark = page.getByRole('img', { name: 'Notifications: nothing' });
      await expect(mark).toBeVisible();
      expect(await isCut(nameOf(page))).toBe(true);
      const [name, drawn] = [await boxOf(nameOf(page)), await boxOf(mark)];
      expect(drawn.width).toBe(16);
      expect(drawn.x).toBeGreaterThanOrEqual(name.x + name.width);
      const next = await boxOf(page.getByRole('link', { name: /^Open questions/ }));
      expect(drawn.x + drawn.width).toBeLessThanOrEqual(next.x);
    });

    test('a long name leaves a message’s time beside it on one line', async ({
      page,
      signIn,
      tenant,
    }) => {
      const place = await aPlace(tenant, 'uzun-ad');
      const name = 'Abdurrahman Muhammed Karahisarlıoğlu-Büyükkaragözoğlu';
      const { user } = await place.bob.get<{ user: { displayName: string } }>('/api/me');
      await place.bob.say(place.channelId, 'Merhaba');
      await signIn('alice');
      await page.route(`**/api/channels/${place.channelId}/messages*`, async (route) => {
        const response = await route.fetch();
        // A day ago, said in more than one word.
        const body = (await response.text())
          .replaceAll(JSON.stringify(user.displayName), JSON.stringify(name))
          .replace(/"createdAt":"[^"]*"/g, '"createdAt":"2026-12-20T09:00:00.000Z"');
        await route.fulfill({ response, body });
      });
      await open(page, `${place.path}/c/${place.channelId}`);
      const row = rowWith(page, 'Merhaba');
      const [author, time] = [await boxOf(row.getByText(name)), await boxOf(row.locator('time'))];
      // The name takes two lines or more, the time one.
      expect(author.height).toBeGreaterThan(time.height * 1.5);
      expect(time.height).toBeLessThan(24);
      await page.unrouteAll({ behavior: 'wait' });
    });

    test('in a direct message Send is inside the card, and a delivery that asks for more looks like it @look', async ({
      page,
      signIn,
      tenant,
      expectNoAxe,
    }) => {
      const place = await aPlace(tenant, 'genel');
      const dm = await place.alice.post<{ id: string }>(
        `/api/workspaces/${place.workspaceId}/dms`,
        { userId: tenant.userIds.bob },
      );
      await signIn('alice');
      await open(page, `${place.path}/c/${dm.id}`);
      const inside = async (): Promise<boolean> => {
        const [box, send] = [
          await boxOf(card(page)),
          await boxOf(page.getByRole('button', { name: 'Send', exact: true })),
        ];
        return send.x + send.width <= box.x + box.width;
      };
      const delivery = page.getByRole('button', { name: /^Delivery: / });
      const drawnAs = async (): Promise<{ readonly fill: string; readonly glyph: string | null }> =>
        await delivery.evaluate((element) => ({
          fill: getComputedStyle(element).backgroundColor,
          glyph:
            [...element.querySelectorAll('svg')]
              .find((svg) => svg.getBoundingClientRect().width > 0)
              ?.getAttribute('class') ?? null,
        }));
      expect(await inside()).toBe(true);
      const standard = await drawnAs();
      expect(standard.glyph).toContain('flag');

      for (const way of ['Important', 'Urgent']) {
        await delivery.tap();
        await page.getByRole('menuitemradio', { name: way }).tap();
        await expect(delivery).toHaveAccessibleName(`Delivery: ${way}`);
        // Its glyph and its fill both change: never the colour alone.
        await expect.poll(async () => (await drawnAs()).glyph).toContain('bell');
        await expect.poll(async () => (await drawnAs()).fill).not.toBe(standard.fill);
        const { width: across, height } = await boxOf(delivery);
        expect(Math.min(across, height)).toBeGreaterThanOrEqual(44);
        expect(await inside()).toBe(true);
      }
      await expectNoAxe(page.locator('body'));
    });
  });
}

test.describe('a channel on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Add people is in the menu, and closed gives the focus back to it', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    await signIn('bob');
    await open(page, `${place.path}/c/${place.channelId}`);
    await expect(page.getByRole('button', { name: 'Add people' })).toBeHidden();
    await menuButton(page).tap();
    await page.getByRole('menuitem', { name: 'Add people' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Add people to #genel' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
  });

  test('the formatting row opens on request and stays as it was left; its keys work without it', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    await signIn('alice');
    await open(page, `${place.path}/c/${place.channelId}`);
    const row = page.getByRole('toolbar', { name: 'Formatting' });
    const toggle = page.getByRole('button', { name: 'Formatting', exact: true });
    await expect(row).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const small = (await boxOf(card(page))).height;

    await composer(page).fill('bold');
    await composer(page).press('ControlOrMeta+a');
    await composer(page).press('ControlOrMeta+b');
    await expect(composer(page)).toHaveValue('**bold**');
    await composer(page).fill('');

    await composer(page).focus();
    await toggle.tap();
    await expect(row).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(composer(page)).toBeFocused();
    expect((await boxOf(card(page))).height).toBeGreaterThan(small + 40);

    await page.reload();
    await shellReady(page);
    await expect(row).toBeVisible();
    // Closed with the focus inside it, the row hands it to its button: a row not drawn holds none.
    await row.getByRole('button', { name: 'Bold', exact: true }).focus();
    await toggle.tap();
    await expect(row).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.reload();
    await shellReady(page);
    await expect(row).toBeHidden();
  });

  test('a tapped message offers React, Reply and More, with Save and Pin inside More', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    const said = await place.bob.say(place.channelId, 'Is the store review done?');
    await signIn('alice');
    await open(page, `${place.path}/c/${place.channelId}`);
    const row = rowWith(page, 'Is the store review done?');
    await row.getByText('Is the store review done?').tap();
    const bar = row.getByRole('group', { name: 'Message actions' });
    await expect(bar.getByRole('button')).toHaveCount(3);
    await bar.getByRole('button', { name: 'More' }).tap();
    // The list is a sheet at the window's foot (D-539), every row and reaction of it a finger's target.
    const sheet = page.getByRole('dialog', { name: /^Message from / });
    await expect(sheet.getByRole('button', { name: 'Pin', exact: true })).toBeVisible();
    const foot = await sheet.evaluate(
      (element) => window.innerHeight - element.getBoundingClientRect().bottom,
    );
    expect(Math.abs(foot)).toBeLessThanOrEqual(1);
    const small = await sheet.getByRole('button').evaluateAll((all) =>
      all.flatMap((each) => {
        const { width, height } = each.getBoundingClientRect();
        return width < 43.5 || height < 43.5 ? [each.textContent] : [];
      }),
    );
    expect(small).toEqual([]);
    // Over everything, the message's own bar too: what is drawn at each row's middle is the sheet's.
    const covered = await sheet.getByRole('button').evaluateAll((all) =>
      all.flatMap((each) => {
        const { left, top, width, height } = each.getBoundingClientRect();
        const under = Array.from({ length: 9 }, (_, at) =>
          document.elementFromPoint(left + (width * (at + 0.5)) / 9, top + height / 2),
        );
        return under.every((drawn) => each.contains(drawn)) ? [] : [each.textContent];
      }),
    );
    expect(covered).toEqual([]);
    await sheet.getByRole('button', { name: 'Save for later' }).tap();
    await expect(sheet).toHaveCount(0);
    await expect
      .poll(
        async () =>
          await place.alice.get<unknown[]>(`/api/workspaces/${place.workspaceId}/saved/ids`),
      )
      .toEqual([expect.objectContaining({ messageId: said.id })]);
  });

  test('a message’s sheet reacts, turns to a page and back, and hands the focus to what it opens', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    await place.bob.say(place.channelId, 'Is the store review done?');
    await signIn('alice');
    await open(page, `${place.path}/c/${place.channelId}`);
    const row = rowWith(page, 'Is the store review done?');
    const sheet = page.getByRole('dialog', { name: /^Message from / });
    const openSheet = async (): Promise<void> => {
      await row.getByText('Is the store review done?').tap();
      await row.getByRole('button', { name: 'More' }).tap();
      await expect(sheet).toBeVisible();
    };
    await openSheet();
    await sheet.getByRole('button', { name: 'Thumbs up' }).tap();
    await expect(row.getByRole('button', { name: /👍/ })).toBeVisible();

    await openSheet();
    await sheet.getByRole('button', { name: 'Remind me…' }).tap();
    const reminder = page.getByRole('dialog', { name: 'Remind me…' });
    await expect(reminder.getByRole('button', { name: /Tomorrow/ })).toBeVisible();
    await reminder.getByRole('button', { name: 'Back' }).tap();
    await sheet.getByRole('button', { name: 'Quote reply' }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: /^Message / })).toBeFocused();

    await openSheet();
    await sheet.getByRole('button', { name: 'Forward…' }).tap();
    const forward = page.getByRole('dialog', { name: /Forward/ });
    await expect(sheet).toHaveCount(0);
    await expect(forward.locator(':focus')).toHaveCount(1);
  });

  test('a message’s sheet copies and edits within the tap, all that a phone’s browser allows', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    await place.alice.say(place.channelId, 'the words to copy');
    // Whether the tap is still being answered as the page writes to the clipboard, and as the field takes the focus.
    await page.addInitScript(() => {
      const asked: string[] = [];
      let tapping = false;
      document.addEventListener(
        'click',
        () => {
          tapping = true;
          setTimeout(() => {
            tapping = false;
          });
        },
        true,
      );
      const say = (what: string): void => {
        asked.push(`${what} ${tapping ? 'within the tap' : 'after it'}`);
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: (text: string) => {
            say(text);
            return Promise.resolve();
          },
        },
      });
      document.addEventListener('focusin', ({ target }) => {
        if (target instanceof HTMLTextAreaElement) say(target.getAttribute('aria-label') ?? '');
      });
      Object.assign(window, { asked });
    });
    await signIn('alice');
    await open(page, `${place.path}/c/${place.channelId}`);
    const row = rowWith(page, 'the words to copy');
    const sheet = page.getByRole('dialog', { name: /^Message from / });
    for (const act of ['Copy text', 'Edit']) {
      await row.getByText('the words to copy').tap();
      await row.getByRole('button', { name: 'More' }).tap();
      await sheet.getByRole('button', { name: act, exact: true }).tap();
      await expect(sheet).toHaveCount(0);
    }
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toBeFocused();
    const asked = await page.evaluate(() => (window as unknown as { asked: string[] }).asked);
    expect(asked).toContain('the words to copy within the tap');
    expect(asked).toContain('Edit your message within the tap');
  });

  test('everything pressed in a phone’s head takes 44 by 44, in a channel and a direct message', async ({
    page,
    signIn,
    tenant,
  }) => {
    // A short name, and no open question to count: the narrowest either can be.
    const place = await aPlace(tenant, 'ab');
    const dm = await place.alice.post<{ id: string }>(`/api/workspaces/${place.workspaceId}/dms`, {
      userId: tenant.userIds.bob,
    });
    await signIn('alice');
    const pressed = page.getByRole('main').locator('header').locator('button:visible, a:visible');
    for (const [id, least] of [
      [place.channelId, 3],
      [dm.id, 2],
    ] as const) {
      await open(page, `${place.path}/c/${id}`);
      await expect(menuButton(page)).toBeVisible();
      const small = await pressed.evaluateAll((all) =>
        all.flatMap((each) => {
          const { width, height } = each.getBoundingClientRect();
          const name = each.getAttribute('aria-label') ?? each.textContent;
          return width >= 44 && height >= 44 ? [] : [`${name} ${String(width)}x${String(height)}`];
        }),
      );
      expect(small).toEqual([]);
      expect(await pressed.count()).toBeGreaterThanOrEqual(least);
    }
  });

  test('a direct message’s buttons take a second line where one has no room, none past the card', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    const dm = await place.alice.post<{ id: string }>(`/api/workspaces/${place.workspaceId}/dms`, {
      userId: tenant.userIds.bob,
    });
    await signIn('alice');
    await page.setViewportSize({ width: 320, height: 844 });
    await open(page, `${place.path}/c/${dm.id}`);
    const button = (name: string | RegExp): Locator =>
      card(page).getByRole('button', { name, exact: true });
    const send = button('Send');
    const [frame, sent, format] = [
      await boxOf(card(page)),
      await boxOf(send),
      await boxOf(button('Formatting')),
    ];
    expect(sent.x + sent.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(sent.y).toBeGreaterThanOrEqual(format.y + format.height);
    for (const each of [send, button(/^Delivery: /), button('Formatting')]) {
      const { width, height } = await boxOf(each);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }

    // With room for them they are one line, and a name being typed is cut short before it moves one.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(async () => (await boxOf(send)).y)
      .toBe((await boxOf(button('Formatting'))).y);
  });

  test('a reaction is pressed 44 by 44, and no press meant for one lands on another', async ({
    page,
    signIn,
    tenant,
  }) => {
    const place = await aPlace(tenant, 'genel');
    const said = await place.bob.say(place.channelId, 'Shipped');
    // A person puts at most three on a message: six chips, which 360 px draws on two lines.
    await page.setViewportSize({ width: 360, height: 844 });
    for (const emoji of ['👍', '❤️', '🎉']) await place.bob.react(said.id, emoji);
    for (const emoji of ['👀', '🚀', '✅']) await place.alice.react(said.id, emoji);
    // With a message under them: its row is drawn later, and must not take the foot of a chip's press.
    await place.bob.say(place.channelId, 'And announced');
    await signIn('alice');
    await open(page, `${place.path}/c/${place.channelId}`);
    const chips = rowWith(page, 'Shipped').locator('button[aria-pressed]', { hasText: '1' });
    await expect(chips).toHaveCount(6);
    // Asked of the page itself near each corner of the 44 by 44 about a chip's middle, a pixel in: the page answers for whole pixels.
    const missed = await chips.evaluateAll((all) =>
      all.flatMap((chip) => {
        const box = chip.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        return [-21, 21].flatMap((across) =>
          [-21, 21]
            .filter((down) => {
              const hit = document.elementFromPoint(x + across, y + down);
              return hit?.closest('button') !== chip;
            })
            .map(
              (down) =>
                `${chip.getAttribute('aria-label') ?? ''} ${String(across)},${String(down)}`,
            ),
        );
      }),
    );
    expect(missed).toEqual([]);
    // Each has 44 of its own, across and down: the next one, and the next line, begin no nearer.
    const places = await chips.evaluateAll((all) =>
      all.map((chip) => {
        const box = chip.getBoundingClientRect();
        return { x: box.left, y: box.top };
      }),
    );
    const [first, second] = places;
    const below = places.find((place) => first !== undefined && place.y > first.y);
    if (first === undefined || second === undefined || below === undefined)
      throw new Error('the chips take two lines, or the room between lines is not met');
    expect(second.x - first.x).toBeGreaterThanOrEqual(44);
    expect(below.y - first.y).toBeGreaterThanOrEqual(44);
    expect((await boxOf(chips.first())).height).toBe(32);
  });

  test('a followed row keeps its time on the first line, and no line begins with a dot', async ({
    page,
    signIn,
    tenant,
  }) => {
    const long = await aPlace(tenant, 'altyapı-ve-güvenlik-operasyonları');
    const short = await aPlace(tenant, 'ops');
    await signIn('alice');
    for (const [place, breaks] of [
      [long, true],
      [short, false],
    ] as const) {
      await place.alice.say(place.channelId, 'Stock-count handover');
      await open(page, `${place.path}/followed`);
      const link = page.getByRole('link', { name: /Stock-count handover/ });
      const drawn = await link.evaluate((element) => {
        const dot = [...element.querySelectorAll('span[aria-hidden="true"]')].find(
          (span) => span.textContent.trim() === '·',
        );
        const time = element.querySelector('time');
        const name = dot?.parentElement;
        const clip = name?.parentElement?.parentElement;
        if (dot === undefined || time === null || name == null || clip == null)
          throw new Error('no dot, time or name in the row');
        const line = clip.getBoundingClientRect();
        return {
          broken: name.getBoundingClientRect().top > line.top + 8,
          dotShown: dot.getBoundingClientRect().right > line.left,
          timeFromTop: time.getBoundingClientRect().top - line.top,
        };
      });
      expect(drawn.broken).toBe(breaks);
      expect(drawn.dotShown).toBe(!breaks);
      expect(drawn.timeFromTop).toBeLessThan(8);
    }
  });
});
