/**
 * Back from a thread that covers the channel (`UX.md` §2, D-122, #3035): on a narrow window the thread is a step in the
 * browser's history, so Back closes it and the channel is there as it was left. In a browser, because the history, what a
 * reload keeps of it and where the feed stands are the browser's. Every test makes its own room.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Persona, type Room } from './fixtures';
import { history, shellReady, writeInParallel, type ApiClient } from './support';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };

interface Asked extends Room {
  readonly first: { readonly id: string; readonly text: string };
  readonly second: { readonly id: string; readonly text: string };
}

/** A room with two questions, each answered once, the viewer in it. */
const twoQuestions = async (
  room: (options?: { members?: readonly Persona[] }) => Promise<Room>,
  api: (persona: Persona) => ApiClient,
): Promise<Asked> => {
  const made = await room({ members: ['dogancan', 'alice', 'bob'] });
  const ask = async (text: string): Promise<Asked['first']> => {
    const root = await api('carol').say(made.id, text);
    await api('bob').say(made.id, `an answer to ${text}`, { parentId: root.id });
    return { id: root.id, text };
  };
  return {
    ...made,
    first: await ask(`first question in ${made.name}`),
    second: await ask(`second question in ${made.name}`),
  };
};

const threadOf = (page: Page, rootId: string): Locator =>
  page.locator(`[data-thread-root="${rootId}"]`);
const feedRow = (page: Page, text: string): Locator =>
  page.getByRole('feed').locator('[data-message-row]', { hasText: text });
