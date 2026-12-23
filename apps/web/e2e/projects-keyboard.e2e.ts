/**
 * The projects module with the keyboard alone (plan G9.4): a project made, three levels of items made under it, two items linked
 * in the panel's Dependencies, a card moved by its menu, a stage closed, an item opened from the palette. Every step is a key:
 * nothing here clicks, hovers or types into a field the focus has not reached. Along the way the focus order is asserted (the
 * stops come in the order the page reads) and the ring is asserted ON the control that holds the focus (2px, offset 0 for a
 * standalone control, inward for one packed in a row or a menu).
 *
 * The screens' own rings are measured to the pixel in `projects-focus.e2e.ts`; this spec asks the other question, whether every
 * step of the work has a path at all.
 */
import { errors } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { onEngine, shellReady, uniqueName } from './support';
import type { SnapshotItem, WorkItemLinks } from '@purlay/types';
import {
  addItem,
  itemRow,
  makeProject,
  projectReady,
  snapshotOf,
  stageRow,
} from './projects-world';

/** What the focused element is called, for a failure message that reads as a path. */
const focusedName = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return 'nothing';
    const labelled =
      element instanceof HTMLInputElement
        ? [...(element.labels ?? [])].map((each) => each.textContent.trim()).join(' ')
        : '';
    const label =
      element.getAttribute('aria-label') ??
      (labelled === '' ? element.textContent.trim().slice(0, 40) : labelled);
    return `<${element.tagName.toLowerCase()} ${element.getAttribute('role') ?? ''}> ${label}`;
  });

/**
 * Tabs until `target` holds the focus, and says every stop it passed. A target the Tab never reaches in `limit` presses is a
 * control a keyboard cannot get to.
 */
const tabTo = async (
  page: Page,
  target: Locator,
  limit = 60,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
): Promise<readonly string[]> => {
  const passed: string[] = [];
  const holds = (): Promise<boolean> =>
    target.evaluateAll((elements) =>
      elements.some((element) => element === document.activeElement),
    );
  for (let press = 0; press < limit; press++) {
    if (await holds().catch(() => false)) return passed;
    await page.keyboard.press(key);
    passed.push(await focusedName(page));
  }
  throw new Error(
    `Tab did not reach it in ${String(limit)} presses; it passed:\n${passed.join('\n')}`,
  );
};

/** How long one ↓ may take to move the focus before the walk counts it as the end of the list. */
const FOCUS_MOVE_TIMEOUT = 2_000;

/**
 * Walks down a menu, a list or a tree with ↓ until `target` holds the focus. A Radix menu moves its focus in a timeout after
 * the keydown (`@radix-ui/react-roving-focus`), so each look waits for the focus to leave where it was: a look taken before
 * that timeout sees the previous item, presses again, and walks past the target to the menu's end.
 */
const arrowTo = async (page: Page, target: Locator, limit = 30): Promise<void> => {
  const holds = (): Promise<boolean> =>
    target.evaluateAll((elements) =>
      elements.some((element) => element === document.activeElement),
    );
  for (let press = 0; press < limit; press++) {
    if (await holds()) return;
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press('ArrowDown');
    const moved = await page
      .waitForFunction((previous) => document.activeElement !== previous, before, {
        timeout: FOCUS_MOVE_TIMEOUT,
      })
      .then(
        () => true,
        (error: unknown) => {
          if (error instanceof errors.TimeoutError) return false;
          throw error;
        },
      );
    await before.dispose();
    // ↓ moved nothing: the end of a list that does not wrap.
    if (!moved) break;
  }
  if (await holds()) return;
  throw new Error(
    `↓ did not reach it within ${String(limit)} presses; the focus is on ${await focusedName(page)}`,
  );
};

