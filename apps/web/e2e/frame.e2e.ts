/**
 * The frame every screen sits in: the skip link, focus that follows a navigation, a page
 * that is not found, the gallery in both themes, theme and language that stick and never
 * flash. What the people who use a keyboard and a screen reader get from a single-page
 * application the browser no longer provides on its own.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, focused, tabTo, test, type Persona } from './fixtures';
import { onEngine, shellReady, uniqueName, WEBKIT_TAB } from './support';
import { STILL } from '../screenshot-tolerance';

interface Said {
  readonly who: Persona;
  readonly text: string;
}

interface SeededStep extends Said {
  readonly reactions?: readonly { readonly emoji: string; readonly by: readonly Persona[] }[];
  readonly replies?: readonly Said[];
  readonly resolvedBy?: Persona;
}

/** What the seed says in `#api` (`apps/api/src/cli/demo-script.ts`), asked of it: this project does not import the API's. */
const seededApiChannel = (): readonly SeededStep[] =>
  JSON.parse(
    execFileSync(
      'bun',
      [
        '--no-env-file',
        '-e',
        "import { apiChannel } from './apps/api/src/cli/demo-script.ts'; console.log(JSON.stringify(apiChannel()))",
      ],
      { cwd: join(import.meta.dirname, '../../..'), encoding: 'utf8' },
    ),
  ) as readonly SeededStep[];

test.describe('the keyboard', () => {
  test('the first Tab finds the skip link, and following it moves focus to main', async ({
    page,
  }) => {
    test.skip(onEngine(test.info(), 'webkit'), WEBKIT_TAB);
    // A page that takes no focus for itself, as the sign-in card's address does.
    await page.goto('/nowhere');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    // It holds no conversation: the link says it skips to the content (a channel's says conversation).
    expect(await focused(page)).toContain('Skip to the content');
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('every control on the sign-in screen is reachable by Tab, in a handful of presses', async ({
    page,
  }) => {
    test.skip(onEngine(test.info(), 'webkit'), WEBKIT_TAB);
    await page.goto('/sign-in');
    // Focus starts in the address, and the password leads, so the GitHub link is behind the form: the password, its
    // Show, Sign in and the link by email are the presses before it.
    const presses = await tabTo(page, page.getByRole('link', { name: 'Continue with GitHub' }));
    expect(presses).toBeLessThanOrEqual(6);
  });

  test('a navigation moves focus to the new page, not to where the old link was', async ({
    page,
  }) => {
    await page.goto('/nowhere');
    await page.getByRole('link', { name: 'Go to your start page' }).click();
    // `/` asks who is signed in, finds nobody, and goes to sign-in: three steps, one focus.
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Purlay' })).toBeVisible();
    // A wide window keeps the focus the card's address took; a narrow one starts at the page, with no keyboard over it (#697).
    const narrow = (page.viewportSize()?.width ?? 0) < 900;
    await expect(
      narrow ? page.locator('#main') : page.getByRole('textbox', { name: 'Email address' }),
    ).toBeFocused();
  });
});

test('the page is served with the opener policy to every engine but WebKit (D-513)', async ({
  request,
}) => {
  const page = await request.get('/sign-in');
  expect(page.headers()['cross-origin-opener-policy']).toBe(
    onEngine(test.info(), 'webkit') ? undefined : 'same-origin',
  );
});

test.describe('an address that leads nowhere', () => {
  test('says so, offers the way home, and is clean and unchanged @look', async ({
    page,
    expectNoAxe,
  }) => {
    await page.goto('/nowhere');
    await expect(page.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeVisible();
    await expectNoAxe();
    await expect(page).toHaveScreenshot('not-found.png', STILL);
  });
});

test.describe('the gallery', () => {
  test('shows every primitive in every theme at once, and is clean in this one @look', async ({
    page,
    expectNoAxe,
  }) => {
    await page.goto('/__gallery');
    await expect(page.getByRole('heading', { level: 1, name: 'Gallery' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Dark' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Light' })).toBeVisible();
    await expectNoAxe();
    await expect(page).toHaveScreenshot('gallery.png', { ...STILL, fullPage: true });
  });
});

test.describe('the theme', () => {
  const expected = (project: string): 'dark' | 'light' =>
    project.includes('light') ? 'light' : 'dark';

  test("is the operating system's until chosen, and is set before the first paint — no flash", async ({
    page,
  }, info) => {
    test.skip(
      onEngine(test.info(), 'webkit', 'firefox'),
      'only Chromium reports a first-paint performance entry (docs/spikes/cross-browser.md)',
    );
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-paint') {
            (window as unknown as Record<string, string>)['__themeAtFirstPaint'] =
              document.documentElement.getAttribute('data-theme') ?? 'none';
          }
        }
      }).observe({ type: 'paint', buffered: true });
    });
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const atPaint = await page.evaluate(
      () => (window as unknown as Record<string, string>)['__themeAtFirstPaint'],
    );
    expect(atPaint).toBe(expected(info.project.name));
  });

  test('a choice is kept across a reload and wins over the operating system', async ({
    page,
  }, info) => {
    const other = expected(info.project.name) === 'dark' ? 'light' : 'dark';
    await page.goto('/__gallery');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitemradio', { name: other === 'dark' ? 'Dark' : 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    expect(await page.evaluate(() => localStorage.getItem('purlay.theme'))).toBe(other);
  });
});

