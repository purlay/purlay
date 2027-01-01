/**
 * The List's cells edited in place (D-448) end to end, with real keys against the real API:
 *
 * - a title renamed in place is the server's row, and still the row's title after a reload; Shift+Escape puts it back, sending
 *   nothing and reading no channel; an estimate is typed in its own words and saved in minutes; a real double-click on the
 *   title opens the panel and edits the title, the focus in the field;
 * - the item's panel arriving late (its code still on its way) leaves the title's field, or the add line, its focus and its
 *   words: nothing half-typed is sent (#2014, #2039);
 * - Alt+↓ while a title is edited goes to the next unread place, and the words typed are saved on the way;
 * - a change that never reaches the server puts the cell back, says so with Try again, which sends it when it can;
 * - a title the server took fades from the accent's soft fill over 1.2s, with none under reduced motion or forced colours;
 * - a row is carried from its grip alone: a press on its title is a click;
 * - a guest's change sent straight to the API is refused, whatever a page draws;
 * - axe finds nothing with an editor open.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { admitGuest } from './guest-fixture';
import { gripX, itemRow, makeProject, populate, projectReady, snapshotOf } from './projects-world';
import { isNarrow, skipReleaseNotes, uniqueName } from './support';

test.use({ ownPeople: { others: ['alice', 'carol'], per: 'file' } });

const WITH_ESTIMATE = '?cols=status,assignee,due,priority,estimate';

/** Into a leaf row's Item cell by the keys, as a person comes to it: the row, then → (D-446). */
const ontoTitle = async (page: Page, row: Locator): Promise<void> => {
  await row.focus();
  await page.keyboard.press('ArrowRight');
  await expect(row.locator('[data-cell="title"]')).toBeFocused();
};

/** The aria-label of the field that has the focus. */
const fieldOfFocus = (page: Page): Promise<string | null> =>
  page.evaluate(() =>
    document.activeElement instanceof HTMLInputElement
      ? (document.activeElement.getAttribute('aria-label') ??
        document.activeElement.labels?.[0]?.textContent ??
        null)
      : null,
  );