/** Into the List by Tab, the roving stop, then down its rows with ↓ until `row` holds the focus. */
const walkRowsTo = async (page: Page, row: Locator): Promise<void> => {
  const stop = page.getByRole('main').getByRole('treegrid').locator('[role="row"][tabindex="0"]');
  if (!(await row.evaluate((element) => element === document.activeElement))) {
    const inside = await page.evaluate(
      () => document.activeElement?.closest('[role="treegrid"]') !== null,
    );
    if (!inside) {
      await tabTo(page, stop);
      await expectRingOnFocused(page, 'the List’s row stop');
    }
  }
  await arrowTo(page, row);
};

/** A list box whose focus stays on its field: ↓ moves the field's `aria-activedescendant` to `option`, the row Enter takes. */
const markWithArrows = async (page: Page, option: Locator, limit = 12): Promise<void> => {
  const marked = (): Promise<boolean> =>
    option.evaluate(
      (element) => document.activeElement?.getAttribute('aria-activedescendant') === element.id,
    );
  for (let press = 0; press < limit; press++) {
    if (await marked()) return;
    await page.keyboard.press('ArrowDown');
  }
  expect(await marked(), `↓ did not reach it in ${String(limit)} presses`).toBe(true);
};

/** The stops after this one, in order: each Tab lands on the next of `targets`. */
const expectTabOrder = async (page: Page, targets: readonly Locator[]): Promise<void> => {
  for (const target of targets) {
    await page.keyboard.press('Tab');
    await expect(target, `the next stop is ${await focusedName(page)}`).toBeFocused();
  }
};

/**
 * The ring is on the control the focus is on. A button, link, row or card draws a 2px outline on itself (a radio or box drawn by
 * its frame: on the frame round it), where the owner's rule puts it: offset 0 on a standalone control, inward (negative) on one
 * packed in a row, a menu or a list. A field where words are typed, or a picker drawn as one, says the focus by its own edge
 * instead (the accent border and its halo, `work-field.tsx`), which the page draws with no outline.
 */
const expectRingOnFocused = async (page: Page, what: string): Promise<void> => {
  const ring = await page.evaluate(() => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement)) return null;
    const box = focused.getBoundingClientRect();
    const framed = box.width <= 1 || box.height <= 1 ? focused.parentElement : focused;
    if (framed === null) return null;
    const style = getComputedStyle(framed);
    // A field says the focus by its edge and halo (`work-field.tsx`); so does a picker drawn as a field, with no outline of its own.
    const typed =
      focused instanceof HTMLTextAreaElement ||
      (focused instanceof HTMLInputElement && !['checkbox', 'radio'].includes(focused.type)) ||
      (style.outlineStyle === 'none' && style.boxShadow !== 'none');
    return {
      focusVisible: focused.matches(':focus-visible'),
      typed,
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      offset: Number.parseFloat(style.outlineOffset),
      halo: style.boxShadow,
      shown: framed.getBoundingClientRect().width > 0,
    };
  });
  expect(ring?.shown, `${what}: the control is drawn`).toBe(true);
  if (ring?.typed === true) {
    expect(ring.halo, `${what}: the field’s edge says the focus`).not.toBe('none');
    return;
  }
  expect(ring?.focusVisible, `${what}: the keyboard's focus is :focus-visible`).toBe(true);
  expect(ring?.style, `${what}: an outline is drawn`).not.toBe('none');
  expect(ring?.width, `${what}: 2px`).toBe(2);
  expect(ring?.offset ?? 1, `${what}: on the control or inside it`).toBeLessThanOrEqual(0);
};

/** The focus on the named control, with its ring on it: said once, for a step that lands the focus. */
const focusedWithRing = async (page: Page, target: Locator, what: string): Promise<void> => {
  await expect(target, what).toBeFocused();
  await expectRingOnFocused(page, what);
};

