/**
 * A change says whose page made it (D-82). The browser's tabs share one cookie: when somebody else has signed in in another
 * tab, what this one still asks for is refused, not taken as theirs, and the page becomes the other account's.
 */
import type { Page } from '@playwright/test';
import {
  WORK_ITEMS_PER_REQUEST_MAX,
  type ProjectViews,
  type SnapshotItem,
  type WorkItem,
} from '@purlay/types';
import { expect, test } from './fixtures';
import {
  addItem,
  copiesOf,
  itemRow,
  makeProject,
  projectReady,
  stageRow,
  saveViews,
  snapshotOf,
  type MadeProject,
} from './projects-world';
import {
  isNarrow,
  openNav,
  rowWith,
  shellReady,
  uniqueName,
  type ApiClient,
  type Persona,
  type Tenant,
} from './support';

const isUrgent = ({ priority }: SnapshotItem): boolean => priority === 'urgent';

/** The answer to the next change whose address matches, whatever it is. */
const answerTo = async (
  page: Page,
  address: RegExp,
  change: () => Promise<void>,
): Promise<number> => {
  const answered = page.waitForResponse(
    (response) => response.request().method() !== 'GET' && address.test(response.url()),
  );
  await change();
  return (await answered).status();
};

test.describe('after somebody else signed in in another tab', () => {
  const becomesTheirs = async (page: Page): Promise<void> => {
    const account = page.getByRole('button', { name: /^Account: Alice/ });
    if (!isNarrow(page)) {
      await expect(account).toBeVisible();
      return;
    }
    // Behind the toggle here, and closed again with the page of the one before: opened until it is hers.
    await expect(async () => {
      await openNav(page);
      await expect(account).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.press('Escape');
    await expect(account).toHaveCount(0);
  };

  test('a message is not scheduled as theirs', async ({ page, signIn, room, api }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    const words = `yarın için ${crypto.randomUUID().slice(0, 6)}`;
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await page.getByRole('textbox', { name: `Message ${made.name}` }).fill(words);
    await signIn('alice');
    const status = await answerTo(page, /\/scheduled\//, async () => {
      await page.getByRole('button', { name: 'Send later' }).click();
      await page.getByRole('menuitem', { name: 'Tomorrow at 09:00' }).click();
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
    const { memberships } = await api('alice').get<{
      memberships: { workspace: { id: string; slug: string } }[];
    }>('/api/me');
    const slug = /\/w\/([^/]+)\//.exec(made.path)?.[1];
    const workspace = memberships.find((member) => member.workspace.slug === slug)?.workspace.id;
    const held = await api('alice').get<{ content: string }[]>(
      `/api/workspaces/${String(workspace)}/scheduled`,
    );
    expect(held.filter(({ content }) => content === words)).toEqual([]);
  });

  test('a file is not uploaded as theirs', async ({ page, signIn, room }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await signIn('alice');
    const status = await answerTo(page, /\/uploads\?/, async () => {
      await page.locator('input[type="file"]').setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Türkçe içerik'),
      });
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
  });

  test('a message is not saved as theirs', async ({ page, signIn, room }) => {
    const made = await room({
      members: ['dogancan', 'alice'],
      messages: [{ by: 'alice', text: 'worth keeping' }],
    });
    await signIn();
    // Opened and read: a read position still to be sent would be refused first, and the page be Alice's before the press.
    const read = page.waitForResponse(/\/read$/);
    await page.goto(made.path);
    const row = rowWith(page, 'worth keeping');
    await expect(row).toBeVisible();
    await read;
    await signIn('alice');
    await row.hover();
    const status = await answerTo(page, /\/saved$/, async () => {
      await row.getByRole('button', { name: 'Save for later' }).click();
    });
    expect(status).toBe(401);
    await becomesTheirs(page);
  });

  /** A project of Dogancan's that Alice leads, so whatever is asked for in it she may do too. */
  const sharedProject = async ({
    api,
    tenant,
  }: {
    readonly api: (persona: Persona) => ApiClient;
    readonly tenant: Tenant;
  }): Promise<
    MadeProject & {
      /** Its one task, `Görev 01`. */
      readonly task: WorkItem;
      readonly held: () => Promise<readonly SnapshotItem[]>;
    }
  > => {
    const client = api('dogancan');
    const made = await makeProject(
      client,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('ortak'),
      {
        leadId: tenant.userIds.alice,
      },
    );
    const task = await addItem(client, tenant.workspaceId, made.detail.id, 'Görev 01', {
      parentId: made.stages[0]?.id,
    });
    return {
      ...made,
      task,
      held: async () =>
        (await snapshotOf(api('alice'), tenant.workspaceId, made.detail.id)).filter(({ title }) =>
          title.startsWith('Görev '),
        ),
    };
  };
  const setUrgent = async (page: Page): Promise<void> => {
    const bar = page.getByRole('toolbar', { name: 'Selected items' });
    await bar.getByRole('button', { name: 'Priority' }).click();
    await page.getByRole('menuitemradio', { name: /^Urgent/ }).click();
  };

  test('a change of many under way stops there, and names none of its items on their page', async ({
    page,
    signIn,
    api,
    tenant,
    world,
  }) => {
    test.setTimeout(60_000);
    const made = await sharedProject({ api, tenant });
    // One more request than one holds.
    copiesOf(world.database, made.task, WORK_ITEMS_PER_REQUEST_MAX, 'Görev ', 2);
    await signIn();
    // The first request is taken as Dogancan's; its answer comes once Alice has signed in.
    let asked = 0;
    let signedIn = (): void => undefined;
    const aliceSignedIn = new Promise<void>((resolve) => {
      signedIn = resolve;
    });
    await page.route('**/work-items/changes', async (route) => {
      asked += 1;
      if (asked > 1) {
        await route.fallback();
        return;
      }
      const response = await route.fetch();
      await aliceSignedIn;
      await route.fulfill({ response });
    });
    await page.clock.install();
    let refused = 0;
    page.on('response', (response) => {
      if (response.url().endsWith('/work-items/changes') && response.status() === 401) refused += 1;
    });
    await page.goto(made.path);
    await projectReady(page, made.detail.name);
    // So long a List opens with its stages closed.
    await stageRow(page, 'Plan').getByRole('button', { name: /^Plan/ }).click();
    await itemRow(page, 'Görev 01').focus();
    await page.keyboard.press('ControlOrMeta+a');
    await setUrgent(page);
    await expect
      .poll(async () => (await made.held()).filter(isUrgent).length)
      .toBe(WORK_ITEMS_PER_REQUEST_MAX);
    await signIn('alice');
    signedIn();
    await becomesTheirs(page);
    await projectReady(page, made.detail.name);
    await expect.poll(() => refused).toBe(1);
    // The run hears its refusal and ends; a notice of its own would stand for six seconds and more.
    await page.clock.runFor(1_000);
    expect(await page.getByText(/^Priority set to Urgent|^Remaining:|^Changing/).count()).toBe(0);
    expect(asked).toBe(2);
    expect((await made.held()).filter(isUrgent)).toHaveLength(WORK_ITEMS_PER_REQUEST_MAX);
  });

  test('a view’s delete still offering its Undo is not made as theirs', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const made = await sharedProject({ api, tenant });
    const [view] = await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 1);
    if (view === undefined) throw new Error('no view was made');
    await page.clock.install();
    await signIn();
    await page.goto(`${made.path}?view=${view.id}`);
    await projectReady(page, made.detail.name);
    await page.getByRole('button', { name: `${view.name}: view options` }).click();
    await page.getByRole('menuitem', { name: 'Delete view' }).click();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await signIn('alice');
    await itemRow(page, 'Görev 01').focus();
    await page.keyboard.press('ControlOrMeta+a');
    await setUrgent(page);
    await becomesTheirs(page);
    await projectReady(page, made.detail.name);
    // Past the time its Undo is offered for, whatever is left of it.
    await page.clock.runFor(60_000);
    await expect(
      page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: view.name }),
    ).toBeVisible();
    const { views } = await api('alice').get<ProjectViews>(
      `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/views`,
    );
    expect(views.map(({ id }) => id)).toEqual([view.id]);
    expect((await made.held()).filter(isUrgent)).toEqual([]);
  });
});
