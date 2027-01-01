/**
 * The left menu (left menu v1, D-376, D-379), through the real server: the sidebar stays at the workspace's level on a project's
 * address, where that project's row is the current place (a view chosen, a reload and another project keep the rule), and the
 * project's head switches List and Board at every width; the list is one Tab stop walked with the arrows, the ring sits on the
 * control and is never cut, the sidebar hides with ⌘\ (Ctrl \) and comes back with the open module's door, a module switch under
 * reduced motion is a 100 ms fade, the phone's drawer holds the rail and the sidebar in one dialog that Escape closes back to
 * its opener and a choice closes at once, and chat keeps its own lists. Light and dark, by the run's projects; 1440, 1280 and
 * 390 set inside the tests that measure them.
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
  wallClock,
  type ShellRing,
} from './support';

test.use({ ownPeople: { per: 'file' } });

const sidebarOf = (page: Page): Locator => page.getByRole('complementary', { name: 'Workspace' });
/** A project's row in the sidebar, by its name (a screen reader hears its health after it). */
const rowOf = (scope: Page | Locator, name: string): Locator =>
  scope.getByRole('link', { name: new RegExp(`^${name}`) });

/** The focused element's ring, the stop it is, whether it stands whole (no box and not the window cuts it), and its list's Tab stops. */
const ringOfFocused = async (
  page: Page,
): Promise<(ShellRing & { readonly inside: boolean; readonly tabStops: number }) | null> => {
  const ring = await shellRingOfFocused(page);
  if (ring === null) return null;
  const tabStops = await page.evaluate(() => {
    const list = document.activeElement?.closest('[data-nav-list]') ?? null;
    return list === null
      ? -1
      : [...list.querySelectorAll('[data-rove]')].filter(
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

  test('a project’s row is the current place on its address; the sidebar keeps the workspace’s level; the head owns the views @look', async ({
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
    await rowOf(sidebar, first.name).click();
    await projectReady(page, first.name);
    expect(new URL(page.url()).pathname).toBe(first.path);

    // The workspace's level stays: its projects, the open one current; no level of the project's own. Its pages are the
    // rail's places under the hairline (D-437, D-438).
    await expect(rowOf(sidebar, first.name)).toHaveAttribute('aria-current', 'page');
    await expect(rowOf(sidebar, second.name)).not.toHaveAttribute('aria-current');
    await expect(sidebar.locator('[aria-current]')).toHaveCount(1);
    await expect(sidebar.getByRole('link', { name: 'Overview' })).toHaveCount(0);
    await expect(
      page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: 'Overview' }),
    ).toBeVisible();
    await expect(
      sidebar.getByRole('button', { name: /Back to all projects|Switch project/ }),
    ).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'List', exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'Board', exact: true })).toHaveCount(0);
    await expect(sidebar).not.toContainText('Soon');
    await expectNoAxe();

    // The head switches the views beside the sidebar; the row stays current with a view chosen and after a reload.
    const headBoard = page
      .getByRole('main')
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true });
    await expect(headBoard).toBeVisible();
    await headBoard.click();
    await expect(page).toHaveURL(/\?view=board$/);
    await expect(rowOf(sidebar, first.name)).toHaveAttribute('aria-current', 'page');
    await page.reload();
    await shellReady(page);
    await expect(rowOf(sidebarOf(page), first.name)).toHaveAttribute('aria-current', 'page');

    // Another project's row opens it, and the current place moves with the address.
    await rowOf(sidebarOf(page), second.name).click();
    await projectReady(page, second.name);
    expect(new URL(page.url()).pathname).toBe(second.path);
    await expect(rowOf(sidebarOf(page), second.name)).toHaveAttribute('aria-current', 'page');
    await expect(rowOf(sidebarOf(page), first.name)).not.toHaveAttribute('aria-current');
  });

  for (const width of [1440, 1280]) {
    test(`at ${String(width)}: the list is one Tab stop, walked by the arrows, its ring on the control and never cut @look`, async ({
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

      // From the workspace's name: Hide sidebar, New item, then the list, one stop, then out of the sidebar; the head band's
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
      expect(names.slice(0, 3)).toEqual(['Hide sidebar', 'New item', 'Projects']);
      expect(names[3]).toBe('outside');

      // Every stop of the list by ↓: its rows draw the ring 2px inward, its icons and lone buttons on themselves; none is cut.
      const fold = sidebar.getByRole('button', { name: 'Projects', exact: true });
      await fold.focus();
      const kinds = new Set<string>();
      let previous = '';
      for (let step = 0; step < 40; step++) {
        const stop = await ringOfFocused(page);
        expectShellRing(stop, `at ${String(width)}, the list`);
        if (stop === null || stop.name === previous) break;
        kinds.add(stop.stop);
        previous = stop.name;
        await page.keyboard.press('ArrowDown');
      }
      expect([...kinds].sort()).toEqual(['control', 'row']);

      // Inside the list: ↓ walks, End and Home jump, the ring is drawn inside the row and stands whole.
      await rowOf(sidebar, first.name).focus();
      await expect(rowOf(sidebar, first.name)).toBeFocused();
      const ring = await ringOfFocused(page);
      expect(ring?.stop).toBe('row');
      expectShellRing(ring, `at ${String(width)}, a row`);
      expect(ring?.tabStops).toBe(1);
      await page.keyboard.press('End');
      const last = await ringOfFocused(page);
      expect(last?.inside).toBe(true);
      await page.keyboard.press('Home');
      await expect(fold).toBeFocused();

      // On a project's screen, Tab into the list lands on that project's row, the current place: a row, drawn inward.
      await page.goto(first.path);
      await projectReady(page, first.name);
      // The rows come with the overview's answer, after the screen's own.
      await expect(rowOf(sidebarOf(page), first.name)).toHaveAttribute('aria-current', 'page');
      await sidebarOf(page)
        .getByRole('button', { name: /Switch workspace$/ })
        .focus();
      for (let step = 0; step < 3; step++) await page.keyboard.press('Tab');
      const current = rowOf(sidebarOf(page), first.name);
      await expect(current).toBeFocused();
      await expect(current).toHaveAttribute('aria-current', 'page');
      const row = await ringOfFocused(page);
      expect(row?.stop).toBe('row');
      expect(row?.tabStops).toBe(1);
      expectShellRing(row, `at ${String(width)}, the open project's row`);
    });
  }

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

  test('the views bar switches List and Board with the sidebar shown and hidden alike', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const { first } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(first.path);
    await projectReady(page, first.name);
    const headBoard = page
      .getByRole('main')
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true });
    const headList = page
      .getByRole('main')
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'List', exact: true });
    await expect(headBoard).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeHidden();
    await headBoard.click();
    await expect(page).toHaveURL(/\?view=board$/);
    await expect(headBoard).toHaveAttribute('aria-current', 'page');
    // Shown again, the bar keeps the views, and the project's row is the current place.
    await page.keyboard.press('ControlOrMeta+Backslash');
    await expect(sidebarOf(page)).toBeVisible();
    await expect(headBoard).toBeVisible();
    await expect(rowOf(sidebarOf(page), first.name)).toHaveAttribute('aria-current', 'page');
    await headList.click();
    await expect(headList).toHaveAttribute('aria-current', 'page');
    await expect(page).not.toHaveURL(/view=board/);
  });

  test('under reduced motion a module switch is a 100 ms fade, and nothing slides', async ({
    page,
    signIn,
    tenant,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const places = page.getByRole('navigation', { name: 'Places' });
    await places.getByRole('link', { name: 'Chat' }).click();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Channels' })).toBeVisible();
    // Record the real Web Animations calls at creation, including fades that finish
    // before a loaded runner paints its next frame.
    await page.evaluate(() => {
      const seen: { duration: number; frames: string }[] = [];
      Object.assign(window, { navAnimations: seen });
      const animate = Object.getOwnPropertyDescriptors(Element.prototype).animate.value;
      if (!animate) throw new Error('The Web Animations API is required');
      Element.prototype.animate = function (...args): Animation {
        const animation = animate.apply(this, args);
        if (this.closest('nav[aria-label="Places"], aside')) {
          const effect = animation.effect as KeyframeEffect;
          seen.push({
            duration: Number(effect.getTiming().duration),
            frames: JSON.stringify(effect.getKeyframes()),
          });
        }
        return animation;
      };
    });
    await places.getByRole('link', { name: 'Projects' }).click();
    await expect(sidebarOf(page).getByRole('navigation', { name: 'Projects' })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { navAnimations: unknown[] }).navAnimations.length,
        ),
      )
      .toBeGreaterThan(0);
    const seen = await page.evaluate(
      () =>
        (window as unknown as { navAnimations: { duration: number; frames: string }[] })
          .navAnimations,
    );
    for (const motion of seen) {
      expect(motion.duration).toBe(100);
      expect(motion.frames).toContain('opacity');
      expect(motion.frames).not.toContain('translate');
    }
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

  test('chat’s rail is v0.14.0’s, and a Projects screen draws Projects’ places and none of chat’s (D-438)', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}`);
    await shellReady(page);
    const places = page.getByRole('navigation', { name: 'Places' });
    const named = async (): Promise<string[]> =>
      (
        await places
          .locator('a, button')
          .evaluateAll((all) =>
            all.map((each) => (each.getAttribute('aria-label') ?? each.textContent).trim()),
          )
      ).map((name) => name.replace(/\d+$/, '').replace(/^(Account):.*$/, '$1'));
    await expect(places.getByRole('link', { name: /^Inbox/ })).toBeVisible();
    expect(await named()).toEqual([
      'Chat',
      'Projects',
      'Inbox',
      'Search',
      'Mentions',
      'Saved',
      'Account',
    ]);
    await places.getByRole('link', { name: 'Projects' }).click();
    await expect(places.getByRole('link', { name: 'Overview' })).toBeVisible();
    expect(await named()).toEqual(
      expect.arrayContaining(['Chat', 'Projects', 'Overview', 'Search', 'Account']),
    );
    for (const name of [/^Inbox/, /^Mentions/, /^Saved/])
      await expect(places.getByRole('link', { name })).toHaveCount(0);
    await expect(places.locator(`a[href^="/w/${tenant.slug}/inbox"]`)).toHaveCount(0);
    await expect(places.locator(`a[href="/w/${tenant.slug}/search"]`)).toHaveCount(0);
  });
});

/**
 * Chooses a row of the open drawer and holds that the drawer starts to leave at once, by its own animation. "At once" is an
 * order, not a duration: the page's clock is stopped before the press, so no timer and no frame callback can run, and the
 * drawer must start leaving all the same. A wait on a timer or a frame put before the leaving (a level shown first, as it once
 * was) never comes; a busy machine that only makes the same work slower does not fail it, as the 150 ms bound it replaces did
 * (#2105). A wait on another animation's end or on the network is not held here: neither is a timer this clock stops.
 */
const chooseLeavesAtOnce = async (page: Page, row: Locator): Promise<void> => {
  await page.evaluate(() => {
    const panel = document.querySelector('[role="dialog"]');
    if (!panel) throw new Error('The navigation drawer must be open before choosing a project');
    const log = { leaving: false };
    (window as unknown as { leaving: typeof log }).leaving = log;
    const observer = new MutationObserver(() => {
      if (panel.getAttribute('data-state') !== 'closed') return;
      const exitName = matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'fade-out'
        : 'nav-drawer-out';
      log.leaving = getComputedStyle(panel).animationName === exitName;
      observer.disconnect();
    });
    observer.observe(panel, { attributes: true, attributeFilter: ['data-state'] });
  });
  // A second ahead of the page's own time (an earlier pause left it behind the real one); the timers due in that second fire
  // first, as they would.
  const pageTime = await page.evaluate(() => performance.timeOrigin + performance.now());
  await page.clock.pauseAt(new Date(pageTime + 1_000));
  try {
    await row.click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { leaving: { leaving: boolean } }).leaving.leaving,
        ),
      )
      .toBe(true);
  } finally {
    // The rest of the test, and its teardown's frame, run on the page's time again.
    await page.clock.resume();
  }
};

test.describe('the left menu on a phone', () => {
  test('the rail and the sidebar are one dialog: Tab stays in it, Escape closes it to its opener, a project closes it and is current @look', async ({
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

    // A project: the drawer closes and the page has focus; the head keeps the switch.
    await opener.click();
    await rowOf(dialog, first.name).click();
    await expect(dialog).toBeHidden();
    await projectReady(page, first.name);
    await expect(
      page
        .getByRole('main')
        .getByRole('navigation', { name: 'Views' })
        .getByRole('link', { name: 'Board', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('main')
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true })
      .click();
    await expect(page).toHaveURL(/\?view=board$/);
    // The drawer opens at the workspace's level, the open project's row current.
    await opener.click();
    await expect(rowOf(dialog, first.name)).toHaveAttribute('aria-current', 'page');
    await expect(dialog.getByRole('button', { name: 'Back to all projects' })).toHaveCount(0);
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

  test('a draw that removes a node as a Tab leaves a stop does not take the Tab: focus goes on to the next stop, not the panel (#2016)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await twoProjects(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Workspace' });
    const switcher = dialog.getByRole('button', { name: /Switch workspace$/ });
    await expect(switcher).toBeFocused();
    // What a late list does: a node of the panel is removed while focus is between two stops (as a stop is left, the document's
    // active element is the body). Radix's focus scope answers that by taking focus to the panel, and the Tab's own move is lost.
    await page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      if (panel === null) throw new Error('The drawer must be open');
      document.addEventListener(
        'focusout',
        () => {
          const node = panel.appendChild(document.createElement('span'));
          node.remove();
        },
        { capture: true, once: true },
      );
    });
    await page.keyboard.press('Tab');
    await expect(dialog).not.toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
  });

  test('the drawer opens on the workspace’s name with no tip over the sidebar, says what its column holds, and a project closes it at once @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { first, second } = await twoProjects(api('dogancan'), tenant);
    await signIn();
    // The page's own clock, running as the real one until a project is chosen (`chooseLeavesAtOnce`).
    await page.clock.install({ time: wallClock() });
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
    // A project's row is a place chosen like any other: no level to show first, the drawer starts to leave at once.
    await chooseLeavesAtOnce(page, rowOf(dialog, first.name));
    await expect(dialog).toBeHidden();
    await projectReady(page, first.name);
    // And from one project to another, the same.
    await opener.click();
    await expect(dialog).toBeVisible();
    await chooseLeavesAtOnce(page, rowOf(dialog, second.name));
    await expect(dialog).toBeHidden();
    await projectReady(page, second.name);
  });
});
