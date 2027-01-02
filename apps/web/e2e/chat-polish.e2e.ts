/**
 * The small defects the UI round found in chat (#3033): what only a laid-out page can say.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { rowWith, shellReady } from './support';

test.use({ ownPeople: { others: ['bob', 'carol'], per: 'file' } });

const PHONE = { width: 390, height: 844 } as const;
const PARAGRAPH = Array.from({ length: 12 }, () => 'a long paragraph that has to wrap').join(' ');

const open = async (page: Page, path: string): Promise<void> => {
  await page.goto(path);
  await shellReady(page);
};

/** The composer's formatted editor, once its code has arrived: until then a plain box stands in for it. */
const writingBox = async (within: Page | Locator, name: RegExp): Promise<Locator> => {
  const box = within.getByRole('textbox', { name });
  await expect(box).toHaveAttribute('contenteditable', 'true');
  return box;
};

// The formatted editor, which a person writes in unless they chose Markdown; the suite's own choice is Markdown.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('purlay.composerSource', 'false');
  });
});

test('a numbered list from ten on keeps every digit in sight @look', async ({
  page,
  signIn,
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'carol'] });
  await api('carol').say(made.id, '9. nine\n10. ten\n11. eleven');
  await signIn();
  await open(page, made.path);
  const list = page.locator('[data-message-body] ol');
  await expect(list.locator('li')).toHaveCount(3);
  // The marker is drawn left of its item, in the list's padding; the body clips what reaches further.
  const spare = await list.evaluate((node) => {
    // A marker's digits are tabular, as the browser styles `::marker`.
    const marker = document.createElement('span');
    marker.textContent = '10. ';
    marker.style.cssText = 'position:absolute;white-space:pre;font-variant-numeric:tabular-nums';
    node.append(marker);
    const width = marker.getBoundingClientRect().width;
    marker.remove();
    return Number.parseFloat(getComputedStyle(node).paddingLeft) - width;
  });
  expect(spare).toBeGreaterThanOrEqual(0);
});

for (const typed of ['', 'half a reply']) {
  test(`Escape in a thread’s reply box holding “${typed}” closes the thread, the focus on its question`, async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await room({ members: ['dogancan', 'carol'] });
    const root = await api('carol').say(made.id, `question ${made.name}`);
    await signIn();
    await open(page, `${made.path}?thread=${root.id}`);
    const panel = page.locator(`[data-thread-root="${root.id}"]`);
    const box = await writingBox(panel, /^Message a thread in/);
    await box.click();
    if (typed !== '') await box.pressSequentially(typed);
    await expect(box).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(rowWith(page, `question ${made.name}`)).toBeFocused();
  });
}

test('Escape closes the reply box’s list of people first, and the thread stays', async ({
  page,
  signIn,
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'carol'] });
  const root = await api('carol').say(made.id, `question ${made.name}`);
  await signIn();
  await open(page, `${made.path}?thread=${root.id}`);
  const panel = page.locator(`[data-thread-root="${root.id}"]`);
  const box = await writingBox(panel, /^Message a thread in/);
  await box.click();
  await box.pressSequentially('@car');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(box).toBeFocused();
});

/** How high the field is, against what its words take and one of their lines. */
const sizeOf = (field: Locator): Promise<{ height: number; words: number; line: number }> =>
  field.evaluate((node) => ({
    height: node.clientHeight,
    words: node.scrollHeight,
    line: Number.parseFloat(getComputedStyle(node).lineHeight),
  }));

test('a message being edited shows its wrapped lines, up to eight of them @look', async ({
  page,
  signIn,
  room,
  api,
}) => {
  await page.setViewportSize(PHONE);
  const made = await room({ members: ['dogancan', 'carol'] });
  await api('dogancan').say(made.id, PARAGRAPH);
  await signIn();
  await open(page, made.path);
  await expect(rowWith(page, 'a long paragraph')).toBeVisible();
  await (await writingBox(page, /^Message /)).press('ArrowUp');
  const field = page.getByRole('textbox', { name: 'Edit your message' });
  await expect(field).toBeFocused();
  const long = await sizeOf(field);
  expect(long.words).toBeGreaterThan(long.height);
  expect(long.height).toBeGreaterThan(7 * long.line);
  expect(long.height).toBeLessThanOrEqual(9 * long.line);

  await field.fill('one line\nand a second\nand a third\nand a fourth');
  const four = await sizeOf(field);
  expect(four.words).toBeLessThanOrEqual(four.height);
  await field.fill('short');
  const short = await sizeOf(field);
  expect(short.height).toBeLessThan(four.height);
  expect(short.height).toBeGreaterThanOrEqual(2 * short.line);
});

