/** Catch up without silently reading messages outside the page the person saw (D-216). */
import { messageId, type Channel, type MessagePage } from '@purlay/types';
import type { Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

/**
 * The screen, gone down to one channel's card. The demo workspace is shared: others' channels wait above it, and a card's
 * messages are asked for as it comes near what is in view (#2619).
 */
const openAt = async (page: Page, slug: string, name: string): Promise<Locator> => {
  await page.goto(`/w/${slug}/unreads`);
  const card = page.getByRole('region', { name, exact: true });
  await card.scrollIntoViewIfNeeded();
  return card;
};

test('a never-read channel starts at its first unread and advances only through the displayed page', async ({
  newcomer,
}) => {
  // Other tests use the demo workspace at the same time. Their unread cards can move this
  // channel between pointer positioning and the click, especially in WebKit.
  const viewer = await newcomer('catchup-viewer');
  const writer = await newcomer('catchup-writer');
  const workspace = await workspaceFor(viewer, writer);
  const made = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'catchup',
  });
  await writer.api.join(made.id);
  const state = async (): Promise<Channel['state'] | undefined> =>
    (await viewer.api.get<Channel[]>(`/api/workspaces/${workspace.id}/channels`)).find(
      (channel) => channel.id === made.id,
    )?.state;
  for (let index = 1; index <= 25; index += 1) {
    await writer.api.say(made.id, `catchup ${String(index).padStart(2, '0')}`);
  }
  expect(await state()).toMatchObject({ lastReadMessageId: null, unreadCount: 25 });
  const page = await viewer.page();
  await page.goto(`/w/${workspace.slug}/unreads`);
  const channel = page.getByRole('region', { name: 'catchup', exact: true });
  const markRead = channel.getByRole('button', { name: 'Mark read', exact: true });
  await expect(channel.getByText('catchup 01', { exact: true })).toBeVisible();
  await expect(channel.getByText('catchup 20', { exact: true })).toBeVisible();
  await expect(channel.getByText('catchup 21', { exact: true })).toHaveCount(0);
  expect((await state())?.unreadCount).toBe(25);
  await markRead.click();
  await expect.poll(async () => (await state())?.unreadCount).toBe(5);
  await expect(channel.getByText('catchup 21', { exact: true })).toBeVisible();
  await expect(channel.getByText('catchup 25', { exact: true })).toBeVisible();
  await markRead.click();
  await expect.poll(async () => (await state())?.unreadCount).toBe(0);
  await expect(channel).toHaveCount(0);
});

test('reading the only waiting reply clears its unread state even when the thread was not followed', async ({
  page,
  signIn,
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'alice'] });
  const viewer = api('dogancan');
  const writer = api('alice');
  const root = await writer.say(made.id, 'Shift handover');
  await viewer.markRead(made.id, root.id);
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(0);
  await writer.say(made.id, 'The handover is complete', { parentId: root.id });
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(1);
  await signIn();
  await page.goto(`${made.path}?thread=${root.id}`);
  await expect(page.getByText('The handover is complete', { exact: true })).toBeVisible();
  await expect.poll(async () => (await viewer.channelState(made.id))?.unreadCount).toBe(0);
});

test('a waiting thread keeps live edits and a deleted parent, then opens its actual unread reply', async ({
  page,
  signIn,
  room,
  tenant,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'alice'] });
  const viewer = api('dogancan');
  const writer = api('alice');
  const root = await writer.say(made.id, 'Supplier handover before the update');
  await viewer.markRead(made.id, root.id);
  await writer.say(made.id, 'The delivery is waiting for confirmation', { parentId: root.id });
  await signIn();
  const channel = await openAt(page, tenant.slug, made.name);
  await expect(
    channel.getByText('Supplier handover before the update', { exact: true }),
  ).toBeVisible();
  await writer.edit(root.id, 'Supplier handover after the update');
  await expect(
    channel.getByText('Supplier handover after the update', { exact: true }),
  ).toBeVisible();
  await expect(
    channel.getByText('Supplier handover before the update', { exact: true }),
  ).toHaveCount(0);
  await writer.remove(root.id);
  await expect(channel.getByText('This message was deleted.', { exact: true })).toBeVisible();
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(1);
  await channel.getByRole('link', { name: /Read unread replies/ }).click();
  await expect(
    page.getByText('The delivery is waiting for confirmation', { exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await viewer.channelState(made.id))?.unreadCount).toBe(0);
});