test.describe('the List’s cells edited in place (D-448)', () => {
  test.beforeEach(({ page }) => {
    // A phone's rows have no cells: its items are edited in the panel.
    test.skip(isNarrow(page), 'edited at a desk');
  });

  test('a title renamed in place is the server’s, after a reload too; Shift+Escape sends nothing and reads nothing; an estimate is saved in minutes; axe finds nothing open @look', async ({
    page,
    signIn,
    api,
    tenant,
    room,
    expectNoAxe,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Yerinde depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // A channel left unread: Shift+Escape in the field is the field's, never "mark all read" (D-238).
    const unread = await room({
      members: ['dogancan', 'alice'],
      messages: [{ by: 'alice', text: 'Sayım tutanağı hazır mı?' }],
    });
    const unreadCount = async (): Promise<number | undefined> => {
      const channels = await owner.get<{ id: string; state: { unreadCount: number } | null }[]>(
        `/api/workspaces/${tenant.workspaceId}/channels`,
      );
      return channels.find((channel) => channel.id === unread.id)?.state?.unreadCount;
    };
    expect(await unreadCount()).toBe(1);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${WITH_ESTIMATE}`);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const same = page.locator(`[data-item-id="${itemId}"]`);
    const key = (await row.locator('[data-cell="title"]').innerText()).split('\n')[0] ?? '';

    // Shift+Escape: the edit is put back and nothing is sent.
    const patches: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/work-items/'))
        patches.push(request.url());
    });
    await ontoTitle(page, same);
    await page.keyboard.press('F2');
    expect(await fieldOfFocus(page)).toBe(`Title of ${key}`);
    // The field runs to the cell's end, past a short title's words (spec §7).
    const reach = await same.locator('[data-cell="title"]').evaluate((cell) => {
      const field = cell.querySelector('[data-cell-editor]');
      if (field === null) return null;
      const inner = cell.getBoundingClientRect().left + cell.clientLeft + cell.clientWidth;
      return inner - field.getBoundingClientRect().right;
    });
    expect(Math.round(reach ?? Number.NaN), 'the field to the cell’s padding').toBe(8);
    // The whole page, its keys' hint with it: nothing drawn outside a landmark (axe's `region`).
    await expectNoAxe(undefined, ['region']);
    await page.keyboard.type('Bir şey');
    await page.keyboard.press('Shift+Escape');
    await expect(page.locator('[data-cell-editor]')).toHaveCount(0);
    await expect(same.locator('[data-cell="title"]')).toBeFocused();
    expect(patches).toEqual([]);
    await expect(page.getByText('All channels are marked read.')).toHaveCount(0);
    expect(await unreadCount()).toBe(1);

    // ⌘/Ctrl K from the field is the page's: the palette takes the focus, the title is put back (nothing typed), and its
    // Escape gives the focus to the cell edited, not to the page.
    await page.keyboard.press('F2');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('[data-cell-editor]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(same.locator('[data-cell="title"]')).toBeFocused();
    expect(patches).toEqual([]);

    // F2 on the cell, the words typed over, Enter: the server's row, and the cell has the focus back.
    await page.keyboard.press('F2');
    await page.keyboard.type('Kira sözleşmesi — İmzalı');
    await page.keyboard.press('Enter');
    await expect(same.locator('[data-cell="title"]')).toBeFocused();
    await expect(page.getByText(`Title of ${key} set to “Kira sözleşmesi — İmzalı”`)).toBeVisible();
    await expect
      .poll(async () => {
        const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
        return items.find((each) => each.id === itemId)?.title;
      })
      .toBe('Kira sözleşmesi — İmzalı');

    // The estimate: a click opens it, h:mm is read, the server holds minutes.
    await same.locator('[data-cell="estimate"]').click();
    expect(await fieldOfFocus(page)).toBe(`Estimate of ${key}`);
    await expectNoAxe(page.getByRole('main'));
    // The card is put outside main, beside the page's other layers: audited on its own.
    await expectNoAxe(page.locator('[data-cell-editor]'));
    // Words it cannot read: said, and the focused field's edge is the error's red, as its inset is, never the focus blue.
    await page.keyboard.type('2d');
    await page.keyboard.press('Enter');
    const estimateField = page.getByRole('textbox', { name: `Estimate of ${key}` });
    await expect(estimateField).toHaveAttribute('aria-invalid', 'true');
    await expect
      .poll(() =>
        estimateField.evaluate((input) => {
          const style = getComputedStyle(input);
          return style.boxShadow.startsWith(style.borderTopColor);
        }),
      )
      .toBe(true);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('1:30');
    await page.keyboard.press('Enter');
    await expect(same.locator('[data-cell="estimate"]')).toHaveText('1h 30m');
    await expect
      .poll(async () => {
        const item = await owner.get<WorkItem>(
          `/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`,
        );
        return item.estimateMinutes;
      })
      .toBe(90);

    await page.reload();
    await projectReady(page, name);
    await expect(same.locator('[data-cell="title"]')).toContainText('Kira sözleşmesi — İmzalı');
    await expect(same.locator('[data-cell="estimate"]')).toHaveText('1h 30m');

    // A real double-click on the title, as the prototype has it: its first click opens the item's panel, the second
    // edits the title in place, with the focus in the field and not in the panel; the panel stays open beside it.
    await same.getByText('Kira sözleşmesi — İmzalı').dblclick();
    await expect(page).toHaveURL(/[?&]item=/);
    const field = page.getByRole('textbox', { name: `Title of ${key}` });
    await expect(field).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Kira sözleşmesi — Arşivde');
    await page.keyboard.press('Enter');
    await expect(same.locator('[data-cell="title"]')).toContainText('Kira sözleşmesi — Arşivde');
    await expect(page).toHaveURL(/[?&]item=/);
    await expect
      .poll(async () => {
        const items = await snapshotOf(owner, tenant.workspaceId, made.detail.id);
        return items.find((each) => each.id === itemId)?.title;
      })
      .toBe('Kira sözleşmesi — Arşivde');
    // Nothing on the way read the channel left unread.
    expect(await unreadCount()).toBe(1);
  });

  test('the panel a double-click opens, arriving while the title is typed, leaves the field its focus and its words (#2014)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Geç panel deposu');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // The panel's code held back, as a slow network or a page opened a moment ago has it: it comes while the person types.
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/assets/item-panel-*.js', async (route) => {
      await held;
      await route.continue();
    });
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const same = page.locator(`[data-item-id="${itemId}"]`);
    const key = (await row.locator('[data-cell="title"]').innerText()).split('\n')[0] ?? '';
    const patches: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && request.url().includes('/work-items/'))
        patches.push(request.postData() ?? '');
    });

    await same.getByText('Kira sözleşmesi').dblclick();
    await expect(page).toHaveURL(/[?&]item=/);
    const field = page.getByRole('textbox', { name: `Title of ${key}` });
    await expect(field).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Kira sözleşmesi — A');
    await expect(field).toHaveValue('Kira sözleşmesi — A');
    release();
    await expect(page.locator('[data-item-panel]')).toBeVisible();
    // The panel's arrival is not a place the person went: the field keeps the focus and nothing is sent.
    await expect(field).toBeFocused();
    expect(patches).toEqual([]);
    // The rest of the words are the field's, never the panel's or the row's keys (an assignee, a due day).
    await page.keyboard.type('rşivde');
    await page.keyboard.press('Enter');
    await expect(same.locator('[data-cell="title"]')).toContainText('Kira sözleşmesi — Arşivde');
    await expect
      .poll(async () => {
        const item = await owner.get<WorkItem>(
          `/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`,
        );
        return item.title;
      })
      .toBe('Kira sözleşmesi — Arşivde');
    expect(patches.map((body) => Object.keys(JSON.parse(body) as Record<string, unknown>))).toEqual(
      [['title', 'expectedUpdatedAt']],
    );
  });

  test('the panel a click opens, arriving while the add line is typed in, leaves the line its focus and adds nothing half-typed (#2039)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Taslak depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // The panel's code held back until the person is typing in the add line opened right after the click.
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/assets/item-panel-*.js', async (route) => {
      await held;
      await route.continue();
    });
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/work-items'))
        posts.push(request.postData() ?? '');
    });
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);

    await itemRow(page, 'Kira sözleşmesi').getByText('Kira sözleşmesi').click();
    await expect(page).toHaveURL(/[?&]item=/);
    await page.getByRole('button', { name: 'Add item to Plan' }).click();
    const field = page.getByRole('textbox', { name: 'New item', exact: true });
    await expect(field).toBeFocused();
    await page.keyboard.type('Depo anahtarı');
    release();
    await expect(page.locator('[data-item-panel]')).toBeVisible();
    // The panel's arrival is not a place the person went: the line keeps the focus and adds nothing yet.
    await expect(field).toBeFocused();
    expect(posts).toEqual([]);
    await page.keyboard.type(' — yedek');
    await page.keyboard.press('Enter');
    await expect(itemRow(page, 'Depo anahtarı — yedek')).toBeVisible();
    expect(posts.map((body) => (JSON.parse(body) as { title?: unknown }).title)).toEqual([
      'Depo anahtarı — yedek',
    ]);
  });

  test('Alt+↓ while a title is edited goes to the next unread place, and the words typed are saved on the way', async ({
    page,
    signIn,
    api,
    tenant,
    room,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Okunmamış depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await room({
      members: ['dogancan', 'alice'],
      messages: [{ by: 'alice', text: 'Raflar geldi mi?' }],
    });
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Forklift kiralama');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    await ontoTitle(page, row);
    await page.keyboard.press('F2');
    const field = page.getByRole('textbox', { name: /^Title of / });
    await expect(field).toBeFocused();
    await page.keyboard.type('Forklift kiralama — iki gün');
    await expect(field).toHaveValue('Forklift kiralama — iki gün');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}/);
    await expect
      .poll(async () => {
        const item = await owner.get<WorkItem>(
          `/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`,
        );
        return item.title;
      })
      .toBe('Forklift kiralama — iki gün');
  });

  test('a change that never reaches the server puts the cell back and says so; Try again sends it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Kopuk depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}${WITH_ESTIMATE}`);
    await projectReady(page, name);
    const row = itemRow(page, 'Yangın tüpü denetimi');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const same = page.locator(`[data-item-id="${itemId}"]`);
    // Its words as the document holds them: an empty cell's hint and its spoken name are two runs (D-458).
    const was = (await same.locator('[data-cell="estimate"]').textContent()) ?? '';
    const cut = `**/work-items/${itemId}`;
    await page.route(cut, (route) =>
      route.request().method() === 'PATCH' ? route.abort('internetdisconnected') : route.continue(),
    );
    await same.locator('[data-cell="estimate"]').click();
    await page.keyboard.type('3h');
    await page.keyboard.press('Enter');
    const said = page.getByText(/^Couldn’t save the estimate of .+\. Check your connection\.$/);
    await expect(said).toBeVisible();
    await expect(same.locator('[data-cell="estimate"]')).toHaveText(was);
    // Said once: in the toast, not again beside the row.
    await expect(same.getByText(/connection/)).toHaveCount(0);
    await page.unroute(cut);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(same.locator('[data-cell="estimate"]')).toHaveText('3h');
    await expect
      .poll(async () => {
        const item = await owner.get<WorkItem>(
          `/api/workspaces/${tenant.workspaceId}/work-items/${itemId}`,
        );
        return item.estimateMinutes;
      })
      .toBe(180);
  });

  test('a title the server took fades from the editing fill over 1.2s; none under reduced motion, none in forced colours (spec §7) @look', async ({
    page,
    browserName,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Solan depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    const itemId = await row.getAttribute('data-item-id');
    if (itemId === null) throw new Error('no item row');
    const same = page.locator(`[data-item-id="${itemId}"]`);
    const cell = same.locator('[data-cell="title"]');
    /** Renames the item in its cell and waits for the server's answer, said in the toast. */
    const rename = async (title: string): Promise<void> => {
      await ontoTitle(page, same);
      await page.keyboard.press('F2');
      await page.keyboard.type(title);
      await page.keyboard.press('Enter');
      await expect(page.getByText(new RegExp(`set to “${title}”$`))).toBeVisible();
    };
    /**
     * Holds every saved cell's fade at its first frame from the moment it starts, so a slow runner cannot see it over before
     * it is read; `false` lets it run again.
     */
    const holdFades = (held: boolean): Promise<void> =>
      page.evaluate((on) => {
        const id = 'hold-saved-fades';
        document.getElementById(id)?.remove();
        if (!on) return;
        const hold = document.createElement('style');
        hold.id = id;
        hold.textContent = '[data-cell][data-saved] { animation-play-state: paused !important; }';
        document.head.append(hold);
      }, held);
    /** The held fade: the cell's fill at its first frame, the accent's soft fill, and its length. */
    const fadeAtStart = (): Promise<{
      readonly length: number | null;
      readonly fill: string;
      readonly soft: string;
    }> =>
      cell.evaluate((element) => {
        const fade = element
          .getAnimations()
          .find((each) => each instanceof CSSAnimation && each.animationName === 'cell-saved');
        if (fade === undefined) throw new Error('no fade on the saved cell');
        fade.currentTime = 0;
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--accent-soft)';
        element.append(probe);
        const soft = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const length = fade.effect?.getComputedTiming().duration;
        return {
          length: typeof length === 'number' ? length : null,
          fill: getComputedStyle(element).backgroundColor,
          soft,
        };
      });

    // Taken: the cell starts from the accent's soft fill and fades over 1.2s; the mark goes when it ends. The suite runs under
    // reduced motion; motion is let back for this part.
    const finishFades = (): Promise<void> =>
      cell.evaluate((element) => {
        for (const each of element.getAnimations()) each.finish();
      });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await holdFades(true);
    await rename('Kira sözleşmesi — imzalı');
    await expect(cell).toHaveAttribute('data-saved', '');
    const fade = await fadeAtStart();
    expect(fade.length).toBe(1200);
    expect(fade.fill).toBe(fade.soft);
    await finishFades();
    await expect(cell).not.toHaveAttribute('data-saved');

    // Reduced motion: the cell is not marked at all, and a mark would have no length, so no fill shows either way.
    await holdFades(false);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await rename('Kira sözleşmesi — arşiv');
    await expect(cell).not.toHaveAttribute('data-saved');
    expect(
      await cell.evaluate((element) => {
        element.setAttribute('data-saved', '');
        const length = getComputedStyle(element).animationDuration;
        element.removeAttribute('data-saved');
        return length;
      }),
    ).toBe('0s');

    // Forced colours paint every ground the system's: the fade's first frame is the row's own ground under it, no fill seen.
    // Chromium alone: Playwright's WebKit answers `(forced-colors: active)` when it is emulated but does not force the palette,
    // so the fill there is the page's own and says nothing about forced colours.
    if (browserName !== 'chromium') return;
    await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'active' });
    await holdFades(true);
    await rename('Kira sözleşmesi — son');
    const forced = await fadeAtStart();
    expect(forced.length).toBe(1200);
    const ground = await cell.evaluate((element) => {
      for (let up = element.parentElement; up !== null; up = up.parentElement) {
        const fill = getComputedStyle(up).backgroundColor;
        if (fill !== 'rgba(0, 0, 0, 0)') return fill;
      }
      return null;
    });
    expect(forced.fill).toBe(ground);
    await finishFades();
    await holdFades(false);
    await page.emulateMedia({ forcedColors: 'none' });
  });

  test('a row is carried from its grip alone: pressed on its title it stays, and the grip lifts it @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Tutamaç depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    // A carried row leaves its place in the gap, hidden from a screen reader.
    const place = page.locator('[data-item-row][aria-hidden="true"]');
    const order = (): Promise<(string | null)[]> =>
      page
        .locator('[data-item-row][data-item-id]')
        .evaluateAll((rows) => rows.map((each) => each.getAttribute('data-item-id')));
    const before = await order();
    const title = await row.getByText('Kira sözleşmesi').boundingBox();
    if (title === null) throw new Error('no title');
    await page.mouse.move(title.x + 20, title.y + title.height / 2);
    await page.mouse.down();
    await page.mouse.move(title.x + 20, title.y + title.height / 2 + 12, { steps: 3 });
    await page.mouse.move(title.x + 20, title.y + 80, { steps: 6 });
    await page.mouse.up();
    // Let go 80px lower, a row carried from its title would have been dropped there: the rows are in their order still.
    await expect(place).toHaveCount(0);
    expect(await order()).toEqual(before);
    await page.keyboard.press('Escape');

    const x = await gripX(page, 'Kira sözleşmesi');
    await expect(row.locator('[data-drag-handle]')).toHaveCSS('cursor', 'grab');
    await page.mouse.move(x, title.y + title.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, title.y + title.height / 2 + 12, { steps: 3 });
    await page.mouse.move(x, title.y + 80, { steps: 6 });
    await expect(place).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(place).toHaveCount(0);
  });
});

