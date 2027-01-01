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
import { WEBKIT_TAB, isNarrow, onEngine, shellReady, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

/** The stage headings of the List, top to bottom, by the title their button shows (its count after it). */
const stageTitles = (page: Page): Promise<string[]> =>
  page
    .getByRole('main')
    .locator('[data-stage-row] button[aria-expanded]')
    .evaluateAll((buttons) => buttons.map((button) => button.textContent.replace(/\s*\d+$/, '')));

/**
 * How many Tab presses the walk allows to reach the List's first row. The path is fixed chrome (rail, header, toolbar: about 30
 * stops) plus one stop for every project the sidebar lists, and the specs share one world and make projects in parallel, so the
 * sidebar held 33 when it measured 61. The test asserts that the List is reachable by keyboard, not how long the way is.
 */
const TABS_TO_THE_LIST = 150;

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
    // Back on the Overview, which says it was made, with Open (the owner's answer, 2026-12-02).
    await expect(page).toHaveURL(new RegExp(`/w/${tenant.slug}/projects$`));
    await expect(dialog).toBeHidden();
    const made = page.locator('[data-work-toasts]').getByText(`Created ${name}`);
    await expect(made).toBeVisible();
    await page.locator('[data-work-toasts]').getByRole('button', { name: 'Open' }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${tenant.slug}/projects/p/[0-9a-f-]{36}$`));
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

    // The stage with items open in it: closing asks, says how many, and offers no close the server must refuse (G0c). The
    // refusal said under a stage, for a screen that held its items done while somebody opened one, is `project-screen.test`'s.
    const stage = stageRow(page, 'Plan');
    await stage.hover();
    await stage.getByRole('button', { name: 'Close stage' }).click();
    const asking = page.getByRole('dialog', { name: 'Close “Plan”?' });
    await expect(asking).toContainText('2 items in it are still open.');
    await expect(asking.getByRole('button', { name: 'Close stage' })).toHaveCount(0);
    // Staged delivery has a Not needed status: the rest can be marked so, then the stage closes.
    await expect(
      asking.getByRole('button', { name: 'Mark the rest “Not needed” and close' }),
    ).toBeVisible();
    await asking.getByRole('button', { name: 'Show open items' }).click();
    await expect(asking).toBeHidden();
    await expect(itemRow(page, 'Vida sayımı')).toBeVisible();
    const stageNow = await owner.get<WorkItem>(
      `/api/workspaces/${tenant.workspaceId}/work-items/${plan.id}`,
    );
    expect(stageNow.state).toBe('open');

    // The task: Done by its number key in the status menu, refused for its open sub-task, and back to where it was.
    const status = itemRow(page, 'Raf montajı').getByRole('button', {
      name: /^Status of Raf montajı/,
    });
    await expect(status).toHaveAccessibleName('Status of Raf montajı: Not started');
    await watch(page, '[data-item-row] button[aria-label^="Status of Raf montajı"]', 'aria-label');
    await status.click();
    // A List cell's menu is named by its column (D-458), the pill by its item.
    const menu = page.getByRole('menu', { name: 'Status', exact: true });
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

  test('a stage closed with its rest marked is one toast, whose Undo gives the stage and its items their status back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Kapanan aşama');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stage');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Vida sayımı', {
      parentId: task.id,
    });
    const statesNow = async (): Promise<readonly string[]> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id))
        .filter((item) => ['Plan', 'Raf montajı', 'Vida sayımı'].includes(item.title))
        .map((item) => item.state);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);

    const changes: string[] = [];
    page.on('request', (request) => {
      if (['PATCH', 'POST'].includes(request.method()) && request.url().includes('/work-items/'))
        changes.push(
          `${request.method()} ${new URL(request.url()).pathname.split('/').at(-1) ?? ''}`,
        );
    });
    const stage = stageRow(page, 'Plan');
    await stage.hover();
    await stage.getByRole('button', { name: 'Close stage' }).click();
    await page
      .getByRole('dialog', { name: 'Close “Plan”?' })
      .getByRole('button', { name: 'Mark the rest “Not needed” and close' })
      .click();
    await expect(page.getByText('Closed Plan')).toBeVisible();
    await expect(page.getByText('Moved 2 items to Not needed')).toBeVisible();
    expect(await statesNow()).toEqual(['done', 'done', 'done']);
    // One request for its items, however many, then the stage's own.
    expect(changes).toEqual(['POST changes', `PATCH ${plan.id}`]);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Undone: Closed Plan')).toBeVisible();
    expect(await statesNow()).toEqual(['open', 'open', 'open']);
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
    const box = panel.getByRole('textbox', { name: 'Comment' });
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
    await alice.getByRole('main').getByRole('tab', { name: 'Updates', exact: true }).click();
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

  test('a comment begun and not sent survives a reload, and signing out forgets it', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    // A person of this test alone: signing out ends their session, nobody else's.
    const person = await newcomer('kept-comment');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Taslak Ağı',
      slug: `taslak-${crypto.randomUUID().slice(0, 8)}`,
    });
    const made = await makeProject(person.api, workspace, uniqueName('Taslak projesi'));
    const task = await addItem(person.api, workspace.id, made.detail.id, uniqueName('Iğdır'), {
      parentId: made.stages[0]?.id,
    });
    const page = await person.page();
    await page.goto(`${made.path}?item=${task.id}`);
    const box = panelOf(page).getByRole('textbox', { name: 'Comment' });
    await box.click();
    await page.keyboard.type('Çarşamba ğüşıöç notu');

    await page.reload();
    await expect(panelOf(page).getByRole('textbox', { name: 'Comment' })).toHaveValue(
      'Çarşamba ğüşıöç notu',
    );

    await page.getByRole('button', { name: /^Account:/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    const kept = await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith('purlay.comment.')),
    );
    expect(kept).toEqual([]);
  });

  test('a card moves on the Board by the pointer, by its menu and by a number key @look', async ({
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

    // The Board's fields are in Card options (D-394), kept with the view (its address) under the List's keys.
    await expect(main.getByRole('button', { name: 'Fields', exact: true })).toHaveCount(0);
    await main.getByRole('button', { name: 'Card options' }).click();
    const fields = page.getByRole('menu', { name: 'Card options' });
    await expect(fields.getByRole('menuitemcheckbox')).toHaveText([
      'Assignee',
      'Due',
      'Priority',
      'Estimate',
      'Sub-items',
      'Dependencies',
      'Comments',
    ]);
    await fields.getByRole('menuitemcheckbox', { name: 'Due' }).click();
    await expect(page).toHaveURL(/fields=[^&]*due/);
    await fields.getByRole('menuitemcheckbox', { name: 'Due' }).click();
    await page.keyboard.press('Escape');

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
    // Carried straight and flat (the owner, 2026-12-08): neither the carried card nor its lift is turned or skewed.
    const turns = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>('[data-lifted-card], [data-lifted-card] > div'),
      ].map((element) => {
        const { b, c } = new DOMMatrix(getComputedStyle(element).transform);
        return [b, c];
      }),
    );
    expect(turns.length).toBe(2);
    for (const [b, c] of turns) expect([b, c]).toEqual([0, 0]);
    await page.mouse.up();
    await expect(card(dragged)).toBeVisible();
    await expect(column('In progress').getByRole('listitem')).toHaveCount(1);
    // Its name begins with its key and title, then its status (D-394).
    await expect(column('In progress').getByRole('listitem').first()).toHaveAccessibleName(
      `${keyOf(made.detail, dragged)} Sürüklenen, In progress`,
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
    await page
      .getByRole('listbox', { name: 'Move under…' })
      .getByRole('option', { name: 'Prepare' })
      .click();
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
    // The List opened Prepare down to it as it moved (G0c CO-P7): it is in view without a click.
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
    await tabTo(page, stage, TABS_TO_THE_LIST);
    await expect(stage).toHaveAttribute('aria-expanded', 'true');
    // ↓ to the task; → opens it, → again enters its cells (D-446), ← back to the row, ↓ to its first child; ← back to the
    // parent, ← again closes it.
    await press('ArrowDown', one);
    await expect(one).toHaveAttribute('aria-expanded', 'false');
    await press('ArrowRight', one);
    await expect(one).toHaveAttribute('aria-expanded', 'true');
    await press('ArrowRight', one.locator('[data-cell="title"]'));
    await press('ArrowLeft', one);
    await press('ArrowDown', below);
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

  test('a row partly under the sticky head or the chosen rows’ bar takes a pointer’s click where it was pressed (D-429)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Yarı örtülü');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const plan = made.stages[0];
    if (plan === undefined) throw new Error('the project has no stages');
    for (let at = 1; at <= 40; at += 1)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Kalem ${String(at)}`, {
        parentId: plan.id,
      });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');

    /**
     * Scrolls the List a pixel at a time until a row's `target` (its box or its title) has its middle `from`..`to` px past an
     * edge (`head`: below the head's band, or the heading held under it; `bar`: above the bar's top) while the row itself runs under that edge. Returns the
     * row's title and where the List stands.
     */
    const partlyCovered = (edge: 'head' | 'bar'): Promise<{ title: string; scrollTop: number }> =>
      grid.evaluate(async (scroller, which) => {
        const line = (): number => {
          if (which === 'head') {
            const band = scroller.querySelector('[role="rowgroup"]');
            if (band === null) throw new Error('no head');
            // Under the head, the stage's heading held in sight while its rows scroll (D-445) covers them too.
            const held = scroller.querySelector('[data-stuck-heading] > *');
            return Math.max(
              band.getBoundingClientRect().bottom,
              held === null ? 0 : held.getBoundingClientRect().bottom,
            );
          }
          const bar = document.querySelector('[role="toolbar"][aria-label="Selected items"]');
          if (bar === null) throw new Error('no bar');
          return bar.getBoundingClientRect().top;
        };
        for (let step = 0; step < 200; step += 1) {
          const edgeAt = line();
          for (const row of scroller.querySelectorAll<HTMLElement>('[data-item-row]')) {
            const box = row.getBoundingClientRect();
            // The title is the span that names itself (its whole title on hover); the box is the row's checkbox.
            const control =
              which === 'head'
                ? [...row.querySelectorAll<HTMLElement>('span[title]')].find(
                    (each) => each.getAttribute('title') === each.textContent,
                  )
                : row.querySelector<HTMLElement>('[role="checkbox"]');
            if (control === undefined) continue;
            if (control === null) continue;
            const mid =
              control.getBoundingClientRect().top + control.getBoundingClientRect().height / 2;
            const covered = which === 'head' ? box.top < edgeAt : box.bottom > edgeAt;
            const clear = which === 'head' ? mid - edgeAt : edgeAt - mid;
            if (covered && clear >= 4 && clear <= 12)
              return { title: row.textContent, scrollTop: scroller.scrollTop };
          }
          scroller.scrollTop += 1;
          // The List answers a scroll in its own turn (the heading it holds, D-445): measured once it has.
          await new Promise((settled) => {
            requestAnimationFrame(() => requestAnimationFrame(settled));
          });
        }
        throw new Error(`no row runs under the ${which}`);
      }, edge);
    const centre = async (target: Locator): Promise<{ x: number; y: number }> => {
      const box = await target.boundingBox();
      if (box === null) throw new Error('not drawn');
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    // The bar is up once one row is chosen; a row half under it is chosen by a real click on its box, and nothing scrolls.
    const rowTitled = (title: string): Locator =>
      grid.locator('[data-item-row]', { hasText: new RegExp(`${title}(?!\\d)`) });
    await rowTitled('Kalem 1').getByRole('checkbox').click();
    await expect(
      page.getByRole('main').getByRole('toolbar', { name: 'Selected items' }),
    ).toBeVisible();
    await grid.evaluate((scroller) => {
      scroller.scrollTop = 300;
    });
    const low = await partlyCovered('bar');
    const lowRow = rowTitled(/Kalem \d+/.exec(low.title)?.[0] ?? '');
    const box = lowRow.getByRole('checkbox');
    const at = await centre(box);
    await page.mouse.click(at.x, at.y);
    await expect(box).toBeChecked();
    expect(await grid.evaluate((scroller) => scroller.scrollTop)).toBe(low.scrollTop);

    // A row half under the head opens in the panel from a click on its title, and nothing scrolls.
    await page.reload();
    await projectReady(page, name);
    const high = await partlyCovered('head');
    const title = /Kalem \d+/.exec(high.title)?.[0] ?? '';
    const where = await centre(rowTitled(title).locator(`span[title="${title}"]`));
    await page.mouse.click(where.x, where.y);
    await expect(
      page.locator('[data-item-panel]').getByRole('textbox', { name: 'Title' }),
    ).toHaveValue(title);
    expect(await grid.evaluate((scroller) => scroller.scrollTop)).toBe(high.scrollTop);
  });
});