// Each theme/width gets its own test budget and fixture cleanup. Six full-page
// accessibility passes in one test exceed WebKit's 30-second CI budget.
for (const theme of ['light', 'dark']) {
  for (const width of [320, 768, 1440]) {
    test(`unreads preserve file-only content and usable controls in ${theme} at ${String(width)} pixels @look`, async ({
      newcomer,
      expectNoAxe,
    }, info) => {
      // A workspace of their own: in the demo one, a message another test sends to a channel above adds its height over this one.
      const viewer = await newcomer('unreads-viewer');
      const sender = await newcomer('unreads-writer');
      const workspace = await workspaceFor(viewer, sender);
      const name = 'satin-alma-tedarik-planlama-ve-vardiya-bildirimleri-2026-kis-ekb';
      const made = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
        name,
      });
      await sender.api.join(made.id);
      const writer = await sender.page();
      await writer.goto(`/w/${workspace.slug}/c/${made.id}`);
      await expect(writer.getByRole('textbox', { name: `Message ${name}` })).toBeVisible();
      await writer.locator('input[type="file"]').setInputFiles({
        name: 'Vardiya-planı.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Ekip,Vardiya\nDepo,Sabah\n'),
      });
      await expect(
        writer.getByRole('list', { name: 'Files to send' }).getByText(/Uploading/),
      ).toHaveCount(0);
      await writer.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(writer.getByRole('link', { name: /Download Vardiya-planı\.csv/ })).toBeVisible();
      const page = await viewer.page();
      await page.goto(`/w/${workspace.slug}/unreads`);
      await page.evaluate((value) => {
        localStorage.setItem('purlay.theme', value);
      }, theme);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.setViewportSize({ width, height: 900 });
      const channel = page.getByRole('region', { name, exact: true });
      // The heading exists while its content loads; scroll only after the file is
      // ready so replacing the loading row does not move it out of view.
      await expect(
        channel.getByRole('link', { name: /Download Vardiya-planı\.csv/ }),
      ).toBeVisible();
      await channel.scrollIntoViewIfNeeded();
      await expect(
        channel.getByRole('link', { name: /Download Vardiya-planı\.csv/ }),
      ).toBeInViewport();
      await expect(
        channel.getByRole('button', { name: 'Mark read', exact: true }),
      ).toBeInViewport();
      await expect(channel.getByRole('button', { name: 'Mark read', exact: true })).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expectNoAxe(page.locator('html'));
      await page.screenshot({
        path: info.outputPath(`unreads-${theme}-${String(width)}.png`),
        // Keep the visible controls as evidence; accumulated offscreen unreads can
        // exceed WebKit's full-page image dimension limit in the shared suite.
        fullPage: false,
      });
      const channels = await viewer.api.get<Channel[]>(`/api/workspaces/${workspace.id}/channels`);
      expect(channels.find((one) => one.id === made.id)?.state?.unreadCount).toBe(1);
    });
  }
}

