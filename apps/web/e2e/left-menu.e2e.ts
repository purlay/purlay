/**
 * The left menu (left menu v1, D-376), through the real server: a project opens its own sidebar level (back row, header that
 * switches project, its pages), the route decides the level (a reload and `?view=board` keep it), Back is a peek that keeps the
 * page, the switcher finds a project the person's language's way and keeps the page, each level is one Tab stop walked with the
 * arrows, the ring sits on the control and is never clipped, the sidebar hides with ⌘\ (Ctrl \) and comes back with the open
 * module's door, the phone's drawer holds the rail and the sidebar in one dialog that Escape closes back to its opener, and chat
 * keeps its own lists. Light and dark, by the run's projects; 1440, 1280 and 390 set inside the tests that measure them.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject, projectReady } from './projects-world';
import {
  isNarrow,
  RING_OFFSET_OF,
  shellReady,
  shellRingOfFocused,
  uniqueName,
  type ShellRing,
} from './support';

const sidebarOf = (page: Page): Locator => page.getByRole('complementary', { name: 'Workspace' });
const levelOf = (page: Page, level: 'root' | 'context'): Locator =>
  page.locator(`[data-nav-level="${level}"]`);

/** The focused element's ring, the stop it is, whether it stands whole (no box and not the window cuts it), and its level's Tab stops. */
const ringOfFocused = async (
  page: Page,
): Promise<(ShellRing & { readonly inside: boolean; readonly tabStops: number }) | null> => {
  const ring = await shellRingOfFocused(page);
  if (ring === null) return null;
  const tabStops = await page.evaluate(() => {
    const level = document.activeElement?.closest('[data-nav-level]') ?? null;
    return level === null
      ? -1
      : [...level.querySelectorAll('[data-rove]')].filter(
          (each) => (each as HTMLElement).tabIndex === 0,
        ).length;
  });
  return { ...ring, inside: ring.cut.length === 0, tabStops };
};

/** The ring is exactly the offset its kind of stop owes (`RING_OFFSET_OF`) and stands whole; a stop outside the navigation fails. */
const expectShellRing = (ring: ShellRing | null, where: string): void => {
  expect(ring, `${where}: something is focused`).not.toBeNull();
  if (ring === null) return;
  const say = `${where}, ${ring.stop} “${ring.name}”`;
  expect(ring.stop, `${say}: in the navigation`).not.toBe('elsewhere');
  if (ring.stop === 'elsewhere') return;
  expect(ring.style, `${say}: its ring`).toBe('solid');
  expect(ring.width, `${say}: its width`).toBe('2px');
  expect(ring.offset, `${say}: its offset`).toBe(RING_OFFSET_OF[ring.stop]);
  expect(ring.cut, `${say}: nothing cuts it`).toEqual([]);
};

const twoProjects = async (
  api: Parameters<typeof makeProject>[0],
  tenant: {
    readonly workspaceId: string;
    readonly slug: string;
    readonly userIds: { readonly dogancan: string };
  },
): Promise<{
  readonly first: { name: string; path: string };
  readonly second: { name: string; path: string };
}> => {
  const workspace = { id: tenant.workspaceId, slug: tenant.slug };
  const first = { name: uniqueName('İzmir deposu'), path: '' };
  const second = { name: uniqueName('Işık bakımı'), path: '' };
  first.path = (
    await makeProject(api, workspace, first.name, { leadId: tenant.userIds.dogancan })
  ).path;
  second.path = (
    await makeProject(api, workspace, second.name, { leadId: tenant.userIds.dogancan })
  ).path;
  return { first, second };
};

