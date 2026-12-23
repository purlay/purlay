/**
 * No keyboard ring on the Overview is cut (`UX.md` §7): the Dashboard and its export dialog, the week's changes and the lists
 * behind the figures, at a desk and on a phone, light and dark. The Table is walked in `keyboard-rings-table.e2e.ts`.
 *
 * Each of these walks every stop of a page, the slowest thing WebKit does in CI, and a shard is given its tests by count in the
 * files' order. So the walks are two files that stand apart in that order, and neither beside `projects-focus.e2e.ts` (#2464).
 */
import { expect, test } from './fixtures';
import { deliveriesWorld, pinToday } from './projects-world';
import { overviewWorld, resize, RING_SIZES, ringWalk, THEMES } from './ring-walk';
import { isNarrow } from './support';

test.describe('keyboard rings are whole', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the widths are set inside the test');
  });

  test('on the Overview no keyboard ring is cut by a box that clips it, at 1440, 1280 and 390, light and dark @look', async ({
    newcomer,
  }) => {
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const cut: string[] = [];
    const unscrolled: string[] = [];
    for (const size of RING_SIZES) {
      await resize(page, size);
      const where = String(size.width);
      const dashboard = await ringWalk(page, THEMES, `dashboard, ${where}`);
      cut.push(...dashboard.cut);
      unscrolled.push(...dashboard.unscrolled);

      // The export dialog: its tiles, its columns and its preview, which scrolls inside the dialog's body.
      await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      });
      await page.getByRole('main').getByRole('button', { name: 'Export' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const exported = await ringWalk(page, THEMES, `export dialog, ${where}`, 60);
      cut.push(...exported.cut);
      unscrolled.push(...exported.unscrolled);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
    expect(cut, 'every ring is drawn whole').toEqual([]);
    // A control the focus leaves partly out of view is a scroll the focus did not make, not a ring short of room: named here,
    // held by the phone filter bar's own test below.
    test.info().annotations.push({ type: 'left out of view', description: unscrolled.join('\n') });
  });

  test('in the sheet of the week’s changes no keyboard ring is cut, at 1440 and 390, light and dark (D-375) @look', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    // A week of eight recorded lines, so the card shows four and offers the sheet: the server's own week is too young for it.
    const today = await pinToday(page);
    await page.goto(`/w/${own.slug}/projects?view=table`);
    await page.route('**/project-events?*', async (route) => {
      const real = (await (await route.fetch()).json()) as { projects: { id: string }[] };
      const overview = (await (
        await page.request.get(`/api/workspaces/${own.workspaceId}/project-overview?today=${today}`)
      ).json()) as { rows: { projectId: string; name: string }[] };
      const projects = overview.rows.slice(0, 2).map((row) => ({
        id: row.projectId,
        name: row.name,
        key: 'WK',
        leadId: null,
        templateName: null,
        archived: false,
      }));
      await route.fulfill({
        json: {
          ...real,
          recordedSince: '2026-01-01T00:00:00.000Z',
          projects,
          people: [],
          nextCursor: null,
          events: Array.from({ length: 8 }, (_, index) => ({
            id: `0199155c-e${String(900 - index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
            projectId: projects[index % projects.length]?.id ?? '',
            occurredAt: `${today}T0${String(index)}:05:00.000Z`,
            kind: 'health_changed',
            fromHealth: index % 2 === 0 ? 'on_track' : 'at_risk',
            toHealth: index % 2 === 0 ? 'at_risk' : 'on_track',
            cause: index % 2 === 0 ? 'project_window' : 'due_moved',
            subject: null,
            fromDate: null,
            toDate: null,
            actorId: null,
          })),
        },
      });
    });
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-week')).toBeVisible();
    const cut: string[] = [];
    for (const size of [RING_SIZES[0], RING_SIZES[2]]) {
      await resize(page, size);
      const more = page.locator('#w-week').getByRole('button', { name: /^Show all \d+ changes$/ });
      await more.click();
      const sheet = page.locator('[aria-labelledby="changes-title"]');
      await expect(sheet).toHaveAttribute('aria-hidden', 'false');
      cut.push(...(await ringWalk(page, THEMES, `changes sheet, ${String(size.width)}`, 20)).cut);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveAttribute('aria-hidden', 'true');
      await expect(more).toBeFocused();
    }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('in the lists behind Finished, Done this month and Due in 7 days no keyboard ring is cut, at 1440 and 390, light and dark (v1.7 §2) @look', async ({
    newcomer,
  }) => {
    test.setTimeout(180_000);
    const person = await newcomer('lists');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Liste Halkası',
      slug: `liste-${crypto.randomUUID().slice(0, 8)}`,
    });
    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects`);
    await deliveriesWorld(person.api, workspace, person.userId, await pinToday(page));
    await page.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const cut: string[] = [];
    for (const size of [RING_SIZES[0], RING_SIZES[2]]) {
      await resize(page, size);
      for (const name of [
        // A phone names a figure by the short label it shows.
        /^Finished, (last )?7 days/,
        /^Done this month/,
        /^Due in (the next )?7 days/,
      ]) {
        const opener = page.locator('#w-health').getByRole('button', { name });
        await opener.click();
        const sheet = page.locator('[data-d~="drill"][data-d~="on"]');
        await expect(sheet).toBeVisible();
        await expect(sheet.locator('[aria-busy="true"]')).toHaveCount(0);
        cut.push(
          ...(await ringWalk(page, THEMES, `${String(name)}, ${String(size.width)}`, 30)).cut,
        );
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(opener).toBeFocused();
      }
    }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('on a phone the Overview’s filter bar brings the chip the keyboard reaches whole into view @look', async ({
    newcomer,
  }) => {
    // Chromium does not scroll a sideways row for a control already partly in it ("Dates" stayed 136px past the edge): the
    // dashboard scrolls the focused chip into view itself.
    test.setTimeout(120_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const walked = await ringWalk(page, THEMES, 'dashboard, 390');
    expect(walked.unscrolled, 'every control the keyboard reaches is whole in view').toEqual([]);
  });
});