/** Two channels waiting, one card over the other, and the answers of the first held back when a test says. */
const twoCards = async (
  newcomer: (label: string) => Promise<Newcomer>,
  words: number,
): Promise<{
  readonly page: Page;
  readonly above: Locator;
  readonly below: Locator;
  readonly topOf: (part: Locator) => Promise<number>;
  readonly say: (content: string) => Promise<unknown>;
  readonly hold: () => () => void;
}> => {
  const viewer = await newcomer('unreads-reader');
  const writer = await newcomer('unreads-sender');
  const workspace = await workspaceFor(viewer, writer);
  const channel = async (name: string, messages: number): Promise<string> => {
    const { id } = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
      name,
    });
    await writer.api.join(id);
    for (let index = 1; index <= messages; index += 1)
      await writer.api.say(id, `${name} ${String(index)}`);
    return id;
  };
  const first = await channel('aksam-vardiyasi', words);
  await channel('sabah-vardiyasi', 12);
  const page = await viewer.page();
  let held: Promise<void> | undefined;
  await page.route(`**/api/channels/${first}/unreads*`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`/w/${workspace.slug}/unreads`);
  const card = (name: string): Locator => page.getByRole('region', { name, exact: true });
  const above = card('aksam-vardiyasi');
  const below = card('sabah-vardiyasi');
  await expect(above.getByText('aksam-vardiyasi 1', { exact: true })).toBeVisible();
  // Asked for as it comes near, which it may not be yet.
  await below.scrollIntoViewIfNeeded();
  await expect(below.getByText('sabah-vardiyasi 12', { exact: true })).toHaveCount(1);
  await above.getByRole('heading').scrollIntoViewIfNeeded();
  return {
    page,
    above,
    below,
    topOf: async (part) => Math.round((await part.boundingBox())?.y ?? Number.NaN),
    say: (content) => writer.api.say(first, content),
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      held = promise.then(() => undefined);
      return (): void => {
        resolve(undefined);
      };
    },
  };
};

test('a message arriving leaves the card it comes to as it is until it is there (#2560)', async ({
  newcomer,
}) => {
  const { above, below, topOf, say, hold } = await twoCards(newcomer, 3);
  const before = await topOf(below);
  const go = hold();
  await say('Kamyon yolda');
  await expect(above.getByText('4 new', { exact: true })).toBeVisible();
  await expect(above.getByText('aksam-vardiyasi 3', { exact: true })).toBeVisible();
  expect(await topOf(below)).toBe(before);
  await expect(above.getByRole('button', { name: 'Mark read' })).toBeVisible();
  go();
  await expect(above.getByText('Kamyon yolda', { exact: true })).toBeVisible();
  await expect(above.getByText('aksam-vardiyasi 1', { exact: true })).toBeVisible();
});

test('Mark read by the keyboard leaves the focus on the next channel’s name (#2715)', async ({
  newcomer,
}) => {
  const { above, below } = await twoCards(newcomer, 2);
  await above.getByRole('button', { name: 'Mark read', exact: true }).press('Enter');
  await expect(above).toHaveCount(0);
  await expect(below.getByRole('heading').getByRole('link')).toBeFocused();
});

test('Retry keeps the focus while it waits, and hands it to the message it brought (#2560)', async ({
  newcomer,
}) => {
  const { page, above, say, hold } = await twoCards(newcomer, 2);
  let refusing = true;
  let refusal = Promise.resolve<undefined>(undefined);
  await page.route('**/api/channels/*/unreads*', async (route) => {
    await refusal;
    if (refusing)
      await route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_FAILED' } } });
    else await route.fallback();
  });
  await say('Kamyon yolda');
  const retry = above.getByRole('button', { name: 'Retry' });
  await expect(above.getByRole('alert')).toHaveText('What is new here could not be loaded');
  await expect(above.getByText('aksam-vardiyasi 2', { exact: true })).toBeVisible();
  await retry.focus();
  const { promise, resolve } = Promise.withResolvers<undefined>();
  refusal = promise;
  await page.keyboard.press('Enter');
  // Seen busy first: a moment after the key it is still drawn as it was, and what is pressed then asks for nothing.
  await expect(retry).toBeDisabled();
  resolve(undefined);
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  refusing = false;
  const go = hold();
  await page.keyboard.press('Enter');
  await expect(retry).toBeDisabled();
  go();
  const line = above.getByRole('listitem').filter({ hasText: 'Kamyon yolda' });
  await expect(line.getByRole('link', { name: 'Open message' })).toBeFocused();
});