test.describe('the left menu on a wide window', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the drawer has its own test');
  });

  test('a project opens its own level; the route keeps it; Back peeks and keeps the page; the switcher keeps the page', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const { first, second } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const sidebar = sidebarOf(page);
    await sidebar.getByRole('link', { name: new RegExp(`^${first.name}`) }).click();
    await projectReady(page, first.name);
    expect(new URL(page.url()).pathname).toBe(first.path);

    // Its level: the back row, the header that switches, its pages; nothing that is not built.
    const context = levelOf(page, 'context');
    await expect(context.getByRole('button', { name: 'Back to all projects' })).toBeVisible();
    await expect(
      context.getByRole('button', { name: new RegExp(`^${first.name}.*, Switch project$`) }),
    ).toBeVisible();
    await expect(context.getByRole('link', { name: 'List' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(sidebar).not.toContainText('Soon');
    await expect(sidebar).not.toContainText('Timeline');
    await expect(levelOf(page, 'root')).toBeHidden();
    // One owner for the views: the head's switch is not drawn beside the sidebar's pages.
    await expect(page.getByRole('main').getByRole('tab', { name: 'Board' })).toBeHidden();
    await expectNoAxe();

    // Board is an address; a reload opens the same level and page.
    await context.getByRole('link', { name: 'Board' }).click();
    await expect(page).toHaveURL(/\?view=board$/);
    await expect(context.getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.reload();
    await shellReady(page);
    await expect(levelOf(page, 'context').getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Back is a peek: the projects again, the open one marked, the page and its address kept.
    const address = page.url();
    await levelOf(page, 'context').getByRole('button', { name: 'Back to all projects' }).click();
    await expect(levelOf(page, 'root')).toBeVisible();
    await expect(levelOf(page, 'context')).toBeHidden();
    expect(page.url()).toBe(address);
    const marked = levelOf(page, 'root').getByRole('link', { name: new RegExp(`^${first.name}`) });
    await expect(marked).toHaveAttribute('aria-current', 'true');
    // Its own row opens its level again over the same page.
    await marked.click();
    await expect(levelOf(page, 'context')).toBeVisible();
    expect(page.url()).toBe(address);

    // The switcher: found the Turkish way (I and ı, İ and i are one letter), the same page kept.
    await levelOf(page, 'context')
      .getByRole('button', { name: new RegExp(`^${first.name}.*, Switch project$`) })
      .click();
    const find = page.getByRole('combobox', { name: 'Find a project' });
    await expect(find).toBeFocused();
    await find.fill(second.name.toLocaleLowerCase('en').replace('ı', 'i'));
    await expect(page.getByRole('option', { name: new RegExp(second.name) })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${second.path}\\?view=board$`));
    await expect(
      levelOf(page, 'context').getByRole('button', {
        name: new RegExp(`^${second.name}.*, Switch project$`),
      }),
    ).toBeFocused();
    // Escape in the switcher closes it alone, focus back on the header.
    await page.keyboard.press('Enter');
    await expect(find).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(find).toBeHidden();
    await expect(
      levelOf(page, 'context').getByRole('button', {
        name: new RegExp(`^${second.name}.*, Switch project$`),
      }),
    ).toBeFocused();
  });

  for (const width of [1440, 1280]) {
    test(`at ${String(width)}: each level is one Tab stop, walked by the arrows, its ring on the control and never cut`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      const { first } = await twoProjects(api('dogancan'), tenant);
      await signIn();
      await page.goto(`/w/${tenant.slug}/projects`);
      await shellReady(page);
      const sidebar = sidebarOf(page);
      // The rail, place by place: each a lone control, its ring on it (offset 0), whole.
      const places = page.getByRole('navigation', { name: 'Places' });
      await places.getByRole('link', { name: 'Chat' }).focus();
      const rail: string[] = [];
      for (let step = 0; step < 20; step++) {
        const stop = await ringOfFocused(page);
        if (stop?.stop !== 'rail') break;
        expectShellRing(stop, `at ${String(width)}, the rail`);
        rail.push(stop.name);
        await page.keyboard.press('Tab');
      }
      expect(rail.length, `the rail's stops: ${rail.join(', ')}`).toBeGreaterThan(3);

      // From the workspace's name: Hide sidebar, New item, then the level, one stop, then out of the sidebar; the head band's
      // controls draw the ring on themselves.
      await sidebar.getByRole('button', { name: /Switch workspace$/ }).focus();
      expectShellRing(await ringOfFocused(page), `at ${String(width)}, the head`);
      const names: string[] = [];
      for (let step = 0; step < 4; step++) {
        await page.keyboard.press('Tab');
        const stop = await ringOfFocused(page);
        if (stop?.stop === 'head') expectShellRing(stop, `at ${String(width)}, the head`);
        names.push(
          await page.evaluate(() => {
            const element = document.activeElement;
            return element?.closest('aside') === null
              ? 'outside'
              : (element?.getAttribute('aria-label') ?? element?.textContent.trim() ?? '');
          }),
        );
      }
      expect(names.slice(0, 3)).toEqual(['Hide sidebar', 'New item', 'Overview']);
      expect(names[3]).toBe('outside');

      // Every stop of the level by ↓: its rows draw the ring 2px inward, its icons and lone buttons on themselves; none is cut.
      await sidebar.getByRole('link', { name: 'Overview' }).focus();
      const kinds = new Set<string>();
      let previous = '';
      for (let step = 0; step < 40; step++) {
        const stop = await ringOfFocused(page);
        expectShellRing(stop, `at ${String(width)}, the level`);
        if (stop === null || stop.name === previous) break;
        kinds.add(stop.stop);
        previous = stop.name;
        await page.keyboard.press('ArrowDown');
      }
      expect([...kinds].sort()).toEqual(['control', 'row']);

      // Inside the level: ↓ walks, End and Home jump, the ring is drawn inside the row and stands whole.
      await sidebar.getByRole('link', { name: 'Overview' }).focus();
      await page.keyboard.press('ArrowDown');
      await expect(sidebar.getByRole('link', { name: /^No project/ })).toBeFocused();
      const ring = await ringOfFocused(page);
      expect(ring?.stop).toBe('row');
      expectShellRing(ring, `at ${String(width)}, a row`);
      expect(ring?.tabStops).toBe(1);
      await page.keyboard.press('End');
      const last = await ringOfFocused(page);
      expect(last?.inside).toBe(true);
      await page.keyboard.press('Home');
      await expect(sidebar.getByRole('link', { name: 'Overview' })).toBeFocused();

      // → on a project's row opens its level; focus lands on its current page; ← goes back to the row.
      const row = levelOf(page, 'root').getByRole('link', { name: new RegExp(`^${first.name}`) });
      await row.focus();
      await page.keyboard.press('ArrowRight');
      await projectReady(page, first.name);
      await expect(levelOf(page, 'context').getByRole('link', { name: 'List' })).toBeFocused();
      expectShellRing(await ringOfFocused(page), `at ${String(width)}, the project's page`);
      await page.keyboard.press('ArrowUp');
      await expect(
        levelOf(page, 'context').getByRole('button', {
          name: new RegExp(`^${first.name}.*, Switch project$`),
        }),
      ).toBeFocused();
      // The project's header is a row of its level, as Back is: drawn inward.
      const header = await ringOfFocused(page);
      expect(header?.stop).toBe('row');
      expectShellRing(header, `at ${String(width)}, the project's header`);
      await page.keyboard.press('ArrowLeft');
      await expect(
        levelOf(page, 'root').getByRole('link', { name: new RegExp(`^${first.name}`) }),
      ).toBeFocused();
    });
  }

  test('an interrupted change leaves nothing faded: a project opened and left again at once', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const { first, second } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(second.path);
    await projectReady(page, second.name);
    await levelOf(page, 'context').getByRole('button', { name: 'Back to all projects' }).click();
    await levelOf(page, 'root')
      .getByRole('link', { name: new RegExp(`^${first.name}`) })
      .click();
    await page.waitForTimeout(60);
    await page.goBack();
    await projectReady(page, second.name);
    await page.waitForTimeout(800);
    const faded = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-nav-level]:not([hidden]), [data-nav-level]:not([hidden]) [data-rove], [data-nav-level]:not([hidden]) [data-nav-divider]',
        ),
      ]
        .filter((element) => {
          const style = getComputedStyle(element);
          return Number(style.opacity) < 1 || style.transform !== 'none';
        })
        .map((element) => element.dataset['rove'] ?? element.dataset['navLevel'] ?? 'divider'),
    );
    expect(faded).toEqual([]);
  });

  test('⌘\\ hides the sidebar beside the rail, the open module’s door brings it back, and the device remembers', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const main = page.getByRole('main');
    const wide = (await main.boundingBox())?.width ?? 0;
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Places' })).toBeVisible();
    await expect.poll(async () => (await main.boundingBox())?.width ?? 0).toBeGreaterThan(wide);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(sidebarOf(page)).toBeHidden();
    await page
      .getByRole('navigation', { name: 'Places' })
      .getByRole('link', { name: 'Projects' })
      .click();
    await expect(sidebarOf(page)).toBeVisible();
    // The band's button hides it too, and focus goes to the door that brings it back.
    await sidebarOf(page).getByRole('button', { name: 'Hide sidebar' }).click();
    await expect(sidebarOf(page)).toBeHidden();
    // Settings is the core's, with no door to bring the column back, and its pages are the column: it stands there.
    await page
      .getByRole('navigation', { name: 'Places' })
      .getByRole('button', { name: /^Account/ })
      .click();
    await page.getByRole('menuitem', { name: /^Settings/ }).click();
    await expect(sidebarOf(page)).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Places' })
      .getByRole('link', { name: 'Projects' })
      .click();
    await expect(sidebarOf(page)).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeVisible();
  });

  test('with the sidebar hidden the head switches List and Board, and only then', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { first } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(first.path);
    await projectReady(page, first.name);
    const headBoard = page.getByRole('main').getByRole('tab', { name: 'Board' });
    await expect(headBoard).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeHidden();
    await headBoard.click();
    await expect(page).toHaveURL(/\?view=board$/);
    await expect(headBoard).toHaveAttribute('aria-selected', 'true');
    // Shown again, the sidebar's pages are the one switch, and Board is the current one there.
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeVisible();
    await expect(headBoard).toBeHidden();
    await expect(levelOf(page, 'context').getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('under reduced motion a level changes by a 120 ms fade, and nothing slides', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { first } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    // What the sidebar plays as the level changes, read in the same task as the click: every motion, its length and keyframes.
    await page.evaluate(() => {
      const seen: { duration: number; frames: string }[] = [];
      (window as unknown as { seen: typeof seen }).seen = seen;
      const stage = document.querySelector('[data-nav-level="root"]')?.parentElement;
      stage?.addEventListener(
        'click',
        () => {
          queueMicrotask(() => {
            requestAnimationFrame(() => {
              for (const animation of stage.getAnimations({ subtree: true })) {
                const effect = animation.effect as KeyframeEffect;
                seen.push({
                  duration: Number(effect.getTiming().duration),
                  frames: JSON.stringify(effect.getKeyframes()),
                });
              }
            });
          });
        },
        { capture: true },
      );
    });
    await levelOf(page, 'root')
      .getByRole('link', { name: new RegExp(`^${first.name}`) })
      .click();
    await projectReady(page, first.name);
    const seen = await page.evaluate(
      () => (window as unknown as { seen: { duration: number; frames: string }[] }).seen,
    );
    expect(seen.length).toBeGreaterThan(0);
    for (const motion of seen) {
      expect(motion.duration).toBe(120);
      expect(motion.frames).toContain('opacity');
      expect(motion.frames).not.toContain('translate');
    }
  });

  test('Back is the reverse of a drill-in: the root arrives once the level has gone, never drawn over it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const { first } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(first.path);
    await projectReady(page, first.name);
    // Every motion the press starts, read in the same task as the click and held at moments across it: the two levels'
    // opacities at each.
    await page.evaluate(() => {
      const frames: { at: number; root: number; context: number }[] = [];
      (window as unknown as { frames: typeof frames }).frames = frames;
      const opacityOf = (level: string): number => {
        const element = document.querySelector(`[data-nav-level="${level}"]`);
        return element === null ? Number.NaN : Number(getComputedStyle(element).opacity);
      };
      document.addEventListener(
        'click',
        () => {
          queueMicrotask(() => {
            requestAnimationFrame(() => {
              const animations = document.getAnimations();
              for (const animation of animations) animation.pause();
              for (const at of [60, 120, 140, 200]) {
                for (const animation of animations) animation.currentTime = at;
                frames.push({ at, root: opacityOf('root'), context: opacityOf('context') });
              }
            });
          });
        },
        { capture: true, once: true },
      );
    });
    await levelOf(page, 'context').getByRole('button', { name: 'Back to all projects' }).click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { frames: unknown[] }).frames.length))
      .toBe(4);
    const frames = await page.evaluate(
      () =>
        (window as unknown as { frames: { at: number; root: number; context: number }[] }).frames,
    );
    for (const frame of frames)
      expect(Math.min(frame.root, frame.context), `at ${String(frame.at)} ms`).toBe(0);
    expect(frames.find((frame) => frame.at === 120)?.context).toBeGreaterThan(0);
    expect(frames.find((frame) => frame.at === 200)?.root).toBeGreaterThan(0);
  });

  test('the switcher opens on the checked project, wherever it is in the list', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { first, second } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    // The project the list draws last, so the checked option is not the first one.
    const rows = levelOf(page, 'root').getByRole('link', {
      name: new RegExp(`^(${first.name}|${second.name})`),
    });
    await rows.last().click();
    const header = levelOf(page, 'context').getByRole('button', { name: /, Switch project$/ });
    await header.click();
    const find = page.getByRole('combobox', { name: 'Find a project' });
    await expect(find).toBeFocused();
    const checked = page.getByRole('option', { selected: true });
    await expect(checked).toHaveCount(1);
    await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'false');
    await expect(find).toHaveAttribute(
      'aria-activedescendant',
      (await checked.getAttribute('id')) ?? 'the checked option',
    );
  });

  test('chat keeps its own lists, and a module switch moves the column and comes back', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const places = page.getByRole('navigation', { name: 'Places' });
    await places.getByRole('link', { name: 'Chat' }).click();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Channels' })).toBeVisible();
    await places.getByRole('link', { name: 'Projects' }).click();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Projects' })).toBeVisible();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Channels' })).toHaveCount(0);
    await places.getByRole('link', { name: 'Chat' }).click();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Channels' })).toBeVisible();
  });
});

