/**
 * Work inside a project, end to end (M3, plan Task 3.19): a person makes a project from Staged delivery in the New project
 * dialog and adds its three levels in the List; a close the server refuses is said under the stage, and a status it refuses
 * moves back; a comment's mention reaches the member it names; a card moves on the Board by the pointer, by its menu and by a
 * number key; a branch moves under another parent from the panel; and the tree is walked with the keyboard alone.
 *
 * Each test makes its own project through the API (but the first, which makes it through the dialog), and every claim of the
 * page is held against what the server has: the snapshot the views are drawn from, or the item itself.
 */
import type { Locator, Page } from '@playwright/test';
import type { WorkItem, WorkItemCommentPage } from '@purlay/types';
import { expect, tabTo, test } from './fixtures';
import {
  STAGED_DELIVERY_STAGES,
  addItem,
  itemRow,
  keyOf,
  makeProject,
  projectReady,
  snapshotOf,
  stageRow,
} from './projects-world';
import { WEBKIT_TAB, chooseInSubmenu, isNarrow, onEngine, shellReady, uniqueName } from './support';

/** The stage headings of the List, top to bottom, by the title their button shows (its count after it). */
const stageTitles = (page: Page): Promise<string[]> =>
  page
    .getByRole('main')
    .locator('[data-stage-row] button[aria-expanded]')
    .evaluateAll((buttons) => buttons.map((button) => button.textContent.replace(/\s*\d+$/, '')));

/** The panel of the item that is open. */
const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

/**
 * Every value one attribute of the elements a selector finds took, in order, as the page drew them: what a person saw
 * between two assertions, an optimistic change and its undoing included. Read back with `seen`.
 */
const watch = async (page: Page, selector: string, read: string): Promise<void> => {
  await page.evaluate(
    ({ selector: watched, read: attribute }) => {
      const seen: string[] = [];
      (window as unknown as { __seen: string[] }).__seen = seen;
      const look = (): void => {
        const value = [...document.querySelectorAll(watched)]
          .map((element) =>
            attribute === 'text'
              ? element.textContent.trim()
              : (element.getAttribute(attribute) ?? ''),
          )
          .join(' | ');
        if (seen.at(-1) !== value) seen.push(value);
      };
      look();
      new MutationObserver(look).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
    },
    { selector, read },
  );
};
const seen = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);

