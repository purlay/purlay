/**
 * A wide window's channel head: the name is read whole from 900 up, what is used least gives way to it by the head's own
 * width, and the views stand where they stand on Open questions (D-500).
 */
import { expect, test, workspaceFor } from './fixtures';
import { isNarrow, shellReady, skipReleaseNotes } from './support';

test('a name of fourteen letters is whole, the views stay put, and the menu holds what left', async ({
  newcomer,
  page: project,
}) => {
  test.skip(isNarrow(project), 'a narrow window’s head has its own form');
  const viewer = await newcomer('wide-head');
  const workspace = await workspaceFor(viewer);
  const channel = await viewer.api.post<{ id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: 'mobil-uygulama', type: 'public' },
  );
  const asked = await viewer.api.say(channel.id, 'Yayın tarihi belli mi?');
  await viewer.api.put(`/api/messages/${asked.id}/knowledge`, {
    version: 0,
    isQuestion: true,
    assigneeId: null,
    acceptedAnswerId: null,
    decisionNote: '',
    decisionUrl: null,
  });
  const page = await viewer.page();
  await skipReleaseNotes(page.context());
  const head = page.getByRole('main').locator('header');
  const views = head.getByRole('navigation', { name: /views$/ });
  const name = head.getByRole('button', { name: 'mobil-uygulama' });
  const files = head.getByRole('button', { name: 'Files in this channel' });
  const pins = head.getByRole('button', { name: 'Pinned messages' });
  const add = head.getByRole('button', { name: 'Add people' });
  const more = head.getByRole('button', { name: 'Channel menu' });
  const open = async (width: number): Promise<void> => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
    await shellReady(page);
  };

  // The head is 336 narrower than the window here: the buttons leave below 720 (1056).
  for (const width of [900, 975, 976, 1000, 1055, 1056, 1200]) {
    await open(width);
    await expect(views.getByRole('link', { name: 'Open questions 1' })).toBeVisible();
    await expect(files).toBeVisible({ visible: width >= 1056 });
    await expect(more).toBeVisible({ visible: width < 1056 });
    await expect(add).toBeVisible({ visible: width >= 1056 });
    expect(
      await name.evaluate((node) => node.scrollWidth > node.clientWidth),
      `name at ${String(width)}`,
    ).toBe(false);
    const inChannel = await views.boundingBox();
    // Folded, the track ends one gap before the menu: the name has all the rest.
    if (width < 1056) {
      const menu = await more.boundingBox();
      if (inChannel === null || menu === null) throw new Error('the head was not drawn');
      expect(menu.x - (inChannel.x + inChannel.width), `room at ${String(width)}`).toBeLessThan(13);
    }
    await views.getByRole('link', { name: /^Open questions/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Open questions' })).toBeVisible();
    await expect(views.getByRole('link', { name: 'Open questions 1' })).toBeVisible();
    expect(await views.boundingBox(), `views at ${String(width)}`).toEqual(inChannel);
  }

  // A panel beside the conversation changes nothing on a window of 1200 and up.
  for (const width of [1200, 1440]) {
    await open(width);
    await files.click();
    await expect(page.getByRole('complementary', { name: /Files/ })).toBeVisible();
    await expect(files).toBeVisible();
    await expect(more).toBeHidden();
  }

  // A window dragged across the width takes a focus into the menu and hands it back.
  await open(1100);
  await expect(page.getByRole('main').getByRole('textbox')).toBeFocused();
  await files.focus();
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(more).toBeFocused();
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(files).toBeFocused();

  // And closes the menu whose button it takes, leaving no menu in a corner and the focus on a button.
  await page.setViewportSize({ width: 900, height: 700 });
  await more.click();
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(files).toBeFocused();

  // A panel opened from the menu: Escape brings the focus back to the menu.
  await open(900);
  await more.click();
  await page.getByRole('menuitem', { name: 'Files in this channel' }).click();
  const panel = page.getByRole('complementary', { name: /Files/ });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(more).toBeFocused();

  // Beside it, where no button fits, the menu says which panel is open, and closing it there closes it.
  await more.click();
  await page.getByRole('menuitem', { name: 'Files in this channel' }).click();
  await expect(panel).toBeVisible();
  await more.click();
  const current = page.getByRole('menuitemcheckbox', { name: 'Files in this channel' });
  await expect(current).toHaveAttribute('aria-checked', 'true');
  await current.click();
  await expect(panel).toBeHidden();
  await expect(more).toBeFocused();

  // A panel opened from its button, the head too narrow for buttons beside it: Escape brings the focus back to that button.
  await open(1100);
  await pins.click();
  const pinned = page.getByRole('complementary', { name: /Pinned/ });
  await expect(pinned).toBeVisible();
  await expect(more).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pinned).toBeHidden();
  await expect(pins).toBeFocused();
});