test('a message arriving over what is in view leaves the page where the person reads, in every frame (#2560, #3091)', async ({
  newcomer,
}) => {
  const { above, below, topOf, say } = await twoCards(newcomer, 12);
  const read = below.getByText('sabah-vardiyasi 6', { exact: true });
  await read.evaluate((line) => {
    line.scrollIntoView({ block: 'center' });
  });
  await expect(above.getByRole('button', { name: 'Mark read' })).not.toBeInViewport();
  const before = await topOf(read);
  // Told after the page's own observer and before the frame is painted: where the line is then is what the person sees.
  const painted = await above.evaluateHandle((card) => {
    const seen: { height: number; top: number }[] = [];
    const line = [...document.querySelectorAll('li')].find((each) =>
      each.textContent.includes('sabah-vardiyasi 6'),
    );
    new ResizeObserver(() => {
      seen.push({
        height: card.clientHeight,
        top: line?.getBoundingClientRect().top ?? Number.NaN,
      });
    }).observe(card);
    return seen;
  });
  await expect.poll(() => painted.evaluate((seen) => seen.length)).toBe(1);
  await say('Kamyon yolda');
  await expect(above.getByText('Kamyon yolda', { exact: true })).toBeAttached();
  await expect.poll(() => painted.evaluate((seen) => seen.length)).toBeGreaterThan(1);
  const frames = await painted.jsonValue();
  const [first] = frames;
  expect(frames.at(-1)?.height).toBeGreaterThan(first?.height ?? Number.NaN);
  for (const { top } of frames) expect(Math.abs(top - (first?.top ?? Number.NaN))).toBeLessThan(1);
  expect(await topOf(read)).toBe(before);
});

test('a jump made just as a card above grows ends where it was made to', async ({ newcomer }) => {
  const { page, above, below, say } = await twoCards(newcomer, 12);
  await expect(above.getByRole('heading')).toBeInViewport();
  // In the moment between the message's coming into the page and the next frame, as a key or a link can.
  const jumped = await below.getByRole('heading').evaluateHandle((heading) => {
    const landed: number[] = [];
    const watcher = new MutationObserver(() => {
      if (!document.body.textContent.includes('Kamyon yolda')) return;
      watcher.disconnect();
      heading.scrollIntoView({ block: 'start' });
      landed.push(heading.getBoundingClientRect().top);
    });
    watcher.observe(document.body, { childList: true, subtree: true });
    return landed;
  });
  await say('Kamyon yolda');
  await expect.poll(() => jumped.evaluate((landed) => landed.length)).toBe(1);
  // Whatever moves the page after the jump does so in the frame that follows it.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  const [landed] = await jumped.jsonValue();
  const now = (await below.getByRole('heading').boundingBox())?.y ?? Number.NaN;
  expect(Math.abs(now - (landed ?? Number.NaN))).toBeLessThan(1);
});

interface Frame {
  readonly top: number;
  /** The card above: taller by each message that is drawn. */
  readonly height: number;
}

