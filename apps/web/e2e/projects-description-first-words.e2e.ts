/**
 * What a person writes in an item's description from the moment they reach it, before its editor's code has come (D-384): the
 * words, a composition and a paste are kept, none of them is a command of the screen, and the caret is where they pressed.
 */
import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { uniqueName, type ApiClient, type Tenant } from './support';

test.use({ ownPeople: { per: 'file' } });

/** Letters the screen reads as commands outside a field, and a last space the Markdown alone could not hold. */
const FIRST = 'null iğne * çöğüş ';
const NEXT = 've şart';
/** Both, as the Markdown that is stored: the star is a letter. */
const STORED = 'null iğne \\* çöğüş ve şart';

interface Opened {
  readonly panel: Locator;
  readonly description: Locator;
  readonly stored: () => Promise<string>;
  /** Lets the editor's code come. */
  readonly codeComes: () => void;
}

/** An item's panel open on a description, the editor's code held back until `codeComes`. */
const openBeforeCode = async (
  page: Page,
  api: (persona: 'dogancan') => ApiClient,
  signIn: () => Promise<void>,
  tenant: Tenant,
  description: { readonly body: string; readonly bodyFormat: 'markdown' | 'plain' } | null,
): Promise<Opened> => {
  const owner = api('dogancan');
  const name = uniqueName('İlk sözler');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Vitrin camı', {
    parentId: made.stages[0]?.id,
  });
  const path = `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`;
  if (description !== null) await owner.patch(path, description);
  const code = Promise.withResolvers<undefined>();
  await page.route(/\/assets\/rich-editor-[^/]*\.js$/, async (route) => {
    await code.promise;
    await route.continue();
  });
  await signIn();
  await page.goto(`${made.path}?item=${task.id}`);
  await projectReady(page, name);
  const panel = page.locator('[data-item-panel]');
  return {
    panel,
    description: panel.getByRole('textbox', { name: 'Description' }),
    stored: async () => (await owner.get<{ body: string }>(path)).body,
    codeComes: (): void => {
      code.resolve(undefined);
    },
  };
};

const formatted = async (description: Locator): Promise<void> => {
  await expect(description).toHaveAttribute('contenteditable', 'true');
  await expect(description).toBeFocused();
};

/** Where the `at`th letter of the description's first words is drawn. */
const letterAt = (description: Locator, at: number): Promise<{ x: number; y: number }> =>
  description.evaluate((element, index) => {
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    if (words === null) throw new Error('no words');
    const letter = document.createRange();
    letter.setStart(words, index);
    letter.setEnd(words, index + 1);
    const box = letter.getBoundingClientRect();
    return { x: box.left + 1, y: box.top + box.height / 2 };
  }, at);

const composing = (page: Page): Promise<CDPSession> => page.context().newCDPSession(page);
const compose = async (session: CDPSession, text: string): Promise<void> => {
  await session.send('Input.imeSetComposition', {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });
};

test.describe('a description written in before its editor has come', () => {
  test('every letter typed is kept, none is a command, and the writing goes on in the editor', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { panel, description, stored, codeComes } = await openBeforeCode(
      page,
      api,
      signIn,
      tenant,
      null,
    );
    await description.click();
    await page.keyboard.type(FIRST);
    await expect(description).toBeFocused();
    codeComes();
    await formatted(description);
    await page.keyboard.type(NEXT);
    await expect(description).toHaveText(FIRST + NEXT);
    await panel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(stored).toBe(STORED);
  });

  test('words composed are kept, and a composition under way as the editor comes is ended by the person, not by the editor', async ({
    page,
    signIn,
    api,
    tenant,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'a composition is made through Chromium’s own protocol');
    const { description, codeComes } = await openBeforeCode(page, api, signIn, tenant, null);
    await description.click();
    const session = await composing(page);
    await compose(session, 'iğ');
    await session.send('Input.insertText', { text: 'iğne ' });
    await compose(session, 'ış');
    const code = page.waitForResponse(/\/assets\/rich-editor-/);
    codeComes();
    // The code has run, and the page has drawn what it makes of it, before the composition goes on.
    await page.evaluate(
      async (address) => {
        await import(address);
        await new Promise((drawn) => {
          requestAnimationFrame(() => requestAnimationFrame(drawn));
        });
      },
      (await code).url(),
    );
    await compose(session, 'ışı');
    await session.send('Input.insertText', { text: 'ışık' });
    await formatted(description);
    await page.keyboard.type(' çöğüş');
    await expect(description).toHaveText('iğne ışık çöğüş');
  });

  test('words pasted are there, as written, after formatted ones', async ({
    page,
    signIn,
    api,
    tenant,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'only Chromium lets a test fill the clipboard');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { description, codeComes } = await openBeforeCode(page, api, signIn, tenant, {
      body: 'önce **kalın** sonra',
      bodyFormat: 'markdown',
    });
    await page.evaluate(() => navigator.clipboard.writeText(' 1 < 2 iğne'));
    await description.click();
    await page.keyboard.press('ControlOrMeta+v');
    codeComes();
    await formatted(description);
    await expect(description).toHaveText('önce kalın sonra 1 < 2 iğne');
    await expect(description.locator('strong')).toHaveText('kalın');
  });
});

for (const bodyFormat of ['markdown', 'plain'] as const)
  for (const code of ['has come', 'is late'] as const)
    test(`a press in the middle of ${bodyFormat} words writes there, when the code ${code}`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      const { description, codeComes } = await openBeforeCode(page, api, signIn, tenant, {
        body: 'önce iğne sonra çöğüş',
        bodyFormat,
      });
      if (code === 'has come') {
        const come = page.waitForResponse(/\/assets\/rich-editor-/);
        codeComes();
        await (await come).finished();
      }
      const { x, y } = await letterAt(description, 'önce iğne '.length);
      await page.mouse.click(x, y);
      await page.keyboard.type('ışık ');
      codeComes();
      await formatted(description);
      await page.keyboard.type('ve ');
      await expect(description).toHaveText('önce iğne ışık ve sonra çöğüş');
    });

test.describe('with a finger', () => {
  test.use({ hasTouch: true });
  test('a tap opens a field to write in at once, so a phone shows its keyboard', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { description, codeComes } = await openBeforeCode(page, api, signIn, tenant, null);
    await description.tap();
    await page.keyboard.type('iğne');
    codeComes();
    await formatted(description);
    await expect(description).toHaveText('iğne');
  });
});

test('the editor is drawn once', async ({ page, signIn, api, tenant }) => {
  const { description, codeComes } = await openBeforeCode(page, api, signIn, tenant, null);
  codeComes();
  await page.evaluate(() => {
    const drawn = document.documentElement.dataset;
    drawn['editors'] = '0';
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes)
          if (node instanceof Element && node.matches('.ProseMirror'))
            drawn['editors'] = String(Number(drawn['editors']) + 1);
    }).observe(document.body, { subtree: true, childList: true });
  });
  await description.click();
  await formatted(description);
  await expect(page.locator('html')).toHaveAttribute('data-editors', '1');
});