/** The panel's More menu, Add sub-item, a title and Enter, Escape: three keys' worth of steps, each taken by the keyboard. */
const addSubItem = async (page: Page, panel: Locator, title: string): Promise<void> => {
  await tabTo(page, panel.getByRole('button', { name: 'More', exact: true }));
  await page.keyboard.press('Enter');
  await arrowTo(page, page.getByRole('menu').getByRole('menuitem', { name: 'Add sub-item' }));
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('textbox', { name: 'Add sub-item' })).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await expect(panel.locator('[data-sub-item]', { hasText: title })).toBeVisible();
  await page.keyboard.press('Escape');
  await focusedWithRing(page, panel.getByRole('button', { name: 'Add sub-item' }), 'Add sub-item');
};

test.describe('the projects module by keyboard alone', () => {
  test.beforeEach(({ page }) => {
    // A phone has no keyboard to speak of; the desktop is the window the plan's path is for.
    test.skip((page.viewportSize()?.width ?? 0) < 900, 'the desktop path');
  });

  test('a project is made, filled three levels deep, and two items linked @look', async ({
    page,
    signIn,
    tenant,
    api,
  }) => {
    test.setTimeout(120_000);
    const name = uniqueName('Klavye deposu');
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);

    // New project: the sidebar's link, in the order the sidebar reads, then the dialog.
    const newProject = page.getByRole('link', { name: 'New project' });
    await tabTo(page, newProject);
    await expectRingOnFocused(page, 'the sidebar’s New project link');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    // The template cards are one stop each, in reading order; the name follows, the lead, the key, both dates, then the buttons.
    await focusedWithRing(
      page,
      dialog.getByRole('radio', { name: /^Staged delivery/ }),
      'the chosen template',
    );
    await expectTabOrder(page, [
      dialog.getByRole('radio', { name: /^Software team/ }),
      dialog.getByRole('radio', { name: /^Simple list/ }),
      dialog.getByRole('radio', { name: /^Blank/ }),
      dialog.getByRole('textbox', { name: 'Name' }),
    ]);
    await expectRingOnFocused(page, 'the name field');
    await page.keyboard.type(name);
    await expectTabOrder(page, [dialog.getByRole('button', { name: /^Lead/ })]);
    await expectRingOnFocused(page, 'the lead’s button');
    const create = dialog.getByRole('button', { name: 'Create project' });
    await tabTo(page, create);
    await expectRingOnFocused(page, 'Create project');
    await page.keyboard.press('Enter');
    // Back on the Overview, which says it was made, with Open: the toast's button is a stop the keyboard reaches.
    await expect(page).toHaveURL(new RegExp(`/w/${tenant.slug}/projects$`));
    await expect(dialog).toBeHidden();
    // The palette finds it by its name, and Enter opens it (the toast's Open is 41 stops away and gone in 12 s).
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await page.keyboard.type(name);
    await expect(palette.getByRole('option', { name: new RegExp(`^${name}`) })).toBeVisible();
    await page.keyboard.press('Enter');
    await projectReady(page, name);
    const projectId = /\/projects\/p\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';

    // New item is a stop of the head; Enter opens the add row, a title and Enter make a task under the current stage, and
    // Escape closes the row with the focus back on the button that opened it.
    const main = page.getByRole('main');
    const newItemButton = main.getByRole('button', { name: 'New item', exact: true });
    await tabTo(page, newItemButton);
    await expectRingOnFocused(page, 'New item');
    // Enter opens New item in full (D-385); Escape closes it with the focus back on the button.
    await page.keyboard.press('Enter');
    const newItemDialog = page.getByRole('dialog', { name: 'New item' });
    await expect(newItemDialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(newItemDialog).toBeHidden();
    await focusedWithRing(page, newItemButton, 'New item, once its dialog is closed');
    // C is the quick line: a title and Enter make a task under the current stage, and Escape closes the row.
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await page.keyboard.press('c');
    const addRow = main.getByRole('textbox', { name: 'New item', exact: true });
    await expect(addRow).toBeFocused();
    await page.keyboard.type('Zemin hazırlığı');
    await page.keyboard.press('Enter');
    const row = itemRow(page, 'Zemin hazırlığı');
    await expect(row).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(addRow).toBeHidden();

    // Into the List by Tab, down its rows by the arrows: Enter opens the item in the panel.
    await walkRowsTo(page, row);
    await focusedWithRing(page, row, 'the task’s row');
    await page.keyboard.press('Enter');
    const panel = page.locator('[data-item-panel]');
    await expect(panel).toBeVisible();
    const more = panel.getByRole('button', { name: 'More', exact: true });
    await tabTo(page, more);
    await expectRingOnFocused(page, 'the panel’s More');
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await arrowTo(page, menu.getByRole('menuitem', { name: 'Add sub-item' }));
    await expectRingOnFocused(page, 'the menu’s Add sub-item');
    await page.keyboard.press('Enter');
    // The field Add sub-item asked for takes the focus; a title and Enter add it, Escape gives the focus back to the button.
    const subField = panel.getByRole('textbox', { name: 'Add sub-item' });
    await expect(subField).toBeFocused();
    await page.keyboard.type('Beton dökümü');
    await page.keyboard.press('Enter');
    const subItem = panel.locator('[data-sub-item]', { hasText: 'Beton dökümü' });
    await expect(subItem).toBeVisible();
    await page.keyboard.press('Escape');
    await focusedWithRing(
      page,
      panel.getByRole('button', { name: 'Add sub-item' }),
      'Add sub-item',
    );
    // The sub-item is a stop of the panel: Enter opens it in the panel, and a third level is made the same way.
    await tabTo(page, subItem);
    await expectRingOnFocused(page, 'the sub-item in the panel');
    await page.keyboard.press('Enter');
    await expect(panel).toContainText('Beton dökümü');
    // The stage, the task and its sub-item are the three levels: a sub-item has no menu entry for a fourth.
    await tabTo(page, panel.getByRole('button', { name: 'More', exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Add sub-item' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await focusedWithRing(
      page,
      panel.getByRole('button', { name: 'More', exact: true }),
      'More, once its menu is closed',
    );
    // The parent is the panel's first stop: Enter goes up a level, where a sibling is added the same way.
    await tabTo(page, panel.getByRole('button', { name: /^[A-Z0-9]+-\d+$/ }), 8, 'Shift+Tab');
    await expectRingOnFocused(page, 'the parent in the sub-item’s panel');
    await page.keyboard.press('Enter');
    await addSubItem(page, panel, 'Çelik hasır');

    // Two items linked in Dependencies: the second sub-item waits on the first.
    await tabTo(page, panel.locator('[data-sub-item]', { hasText: 'Çelik hasır' }));
    await page.keyboard.press('Enter');
    await expect(
      panel.getByRole('textbox', { name: 'Title' }).or(panel.locator('textarea').first()),
    ).toHaveValue('Çelik hasır');
    const deps = panel.getByRole('region', { name: /^Dependencies/ });
    await tabTo(page, deps.getByRole('button', { name: 'Add link' }));
    await expectRingOnFocused(page, 'Add link');
    await page.keyboard.press('Enter');
    const popover = page.getByRole('dialog', { name: 'Add link' });
    await expect(popover).toBeVisible();
    // The popover opens on its search field; the kind of link is the one radio stop before it, and the arrows choose within it.
    const search = popover.getByRole('combobox', { name: /Find an item/ });
    await focusedWithRing(page, search, 'the link’s search');
    await page.keyboard.press('Shift+Tab');
    const kind = popover.getByRole('radio', { name: 'Blocked by' });
    for (let press = 0; press < 4 && !(await kind.isChecked()); press++)
      await page.keyboard.press('ArrowRight');
    await expect(kind).toBeChecked();
    await focusedWithRing(page, kind, 'the kind of link');
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await page.keyboard.type('Beton');
    await expect(popover.getByRole('option', { name: /Beton dökümü/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(deps).toContainText('Beton dökümü');

    // What the keys did is what the server holds: three levels, and the one link, waiting on the other.
    const owner = api('dogancan');
    const items = await snapshotOf(owner, tenant.workspaceId, projectId);
    const byTitle = (title: string): SnapshotItem => {
      const found = items.find((each) => each.title === title);
      if (found === undefined) throw new Error(`the server holds no "${title}"`);
      return found;
    };
    const task = byTitle('Zemin hazırlığı');
    const stage = items.find((each) => each.id === task.parentId);
    expect(stage?.title, 'the task is in the current stage').toBe('Plan');
    expect(stage?.parentId, 'the stage is at the top').toBeNull();
    expect(byTitle('Beton dökümü').parentId).toBe(task.id);
    expect(byTitle('Çelik hasır').parentId).toBe(task.id);
    const links = await owner.get<WorkItemLinks>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${byTitle('Çelik hasır').id}/links`,
    );
    expect(links.blockedBy.map((entry) => entry.item.id)).toEqual([byTitle('Beton dökümü').id]);
  });

  test('an item found in the palette, a card moved by its menu, and a stage closed @look', async ({
    page,
    signIn,
    tenant,
    api,
  }) => {
    test.setTimeout(120_000);
    const owner = api('dogancan');
    const name = uniqueName('Klavye panosu');
    // Every spec shares the workspace, and others make a "Raf montajı" too: the palette must find this test's one alone.
    const title = uniqueName('Raf montajı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [plan] = made.stages;
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, title, {
      parentId: plan?.id,
    });
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);

    // The palette finds the item by its words, and Enter opens it in the panel with the focus in it.
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await page.keyboard.type(title);
    const hit = palette
      .getByRole('option')
      .filter({ hasText: title })
      .filter({ hasNotText: 'Search messages' });
    await expect(hit).toBeVisible();
    // The row Enter would take is the one marked: ↓ walks to the item, and the mark says so.
    await markWithArrows(page, hit);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/projects/p/${made.detail.id}\\?item=${task.id}`));
    const panel = page.locator('[data-item-panel]');
    await expect(panel).toContainText(title);
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.closest('[data-item-panel]') !== null),
      )
      .toBe(true);

    // Escape closes the panel; the Board is a link of the view bar, a stop of the keyboard, and the card is a stop of the Board.
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    const main = page.getByRole('main');
    const board = main
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true });
    const views = main.getByRole('navigation', { name: 'Views' });
    await tabTo(page, views.getByRole('link', { name: 'List', exact: true }), 30, 'Shift+Tab');
    await expectRingOnFocused(page, 'the List tab');
    // One stop for the whole bar: → walks its tabs and their menus.
    for (
      let press = 0;
      press < 6 && !(await board.evaluate((el) => el === document.activeElement));
      press++
    )
      await page.keyboard.press('ArrowRight');
    await focusedWithRing(page, board, 'the Board tab');
    await expectRingOnFocused(page, 'the Board link');
    await page.keyboard.press('Enter');
    const card = main.getByRole('listitem', { name: title });
    await expect(card).toBeVisible();
    await tabTo(page, card);
    await expectRingOnFocused(page, 'the card');
    // Its menu opens from the card with the menu key (or Shift+F10), and a status is chosen with the arrows and Enter.
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: /^More for / });
    await expect(menu).toBeVisible();
    await arrowTo(page, menu.getByRole('menuitemradio', { name: /^In progress/ }));
    await expectRingOnFocused(page, 'the menu’s In progress');
    await page.keyboard.press('Enter');
    const inProgress = made.detail.statuses.find((each) => each.name === 'In progress');
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (each) => each.id === task.id,
          )?.statusId,
      )
      .toBe(inProgress?.id);
    // The card keeps the focus where it moved to.
    await expect(
      main.getByRole('region', { name: /^In progress, / }).getByRole('listitem', { name: title }),
    ).toBeFocused();

    // Back to the List by the bar: ← from the Board tab, Enter.
    await tabTo(page, board, 30, 'Shift+Tab');
    await page.keyboard.press('ArrowLeft');
    await expect(views.getByRole('link', { name: 'List', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    const row = itemRow(page, title);
    await expect(row).toBeVisible();
    await walkRowsTo(page, row);
    await focusedWithRing(page, row, 'the task’s row');
    // The row's menu opens with the menu key too: Move to stage… opens the places, and ↓ Enter takes one.
    await page.keyboard.press('Shift+F10');
    const rowMenu = page.getByRole('menu', { name: /^More for / });
    await expect(rowMenu).toBeVisible();
    await arrowTo(page, rowMenu.getByRole('menuitem', { name: 'Move to stage…' }));
    await page.keyboard.press('Enter');
    const places = page.getByRole('listbox', { name: 'Move to stage…' });
    await expect(places).toBeVisible();
    await markWithArrows(page, places.getByRole('option', { name: 'Prepare' }));
    await page.keyboard.press('Enter');
    const prepare = made.stages[1];
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (each) => each.id === task.id,
          )?.parentId,
      )
      .toBe(prepare?.id);

    // Plan has nothing open in it now (the task went to Prepare): it is closed from its row: Tab reaches its Close stage, the dialog asks, Enter on Close does it.
    const planStage = stageRow(page, 'Plan');
    await expect(planStage).toBeVisible();
    await expect(places).toBeHidden();
    // Moving a row can replace its menu trigger. Re-enter the tree through its keyboard stop.
    const rowStop = main.getByRole('treegrid').locator('[role="row"][tabindex="0"]');
    await tabTo(page, rowStop);
    await page.keyboard.press('Home');
    await focusedWithRing(page, planStage, 'the Plan stage’s row');
    await page.keyboard.press('Tab');
    const closeStage = planStage.getByRole('button', { name: 'Close stage' });
    await focusedWithRing(page, closeStage, 'Close stage');
    await page.keyboard.press('Enter');
    const question = page.getByRole('dialog', { name: 'Close “Plan”?' });
    await expect(question).toBeVisible();
    const confirm = question.getByRole('button', { name: 'Close stage' });
    await tabTo(page, confirm, 6);
    await expectRingOnFocused(page, 'the dialog’s Close stage');
    await page.keyboard.press('Enter');
    await expect(question).toBeHidden();
    await expect
      .poll(
        async () =>
          (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
            (each) => each.title === 'Plan',
          )?.state,
      )
      .toBe('done');
  });

  test('the List’s head is reached from its first row, and a row the keys reach is never under it (D-429) @look', async ({
    page,
    signIn,
    tenant,
    api,
  }, info) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Uzun liste');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const plan = made.stages[0];
    if (plan === undefined) throw new Error('the project has no stages');
    // Enough rows that the List scrolls past 2 000 px: one at a time, so they are numbered in order.
    for (let at = 1; at <= 70; at += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Satır ${String(at)}`, {
        parentId: plan.id,
      });
    await signIn();
    await page.goto(`${made.path}?sort=due`);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    const head = grid.getByRole('columnheader');
    const firstRow = grid.locator('[aria-rowindex="2"]');

    // WebKit's Tab reaches form controls alone on macOS: there the List is entered at its row, the walk is the same.
    if (onEngine(info, 'webkit')) await firstRow.focus();
    else await tabTo(page, firstRow);
    await expect(firstRow).toBeFocused();

    await page.keyboard.press('ArrowUp');
    await focusedWithRing(page, head.filter({ hasText: 'Item' }), 'the Item head');
    for (let press = 0; press < 3; press += 1) await page.keyboard.press('ArrowRight');
    const due = head.filter({ hasText: 'Due' });
    await focusedWithRing(page, due, 'the Due head');
    await expect(due).toHaveAttribute('aria-sort', 'ascending');
    // One Tab stop for the grid, wherever its focus is.
    await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await expect(firstRow).toBeFocused();

    /** Where the focused row sits against the head's band and the List's own bottom edge. */
    const clearance = (): Promise<{ readonly above: number; readonly below: number }> =>
      page.evaluate(() => {
        const row = document.activeElement;
        const scroller = row?.closest('[role="treegrid"]');
        const band = scroller?.querySelector('[role="rowgroup"]');
        if (
          !(row instanceof HTMLElement) ||
          !(scroller instanceof HTMLElement) ||
          !(band instanceof HTMLElement)
        )
          throw new Error('the focus is not on a row of the List');
        const box = row.getBoundingClientRect();
        const edge = scroller.getBoundingClientRect();
        return {
          above: box.top - band.getBoundingClientRect().bottom,
          below: edge.top + scroller.clientHeight - box.bottom,
        };
      });
    for (const key of [
      'PageDown',
      'PageDown',
      'PageDown',
      'PageUp',
      'PageUp',
      'ArrowUp',
      'ArrowUp',
    ]) {
      await page.keyboard.press(key);
      const { above, below } = await clearance();
      expect(above, `after ${key} the row is clear of the head`).toBeGreaterThanOrEqual(0);
      expect(below, `after ${key} the row is above the List's bottom edge`).toBeGreaterThanOrEqual(
        0,
      );
    }
    // Brought back up by the keys, a row stops the ring's 8 px short of the head (UX §7, room for the ring).
    expect((await clearance()).above).toBeGreaterThanOrEqual(7.5);

    // Past 2 000 px the head is still at the top of the List.
    await grid.evaluate((element) => {
      element.scrollTop = 2000;
    });
    await expect
      .poll(() => grid.evaluate((element) => element.scrollTop))
      .toBeGreaterThanOrEqual(2000);
    const pinned = await grid.evaluate((element) => {
      const band = element.querySelector('[role="rowgroup"]');
      return band === null
        ? null
        : band.getBoundingClientRect().top - element.getBoundingClientRect().top;
    });
    expect(pinned).not.toBeNull();
    expect(Math.abs(pinned ?? 99)).toBeLessThanOrEqual(1);
    await expect(head.filter({ hasText: 'Due' })).toBeInViewport();
  });

  test('a head that held the List’s tab stop and is hidden from Fields hands it back, and Tab reaches the List (D-429, D-433)', async ({
    page,
    signIn,
    tenant,
    api,
  }, info) => {
    // WebKit's Tab reaches form controls alone on macOS: there the List is entered at its row and the stop is counted.
    const webkit = onEngine(info, 'webkit');
    const owner = api('dogancan');
    const name = uniqueName('Gizlenen sütun');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const plan = made.stages[0];
    if (plan === undefined) throw new Error('the project has no stages');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Pencere ölçüsü', {
      parentId: plan.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    const roving = grid.locator('[tabindex="0"][aria-rowindex], [tabindex="0"][data-head-cell]');

    if (webkit) await grid.locator('[aria-rowindex="2"]').focus();
    else await tabTo(page, grid.locator('[aria-rowindex="2"]'));
    await page.keyboard.press('ArrowUp');
    // End goes to the head row's last cell, which for who may add a field is the "+" (D-457); the last column is one step back.
    await page.keyboard.press('End');
    await expect(grid.getByRole('button', { name: 'Add field' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(grid.getByRole('columnheader', { name: 'Estimate' })).toBeFocused();
    // Fields hides the last column: the head that held the stop is gone, and Escape gives the focus back to Fields.
    const fields = page.getByRole('main').getByRole('button', { name: /^Fields/ });
    await fields.click();
    await page
      .getByRole('dialog', { name: 'The List’s columns' })
      .getByRole('checkbox', { name: 'Estimate' })
      .click();
    await page.keyboard.press('Escape');
    await expect(fields).toBeFocused();
    await expect(grid.getByRole('columnheader', { name: 'Estimate' })).toHaveCount(0);
    await expect(roving).toHaveCount(1);
    await tabTo(page, roving);
  });
});