/** What the person sees of a line, frame by frame, from now on: read after the layout and before the paint. */
const framesOf = async (line: Locator, card: Locator): Promise<() => Promise<readonly Frame[]>> => {
  const over = await card.evaluateHandle((element) => element);
  const seen = await line.evaluateHandle((element, over) => {
    const frames: { top: number; height: number }[] = [];
    // A size that changes each frame has the observer told in each, after the page's own, which is older.
    const beat = document.createElement('div');
    beat.style.cssText =
      'position:fixed;inset:auto 0 0 auto;width:1px;height:1px;visibility:hidden';
    document.body.append(beat);
    new ResizeObserver(() => {
      frames.push({ top: element.getBoundingClientRect().top, height: over.clientHeight });
    }).observe(beat);
    const next = (): void => {
      beat.style.height = beat.style.height === '1px' ? '2px' : '1px';
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
    return frames;
  }, over);
  return async () => await seen.jsonValue();
};

test('messages arriving over a wheel that turns neither add to its way nor take from it (#3091)', async ({
  newcomer,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the wheel is turned as a person’s only by this driver');
  const { page, above, below, say } = await twoCards(newcomer, 12);
  const read = below.getByText('sabah-vardiyasi 12', { exact: true });
  await read.evaluate((line) => {
    line.scrollIntoView({ block: 'end' });
  });
  await expect(above.getByRole('button', { name: 'Mark read' })).not.toBeInViewport();
  const box = await below.boundingBox();
  await page.mouse.move((box?.x ?? 0) + 200, 400);
  const topNow = async (): Promise<number> => (await read.boundingBox())?.y ?? Number.NaN;
  const frames = await framesOf(read, above);
  const before = await topNow();
  // No further than the card below: a message under a line in view moves what is under it, as it should.
  const [TURNS, UP] = [12, 15];
  for (let turn = 1; turn <= TURNS; turn += 1) {
    await page.mouse.wheel(0, -UP);
    if (turn % 3 === 0) await say(`Kamyon ${String(turn)}`);
  }
  await expect(above.getByText('Kamyon 12', { exact: true })).toBeAttached();
  const end = before + TURNS * UP;
  await expect(above.getByRole('listitem').last()).not.toBeInViewport();
  await expect.poll(async () => Math.round((await topNow()) - end)).toBe(0);
  const seen = await frames();
  // Drawn while the wheel was still under way, or the test shows nothing.
  const [first] = seen;
  expect(seen.some(({ top, height }) => height > (first?.height ?? height) && top < end - UP)).toBe(
    true,
  );
  for (const [index, { top }] of seen.entries())
    expect(top).toBeGreaterThan((seen[index - 1]?.top ?? top) - 1);
});

test('a window made narrow leaves the page where the person reads, though the head gets another height (#3091)', async ({
  newcomer,
}) => {
  const { page, above, below } = await twoCards(newcomer, 12);
  await below.getByText('sabah-vardiyasi 6', { exact: true }).evaluate((line) => {
    line.scrollIntoView({ block: 'center' });
  });
  await expect(above.getByRole('button', { name: 'Mark read' })).not.toBeInViewport();
  const place = async (): Promise<{ readonly line: string; readonly from: number }> =>
    await below.evaluate((card) => {
      let box = card.parentElement;
      while (box?.scrollTop === 0) box = box.parentElement;
      const edge = box?.getBoundingClientRect().top ?? Number.NaN;
      const line = [...document.querySelectorAll('h2, li')].find(
        (each) => box?.contains(each) === true && each.getBoundingClientRect().bottom > edge,
      );
      return {
        line: line?.textContent ?? '',
        from: Math.round((line?.getBoundingClientRect().top ?? Number.NaN) - edge),
      };
    });
  const before = await place();
  expect(before.line).toContain('vardiyasi');
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await expect.poll(place).toEqual(before);
});

test('joining after history shows only subsequent unread messages', async ({
  page,
  signIn,
  room,
  tenant,
  api,
}) => {
  const made = await room({ members: ['alice'] });
  const writer = api('alice');
  await writer.say(made.id, 'Before joining: supplier history');
  await writer.say(made.id, 'Before joining: older delivery');
  await api('dogancan').join(made.id);
  await writer.say(made.id, 'After joining: new delivery');
  expect(await api('dogancan').channelState(made.id)).toMatchObject({ unreadCount: 1 });
  await signIn();
  const channel = await openAt(page, tenant.slug, made.name);
  await expect(channel.getByText('After joining: new delivery', { exact: true })).toBeVisible();
  await expect(channel.getByText('Before joining: supplier history', { exact: true })).toHaveCount(
    0,
  );
  await expect(channel.getByText('Before joining: older delivery', { exact: true })).toHaveCount(0);
});

test('explicitly marking the first historical message unread preserves that requested range', async ({
  page,
  signIn,
  room,
  tenant,
  api,
}) => {
  const made = await room({ members: ['alice'] });
  const writer = api('alice');
  const first = await writer.say(made.id, 'Requested old handover');
  await writer.say(made.id, 'Requested old follow-up');
  const viewer = api('dogancan');
  await viewer.join(made.id);
  const newest = await writer.say(made.id, 'Recent handover');
  await viewer.markRead(made.id, newest.id);
  await viewer.put(`/api/channels/${made.id}/unread`, { fromMessageId: first.id });
  expect(await viewer.channelState(made.id)).toMatchObject({ unreadCount: 3 });
  await signIn();
  const channel = await openAt(page, tenant.slug, made.name);
  await expect(channel.getByText('Requested old handover', { exact: true })).toBeVisible();
  await expect(channel.getByText('Recent handover', { exact: true })).toBeVisible();
});

test('thread read receipts preserve an unseen root and another thread, even when threads are read out of order', async ({
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'alice'] });
  const writer = api('alice');
  const viewer = api('dogancan');
  const first = await writer.say(made.id, 'First handover');
  const second = await writer.say(made.id, 'Second handover');
  await viewer.markRead(made.id, second.id);
  const waitingRoot = await writer.say(made.id, 'Unseen channel announcement');
  const secondReply = await writer.say(made.id, 'Second thread answer', { parentId: second.id });
  const firstReply = await writer.say(made.id, 'First thread answer', { parentId: first.id });
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(3);
  const firstPage = await viewer.get<MessagePage>(`/api/messages/${first.id}/thread`);
  expect(firstPage.data.map((message) => message.id)).toEqual([firstReply.id]);
  await viewer.put(`/api/messages/${first.id}/thread/read`, { lastReadMessageId: firstReply.id });
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(2);
  const secondPage = await viewer.get<MessagePage>(`/api/messages/${second.id}/thread`);
  expect(secondPage.data.map((message) => message.id)).toEqual([secondReply.id]);
  await viewer.put(`/api/messages/${second.id}/thread/read`, { lastReadMessageId: secondReply.id });
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(1);
  await viewer.markRead(made.id, waitingRoot.id);
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(0);
});

