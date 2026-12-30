/**
 * An item's labels in the List (D-439, plan PR 12), end to end against the real API:
 *
 * - a label made in the cell's picker with a Turkish name, ticked with one the project had, saved once as the item's whole
 *   list; "IZMIR" finds İzmir and offers no second one;
 * - the List grouped by label, an item under its first, No label last; More filters keeps the items wearing a label;
 * - another person's write of the labels while the picker is open is asked under the cell;
 * - an item wearing ten labels: the others are off, said why;
 * - saved views made before Labels keep it hidden, and one saved with Labels shown keeps it.
 */
import type { Locator, Page } from '@playwright/test';
import {
  messageId,
  type LabelledWorkItem,
  type ProjectLabel,
  type ProjectSnapshot,
  type SavedView,
  type WorkItem,
} from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, keyOf, makeProject, projectReady, type MadeProject } from './projects-world';
import { isNarrow, uniqueName, wallClock, type ApiClient, type Tenant } from './support';

const heads = (page: Page): Promise<readonly string[]> =>
  page.getByRole('main').getByRole('treegrid').getByRole('columnheader').allTextContents();

/** Onto a row's cell by the keys, as a person comes to it: the row, then → until the cell (D-446). */
const ontoCell = async (page: Page, row: Locator, column: string): Promise<void> => {
  await row.focus();
  const cell = row.locator(`[data-cell="${column}"]`);
  for (let step = 0; step < 10; step++) {
    if (await cell.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('ArrowRight');
  }
  await expect(cell).toBeFocused();
};

/** Two frames and a task: what a scroll makes the browser report of the pointer has been reported by then. */
const framesPass = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 0);
        });
      });
    });
  });
};

/** A group's heading row, by the title its pill says. */
const groupRow = (page: Page, title: string): Locator =>
  page.getByRole('main').locator('[data-group-row]', {
    has: page.locator('[data-group-pill]', { hasText: new RegExp(`^${title}\\s*\\d+$`) }),
  });

const makeLabel = (
  client: ApiClient,
  workspaceId: string,
  projectId: string,
  name: string,
  tone: ProjectLabel['tone'] = 'neutral',
): Promise<ProjectLabel> =>
  client.post<ProjectLabel>(`/api/workspaces/${workspaceId}/projects/${projectId}/labels`, {
    id: messageId(wallClock()),
    name,
    tone,
  });

interface World {
  readonly owner: ApiClient;
  readonly made: MadeProject;
  readonly name: string;
  readonly urgent: ProjectLabel;
  readonly worn: WorkItem;
  readonly bare: WorkItem;
  readonly third: WorkItem;
  readonly itemUrl: (item: WorkItem) => string;
}