test.describe('work inside a project', () => {
  test.beforeEach(({ page }) => {
    test.skip(
      isNarrow(page),
      'the flows are the same at every width; the narrow window is photographed and audited on its own',
    );
  });

  test('a project made from Staged delivery in the dialog, and its three levels added in the List', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const main = page.getByRole('main');
    await main.getByRole('link', { name: 'New project' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    const staged = dialog.getByRole('radio', { name: /^Staged delivery/ });
    await staged.click();
    await expect(staged).toHaveAttribute('aria-checked', 'true');
    await expect(dialog).toContainText(
      new RegExp(`Creates 5 stages:\\s*${STAGED_DELIVERY_STAGES.join('\\s*')}`),
    );
    const name = uniqueName('Depo kurulumu Gebze');
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    // The key is made from the name as it is typed. It is then given one of the test's own: a key another project of the
    // workspace holds is refused, and a second run against the same server would meet the first one's.
    const key = dialog.getByRole('textbox', { name: 'Key' });
    await expect(key).toHaveValue(/^[A-Z][A-Z0-9]{1,9}$/);
    await key.fill(`G${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${tenant.slug}/projects/p/[0-9a-f-]{36}$`));
    await expect(dialog).toBeHidden();
    await expect(main.getByRole('heading', { level: 1, name })).toBeVisible();
    // Its five stages, in the order the template makes them (all five are made in one millisecond).
    await expect.poll(() => stageTitles(page)).toEqual([...STAGED_DELIVERY_STAGES]);
    const projectId = new URL(page.url()).pathname.split('/').at(-1) ?? '';

    // A task, in the empty first stage, from its own Add item.
    const plan = stageRow(page, 'Plan');
    await plan.hover();
    await plan.getByRole('button', { name: 'Add item' }).click();
    const field = main.getByRole('textbox', { name: 'New item' });
    await expect(field).toBeFocused();
    await field.fill('Saha ölçümü — Iğdır');
    await field.press('Enter');
    const task = itemRow(page, 'Saha ölçümü — Iğdır');
    await expect(task).toHaveAttribute('aria-level', '2');
    await expect(field).toHaveValue('');
    await field.press('Escape');
    await expect(field).toBeHidden();

    // A sub-task, from the task's panel.
    await task.getByText('Saha ölçümü — Iğdır', { exact: true }).click();
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Add sub-item' }).click();
    const sub = panel.getByRole('textbox', { name: 'Add sub-item' });
    await expect(sub).toBeFocused();
    await sub.fill('Ölçü kâğıdı');
    await sub.press('Enter');
    await expect(panel.locator('[data-sub-item]', { hasText: 'Ölçü kâğıdı' })).toBeVisible();
    await expect(panel).toContainText('0 of 1 done');
    // Escape leaves the field; the panel's Close puts the focus back on the row it was opened from.
    await sub.press('Escape');
    await expect(sub).toBeHidden();
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toBeHidden();
    await expect(task).toBeFocused();
    await expect(page).not.toHaveURL(/item=/);

    // The task holds it: opened by the arrow, the sub-task is the third level.
    await expect(task).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(task).toHaveAttribute('aria-expanded', 'true');
    await expect(itemRow(page, 'Ölçü kâğıdı')).toHaveAttribute('aria-level', '3');

    // What the server holds: a stage, its task, the task's sub-task.
    const items = await snapshotOf(api('dogancan'), tenant.workspaceId, projectId);
    const byTitle = (title: string): (typeof items)[number] | undefined =>
      items.find((item) => item.title === title);
    expect(byTitle('Saha ölçümü — Iğdır')).toMatchObject({
      depth: 2,
      parentId: byTitle('Plan')?.id,
    });
    expect(byTitle('Ölçü kâğıdı')).toMatchObject({
      depth: 3,
      parentId: byTitle('Saha ölçümü — Iğdır')?.id,
    });
  });

  test('a refused close is said under its stage, and a refused status moves back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Kapanmayan aşama');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stage');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Vida sayımı', {
      parentId: task.id,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    // The stage: closed at once on the screen, refused by the server, open again, and the reason under it.
    const stage = stageRow(page, 'Plan');
    await watch(page, '[data-stage-row]', 'text');
    await stage.hover();
    const refused = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/work-items/${plan.id}`) &&
        response.request().method() === 'PATCH',
    );
    await stage.getByRole('button', { name: 'Close stage' }).click();
    // Closing asks first, with how many items are open (G0 M1).
    const asking = page.getByRole('dialog', { name: 'Close “Plan”?' });
    await expect(asking).toContainText('2 items in it are still open.');
    await asking.getByRole('button', { name: 'Close stage' }).click();
    expect((await refused).status()).toBe(409);
    const reason = page
      .getByRole('main')
      .getByRole('alert')
      // The design's refusal: a bold title with the count the server found open (the task and its sub-task), then what to do.
      .filter({ hasText: 'Stage can’t close: 2 items open.' });
    await expect(reason).toBeVisible();
    await expect(reason).toContainText(
      'Finish them or mark them not needed, then close the stage.',
    );
    // Under the stage it speaks of, above that stage's first row.
    const [stageBox, reasonBox, rowBox] = await Promise.all([
      stage.boundingBox(),
      reason.boundingBox(),
      itemRow(page, 'Raf montajı').boundingBox(),
    ]);
    expect(reasonBox?.y ?? 0).toBeGreaterThan(stageBox?.y ?? Number.POSITIVE_INFINITY);
    expect(reasonBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(rowBox?.y ?? 0);
    // Drawn closed, then drawn open again: Close stage is offered only on an open stage.
    await stage.hover();
    await expect(stage.getByRole('button', { name: 'Close stage' })).toBeVisible();
    const planStates = (await seen(page)).map(
      (rows) => rows.split(' | ').find((row) => row.startsWith('Plan')) ?? '',
    );
    expect(
      planStates.some((row) => !row.includes('Close stage')),
      `the stage was drawn closed before the refusal came back: ${JSON.stringify(planStates)}`,
    ).toBe(true);
    expect(planStates.at(-1)).toContain('Close stage');
    const stageNow = await owner.get<WorkItem>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${plan.id}`,
    );
    expect(stageNow.state).toBe('open');
    // The reason is let go.
    await reason.getByRole('button', { name: 'Close' }).click();
    await expect(reason).toBeHidden();

    // The task: Done by its number key in the status menu, refused for its open sub-task, and back to where it was.
    const status = itemRow(page, 'Raf montajı').getByRole('button', {
      name: /^Status of Raf montajı/,
    });
    await expect(status).toHaveAccessibleName('Status of Raf montajı: Not started');
    await watch(page, '[data-item-row] button[aria-label^="Status of Raf montajı"]', 'aria-label');
    await status.click();
    const menu = page.getByRole('menu', { name: /^Status of Raf montajı/ });
    const done = menu.getByRole('menuitemradio', { name: /^Done/ });
    const doneKey = ((await done.textContent()) ?? '').trim().slice(-1);
    expect(doneKey).toMatch(/^[1-9]$/);
    await page.keyboard.press(doneKey);
    await expect(itemRow(page, 'Raf montajı')).toContainText(
      /-\d+ can’t be done yet: 1 sub-item is open\./,
    );
    await expect(status).toHaveAccessibleName('Status of Raf montajı: Not started');
    expect(await seen(page)).toEqual([
      'Status of Raf montajı: Not started',
      'Status of Raf montajı: Done',
      'Status of Raf montajı: Not started',
    ]);
    const taskNow = await owner.get<WorkItem>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}`,
    );
    expect(taskNow.state).toBe('open');
  });

  test('a comment that mentions a member is seen by that member, and opens the item for them', async ({
    page,
    signIn,
    api,
    tenant,
    asPerson,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Anma projesi');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const title = uniqueName('Iğdır deposu');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, title, {
      parentId: made.stages[0]?.id,
    });
    await signIn();
    await page.goto(`${made.path}?item=${task.id}`);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    const box = panel.getByRole('combobox', { name: 'Comment' });
    await box.click();
    await page.keyboard.type('Bakar mısın @ali');
    const suggestions = panel.getByRole('listbox', { name: 'People to mention' });
    await expect(suggestions.getByRole('option', { name: /^Alice Chen/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('Bakar mısın @Alice Chen ');
    // The caret is put after the name in the next frame; a key typed before it lands ahead of what follows (reported).
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    await page.keyboard.type('lütfen, şimdi.');
    await page.keyboard.press('Enter');
    const comments = panel.getByRole('list', { name: 'Comments' });
    await expect(comments).toContainText('Bakar mısın @Alice Chen lütfen, şimdi.');
    await expect(box).toHaveValue('');
    // The server holds the mention as a mention, not as words.
    const page1 = await owner.get<WorkItemCommentPage>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${task.id}/comments`,
    );
    expect(page1.data.map((comment) => comment.body)).toContain(
      `Bakar mısın <@${tenant.userIds.alice}> lütfen, şimdi.`,
    );

    // Alice is told, among her updates, and the line opens the item for her.
    const alice = await asPerson('alice');
    await alice.goto(`/w/${tenant.slug}/inbox`);
    await shellReady(alice);
    await alice.getByRole('main').getByRole('button', { name: 'Updates', exact: true }).click();
    const line = alice
      .getByRole('main')
      .getByRole('button', { name: new RegExp(`Doğancan mentioned you on “${title}”`) });
    await expect(line).toBeVisible();
    await line.click();
    await expect(alice).toHaveURL(new RegExp(`/projects/p/${made.detail.id}\\?item=${task.id}$`));
    await expect(alice.locator('[data-item-panel]')).toContainText(
      'Bakar mısın @Alice Chen lütfen, şimdi.',
    );
  });

  test('a card moves on the Board by the pointer, by its menu and by a number key', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Pano');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const under = { parentId: made.stages[0]?.id };
    const dragged = await addItem(owner, tenant.workspaceId, made.detail.id, 'Sürüklenen', under);
    const byMenu = await addItem(owner, tenant.workspaceId, made.detail.id, 'Menüden', under);
    const byKey = await addItem(owner, tenant.workspaceId, made.detail.id, 'Tuşla', under);
    const statusNamed = (status: string): string =>
      made.detail.statuses.find((each) => each.name === status)?.id ?? '';
    const itemNow = (id: string): Promise<WorkItem> =>
      owner.get<WorkItem>(`/api/workspaces/${tenant.workspaceId}/work-items/${id}`);
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const column = (status: string): Locator =>
      main.getByRole('region', { name: new RegExp(`^${status}, `) });
    const card = (item: WorkItem): Locator =>
      main.getByRole('listitem', { name: `${keyOf(made.detail, item)} ${item.title}` });
    await expect(column('Not started').getByRole('listitem')).toHaveCount(3);

    // By the pointer: it lifts, a place opens where it would land, and it settles there.
    const from = await card(dragged).boundingBox();
    const to = await column('In progress').boundingBox();
    if (from === null || to === null) throw new Error('the board has no card or column to drag');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 8);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 24, from.y + from.height / 2 + 24, {
      steps: 4,
    });
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 });
    await expect(column('In progress').locator('.border-dashed')).toBeVisible();
    await page.mouse.up();
    await expect(card(dragged)).toBeVisible();
    await expect(column('In progress').getByRole('listitem')).toHaveCount(1);
    await expect(column('In progress').getByRole('listitem').first()).toHaveAccessibleName(
      `${keyOf(made.detail, dragged)} Sürüklenen`,
    );
    await expect(
      page.getByText(`Moved ${keyOf(made.detail, dragged)} to In progress`),
    ).toBeVisible();
    await expect
      .poll(async () => (await itemNow(dragged.id)).statusId)
      .toBe(statusNamed('In progress'));

    // By its menu: moved, and nothing else — the item is not opened by the choice.
    await card(byMenu).hover();
    await card(byMenu)
      .getByRole('button', { name: `More for ${keyOf(made.detail, byMenu)}` })
      .click();
    const menu = page.getByRole('menu', { name: `More for ${keyOf(made.detail, byMenu)}` });
    await expect(menu.getByRole('menuitemradio', { name: 'Not started' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await menu.getByRole('menuitemradio', { name: /^Waiting/ }).click();
    await expect(column('Waiting').getByRole('listitem')).toHaveCount(1);
    await expect.poll(async () => (await itemNow(byMenu.id)).statusId).toBe(statusNamed('Waiting'));
    await expect(panelOf(page)).toBeHidden();
    await expect(page).not.toHaveURL(/item=/);

    // By a number key: the focused card goes to the fourth status, Done, and keeps the focus.
    await card(byKey).focus();
    await page.keyboard.press('4');
    await expect(column('Done').getByRole('listitem')).toHaveCount(1);
    await expect.poll(async () => (await itemNow(byKey.id)).state).toBe('done');
    await expect(card(byKey)).toBeFocused();
    await expect(column('Not started').getByRole('listitem')).toHaveCount(0);

    // Undo, on that move's own toast (shown once the server took it): the card goes back, on the server too.
    const said = page
      .locator('[aria-live="polite"] > div')
      .filter({ hasText: `Moved ${keyOf(made.detail, byKey)} to Done` });
    await said.getByRole('button', { name: 'Undo' }).click();
    await expect(column('Not started').getByRole('listitem')).toHaveCount(1);
    await expect(column('Done').getByRole('listitem')).toHaveCount(0);
    await expect.poll(async () => (await itemNow(byKey.id)).state).toBe('open');
    await expect
      .poll(async () => (await itemNow(byKey.id)).statusId)
      .toBe(statusNamed('Not started'));
  });

  test('a branch moved under another stage from the panel takes its sub-task with it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Dal taşıma');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan, prepare] = made.stages;
    if (plan === undefined || prepare === undefined)
      throw new Error('Staged delivery made no stages');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Taşınan iş', {
      parentId: plan.id,
    });
    const sub = await addItem(owner, tenant.workspaceId, made.detail.id, 'Altındaki iş', {
      parentId: task.id,
    });
    await signIn();
    await page.goto(`${made.path}?item=${task.id}`);
    const panel = panelOf(page);
    await expect(panel.getByRole('button', { name: 'Plan', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Move under…' }).click();
    await chooseInSubmenu(page, 'Prepare');
    // The panel says where it is now.
    await expect(panel.getByRole('button', { name: 'Prepare', exact: true })).toBeVisible();

    // The server moved the branch: the task under Prepare, its sub-task still under it, a level below.
    await expect
      .poll(async () =>
        (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
          .filter((item) => item.id === task.id || item.id === sub.id)
          .map((item) => [item.title, item.parentId, item.depth]),
      )
      .toEqual([
        ['Taşınan iş', prepare.id, 2],
        ['Altındaki iş', task.id, 3],
      ]);

    // And the List draws it there. The menu gave the focus back to its button, in the panel.
    await expect(panel.getByRole('button', { name: 'More' })).toBeFocused();
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toBeHidden();
    await expect(stageRow(page, 'Plan')).toContainText('0/0 done');
    await stageRow(page, 'Prepare')
      .getByRole('button', { name: /^Prepare\s*\d+$/ })
      .click();
    await expect(itemRow(page, 'Taşınan iş')).toHaveAttribute('aria-level', '2');
    await itemRow(page, 'Taşınan iş')
      .getByRole('button', { name: /under Taşınan iş$/ })
      .click();
    await expect(itemRow(page, 'Altındaki iş')).toHaveAttribute('aria-level', '3');
  });

  test('the tree is walked, opened, closed, added to and opened from with the keyboard alone', async ({
    page,
    signIn,
    api,
    tenant,
  }, info) => {
    test.skip(onEngine(info, 'webkit'), WEBKIT_TAB);
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Klavye');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stage');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Birinci iş', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Alt iş', { parentId: first.id });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'İkinci iş', { parentId: plan.id });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const stage = stageRow(page, 'Plan');
    const one = itemRow(page, 'Birinci iş');
    const two = itemRow(page, 'İkinci iş');
    const below = itemRow(page, 'Alt iş');
    const press = async (key: string, then: Locator): Promise<void> => {
      await page.keyboard.press(key);
      await expect(then).toBeFocused();
    };

    // The List is one stop: Tab reaches its first row, past the rail, the sidebar, the head and the toolbar.
    await tabTo(page, stage, 60);
    await expect(stage).toHaveAttribute('aria-expanded', 'true');
    // ↓ to the task; → opens it, → again goes to its first child; ← back to the parent, ← again closes it.
    await press('ArrowDown', one);
    await expect(one).toHaveAttribute('aria-expanded', 'false');
    await press('ArrowRight', one);
    await expect(one).toHaveAttribute('aria-expanded', 'true');
    await press('ArrowRight', below);
    await expect(below).toHaveAttribute('aria-level', '3');
    await press('ArrowLeft', one);
    await press('ArrowLeft', one);
    await expect(one).toHaveAttribute('aria-expanded', 'false');
    await expect(below).toHaveCount(0);
    // ← on a closed task goes up to its stage; ← there closes the stage, → opens it again.
    await press('ArrowLeft', stage);
    await press('ArrowLeft', stage);
    await expect(stage).toHaveAttribute('aria-expanded', 'false');
    await expect(one).toHaveCount(0);
    await press('ArrowRight', stage);
    await expect(stage).toHaveAttribute('aria-expanded', 'true');
    await press('ArrowDown', one);
    await press('ArrowDown', two);

    // The stage's add line is the next row: Enter opens it, Enter adds, Escape goes back to the line.
    const addLine = page.getByRole('main').getByRole('row', { name: 'Add item to Plan' });
    await press('ArrowDown', addLine);
    await page.keyboard.press('Enter');
    const field = page.getByRole('main').getByRole('textbox', { name: 'New item' });
    await expect(field).toBeFocused();
    await page.keyboard.type('Klavyeyle eklenen');
    await page.keyboard.press('Enter');
    await expect(itemRow(page, 'Klavyeyle eklenen')).toHaveAttribute('aria-level', '2');
    await page.keyboard.press('Escape');
    await expect(addLine).toBeFocused();

    // ↑ to a task, Enter opens it in the panel; Escape closes the panel and gives the row its focus back.
    await press('ArrowUp', itemRow(page, 'Klavyeyle eklenen'));
    await press('ArrowUp', two);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/item=/);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue('İkinci iş');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(two).toBeFocused();
  });
});