/**
 * At a phone's width (r2 M3, M7): the item panel covers the screen, so the keyboard stays in it until it closes, and the Board's
 * arrows bring the card they reach into view. Each test sets the phone's width itself, on every project.
 */
test.describe('at a phone’s width', () => {
  const PHONE = { width: 390, height: 844 };

  test('Tab and Shift+Tab stay inside the item panel, and Escape gives the row its focus back', async ({
    page,
    signIn,
    api,
    tenant,
  }, info) => {
    test.skip(onEngine(info, 'webkit'), WEBKIT_TAB);
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon paneli');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stage');
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi', {
      parentId: plan.id,
    });
    await page.setViewportSize(PHONE);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    await row.focus();
    await page.keyboard.press('Enter');
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Title' })).toHaveValue('Kira sözleşmesi');

    /** Where each press put the focus, by its accessible name, when it is not in the panel. */
    const walk = async (key: string, presses: number): Promise<string[]> => {
      const outside: string[] = [];
      for (let press = 0; press < presses; press += 1) {
        await page.keyboard.press(key);
        const away = await page.evaluate(() => {
          const focused = document.activeElement;
          if (focused === null) return null;
          if (focused.closest('[data-item-panel]') !== null) return null;
          return `${focused.tagName} ${focused.getAttribute('aria-label') ?? focused.textContent.trim().slice(0, 40)}`;
        });
        if (away !== null) outside.push(away);
      }
      return outside;
    };
    expect(await walk('Tab', 40)).toEqual([]);
    expect(await walk('Shift+Tab', 40)).toEqual([]);

    // One Escape closes it from any stop, one whose tip is showing too, and the row has its focus back.
    await panel.getByRole('button', { name: 'More' }).focus();
    await expect(page.getByRole('tooltip', { name: 'More' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(row).toBeFocused();
  });

  test('a held List row is chosen, a tap chooses another, and the bar’s sheet changes both, as the server holds them @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon seçimi');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const under = { parentId: made.stages[0]?.id };
    const one = await addItem(owner, tenant.workspaceId, made.detail.id, 'Şartname — Iğdır', under);
    const two = await addItem(owner, tenant.workspaceId, made.detail.id, 'Çizim onayı', under);
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Kalan iş', under);
    // The hold's half second is the page's clock, run forward, never waited for.
    await page.clock.install();
    await page.setViewportSize(PHONE);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    const title = itemRow(page, one.title).getByTitle(one.title);
    const at = await title.boundingBox();
    if (at === null) throw new Error('the row is not drawn');
    const boxCell = itemRow(page, one.title)
      .getByRole('checkbox', { name: `Select ${one.title}` })
      .locator('..');
    // At rest a phone draws no boxes (D-383): the column is there for a screen reader only.
    await expect(boxCell).toHaveCSS('opacity', '0');
    // Held with the main button, as a finger holds (D-415): the project's phone width is a window, not a touch screen.
    await page.mouse.move(at.x + 4, at.y + 4);
    await page.mouse.down();
    await page.clock.runFor(600);
    await page.mouse.up();
    await expect(bar.getByRole('status')).toHaveText('1 selected');
    // Chosen, not opened: the item panel stays shut.
    await expect(page.locator('[data-item-panel]')).toHaveCount(0);
    // The boxes are drawn now (opaque), where at rest their column is transparent and out of the flow.
    await expect(boxCell).toHaveCSS('opacity', '1');
    await itemRow(page, two.title).click();
    await expect(bar.getByRole('status')).toHaveText('2 selected');
    for (const control of ['Status', 'Assignee', 'Clear selection']) {
      const box = await bar.getByRole('button', { name: control }).boundingBox();
      expect(box?.height, control).toBeGreaterThanOrEqual(44);
    }
    await bar.getByRole('button', { name: 'Status' }).click();
    await page.getByRole('menuitemradio', { name: /^In progress/ }).click();
    const statusOf = async (id: string): Promise<string | undefined> =>
      (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find((item) => item.id === id)
        ?.statusId;
    const inProgress = made.detail.statuses.find((each) => each.name === 'In progress')?.id;
    await expect.poll(() => statusOf(one.id)).toBe(inProgress);
    await expect.poll(() => statusOf(two.id)).toBe(inProgress);
  });

  test('the Board’s arrows bring the card they reach into view', async ({
    page,
    signIn,
    api,
    tenant,
  }, info) => {
    test.skip(onEngine(info, 'webkit'), WEBKIT_TAB);
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Telefon panosu');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const under = { parentId: made.stages[0]?.id };
    const statusNamed = (status: string): string =>
      made.detail.statuses.find((each) => each.name === status)?.id ?? '';
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Başlanmadı', under);
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'Sürüyor', {
      ...under,
      statusId: statusNamed('In progress'),
    });
    const third = await addItem(owner, tenant.workspaceId, made.detail.id, 'Bekliyor', {
      ...under,
      statusId: statusNamed('Waiting'),
    });
    await page.setViewportSize(PHONE);
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const card = (item: WorkItem): Locator =>
      main.getByRole('listitem', { name: `${keyOf(made.detail, item)} ${item.title}` });
    /** The share of the card's box that is on the screen, side to side. */
    const shown = (item: WorkItem): Promise<number> =>
      card(item).evaluate((element) => {
        const box = element.getBoundingClientRect();
        const seen = Math.min(box.right, window.innerWidth) - Math.max(box.left, 0);
        return Math.max(0, seen) / box.width;
      });

    await card(first).focus();
    await page.keyboard.press('ArrowRight');
    await expect(card(second)).toBeFocused();
    await expect.poll(() => shown(second)).toBe(1);
    await page.keyboard.press('ArrowRight');
    await expect(card(third)).toBeFocused();
    await expect.poll(() => shown(third)).toBe(1);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(card(first)).toBeFocused();
    await expect.poll(() => shown(first)).toBe(1);
  });
});