test('reading a new message with an earlier client id does not resurrect pre-join history', async ({
  room,
  api,
}) => {
  const made = await room({ members: ['bob'] });
  const writer = api('bob');
  const old = await writer.say(made.id, 'History from before the person joined');
  const viewer = api('dogancan');
  await viewer.join(made.id);
  const arrived = await writer.say(made.id, 'New delivery with a slightly earlier client clock', {
    id: messageId(new Date(new Date(old.createdAt).getTime() - 10_000)),
  });
  expect(arrived.id < old.id).toBe(true);
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(1);
  await viewer.markRead(made.id, arrived.id);
  expect((await viewer.channelState(made.id))?.unreadCount).toBe(0);
});

const WAITING = 40;
const depot = (n: number): string => `depot-${String(n).padStart(2, '0')}`;

/** The screen with forty channels waiting, two messages in each, and which of them it has asked for. */
const manyWaiting = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<{
  readonly page: Page;
  readonly card: (n: number) => Locator;
  readonly isAsked: (n: number) => boolean;
  /** Keeps the answers from here on until it is called. */
  readonly holdAnswers: () => Promise<() => void>;
}> => {
  const viewer = await newcomer('near-viewer');
  const writer = await newcomer('near-writer');
  const workspace = await workspaceFor(viewer, writer);
  const ids: string[] = [];
  for (let n = 1; n <= WAITING; n += 1) {
    const made = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
      name: depot(n),
    });
    await writer.api.join(made.id);
    await writer.api.say(made.id, `Handover of ${depot(n)}`);
    // Longer than its shape, which is as tall as a message of one line: the card grows as it comes.
    await writer.api.say(
      made.id,
      'The keys are at the front desk\n\nThe van is back at six\n\nBay 4',
    );
    ids.push(made.id);
  }
  const page = await viewer.page();
  const asked = new Set<string | undefined>();
  page.on('request', (request) => {
    const id = /\/api\/channels\/([^/]+)\/unreads/.exec(request.url())?.[1];
    if (id !== undefined) asked.add(id);
  });
  await page.goto(`/w/${workspace.slug}/unreads`);
  const card = (n: number): Locator => page.getByRole('region', { name: depot(n), exact: true });
  await expect(card(1).getByText(`Handover of ${depot(1)}`)).toBeVisible();
  await expect(page.getByRole('region', { name: /^depot-/ })).toHaveCount(WAITING);
  return {
    page,
    card,
    isAsked: (n) => asked.has(ids[n - 1]),
    holdAnswers: async () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      await page.route(/\/api\/channels\/[^/]+\/unreads/, async (route) => {
        await promise;
        await route.continue();
      });
      return (): void => {
        resolve(undefined);
      };
    },
  };
};

