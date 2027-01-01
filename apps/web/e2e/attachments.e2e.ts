/**
 * An attachment, the whole way (#387, D-109, D-117): picked in one browser, uploaded with its progress,
 * sent with the words, and seen as an image by the other person — through the real API, its edge, its
 * re-encoding and the directory store the harness runs on.
 */
import type { Locator, Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';
import { expect, test } from './fixtures';
import { openPanel, rowWith } from './support';

/** A 2×2 PNG, red and blue: small, and a real image the API decodes and re-encodes. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('an attachment', () => {
  test('picked, uploaded, sent with the words, and seen by the other person as an image', async ({
    page,
    signIn,
    room,
    asPerson,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'send me the diagram' }] });
    await signIn();
    await page.goto(made.path);
    const composer = page.getByRole('textbox', { name: `Message ${made.name}` });
    await expect(composer).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles({
      name: 'diagram.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    const files = page.getByRole('list', { name: 'Files' });
    await expect(files.getByText('diagram.png')).toBeVisible();
    // Landed: the chip says its stored size rather than that it is uploading.
    await expect(files.getByText(/Uploading/)).toHaveCount(0);
    // And it is seen, small, before it is sent.
    await expect
      .poll(() =>
        files.locator('img').evaluate((element: HTMLImageElement) => element.naturalWidth),
      )
      .toBeGreaterThan(0);

    await composer.fill('here it is');
    await composer.press('Enter');
    await expect(
      rowWith(page, 'here it is').getByRole('img', { name: 'diagram.png' }),
    ).toBeVisible();

    const alice = await asPerson('alice');
    await alice.goto(made.path);
    const image = rowWith(alice, 'here it is').getByRole('img', { name: 'diagram.png' });
    await expect(image).toBeVisible();
    // Drawn from the API's own re-encoding, never a public address.
    expect(await image.getAttribute('src')).toMatch(/^\/api\/attachments\/[0-9a-f-]+\/thumbnail$/);
    // Decoded, not only laid out: visible is true of an image whose bytes are still on their way,
    // and read at once its width was sometimes still 0 under the full suite's load (#347).
    await expect
      .poll(async () => await image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
  });

  test('a file with no words enables Send and is downloaded unchanged by the other person', async ({
    page,
    signIn,
    room,
    asPerson,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'send just the file' }] });
    await signIn();
    await page.goto(made.path);
    await expect(page.getByRole('textbox', { name: `Message ${made.name}` })).toBeVisible();
    const bytes = Buffer.from('Türkçe dosya içeriği: ğışöçü.\n');
    const name = 'denetim-ğış.txt';
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name, mimeType: 'text/plain', buffer: bytes });
    const files = page.getByRole('list', { name: 'Files to send' });
    await expect(files.getByText(name)).toBeVisible();
    await expect(files.getByText(/Uploading/)).toHaveCount(0);
    const send = page.getByRole('button', { name: 'Send', exact: true });
    await expect(send).toBeEnabled();
    await send.click();
    await expect(files).toHaveCount(0);
    await expect(send).toBeDisabled();

    const alice = await asPerson('alice');
    await alice.goto(made.path);
    const download = alice.getByRole('link', { name: `Download ${name}` });
    await expect(download).toBeVisible();
    const href = await download.getAttribute('href');
    if (href === null) throw new Error('the file has no download URL');
    const response = await alice.request.get(href);
    expect(response.ok()).toBe(true);
    expect(await response.body()).toEqual(bytes);
  });

  test('a thumbnail opens the image viewer over the window, and Esc gives the feed back (D-159)', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'what does it look like' }] });
    await signIn();
    await page.goto(made.path);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'diagram.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    const files = page.getByRole('list', { name: 'Files' });
    await expect(files.getByText('diagram.png')).toBeVisible();
    await expect(files.getByText(/Uploading/)).toHaveCount(0);
    const composer = page.getByRole('textbox', { name: `Message ${made.name}` });
    await composer.fill('like this');
    await composer.press('Enter');

    const thumbnail = rowWith(page, 'like this').getByRole('link', { name: 'Open diagram.png' });
    await thumbnail.click();
    const viewer = page.getByRole('dialog', { name: 'diagram.png' });
    await expect(viewer).toBeVisible();
    // The full image, from the API, decoded in place: not a new tab.
    const full = viewer.getByRole('img', { name: 'diagram.png' });
    await expect
      .poll(async () => await full.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    expect(await full.getAttribute('src')).toMatch(/^\/api\/attachments\/[0-9a-f-]+$/);
    await expect(viewer.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'download',
      'diagram.png',
    );
    expect(page.context().pages()).toHaveLength(1);

    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(thumbnail).toBeFocused();
  });

  test('shared by one person, it appears in the other’s Files panel as it arrives (D-129)', async ({
    page,
    signIn,
    room,
    asPerson,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'the files are coming' }] });
    await signIn();
    await page.goto(made.path);
    await openPanel(page, 'Files in this channel');
    const panel = page.getByRole('complementary', { name: /^Files/ });
    await expect(panel.getByRole('heading', { name: 'No files yet' })).toBeVisible();

    const alice = await asPerson('alice');
    await alice.goto(made.path);
    await alice.locator('input[type="file"]').setInputFiles({
      name: 'diagram.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    const sending = alice.getByRole('list', { name: 'Files to send' });
    await expect(sending.getByText('diagram.png')).toBeVisible();
    await expect(sending.getByText(/Uploading/)).toHaveCount(0);
    const composer = alice.getByRole('textbox', { name: `Message ${made.name}` });
    await composer.fill('the diagram');
    await composer.press('Enter');

    // Told by the socket, read again: no reload on this side.
    await expect(panel.getByRole('link', { name: 'Open diagram.png' })).toBeVisible();
    await expect(panel.getByText('alice', { exact: false }).first()).toBeVisible();
  });
});

test.describe('a Markdown file’s preview (D-259)', () => {
  test('opens in its own box: the page keeps its place, and Source shows the words as written', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({
      messages: Array.from({ length: 30 }, (_, index) => ({
        by: 'alice' as const,
        text: `earlier message ${String(index)}`,
      })),
    });
    await signIn();
    await page.goto(made.path);
    const composer = page.getByRole('textbox', { name: `Message ${made.name}` });
    // A note of many links: each one has an announcement for a screen reader drawn out of the flow, and
    // those once escaped the preview's box and made the feed thousands of pixels tall.
    const note = `# Notes\n${Array.from({ length: 150 }, (_, index) => `- [item ${String(index)}](https://example.com/${String(index)})`).join('\n')}\n`;
    await page.locator('input[type="file"]').setInputFiles({
      name: 'notes.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(note),
    });
    await expect(page.getByRole('list', { name: 'Files' }).getByText('notes.md')).toBeVisible();
    await composer.fill('the notes');
    await composer.press('Enter');
    const row = rowWith(page, 'the notes');
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Preview notes.md' }).click();
    const drawn = row.getByRole('region', { name: 'Preview of the md block' });
    await expect(drawn).toBeVisible();
    // The control that opened it, and the box, are still on the screen: the feed did not jump away.
    await expect(row.getByRole('button', { name: 'Source' })).toBeInViewport();
    await expect(drawn).toBeInViewport();
    const box = await drawn.boundingBox();
    expect(box?.height ?? 0).toBeLessThan(500);

    await row.getByRole('button', { name: 'Source' }).click();
    await expect(row.locator('pre')).toContainText('# Notes');
    await expect(row.locator('pre')).toContainText('- [item 0](https://example.com/0)');
  });
});

const chunk = (type: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const frame = Buffer.alloc(8);
  frame.writeUInt32BE(data.length, 0);
  frame.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)]);
};

/** A plain blue picture of the given size, larger than the box the feed draws it in. */
const picture = (width: number, height: number): Buffer => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.alloc(1 + width * 3, Buffer.from([37, 99, 235]));
  line[0] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const WIDE = [1200, 600] as const;
const TALL = [600, 1200] as const;

const send = async (
  page: Page,
  words: string,
  shapes: readonly (readonly [number, number])[],
): Promise<Locator> => {
  await page.locator('input[type="file"]').setInputFiles(
    shapes.map(([width, height], index) => ({
      name: `resim-${String(index + 1)}.png`,
      mimeType: 'image/png',
      buffer: picture(width, height),
    })),
  );
  const chosen = page.getByRole('list', { name: 'Files to send' });
  await expect(chosen.getByRole('listitem')).toHaveCount(shapes.length);
  await expect(chosen.getByText(/Uploading/)).toHaveCount(0);
  const composer = page.getByRole('textbox', { name: /^Message / });
  await composer.fill(words);
  await composer.press('Enter');
  const row = rowWith(page, words);
  await expect(row.getByRole('link', { name: /^Open resim-/ })).toHaveCount(shapes.length);
  await expect
    .poll(
      async () =>
        await row
          .getByRole('img')
          .evaluateAll((images: HTMLImageElement[]) =>
            images.every((image) => image.naturalWidth > 0),
          ),
    )
    .toBe(true);
  return row;
};

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const boxesOf = async (row: Locator): Promise<readonly Box[]> =>
  await row.getByRole('link', { name: /^Open resim-/ }).evaluateAll((links) =>
    links.map((link) => {
      const { x, y, width, height } = link.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );

/** Each picture is 8 from the one before it: beside it, or under the tallest of the line above. */
const gapsOf = (boxes: readonly Box[]): readonly number[] => {
  let lineBottom = 0;
  return boxes.flatMap((box, index) => {
    const before = boxes[index - 1];
    const beside = before !== undefined && Math.abs(before.y - box.y) < 1;
    const gap =
      before === undefined
        ? []
        : [Math.round(beside ? box.x - before.x - before.width : box.y - lineBottom)];
    lineBottom = beside ? Math.max(lineBottom, box.y + box.height) : box.y + box.height;
    return gap;
  });
};

test.describe('a message’s pictures', () => {
  test('stand 8 apart, and no nearer or farther once they have loaded', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'send me the screens' }] });
    await signIn();
    await page.goto(made.path);
    const sets = {
      'iki resim': [WIDE, WIDE],
      'üç resim': [WIDE, WIDE, WIDE],
      'karışık resim': [TALL, WIDE, TALL],
    } as const;
    for (const [words, shapes] of Object.entries(sets)) {
      const row = await send(page, words, shapes);
      expect(gapsOf(await boxesOf(row)), words).toEqual(shapes.slice(1).map(() => 8));
    }
    // Held back: the boxes are the same before a single thumbnail has arrived.
    await page.route('**/api/attachments/*/thumbnail', () => undefined);
    await page.reload();
    const row = rowWith(page, 'karışık resim');
    await expect(row.getByRole('link', { name: /^Open resim-/ })).toHaveCount(3);
    expect(gapsOf(await boxesOf(row))).toEqual([8, 8]);
  });

  test('has the whole width of a phone in the viewer, the arrows clear of it', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ messages: [{ by: 'alice', text: 'send me the screens' }] });
    await signIn();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(made.path);
    const row = await send(page, 'iki resim', [WIDE, WIDE]);
    await row
      .getByRole('link', { name: /^Open resim-/ })
      .first()
      .click();
    const viewer = page.getByRole('dialog', { name: /^resim-/ });
    const drawn = await viewer.getByRole('img', { name: /^resim-/ }).boundingBox();
    const next = await viewer.getByRole('button', { name: 'Next image' }).boundingBox();
    expect(drawn?.width).toBeGreaterThanOrEqual(389);
    expect(next?.y).toBeGreaterThanOrEqual((drawn?.y ?? 0) + (drawn?.height ?? 0));
    expect(Math.min(next?.width ?? 0, next?.height ?? 0)).toBeGreaterThanOrEqual(44);
  });
});
