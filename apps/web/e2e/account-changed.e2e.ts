/**
 * A change says whose page made it (D-82). The browser's tabs share one cookie: when somebody else has signed in in another
 * tab, what this one still asks for is refused, not taken as theirs, and the page becomes the other account's.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { rowWith, shellReady } from './support';

/** The answer to the next change whose address matches, whatever it is. */
const answerTo = async (
  page: Page,
  address: RegExp,
  change: () => Promise<void>,
): Promise<number> => {
  const answered = page.waitForResponse(
    (response) => response.request().method() !== 'GET' && address.test(response.url()),
  );
  await change();
  return (await answered).status();
};

test.describe('after somebody else signed in in another tab', () => {
  const becomesTheirs = async (page: Page): Promise<void> => {
    await expect(page.getByRole('button', { name: /^Account: Alice/ })).toBeVisible();
  };

  test('a message is not scheduled as theirs', async ({ page, signIn, room, api }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    const words = `yarın için ${crypto.randomUUID().slice(0, 6)}`;
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await page.getByRole('textbox', { name: `Message ${made.name}` }).fill(words);
    await signIn('alice');
    const status = await answerTo(page, /\/scheduled\//, async () => {
      await page.getByRole('button', { name: 'Send later' }).click();
      await page.getByRole('menuitem', { name: 'Tomorrow at 09:00' }).click();
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
    const { memberships } = await api('alice').get<{
      memberships: { workspace: { id: string; slug: string } }[];
    }>('/api/me');
    const slug = /\/w\/([^/]+)\//.exec(made.path)?.[1];
    const workspace = memberships.find((member) => member.workspace.slug === slug)?.workspace.id;
    const held = await api('alice').get<{ content: string }[]>(
      `/api/workspaces/${String(workspace)}/scheduled`,
    );
    expect(held.filter(({ content }) => content === words)).toEqual([]);
  });

  test('a file is not uploaded as theirs', async ({ page, signIn, room }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await signIn('alice');
    const status = await answerTo(page, /\/uploads\?/, async () => {
      await page.locator('input[type="file"]').setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Türkçe içerik'),
      });
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
  });

  test('a message is not saved as theirs', async ({ page, signIn, room }) => {
    const made = await room({
      members: ['dogancan', 'alice'],
      messages: [{ by: 'alice', text: 'worth keeping' }],
    });
    await signIn();
    await page.goto(made.path);
    const row = rowWith(page, 'worth keeping');
    await expect(row).toBeVisible();
    await signIn('alice');
    await row.hover();
    const status = await answerTo(page, /\/api\//, async () => {
      await row.getByRole('button', { name: 'Save for later' }).click();
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
  });
});