test.describe('Midnight (D-184)', () => {
  test('is chosen in the menu, is kept across a reload without a black flash, and is a dark scheme for the platform @look', async ({
    page,
  }) => {
    await page.goto('/__gallery');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitemradio', { name: 'Midnight' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight');
    expect(await page.evaluate(() => localStorage.getItem('purlay.theme'))).toBe('midnight');
    // Not the black dark theme's content colour, and told to the platform as dark.
    const drawn = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return { surface: style.getPropertyValue('--surface-100').trim(), scheme: style.colorScheme };
    });
    expect(drawn.surface).toBe('#1a1a34');
    expect(drawn.scheme).toBe('dark');
  });
});

test.describe('the language', () => {
  test('switches to Turkish, says so in the document, and keeps it across a reload', async ({
    page,
  }) => {
    await page.goto('/__gallery');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('menuitemradio', { name: 'Türkçe' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Sign in to Purlay');
  });
});

test.describe('the frame never scrolls the page', () => {
  // The projects and the conversation it makes are written by people of its own.
  test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

  test('at a laptop’s and a phone’s height, with more projects than the sidebar shows, only the regions inside scroll', async ({
    page,
    signIn,
    api,
    tenant,
    room,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    // Enough projects that the sidebar's list runs past the bottom of a 700 px window: its hidden words (a project's health
    // said to a screen reader) once stretched the document below the frame (QC m3e B1). Made one after another: sixteen at
    // once could outrun the projects module's share of the database on a loaded runner, which answers 503 by design (#2159).
    const made: { readonly id: string }[] = [];
    for (let at = 0; at < 16; at += 1) {
      made.push(
        await owner.post<{ readonly id: string }>(
          `/api/workspaces/${tenant.workspaceId}/projects`,
          {
            templateId: 'simple-list',
            name: uniqueName(`Çerçeve ${String(at + 1)}`),
            key: `F${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
          },
        ),
      );
    }
    const project = `/w/${tenant.slug}/projects/p/${made[0]?.id ?? ''}`;
    // The seeded `#api` conversation, said again in a channel of these people's: as long, and with the same kinds of content.
    const channel = await room({ members: ['dogancan', 'alice', 'bob', 'carol'] });
    const handle = `@${tenant.usernames.dogancan}`;
    const say = async (who: Persona, text: string, parentId?: string): Promise<string> =>
      (
        await api(who).say(channel.id, text.replaceAll('@dogancan', handle), {
          ...(parentId === undefined ? {} : { parentId }),
        })
      ).id;
    for (const step of seededApiChannel()) {
      const id = await say(step.who, step.text);
      for (const { emoji, by } of step.reactions ?? []) {
        for (const who of by) await api(who).react(id, emoji);
      }
      for (const reply of step.replies ?? []) await say(reply.who, reply.text, id);
      if (step.resolvedBy !== undefined) await api(step.resolvedBy).resolve(id);
    }
    const places = [
      `/w/${tenant.slug}/projects`,
      project,
      `${project}?view=board`,
      `/w/${tenant.slug}/settings/profile`,
      channel.path,
    ];
    await signIn();
    for (const viewport of [
      { width: 1440, height: 700 },
      { width: 1440, height: 800 },
      { width: 390, height: 600 },
    ]) {
      await page.setViewportSize(viewport);
      for (const place of places) {
        await page.goto(place);
        await shellReady(page);
        await expect(page.getByRole('main')).toBeVisible();
        const frame = await page.evaluate(() => ({
          scrolls: document.documentElement.scrollHeight,
          shows: document.documentElement.clientHeight,
        }));
        expect(
          frame.scrolls,
          `${place} at ${String(viewport.width)}×${String(viewport.height)}`,
        ).toBe(frame.shows);
      }
    }
  });
});