/** The head's two languages, and the words its views say the count beside. */
const LANGUAGES = { en: 'Open questions', tr: 'Açık sorular' } as const;
/** None, one, and a count of two figures: each makes the track wider. */
const COUNTS = [0, 1, 12];
/** The window's widths walked; the head folds between 1055 and 1056. */
const WIDTHS = [900, 975, 976, 1000, 1055, 1056, 1200];
/** The head's inset after its last button. */
const INSET_PX = 16;

for (const [locale, questions] of Object.entries(LANGUAGES)) {
  test(`nothing runs past the head in ${locale}, however many questions are open`, async ({
    newcomer,
    page: project,
  }) => {
    test.skip(isNarrow(project), 'a narrow window’s head has its own form');
    test.slow();
    const viewer = await newcomer(`head-ends-${locale}`);
    const workspace = await workspaceFor(viewer);
    const page = await viewer.page();
    await skipReleaseNotes(page.context());
    await page.addInitScript((value) => {
      localStorage.setItem('purlay.locale', value);
    }, locale);
    const head = page.getByRole('main').locator('header');
    for (const count of COUNTS) {
      const channel = await viewer.api.post<{ id: string }>(
        `/api/workspaces/${workspace.id}/channels`,
        { name: `mobil-uygulama-${String(count)}`, type: 'public' },
      );
      for (let asked = 1; asked <= count; asked++) {
        const question = await viewer.api.say(channel.id, `soru ${String(asked)}?`);
        await viewer.api.put(`/api/messages/${question.id}/knowledge`, {
          version: 0,
          isQuestion: true,
          assigneeId: null,
          acceptedAnswerId: null,
          decisionNote: '',
          decisionUrl: null,
        });
      }
      const link = count === 0 ? questions : `${questions} ${String(count)}`;
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
        await expect(head.getByRole('link', { name: link, exact: true })).toBeVisible();
        const ends = await head.evaluate((element, inset) => {
          const edge = element.getBoundingClientRect().right - inset;
          const drawn = [...element.querySelectorAll('button')].filter(
            (button) => button.getClientRects().length > 0,
          );
          return {
            past: Math.max(...drawn.map((button) => button.getBoundingClientRect().right - edge)),
            over: element.scrollWidth - element.clientWidth,
          };
        }, INSET_PX);
        const at = `${String(count)} at ${String(width)}`;
        expect.soft(ends.past, `past the edge: ${at}`).toBeLessThanOrEqual(0);
        expect.soft(ends.over, `overflow: ${at}`).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('closing what stood beside the head draws it unfolded from the first frame, the focus going straight home', async ({
  newcomer,
  page: project,
}) => {
  test.skip(isNarrow(project), 'a narrow window’s head has its own form');
  const viewer = await newcomer('head-closes');
  const workspace = await workspaceFor(viewer);
  const channel = await viewer.api.post<{ id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: 'mobil-uygulama', type: 'public' },
  );
  const asked = await viewer.api.say(channel.id, 'Yayın tarihi belli mi?');
  await viewer.api.put(`/api/messages/${asked.id}/knowledge`, {
    version: 0,
    isQuestion: true,
    assigneeId: null,
    acceptedAnswerId: null,
    decisionNote: '',
    decisionUrl: null,
  });
  const page = await viewer.page();
  await skipReleaseNotes(page.context());
  const head = page.getByRole('main').locator('header');
  const files = head.getByRole('button', { name: 'Files in this channel' });
  const message = page.locator('[data-message-row]').filter({ hasText: 'Yayın tarihi' });
  const beside = [
    {
      open: (): Promise<void> => files.click(),
      close: page.getByRole('button', { name: 'Close files' }),
    },
    {
      open: (): Promise<void> => message.getByRole('button', { name: /Show thread/ }).click(),
      close: page.getByRole('button', { name: 'Close thread' }),
    },
  ];

  for (const width of [1200, 1440]) {
    for (const { open, close } of beside) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
      await shellReady(page);
      await expect(message).toBeVisible();
      await open();
      await expect(close).toBeVisible();
      // What the page draws and focuses from here, frame by frame and focus by focus.
      const seen = await page.evaluateHandle(() => {
        const record = { frames: 0, folded: 0, focused: [] as string[] };
        document.addEventListener('focusin', (event) => {
          if (event.target instanceof Element)
            record.focused.push(event.target.getAttribute('aria-label') ?? '');
        });
        const frame = (): void => {
          record.frames += 1;
          if (document.querySelector('main header [data-folded]') !== null) record.folded += 1;
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
        return record;
      });
      await close.click();
      await expect(close).toBeHidden();
      await page.evaluate(
        () =>
          new Promise<void>((done) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                done();
              });
            });
          }),
      );
      const record = await seen.jsonValue();
      const at = `at ${String(width)}: ${record.focused.join(' > ')}`;
      expect(record.frames, at).toBeGreaterThan(0);
      expect.soft(record.folded, `folded frames ${at}`).toBe(0);
      expect.soft(record.focused, `focus ${at}`).not.toContain('Channel menu');
    }
  }
});
