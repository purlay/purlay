/**
 * My work through the real server (plan G4, D-386): the person's items land in To plan; M's Move to places one, Alt+↑ moves it
 * one place, a drag carries a row straight (a translation, never a tilt or a scale) into another section and Escape puts a
 * drag back; the server holds each placement. To plan refuses a step and says why. The bar for chosen rows moves two at once
 * and marks them done (G1.5b), by their boxes, and at 390 by the row's sheet and a tap. Done lately lists what was finished
 * this week and takes what a row marks done; a blocked row says Blocked, and stops saying it once its blocker is done (D-413).
 * The titles start at one place whether a row's key is short, ten letters or none, in the open rows and in Done lately, and the
 * widest key is whole in a column of its own width (audit F10). The items made and those followed stand beside the assigned work, each at its address, kept up to date by what others do
 * (D-532). Light and dark, wide and narrow, by the run's projects.
 */
import type { Locator } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { shellReady, uniqueName } from './support';

/** The widest key a project may have: ten letters (`PROJECT_KEY_MAX`), each the widest capital. */
const WIDE_KEY = 'WWWWWWWWWW';

/** The buttons of `box` a press would not reach, for something lying over their left, middle or right. */
const coveredButtons = (box: Locator): Promise<readonly string[]> =>
  box.evaluate((element) =>
    [...element.querySelectorAll('button')]
      .filter((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return [0.1, 0.5, 0.9].some(
          (at) => !button.contains(document.elementFromPoint(left + width * at, top + height / 2)),
        );
      })
      .map((button) => button.textContent),
  );

interface Placed {
  readonly data: readonly { readonly id: string; readonly title: string }[];
  readonly placements: Readonly<
    Record<string, { readonly section: string; readonly rank: string } | null>
  >;
}