test('opening asks only for the channels near what is in view, and the keyboard and a jump bring the others', async ({
  newcomer,
}) => {
  const { card, isAsked, holdAnswers } = await manyWaiting(newcomer);
  expect(isAsked(WAITING)).toBe(false);

  // The focus on a channel not asked for yet, as Tab puts it: it comes into view, and its messages with it.
  const last = card(WAITING).getByRole('link', { name: depot(WAITING), exact: true });
  await last.focus();
  await expect(card(WAITING).getByText(`Handover of ${depot(WAITING)}`)).toHaveCount(1);
  await expect(last).toBeFocused();
  await last.blur();
  // What was jumped over still waits. Back among it, what comes above the first line in view does not move that line; the
  // answers are held until its place is known.
  const MIDDLE = WAITING / 2;
  expect(isAsked(MIDDLE)).toBe(false);
  const answer = await holdAnswers();
  const heading = card(MIDDLE).getByRole('heading');
  await expect(card(MIDDLE - 1).getByRole('listitem')).toHaveCount(1);
  await heading.evaluate((element) => {
    element.scrollIntoView({ block: 'start' });
  });
  await expect.poll(() => isAsked(MIDDLE - 1)).toBe(true);
  const before = (await heading.boundingBox())?.y ?? Number.NaN;
  const heightAbove = async (): Promise<number> =>
    (await card(MIDDLE - 1).boundingBox())?.height ?? Number.NaN;
  const shape = await heightAbove();
  answer();
  await expect(card(MIDDLE).getByText(`Handover of ${depot(MIDDLE)}`)).toBeVisible();
  await expect(card(MIDDLE - 1).getByText(`Handover of ${depot(MIDDLE - 1)}`)).toHaveCount(1);
  // The card above did change its height, so there was something to hold against.
  expect(await heightAbove()).toBeGreaterThan(shape + 1);
  await expect
    .poll(async () => Math.abs(((await heading.boundingBox())?.y ?? Number.NaN) - before))
    .toBeLessThanOrEqual(1);
});

test('the focus stays where it is while the cards above it load', async ({
  newcomer,
  browserName,
}) => {
  const { page, card, isAsked, holdAnswers } = await manyWaiting(newcomer);
  const answer = await holdAnswers();
  const last = card(WAITING).getByRole('link', { name: depot(WAITING), exact: true });
  // From the top of the page backwards, which is its end. WebKit's Tab passes links by.
  if (browserName === 'webkit') await last.focus();
  else await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await expect.poll(() => isAsked(WAITING) && isAsked(WAITING - 3)).toBe(true);
  const placeOfFocus = async (): Promise<number> => (await last.boundingBox())?.y ?? Number.NaN;
  const before = await placeOfFocus();
  const shape = (await card(WAITING - 1).boundingBox())?.height ?? Number.NaN;
  answer();
  for (let n = WAITING - 3; n <= WAITING; n += 1)
    await expect(card(n).getByText(`Handover of ${depot(n)}`)).toHaveCount(1);
  await expect(page.getByText('Loading what is new')).toHaveCount(0);
  expect((await card(WAITING - 1).boundingBox())?.height).toBeGreaterThan(shape + 1);
  expect(Math.abs((await placeOfFocus()) - before)).toBeLessThanOrEqual(1);
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
});