test('a guest’s change of an item sent straight to the API is refused', async ({
  newcomer,
  world,
}) => {
  test.setTimeout(120_000);
  const owner = await newcomer('edit-owner');
  const guest = await newcomer('edit-guest');
  const workspace = await workspaceFor(owner);
  const made = await makeProject(owner.api, workspace, uniqueName('Misafir depo'));
  const stage = made.stages[0];
  if (stage === undefined) throw new Error('the project has no stages');
  const item = await owner.api.post<WorkItem>(`/api/workspaces/${workspace.id}/work-items`, {
    title: 'Raf sistemi kurulumu',
    projectId: made.detail.id,
    parentId: stage.id,
  });
  const channel = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
    name: uniqueName('misafir'),
  });
  await admitGuest(
    world.database,
    workspace.id,
    owner.userId,
    guest.userId,
    [channel.id],
    ['projects'],
  );
  // The page draws nothing to edit: the cells say they are read-only, F2 opens no editor.
  const page = await guest.page();
  await skipReleaseNotes(page.context());
  await page.goto(made.path);
  await projectReady(page, made.detail.name);
  const row = itemRow(page, 'Raf sistemi kurulumu');
  await expect(row.locator('[data-cell="title"]')).toHaveAttribute('aria-readonly', 'true');
  await expect(row.locator('[data-drag-handle]')).toHaveCount(0);
  await ontoTitle(page, row);
  await page.keyboard.press('F2');
  await expect(page.locator('[data-cell-editor]')).toHaveCount(0);
  // Sent straight to the API, the change is refused.
  await expect(
    guest.api.patch(`/api/workspaces/${workspace.id}/work-items/${item.id}`, {
      title: 'Misafirin adı',
      expectedUpdatedAt: item.updatedAt,
    }),
  ).rejects.toThrow(/answered 403/);
  const after = await owner.api.get<WorkItem>(
    `/api/workspaces/${workspace.id}/work-items/${item.id}`,
  );
  expect(after.title).toBe('Raf sistemi kurulumu');
});