/** Notes when the next press lands and when the drawer then starts to leave (its own animation), for `leftAfter`. */
const watchLeaving = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const panel = document.querySelector('[role="dialog"]');
    const log = { chosen: 0, leaving: 0 };
    (window as unknown as { leaving: typeof log }).leaving = log;
    document.addEventListener(
      'click',
      () => {
        log.chosen = performance.now();
      },
      { capture: true, once: true },
    );
    panel?.addEventListener('animationstart', (event) => {
      if (event.target === panel && log.chosen > 0 && log.leaving === 0)
        log.leaving = performance.now();
    });
  });

/** How long after the press the drawer started to leave. */
const leftAfter = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const log = (window as unknown as { leaving: { chosen: number; leaving: number } }).leaving;
    return log.leaving - log.chosen;
  });

test.describe('the left menu on a phone', () => {
  test('the rail and the sidebar are one dialog: Tab stays in it, Escape closes it to its opener, a project closes it after its level', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const { first } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const opener = page.getByRole('button', { name: 'Open navigation' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Workspace' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('navigation', { name: 'Places' })).toBeVisible();
    await expect(dialog.getByRole('complementary', { name: 'Workspace' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeVisible();
    // Focus is contained: forty Tabs never leave the dialog, and every stop's ring is its kind's, whole.
    const kinds = new Set<string>();
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press('Tab');
      expect(
        await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
      ).toBe(true);
      // The drawer's rail and head band are lone controls, the ring on them (offset 0); its rows draw it 2px inward. Exactly.
      const ring = await ringOfFocused(page);
      expectShellRing(ring, 'in the drawer');
      if (ring !== null) kinds.add(ring.stop);
    }
    for (const kind of ['rail', 'head', 'row'])
      expect([...kinds], `a ${kind} was reached`).toContain(kind);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();

    // A project: its level shows in the drawer, then the drawer closes and the page has focus; the head keeps the switch.
    await opener.click();
    await dialog.getByRole('link', { name: new RegExp(`^${first.name}`) }).click();
    await expect(dialog.getByRole('button', { name: 'Back to all projects' })).toBeVisible();
    await expect(dialog).toBeHidden();
    await projectReady(page, first.name);
    await expect(page.getByRole('main').getByRole('tab', { name: 'Board' })).toBeVisible();
    await page.getByRole('main').getByRole('tab', { name: 'Board' }).click();
    await expect(page).toHaveURL(/\?view=board$/);
    // The drawer opens at the route's level.
    await opener.click();
    await expect(dialog.getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // A press on the scrim beside the panel closes it, focus back on its opener; the page under it took no press, and the body
    // is left as it was.
    await page.mouse.click(380, 600);
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page).toHaveURL(/\?view=board$/);
    expect(
      await page.evaluate(() => ({
        body: document.body.style.pointerEvents,
        frame: document.querySelector<HTMLElement>('[data-shell="frame"]')?.style.pointerEvents,
      })),
    ).toEqual({ body: '', frame: '' });
  });

  test('the drawer opens on the workspace’s name with no tip over the sidebar, says what its column holds, and stays a moment after a project', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { first, second } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const opener = page.getByRole('button', { name: 'Open navigation' });
    const dialog = page.getByRole('dialog', { name: 'Workspace' });
    const switcher = dialog.getByRole('button', { name: /Switch workspace$/ });
    // By a press and by the keyboard alike: the first stop is the sidebar's first, and no tip opens over the column, even after
    // the tips' own delay.
    for (const open of ['press', 'key'] as const) {
      if (open === 'press') await opener.click();
      else {
        await opener.focus();
        await page.keyboard.press('Enter');
      }
      await expect(switcher).toBeFocused();
      await page.waitForTimeout(600);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
    // Projects is open: the column is the module's, not chat's lists.
    await opener.click();
    await expect(dialog).toHaveAccessibleDescription('Places of the workspace and their lists');
    // A project, from its row and from the switcher: its level is seen first, and the drawer starts to leave about 300 ms later.
    await watchLeaving(page);
    await dialog.getByRole('link', { name: new RegExp(`^${first.name}`) }).click();
    await expect(dialog).toBeHidden();
    expect(await leftAfter(page)).toBeGreaterThanOrEqual(250);
    await projectReady(page, first.name);
    await opener.click();
    await dialog
      .getByRole('button', { name: new RegExp(`^${first.name}.*, Switch project$`) })
      .click();
    await watchLeaving(page);
    await page.getByRole('option', { name: new RegExp(second.name) }).click();
    await expect(dialog).toBeHidden();
    expect(await leftAfter(page)).toBeGreaterThanOrEqual(250);
    // The open project chosen again goes nowhere and leaves no wait behind: the next page choice closes the drawer at once.
    await projectReady(page, second.name);
    await opener.click();
    await dialog
      .getByRole('button', { name: new RegExp(`^${second.name}.*, Switch project$`) })
      .click();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Find a project' })).toBeHidden();
    await watchLeaving(page);
    await dialog.getByRole('link', { name: 'Board' }).click();
    await expect(dialog).toBeHidden();
    expect(await leftAfter(page)).toBeLessThan(150);
  });
});