const aProject = async ({
  signIn,
  api,
  tenant,
}: {
  signIn: () => Promise<void>;
  api: (persona: 'dogancan') => ApiClient;
  tenant: Tenant;
}): Promise<World> => {
  const owner = api('dogancan');
  const name = uniqueName('Etiketli depo');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
    leadId: tenant.userIds.dogancan,
  });
  const urgent = await makeLabel(owner, tenant.workspaceId, made.detail.id, 'Acil', 'red');
  const itemUrl = (item: WorkItem): string =>
    `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
  const worn = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı');
  await owner.patch(itemUrl(worn), { labelIds: [urgent.id], expectedUpdatedAt: worn.updatedAt });
  const bare = await addItem(owner, tenant.workspaceId, made.detail.id, 'Zemin etüdü');
  const third = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
  await signIn();
  return { owner, made, name, urgent, worn, bare, third, itemUrl };
};

test.describe('an item’s labels in the List (D-439)', () => {
  test.beforeEach(({ page }) => {
    // A phone's rows have no cells: its items are edited in the panel.
    test.skip(isNarrow(page), 'edited at a desk');
  });

  test('the keys keep the row they walked to under a pointer that rests on the list (#2480)', async ({
    page,
    browserName,
    signIn,
    api,
    tenant,
  }) => {
    const world = await aProject({ signIn, api, tenant });
    const { made, name, bare } = world;
    // A member's: the write budget is a person's, and dogancan's is what the pages of the other tests spend (`support.ts`).
    const member = api('carol');
    for (let at = 10; at < 40; at++)
      await makeLabel(member, tenant.workspaceId, made.detail.id, `Raf ${String(at)}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?cols=labels`);
    await projectReady(page, name);
    await ontoCell(page, page.locator(`[data-item-id="${bare.id}"]`), 'labels');
    await page.keyboard.press('Enter');
    const picker = page.getByRole('dialog', { name: `Labels of ${keyOf(made.detail, bare)}` });
    const field = picker.getByRole('combobox');
    const options = picker.getByRole('option');
    await expect(options.first()).toBeVisible();
    const box = await picker.getByRole('listbox').boundingBox();
    // Put there and left: from here on only the list moves under it.
    await page.mouse.move((box?.x ?? 0) + 40, (box?.y ?? 0) + 20);
    await page.mouse.move((box?.x ?? 0) + 41, (box?.y ?? 0) + 60);
    const list = picker.getByRole('listbox');
    const moves = await list.evaluateHandle((element) => {
      const heard = { count: 0 };
      element.addEventListener('pointermove', () => (heard.count += 1));
      return heard;
    });
    const heardSoFar = (): Promise<number> => moves.evaluate((heard) => heard.count);
    const scrolled = (): Promise<number> => list.evaluate((element) => element.scrollTop);
    await field.press('Home');
    for (let step = 1; step <= 25; step++) {
      const [at, heard] = [await scrolled(), await heardSoFar()];
      await field.press('ArrowDown');
      // WebKit says a move for the row that scrolls under the pointer a moment later: that move is what is waited for.
      // Chromium says one for some scrolls and none for others, so there the frames it would come in are waited out.
      if ((await scrolled()) !== at) {
        if (browserName === 'webkit') await expect.poll(heardSoFar).toBeGreaterThan(heard);
        else await framesPass(page);
      }
      await expect(field).toHaveAttribute(
        'aria-activedescendant',
        (await options.nth(step).getAttribute('id')) ?? '',
      );
    }
  });

  test('a label made in the picker with a Turkish name, ticked with another and saved once; grouped by its first; filtered @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const world = await aProject({ signIn, api, tenant });
    const { made, name, urgent, bare, owner } = world;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?cols=status,assignee,due,labels`);
    await projectReady(page, name);
    expect(await heads(page)).toEqual(['', 'Item', 'Status', 'Assignee', 'Due', 'Labels']);
    const row = page.locator(`[data-item-id="${bare.id}"]`);
    const cell = row.locator('[data-cell="labels"]');
    // Blank at rest (D-458): its hint shows under the pointer, and a screen reader hears it has none.
    await expect(cell).toContainText('No labels');
    await expect(cell.getByText('Add a label')).toHaveCSS('opacity', '0');
    const creates: string[] = [];
    const patches: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/labels'))
        creates.push(request.postData() ?? '');
      if (request.method() === 'PATCH' && request.url().includes('/work-items/'))
        patches.push(request.postData() ?? '');
    });

    await ontoCell(page, row, 'labels');
    await page.keyboard.press('Enter');
    const key = keyOf(made.detail, bare);
    const picker = page.getByRole('dialog', { name: `Labels of ${key}` });
    await expect(picker.getByRole('listbox')).toBeVisible();
    await expectNoAxe(picker);
    await page.keyboard.type('İzmir');
    await expect(picker.getByRole('option', { name: 'Create label “İzmir”' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(picker.getByRole('status')).toHaveText(
      'Label “İzmir” created; press Done to add it',
    );
    // The name as names are compared: "IZMIR" is İzmir, never a second one.
    await page.keyboard.type('IZMIR');
    await expect(picker.getByRole('option')).toHaveCount(1);
    await expect(picker.getByRole('option', { name: /İzmir/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('acil');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(picker).toHaveCount(0);
    await expect(cell).toBeFocused();
    // The column's 120 px hold the first label; the rest are counted, said, and named in the cell's title.
    await expect(cell).toContainText('İzmir');
    await expect(cell).toContainText('+1');
    await expect(cell).toContainText('and 1 more label');
    await expect(cell).toHaveAttribute('title', 'İzmir, Acil');

    // Saved in the order ticked: İzmir first, the one the item is grouped under.
    const snapshot = await owner.get<ProjectSnapshot>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/items`,
    );
    const izmir = snapshot.labels?.find((each) => each.name === 'İzmir');
    if (izmir === undefined) throw new Error('İzmir was not made');
    await expect
      .poll(async () => (await owner.get<LabelledWorkItem>(world.itemUrl(bare))).labelIds)
      .toEqual([izmir.id, urgent.id]);
    // Counted once the server holds the save, so a late second send is counted too: made once, saved once.
    await expect.poll(() => patches.length).toBe(1);
    expect(creates).toHaveLength(1);

    // Grouped by label: the project's order (Acil, then İzmir), each item under its first, No label last.
    await page.goto(`${made.path}?group=label&cols=labels`);
    await projectReady(page, name);
    await expect(groupRow(page, 'Acil')).toBeVisible();
    await expect(groupRow(page, 'Acil').locator('[data-group-pill]')).toHaveText(/Acil\s*1/);
    await expect(groupRow(page, 'İzmir').locator('[data-group-pill]')).toHaveText(/İzmir\s*1/);
    await expect(groupRow(page, 'No label').locator('[data-group-pill]')).toHaveText(
      /No label\s*1/,
    );
    const titles = await page.getByRole('main').locator('[data-group-pill]').allTextContents();
    expect(titles.map((title) => title.replace(/\s*\d+$/, ''))).toEqual([
      'Acil',
      'İzmir',
      'No label',
    ]);
    await expectNoAxe(page.getByRole('main'));

    // More filters keeps the items wearing İzmir, in the address.
    await page.goto(made.path);
    await projectReady(page, name);
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Filter/ })
      .click();
    await page.getByRole('menuitem', { name: 'More filters…' }).click();
    const panel = page.getByRole('dialog', { name: 'More filters' });
    await panel
      .getByRole('group', { name: 'Labels' })
      .getByRole('checkbox', { name: 'İzmir' })
      .click();
    await expect(page).toHaveURL(new RegExp(`label=${izmir.id}`));
    await expect(page.locator(`[data-item-id="${bare.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-item-id="${world.worn.id}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-item-id="${world.third.id}"]`)).toHaveCount(0);
  });

  test('another person’s write of the labels while the picker is open is asked under the cell', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const world = await aProject({ signIn, api, tenant });
    const { made, name, urgent, bare } = world;
    const other = api('alice');
    const theirName = (await other.get<{ user: { displayName: string } }>('/api/me')).user
      .displayName;
    await makeLabel(world.owner, tenant.workspaceId, made.detail.id, 'Depo', 'teal');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?cols=status,labels`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${bare.id}"]`);
    await ontoCell(page, row, 'labels');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeVisible();
    const now = await other.get<WorkItem>(world.itemUrl(bare));
    await other.patch(world.itemUrl(bare), {
      labelIds: [urgent.id],
      expectedUpdatedAt: now.updatedAt,
    });
    // Mine differs from theirs: Depo, the second label.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Enter');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      `${theirName} changed the labels to Acil while you were editing.`,
    );
    await expect(dialog).toContainText('Your change to Depo wasn’t saved.');
    await expect(dialog.getByRole('button', { name: 'Keep theirs' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect((await other.get<LabelledWorkItem>(world.itemUrl(bare))).labelIds).toEqual([urgent.id]);
  });

  test('an item wearing ten labels: the others are off, and the picker says why', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const world = await aProject({ signIn, api, tenant });
    const { made, name, owner, bare } = world;
    const more: ProjectLabel[] = [];
    for (let at = 1; at <= 10; at += 1)
      more.push(await makeLabel(owner, tenant.workspaceId, made.detail.id, `Etiket ${String(at)}`));
    const now = await owner.get<WorkItem>(world.itemUrl(bare));
    await owner.patch(world.itemUrl(bare), {
      labelIds: more.map((each) => each.id),
      expectedUpdatedAt: now.updatedAt,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${made.path}?cols=status,labels`);
    await projectReady(page, name);
    const row = page.locator(`[data-item-id="${bare.id}"]`);
    // The column's 120 px hold one label; the rest are counted, and said.
    await expect(row.locator('[data-cell="labels"]')).toContainText('+9');
    await expect(row.locator('[data-cell="labels"]')).toContainText('and 9 more labels');
    await ontoCell(page, row, 'labels');
    await page.keyboard.press('Enter');
    const picker = page.getByRole('dialog', { name: /^Labels of / });
    await expect(picker.getByRole('option', { name: 'Acil' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(picker.getByRole('status')).toHaveText('An item wears at most 10 labels');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
  });

  test('saved views made before Labels keep it hidden; one saved with Labels shown keeps it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const world = await aProject({ signIn, api, tenant });
    const { made, name, owner } = world;
    const viewsUrl = `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/views`;
    const view = (definition: SavedView['definition'], viewName: string): Promise<SavedView> =>
      owner.post<SavedView>(viewsUrl, {
        id: messageId(wallClock()),
        name: viewName,
        kind: 'list',
        visibility: 'personal',
        definition,
      });
    // One from before the List's columns, one saved with the columns of the build before Labels.
    const legacy = await view({ v: 1, sort: 'due' }, 'Eski görünüm');
    const columned = await view(
      {
        v: 1,
        columns: {
          order: [
            'status',
            'assignee',
            'start',
            'due',
            'priority',
            'estimate',
            'createdBy',
            'editedBy',
            'edited',
          ],
        },
      },
      'Sütunlu görünüm',
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const each of [legacy, columned]) {
      await page.goto(`${made.path}?view=${each.id}`);
      await projectReady(page, name);
      expect(await heads(page)).not.toContain('Labels');
      await expect(page.getByRole('main').getByText('Modified')).toHaveCount(0);
    }

    // Shown and saved over the view: kept by the server, and drawn again as saved.
    await page
      .getByRole('main')
      .getByRole('button', { name: /^Fields/ })
      .click();
    await page
      .getByRole('dialog', { name: 'The List’s columns' })
      .getByRole('checkbox', { name: 'Labels' })
      .click();
    await page.keyboard.press('Escape');
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' && response.url().includes(`/views/${columned.id}`),
    );
    await page.getByRole('main').getByRole('button', { name: 'Save view' }).click();
    expect((await saved).ok()).toBe(true);
    const stored = await owner.get<{ views: readonly SavedView[] }>(viewsUrl);
    const definition = stored.views.find((each) => each.id === columned.id)?.definition;
    expect(definition?.columns?.order).toContain('labels');
    expect(definition?.fields?.hidden ?? []).not.toContain('labels');
    await page.goto(`${made.path}?view=${columned.id}`);
    await projectReady(page, name);
    expect(await heads(page)).toContain('Labels');
  });
});