const showThread = async (page: Page, text: string): Promise<void> => {
  await feedRow(page, text)
    .getByRole('button', { name: /Open · 1 reply/ })
    .click();
};
/** A screen of the app, then the channel: the entry Back must not reach while a thread is open. */
const questionsOf = (made: Room): string => made.path.replace(/\/c\/.*$/, '/questions');
const arrive = async (page: Page, made: Room): Promise<void> => {
  await page.goto(questionsOf(made));
  await shellReady(page);
  await page.goto(made.path);
  await shellReady(page);
};
const onQuestions = async (page: Page): Promise<void> => {
  await expect(page).toHaveURL(/\/questions$/);
};
const onChannel = async (page: Page, made: Room, focused: string): Promise<void> => {
  await expect(page.locator('[data-thread-root]')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(made.path);
  await expect(feedRow(page, focused)).toBeFocused();
};

test.describe('a thread that covers the channel', () => {
  test.use({ viewport: PHONE });

  test('Back closes it onto its message, with the feed where it was; Forward opens it with what was being written; Back twice leaves', async ({
    page,
    signIn,
    room,
    api,
    tenant,
  }) => {
    const made = await twoQuestions(room, api);
    await writeInParallel(tenant, made.id, history(30));
    await signIn();
    await arrive(page, made);
    await feedRow(page, made.first.text).scrollIntoViewIfNeeded();
    const before = await feedRow(page, made.first.text).boundingBox();
    await showThread(page, made.first.text);
    const thread = threadOf(page, made.first.id);
    const box = thread.locator('[data-composer]');
    await box.click();
    await page.keyboard.type('half an answer');

    await page.goBack();
    await onChannel(page, made, made.first.text);
    const after = await feedRow(page, made.first.text).boundingBox();
    expect(Math.abs((after?.y ?? -1) - (before?.y ?? -9))).toBeLessThan(1.5);

    await page.goForward();
    await expect(thread).toBeVisible();
    await expect(box).toHaveText(/half an answer/);
    await expect(thread.getByRole('heading', { level: 2 })).toBeFocused();

    await page.goBack();
    await onChannel(page, made, made.first.text);
    await page.goBack();
    await onQuestions(page);
  });

  for (const way of ['its own button', 'Escape'] as const) {
    test(`closed by ${way} it leaves no step behind: the next Back leaves the channel`, async ({
      page,
      signIn,
      room,
      api,
    }) => {
      const made = await twoQuestions(room, api);
      await signIn();
      await arrive(page, made);
      // Twice, one thread after the other: neither leaves a step.
      for (const question of [made.first, made.second]) {
        await showThread(page, question.text);
        const thread = threadOf(page, question.id);
        await expect(thread.getByRole('heading', { level: 2 })).toBeFocused();
        if (way === 'Escape') await page.keyboard.press('Escape');
        else await thread.getByRole('button', { name: 'Close thread' }).click();
        await onChannel(page, made, question.text);
        await expect.poll(() => page.evaluate(() => window.history.state as unknown)).toBeNull();
      }
      await page.goBack();
      await onQuestions(page);
    });
  }

  test('a reload keeps it open, and Back then closes it', async ({ page, signIn, room, api }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    await arrive(page, made);
    await showThread(page, made.first.text);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.reload();
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.goBack();
    await onChannel(page, made, made.first.text);
    await page.goBack();
    await onQuestions(page);
  });

  test('Back pressed before the channel’s messages have come: its message has the focus as it comes', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    await arrive(page, made);
    await showThread(page, made.first.text);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    const held = Promise.withResolvers<undefined>();
    await page.route(`**/api/channels/${made.id}/messages*`, async (route) => {
      await held.promise;
      await route.continue();
    });
    await page.reload();
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.goBack();
    await expect(threadOf(page, made.first.id)).toHaveCount(0);
    await expect(feedRow(page, made.first.text)).toHaveCount(0);
    held.resolve(undefined);
    await onChannel(page, made, made.first.text);
  });

  test('opened by its address, Back goes where the person came from, once; closed there, it does too', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    const link = `${made.path}?thread=${made.first.id}`;
    await page.goto(questionsOf(made));
    await shellReady(page);
    await page.goto(link);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.goBack();
    await onQuestions(page);

    await page.goForward();
    const thread = threadOf(page, made.first.id);
    await thread.getByRole('button', { name: 'Close thread' }).click();
    await onChannel(page, made, made.first.text);
    // Another thread from here is a step of its own, over the channel and not over the linked thread.
    await showThread(page, made.second.text);
    await expect(threadOf(page, made.second.id)).toBeVisible();
    await page.goBack();
    await onChannel(page, made, made.second.text);
    await page.goBack();
    await onQuestions(page);
  });

  test('a link to a reply opens its thread on the link’s own step, and Forward opens it again', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    const reply = await api('bob').say(made.id, 'the linked reply', { parentId: made.first.id });
    await signIn();
    await page.goto(questionsOf(made));
    await shellReady(page);
    await page.goto(`${made.path}?message=${reply.id}`);
    const thread = threadOf(page, made.first.id);
    await expect(thread.locator(`[data-message-id="${reply.id}"]`)).toBeFocused();
    await page.goBack();
    await onQuestions(page);
    await page.goForward();
    await expect(thread).toBeVisible();
  });

  for (const [door, screen] of [
    ['Open questions', 'questions'],
    ['Followed', 'followed'],
    ['the inbox', 'inbox'],
    ['Search', 'search'],
  ] as const) {
    test(`opened from ${door}, one Back is back there`, async ({
      page,
      signIn,
      room,
      api,
      tenant,
    }) => {
      const made = await twoQuestions(room, api);
      await api('dogancan').put(`/api/messages/${made.first.id}/follow`, { following: true });
      const words = `word for you in ${made.name}`;
      await api('bob').say(made.id, `@${tenant.usernames.dogancan} ${words}`, {
        parentId: made.first.id,
      });
      await signIn();
      const query = screen === 'search' ? `?q=${encodeURIComponent(words)}` : '';
      await page.goto(`${made.path.replace(/\/c\/.*$/, '')}/${screen}${query}`);
      await shellReady(page);
      const left = page.url();
      const shown = screen === 'questions' || screen === 'followed' ? made.first.text : words;
      await page.getByRole('main').getByText(shown).first().click();
      const thread = threadOf(page, made.first.id);
      await expect(thread).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(left);
      await expect(thread).toHaveCount(0);
      await page.goForward();
      await expect(thread).toBeVisible();
    });
  }

  test('widened while open, Back and Close still take its one step', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    await arrive(page, made);
    await showThread(page, made.first.text);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.setViewportSize(WIDE);
    // Beside the feed another thread takes the first one's place, and its step.
    await showThread(page, made.second.text);
    await expect(threadOf(page, made.second.id)).toBeVisible();
    await page.goBack();
    await onChannel(page, made, made.second.text);
    await page.goForward();
    const thread = threadOf(page, made.second.id);
    await thread.getByRole('button', { name: 'Close thread' }).click();
    await onChannel(page, made, made.second.text);
    await expect.poll(() => page.evaluate(() => window.history.state as unknown)).toBeNull();
    await page.goBack();
    await onQuestions(page);
  });
});

test.describe('a thread beside the feed', () => {
  test.use({ viewport: WIDE });

  test('is no step in the history: Back leaves the channel, as it did', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    await arrive(page, made);
    const steps = await page.evaluate(() => window.history.length);
    await showThread(page, made.first.text);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    expect(await page.evaluate(() => window.history.length)).toBe(steps);
    await page.goBack();
    await onQuestions(page);
  });

  test('narrowed until it covers the channel, it becomes one', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await twoQuestions(room, api);
    await signIn();
    await arrive(page, made);
    await showThread(page, made.first.text);
    await expect(threadOf(page, made.first.id)).toBeVisible();
    await page.setViewportSize(PHONE);
    await expect.poll(() => page.evaluate(() => window.history.state as unknown)).not.toBeNull();
    await page.goBack();
    await onChannel(page, made, made.first.text);
    await page.goBack();
    await onQuestions(page);
  });
});