test.describe('My work', () => {
  test('places, steps and drags the person’s items between their sections, as the server holds them @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    // Other scenarios assign work to this person. Keep the rows used for the
    // pointer gestures in their own workspace so their positions stay predictable.
    const person = await newcomer('my-work-drag');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work drag',
      slug: `my-work-drag-${crypto.randomUUID().slice(0, 8)}`,
    });
    const workItems = `/api/workspaces/${workspace.id}/work-items`;
    const myWork = `/api/workspaces/${workspace.id}/my-work?state=open`;
    const me = person.userId;
    const first = uniqueName('Sözleşme taslağı');
    const second = uniqueName('Sürüm notları');
    const third = uniqueName('Envanter listesi');
    for (const title of [first, second, third])
      await person.api.post(workItems, { title, assigneeId: me });
    const placement = async (title: string): Promise<string | null> => {
      const read = await person.api.get<Placed>(myWork);
      const item = read.data.find((each) => each.title === title);
      return item === undefined ? null : (read.placements[item.id]?.section ?? null);
    };

    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'My work' })).toBeVisible();
    const row = (title: string): Locator => main.locator('[data-item-row]', { hasText: title });
    await expect(row(first)).toHaveAttribute('data-section', 'plan');
    await expectNoAxe(page.locator('html'));

    // M opens Move to on the row; the first line says who sees it.
    await row(first).focus();
    await page.keyboard.press('m');
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('Only you see where your items sit');
    await menu.getByRole('menuitemradio', { name: /Do today/ }).click();
    await expect(row(first)).toHaveAttribute('data-section', 'today');
    await expect.poll(() => placement(first)).toBe('today');
    await expect(row(first)).toBeFocused();

    // In To plan a step is refused, and said.
    await row(second).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(
      page.getByText('Move to a section first: To plan stays in due order').first(),
    ).toBeVisible();
    await expect(row(second)).toHaveAttribute('data-section', 'plan');

    // A drag lifts the row straight into Do today, and lands under the row it was let go below.
    const from = await row(third).boundingBox();
    const target = await row(first).boundingBox();
    if (from === null || target === null) throw new Error('the rows are not laid out');
    await page.mouse.move(from.x + 200, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 210, from.y + from.height / 2 + 12, { steps: 4 });
    await page.mouse.move(target.x + 200, target.y + target.height - 6, { steps: 10 });
    const lifted = page.locator('[data-lifted]');
    await expect(lifted).toBeVisible();
    await expect(lifted).toContainText('Do today');
    // The slot's line, and the target section's pill ringed in the focus colour.
    await expect(main.locator('[data-drop-line]')).toBeVisible();
    const pill = main.locator('[data-line="head"][data-section="today"] [data-drop-target]');
    await expect(pill).toBeVisible();
    expect(await pill.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
    const transform = await lifted.evaluate((element) => getComputedStyle(element).transform);
    expect(transform).toMatch(/^matrix\(1, 0, 0, 1, /);
    // The list can auto-scroll while its drag feedback is inspected. Aim at the
    // current lower half of the named row immediately before releasing the mouse.
    const destination = row(first);
    await destination.scrollIntoViewIfNeeded();
    const landing = await destination.boundingBox();
    if (landing === null) throw new Error('the destination row is not drawn');
    await page.mouse.move(landing.x + 200, landing.y + landing.height * 0.75);
    await page.mouse.up();
    await expect(row(third)).toHaveAttribute('data-section', 'today');
    await expect.poll(() => placement(third)).toBe('today');

    // Escape puts a drag back: nothing moves.
    await row(second).scrollIntoViewIfNeeded();
    const again = await row(second).boundingBox();
    if (again === null) throw new Error('the row is not laid out');
    await page.mouse.move(again.x + 200, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + 210, again.y + again.height / 2 + 12, { steps: 4 });
    await expect(lifted).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(lifted).toHaveCount(0);
    await expect(row(second)).toHaveAttribute('data-section', 'plan');

    // Alt+↑ moves one place within Do today, and the server keeps the order.
    await row(third).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect
      .poll(async () => {
        const read = await person.api.get<Placed>(myWork);
        const rankOf = (title: string): string =>
          read.placements[read.data.find((each) => each.title === title)?.id ?? '']?.rank ?? '';
        return rankOf(third) < rankOf(first);
      })
      .toBe(true);
  });

  test('the bar for chosen rows moves two items to a section at once and marks them done, as the server holds them', async ({
    newcomer,
  }) => {
    // A person and a workspace of its own: a message to a shared person, written by a suite beside this one, leaves a toast that
    // lies over the phone's sheet until it is dismissed (#2417).
    const person = await newcomer('my-work-bulk');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work bulk',
      slug: `my-work-bulk-${crypto.randomUUID().slice(0, 8)}`,
    });
    const workItems = `/api/workspaces/${workspace.id}/work-items`;
    const myWork = `/api/workspaces/${workspace.id}/my-work?state=open`;
    const me = person.userId;
    const one = uniqueName('Teklif');
    const two = uniqueName('Fatura');
    for (const title of [one, two]) await person.api.post(workItems, { title, assigneeId: me });
    const sectionOf = async (title: string): Promise<string | null | undefined> => {
      const read = await person.api.get<Placed>(myWork);
      const item = read.data.find((each) => each.title === title);
      return item === undefined ? undefined : (read.placements[item.id]?.section ?? null);
    };

    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    const row = (title: string): Locator => main.locator('[data-item-row]', { hasText: title });
    await expect(row(one)).toHaveAttribute('data-section', 'plan');
    // At this width, by their boxes.
    await row(one).getByRole('checkbox').click();
    await row(two).getByRole('checkbox').click();
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await expect(bar.getByRole('status')).toHaveText('2 selected');
    await bar.getByRole('button', { name: 'Move to' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('Only you see where your items sit');
    await menu.getByRole('menuitem', { name: /Do later/ }).click();
    const moved = page.locator('.work-inverse', { hasText: 'Moved 2 items to Do later' });
    await expect(moved).toBeVisible();
    await expect.poll(() => sectionOf(one)).toBe('later');
    await expect.poll(() => sectionOf(two)).toBe('later');
    await expect(bar).toHaveCount(0);
    // Its toast is sent away: on a phone it would lie over the row until its twelve seconds are over.
    await moved.getByRole('button', { name: 'Undo' }).press('Escape');
    await expect(moved).toHaveCount(0);

    // On a phone: the row's sheet chooses it, a tap then chooses another, and the bar is a sheet of 44s along the foot.
    await page.setViewportSize({ width: 390, height: 844 });
    await row(one).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Select' }).click();
    await row(two).click();
    await expect(bar.getByRole('status')).toHaveText('2 selected');
    for (const name of ['Mark done', 'Due date', 'Move to', 'Clear selection']) {
      const box = await bar.getByRole('button', { name }).boundingBox();
      expect(box?.height, name).toBeGreaterThanOrEqual(44);
    }
    const sheet = await bar.boundingBox();
    expect(sheet === null ? null : Math.round(sheet.y + sheet.height)).toBe(844);
    await bar.getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByText('Marked 2 items done').first()).toBeVisible();
    // Done work leaves the open list.
    await expect.poll(() => sectionOf(one)).toBeUndefined();
    await expect.poll(() => sectionOf(two)).toBeUndefined();
  });

  test('on a phone a toast stands above a row’s sheet and the bar for chosen rows, never over their buttons (#2433)', async ({
    newcomer,
  }) => {
    const person = await newcomer('my-work-toast');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: uniqueName('Bildirim'),
      slug: uniqueName('bildirim'),
    });
    const titles = [uniqueName('Teklif'), uniqueName('Fatura')] as const;
    for (const title of titles)
      await person.api.post(`/api/workspaces/${workspace.id}/work-items`, {
        title,
        assigneeId: person.userId,
      });
    const page = await person.page();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const row = (title: string): Locator =>
      page.getByRole('main').locator('[data-item-row]', { hasText: title });
    const sheet = page.getByRole('dialog');
    await row(titles[0]).click();
    await sheet.getByRole('button', { name: /Move to/ }).click();
    await sheet.getByRole('button', { name: /Do later/ }).click();
    const toast = page.locator('[data-work-toasts] > div');
    await expect(toast).toBeVisible();

    const standsOver = async (box: Locator): Promise<void> => {
      await expect
        .poll(async () => {
          const [said, under] = [await toast.boundingBox(), await box.boundingBox()];
          return said === null || under === null
            ? null
            : Math.round(under.y - said.y - said.height);
        })
        .toBe(8);
      expect(await coveredButtons(box)).toEqual([]);
    };
    await row(titles[1]).click();
    await standsOver(sheet);
    // A taller page of the same sheet lifts it further.
    await sheet.getByRole('button', { name: /Move to/ }).click();
    await standsOver(sheet);
    await sheet.getByRole('button', { name: 'Back' }).click();
    await sheet.getByRole('button', { name: 'Select' }).click();
    await standsOver(page.getByRole('toolbar', { name: 'Selected items' }));
  });

  test('Done lately lists the week’s finishes and takes a row marked done; a blocked row says so until its blocker is done @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const person = await newcomer('my-work-done');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work done',
      slug: `my-work-done-${crypto.randomUUID().slice(0, 8)}`,
    });
    const workItems = `/api/workspaces/${workspace.id}/work-items`;
    const me = person.userId;
    const make = (title: string): Promise<{ id: string }> =>
      person.api.post<{ id: string }>(workItems, { title, assigneeId: me });
    const finished = uniqueName('Teklif gönderildi');
    const blocker = uniqueName('Tedarikçi onayı');
    const waiting = uniqueName('Kurulum');
    const { completedAt } = await person.api.patch<WorkItem>(
      `${workItems}/${(await make(finished)).id}`,
      { state: 'done' },
    );
    if (completedAt === null) throw new Error('the finished item has no finish time');
    const first = await make(blocker);
    const second = await make(waiting);
    await person.api.post(`${workItems}/${first.id}/links`, { kind: 'blocks', otherId: second.id });

    const page = await person.page();
    // The page's day is the finish's own, so a run across midnight UTC still reads "Done today" (#2259).
    await page.clock.setFixedTime(new Date(completedAt));
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    // By id: the blocked row's sentence names its blocker's title too.
    const rowOf = (id: string): Locator => main.locator(`[data-item-row][data-item="${id}"]`);
    const done = main.locator('[data-line="done"]');
    await expect(main.locator('[data-line="done-head"]')).toContainText('Done lately');
    await expect(done).toHaveCount(1);
    await expect(done.first()).toContainText(finished);
    await expect(done.first()).toContainText('Done today');

    // The chip says it in a word and a lock, and the row says what blocks it to a screen reader.
    const chip = rowOf(second.id).locator('[data-chip="blocked"]').first();
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('Blocked');
    await expect(rowOf(second.id)).toContainText(`Blocked by ${blocker}`);
    await expect(rowOf(first.id).locator('[data-chip="blocked"]')).toHaveCount(0);
    await expectNoAxe(page.locator('html'));
    await chip.hover();
    await expect(page.locator('[data-blocked-tooltip]')).toContainText(blocker);

    // Marked done from its row, the blocker joins Done lately, newest first, and the other row is no longer blocked.
    // Every run's width is a desk's (the narrowest 820), where the row's quick actions are.
    await rowOf(first.id).hover();
    await rowOf(first.id).getByRole('button', { name: 'Mark done' }).click();
    await expect(done).toHaveCount(2);
    await expect(done.first()).toContainText(blocker);
    await expect(rowOf(second.id).locator('[data-chip="blocked"]')).toHaveCount(0);

    // A finished row opens its item.
    await done.first().click();
    await expect(page).toHaveURL(new RegExp(`item=${first.id}|/i/${first.id}`));
  });

  test('the items made and those followed, a page at a time, whoever has them, up to date with what others do @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('my-work-lists');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work lists',
      slug: `my-work-lists-${crypto.randomUUID().slice(0, 8)}`,
    });
    const root = `/api/workspaces/${workspace.id}`;
    const project = await person.api.post<{ id: string }>(`${root}/projects`, {
      templateId: 'simple-list',
      name: uniqueName('Şube'),
    });
    const make = (title: string, more = {}): Promise<{ id: string }> =>
      person.api.post<{ id: string }>(`${root}/work-items`, { title, ...more });
    const old = await make(uniqueName('İlk açılan'));
    for (let at = 0; at < 50; at += 1) await make(`Sıra ${String(at)}`);
    const last = await make(uniqueName('Iğdır şubesi'), { projectId: project.id });

    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    const rowOf = (id: string): Locator => main.locator(`[data-item-row][data-item="${id}"]`);
    const tabs = main.getByRole('navigation', { name: 'Lists in My work' });
    await expect(main.getByText('Nothing is assigned to you')).toBeVisible();

    // None is the person's to do, and all of them are theirs: newest first, fifty, then the rest.
    await tabs.getByRole('link', { name: 'Made by me' }).click();
    await expect(page).toHaveURL(/[?]list=made$/);
    await expect(rowOf(last.id)).toBeVisible();
    await expect(rowOf(last.id)).toContainText('To do');
    await expect(rowOf(old.id)).toHaveCount(0);
    await expectNoAxe(page.locator('html'));
    await main.getByRole('button', { name: 'Load more' }).click();
    await expect(main.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    // The first of the rest has the focus the button had.
    await expect(main.locator('[data-item-row]:focus')).toContainText('Sıra 0');

    // Followed by its maker until they stop, from the item itself; Back is the list as it was.
    await tabs.getByRole('link', { name: 'Following' }).click();
    await rowOf(last.id).click();
    const following = page.getByRole('button', { name: 'Following', exact: true });
    await following.click();
    await expect(page.getByRole('button', { name: 'Follow', exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/[?]list=following$/);
    await expect(main.locator('[data-item-row]').first()).toBeVisible();
    await expect(rowOf(last.id)).toHaveCount(0);

    // Archived elsewhere meanwhile, the project takes its item from the list as the person comes back to the window.
    await page.goBack();
    await expect(page).toHaveURL(/[?]list=made$/);
    await expect(rowOf(last.id)).toBeVisible();
    await person.api.patch(`${root}/projects/${project.id}`, { archived: true });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(rowOf(last.id)).toHaveCount(0);

    // A done item is with the done ones.
    const first = main.locator('[data-item-row]').first();
    const id = await first.getAttribute('data-item');
    const finish = async (): Promise<void> => {
      await rowOf(id ?? '').hover();
      await rowOf(id ?? '')
        .getByRole('button', { name: 'Mark done' })
        .click();
      await expect(rowOf(id ?? '')).toHaveCount(0);
    };
    await finish();
    // Cmd/Ctrl+Z takes it back, on the server and in the list (D-530).
    await page.keyboard.press('ControlOrMeta+z');
    await expect(rowOf(id ?? '')).toBeVisible();
    expect((await person.api.get<{ state: string }>(`${root}/work-items/${id ?? ''}`)).state).toBe(
      'open',
    );
    await finish();
    await main.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page).toHaveURL(/[?]list=made&state=done$/);
    await expect(rowOf(id ?? '')).toBeVisible();
    await expectNoAxe(page.locator('html'));
  });

  test('the titles start at one place whatever the key, the widest key sizes its column whole, and the head stays over its columns', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    const person = await newcomer('my-work-columns');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'My work columns',
      slug: `my-work-columns-${crypto.randomUUID().slice(0, 8)}`,
    });
    const projects = `/api/workspaces/${workspace.id}/projects`;
    const workItems = `/api/workspaces/${workspace.id}/work-items`;
    const me = person.userId;
    // A short key, one of the ten letters a key may have (`PROJECT_KEY_MAX`), wider than the List's column, and an item in no
    // project, which has no key at all.
    const short = await person.api.post<{ id: string }>(projects, {
      templateId: 'simple-list',
      name: 'Ofis',
      key: 'OBP',
    });
    const wide = await person.api.post<{ id: string }>(projects, {
      templateId: 'simple-list',
      name: 'Platform',
      key: WIDE_KEY,
    });
    const titles = [
      uniqueName('Kısa anahtar'),
      uniqueName('Geniş anahtar'),
      uniqueName('Projesiz'),
    ];
    const [inShort, inWide, inNone] = titles;
    await person.api.post(workItems, { title: inShort, assigneeId: me, projectId: short.id });
    await person.api.post(workItems, { title: inWide, assigneeId: me, projectId: wide.id });
    await person.api.post(workItems, { title: inNone, assigneeId: me });
    // Done lately draws its rows in the open rows' columns: a finished item of the wide key lines up with them too.
    const finished = uniqueName('Bitti');
    const made = await person.api.post<{ id: string }>(workItems, {
      title: finished,
      assigneeId: me,
      projectId: wide.id,
    });
    await person.api.patch(`${workItems}/${made.id}`, { state: 'done' });

    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    const wideRow = main.locator('[data-item-row]', { hasText: `${WIDE_KEY}-1` });
    await expect(wideRow).toBeVisible();
    const doneTitle = main.locator(`[data-line="done"] [title="${finished}"]`);
    await expect(doneTitle).toBeVisible();
    const starts = await Promise.all(
      titles.map(
        async (title) =>
          (await main.locator(`[data-item-row] [title="${title}"]`).boundingBox())?.x ?? null,
      ),
    );
    expect(starts[0]).not.toBeNull();
    expect(starts).toEqual([starts[0], starts[0], starts[0]]);
    expect((await doneTitle.boundingBox())?.x).toBe(starts[0]);

    // The column is the widest key's own width: the ten-letter key is whole, and the title starts right after its gap.
    const key = wideRow.getByText(`${WIDE_KEY}-1`, { exact: true });
    const keySize = await key.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return {
        cut: element.scrollWidth > element.clientWidth,
        width: element.getBoundingClientRect().width,
        text: text.getBoundingClientRect().width,
      };
    });
    expect(keySize.cut).toBe(false);
    expect(keySize.width).toBeGreaterThanOrEqual(keySize.text);
    expect(keySize.width - keySize.text).toBeLessThan(1);

    // The key's room comes from the title's column alone: the head's Project label still stands over the rows' column.
    const projectCell = await wideRow.getByRole('gridcell').nth(2).boundingBox();
    const head = await main.getByText('Project', { exact: true }).boundingBox();
    expect(head?.x).toBe(projectCell?.x);
  });
});