test('the first line in view stays when the card cut by the top edge loads', async ({
  newcomer,
}) => {
  const { page, card, isAsked, holdAnswers } = await manyWaiting(newcomer);
  const answer = await holdAnswers();
  const MIDDLE = WAITING / 2;
  await card(MIDDLE).evaluate((element) => {
    element.getElementsByTagName('ul')[0]?.scrollIntoView({ block: 'start' });
  });
  // Its heading and the top of its shape go out of view, the way a person scrolls.
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 60);
  await expect(card(MIDDLE).getByRole('heading')).not.toBeInViewport();
  await expect.poll(() => isAsked(MIDDLE)).toBe(true);
  const next = card(MIDDLE + 1).getByRole('heading');
  await expect(next).toBeInViewport();
  const placeOfNext = async (): Promise<number> => (await next.boundingBox())?.y ?? Number.NaN;
  await expect.poll(async () => (await placeOfNext()) === (await placeOfNext())).toBe(true);
  const before = await placeOfNext();
  const shape = (await card(MIDDLE).boundingBox())?.height ?? Number.NaN;
  answer();
  await expect(card(MIDDLE).getByText(`Handover of ${depot(MIDDLE)}`)).toHaveCount(1);
  await expect(card(MIDDLE + 1).getByText(`Handover of ${depot(MIDDLE + 1)}`)).toHaveCount(1);
  expect((await card(MIDDLE).boundingBox())?.height).toBeGreaterThan(shape + 1);
  expect(Math.abs((await placeOfNext()) - before)).toBeLessThanOrEqual(1);
});

test('a card waits as tall as its messages will be, so their coming moves nothing', async ({
  newcomer,
}) => {
  const viewer = await newcomer('shape-viewer');
  const writer = await newcomer('shape-writer');
  const workspace = await workspaceFor(viewer, writer);
  const made = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'shape',
  });
  await writer.api.join(made.id);
  for (const words of ['Kamyon yolda', 'Teslimat gecikti', 'Anahtar resepsiyonda'])
    await writer.api.say(made.id, words);
  const page = await viewer.page();
  const { promise, resolve } = Promise.withResolvers<undefined>();
  await page.route(`**/api/channels/${made.id}/unreads*`, async (route) => {
    await promise;
    await route.continue();
  });
  await page.goto(`/w/${workspace.slug}/unreads`);
  const card = page.getByRole('region', { name: 'shape', exact: true });
  await expect(card.getByText('Loading what is new')).toHaveCount(1);
  const height = async (): Promise<number> => (await card.boundingBox())?.height ?? Number.NaN;
  const waiting = await height();
  resolve(undefined);
  await expect(card.getByText('Anahtar resepsiyonda', { exact: true })).toBeVisible();
  expect(Math.abs((await height()) - waiting)).toBeLessThanOrEqual(1);
});

test('a long name leaves the date beside it on one line (#2749)', async ({ newcomer }) => {
  const viewer = await newcomer('long-name-reader');
  const writer = await newcomer('long-name-writer');
  const workspace = await workspaceFor(viewer, writer);
  const { id } = await viewer.api.post<Channel>(`/api/workspaces/${workspace.id}/channels`, {
    name: 'uzun-ad',
  });
  await writer.api.join(id);
  await writer.api.say(id, 'Merhaba');
  const name = 'Muhammed Abdülkadir Karamehmetoğlu Yıldırım';
  const { user } = await writer.api.get<{ user: { displayName: string } }>('/api/me');
  const page = await viewer.page();
  // An older day, said as two words ("Dec 20"), by somebody whose name fills a phone's line.
  // The one reading the card is drawn from, and it alone: a route over every reading is still answering as the page goes.
  await page.route(`**/api/channels/${id}/unreads*`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replaceAll(JSON.stringify(user.displayName), JSON.stringify(name))
      .replace(/"createdAt":"[^"]*"/g, '"createdAt":"2026-12-20T09:00:00.000Z"');
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const card = await openAt(page, workspace.slug, 'uzun-ad');
  const author = card.getByText(name);
  const date = card.locator('time').first();
  await expect(author).toBeVisible();
  const height = async (part: Locator): Promise<number> => (await part.boundingBox())?.height ?? 0;
  expect(await height(date)).toBeLessThan((await height(author)) * 1.5);
  await page.unrouteAll({ behavior: 'wait' });
});