test('a copy the browser refused is said with the sign of an error', async ({
  page,
  signIn,
  room,
  api,
}) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = (): Promise<never> => Promise.reject(new Error('refused'));
  });
  const made = await room({ members: ['dogancan', 'carol'] });
  await api('carol').say(made.id, `copy me ${made.name}`);
  await signIn();
  await open(page, made.path);
  const row = rowWith(page, `copy me ${made.name}`);
  await row.hover();
  await row.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Copy text' }).click();
  const notice = page.getByRole('status').filter({ hasText: 'Couldn’t copy' });
  await expect(notice.locator('.text-toast-danger svg')).toBeVisible();
});

test('an act chosen with the mouse leaves the focus on its message, with no ring', async ({
  page,
  signIn,
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'carol'] });
  for (const n of [1, 2, 3, 4, 5, 6]) await api('carol').say(made.id, `before ${String(n)}`);
  await api('carol').say(made.id, `pin me ${made.name}`);
  await signIn();
  await open(page, made.path);
  const row = rowWith(page, `pin me ${made.name}`);
  await row.hover();
  await row.getByRole('button', { name: 'More' }).click();
  // The menu opens upward, so the pointer is left over an earlier message when it closes.
  await page.getByRole('menuitem', { name: 'Pin' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(row).toBeFocused();
  expect(await row.evaluate((node) => node.matches(':focus-visible'))).toBe(false);
});

test('the Follow button of a thread is drawn in another ink while one follows @look', async ({
  page,
  signIn,
  room,
  api,
}) => {
  const made = await room({ members: ['dogancan', 'carol'] });
  const root = await api('carol').say(made.id, `question ${made.name}`);
  await signIn();
  await open(page, `${made.path}?thread=${root.id}`);
  const follow = page.getByRole('button', { name: 'Follow' });
  const ink = (): Promise<string> => follow.evaluate((node) => getComputedStyle(node).color);
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await expect(follow).toBeEnabled();
  const off = await ink();
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  // Away from it: a pointer over a button has an ink of its own.
  await page.mouse.move(0, 0);
  await expect.poll(ink).not.toBe(off);
});

/** How many pixels of a line down through the middle of the control press it, however it is drawn. */
const takesAFinger = async (control: Locator): Promise<void> => {
  await control.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        control.evaluate((node) => {
          const box = node.getBoundingClientRect();
          const across = box.left + box.width / 2;
          const middle = Math.round(box.top + box.height / 2);
          let pressed = 0;
          for (let y = middle - 44; y <= middle + 44; y++) {
            if (node.contains(document.elementFromPoint(across, y + 0.5))) pressed++;
          }
          return pressed;
        }),
      { message: String(control) },
    )
    .toBeGreaterThanOrEqual(44);
};

test.describe('under a finger', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('the small controls of a channel and a search take 44 px of height', async ({
    page,
    signIn,
    room,
    api,
    tenant,
  }) => {
    const made = await room({ members: ['dogancan', 'carol'] });
    const root = await api('carol').say(made.id, `question ${made.name}`);
    await api('carol').say(made.id, 'an answer', { parentId: root.id });
    await api('carol').say(made.id, '```ts\nconst answer = 42;\n```');
    await api('carol').say(made.id, 'and a line under it');
    await signIn();
    await open(page, made.path);
    for (const name of ['Add a bookmark', 'Wrap lines', 'Copy code', /Show thread/]) {
      await takesAFinger(page.getByRole('button', { name }));
    }
    await open(page, `/w/${tenant.slug}/search`);
    await takesAFinger(page.getByRole('button', { name: 'Saved searches' }));
  });
});
