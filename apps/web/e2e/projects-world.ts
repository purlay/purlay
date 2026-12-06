/**
 * What the projects' browser tests build their worlds with: a project made through the real API from one of the shipped
 * templates, its items, its snapshot as the views read it, and — for the screens that are photographed — a person with a
 * fixed name in a workspace of their own, so a picture holds nothing another test made and no name a run drew at random.
 *
 * A project is made through the API, never the page, so the page under test is the only thing being tested; the New
 * project dialog itself is driven by `projects-work.e2e.ts`.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import {
  messageId,
  type ProjectDetail,
  type ProjectSnapshot,
  type SavedView,
  type SnapshotItem,
  type WorkItem,
} from '@purlay/types';
import { wallClock, type ApiClient } from './support';

/** The five stages Staged delivery makes, in the order it makes them. */
export const STAGED_DELIVERY_STAGES = ['Plan', 'Prepare', 'Trial', 'Approval', 'Handover'] as const;

export interface MadeProject {
  readonly detail: ProjectDetail;
  /** The project's own screen. */
  readonly path: string;
  /** Its items at the top as it was made (Staged delivery's stages), in the order they were numbered. */
  readonly stages: readonly SnapshotItem[];
}

/** A project's snapshot, every item in it, in the order it numbered them. */
export const snapshotOf = async (
  client: ApiClient,
  workspaceId: string,
  projectId: string,
): Promise<readonly SnapshotItem[]> => {
  const snapshot = await client.get<ProjectSnapshot>(
    `/api/workspaces/${workspaceId}/projects/${projectId}/items`,
  );
  return snapshot.items.toSorted((a, b) => a.number - b.number);
};

/** A project made from a template through the API, with its stages read back. */
export const makeProject = async (
  client: ApiClient,
  workspace: { readonly id: string; readonly slug: string },
  name: string,
  options: {
    readonly templateId?: string;
    readonly leadId?: string;
    readonly startsOn?: string;
    readonly dueOn?: string;
  } = {},
): Promise<MadeProject> => {
  const { templateId = 'staged-delivery', ...rest } = options;
  const detail = await client.post<ProjectDetail>(`/api/workspaces/${workspace.id}/projects`, {
    templateId,
    name,
    ...rest,
  });
  const items = await snapshotOf(client, workspace.id, detail.id);
  return {
    detail,
    path: `/w/${workspace.slug}/projects/p/${detail.id}`,
    stages: items.filter((item) => item.parentId === null),
  };
};

/** Saved views as a team keeps them (views spec §9, full): long and short names, Turkish ones, two shared, the rest personal. */
const VIEW_NAMES = [
  'Due this week',
  'Waiting for review',
  'My overdue',
  'Bu hafta bitecekler',
  'Gökhan’ın işleri',
  'Acil olanlar',
  'Unassigned',
  'Board by priority',
  'Sprint 12',
  'İstanbul ekibi',
  'Done last week',
  'Blocked',
  'Kickoff checklist',
] as const;

/** `count` saved views made through the API on a project, the first two shared; each a List or a Board with a sort or filter. */
export const saveViews = async (
  client: ApiClient,
  workspaceId: string,
  projectId: string,
  count: number,
): Promise<readonly SavedView[]> => {
  const made: SavedView[] = [];
  for (let n = 0; n < count; n++)
    made.push(
      await client.post<SavedView>(`/api/workspaces/${workspaceId}/projects/${projectId}/views`, {
        id: messageId(wallClock()),
        name: VIEW_NAMES[n % VIEW_NAMES.length] ?? `View ${String(n)}`,
        kind: n % 4 === 3 ? 'board' : 'list',
        visibility: n < 2 ? 'shared' : 'personal',
        definition: n % 2 === 0 ? { v: 1, sort: 'due' } : { v: 1, only: 'overdue' },
      }),
    );
  return made;
};

/** An item made through the API, in a project, under a parent when one is given. */
export const addItem = (
  client: ApiClient,
  workspaceId: string,
  projectId: string,
  title: string,
  more: Readonly<Record<string, unknown>> = {},
): Promise<WorkItem> =>
  client.post<WorkItem>(`/api/workspaces/${workspaceId}/work-items`, {
    title,
    projectId,
    ...more,
  });

/**
 * A project with something in each of its states, every word and date fixed: under Plan a task in progress, assigned and
 * urgent, with a done and an open sub-task and a comment; a done task; a task past a day long gone; under Prepare a task
 * waiting. No date is relative to the day the test runs, so a picture of it is the same tomorrow.
 */
export const populate = async (
  client: ApiClient,
  workspaceId: string,
  made: MadeProject,
  assigneeId: string,
): Promise<{ readonly busy: WorkItem; readonly overdue: WorkItem }> => {
  const [plan, prepare] = made.stages;
  if (plan === undefined || prepare === undefined) throw new Error('the project has no stages');
  const statusNamed = (name: string): string => {
    const status = made.detail.statuses.find((each) => each.name === name);
    if (status === undefined) throw new Error(`the project has no status ${name}`);
    return status.id;
  };
  const add = (title: string, more: Readonly<Record<string, unknown>>): Promise<WorkItem> =>
    addItem(client, workspaceId, made.detail.id, title, more);
  const busy = await add('Raf sistemi kurulumu — Iğdır', {
    parentId: plan.id,
    statusId: statusNamed('In progress'),
    assigneeId,
    priority: 'urgent',
  });
  await add('Ölçü kâğıdı', { parentId: busy.id, statusId: statusNamed('Done') });
  await add('Zemin etüdü', { parentId: busy.id });
  await client.post(`/api/workspaces/${workspaceId}/work-items/${busy.id}/comments`, {
    body: 'Çarşamba ışıklandırma ekibi geliyor.',
  });
  await add('Kira sözleşmesi', {
    parentId: plan.id,
    statusId: statusNamed('Done'),
    priority: 'low',
  });
  const overdue = await add('Yangın tüpü denetimi', {
    parentId: plan.id,
    dueOn: '2020-01-06',
    assigneeId,
    priority: 'high',
  });
  await add('Forklift kiralama', { parentId: prepare.id, statusId: statusNamed('Waiting') });
  return { busy, overdue };
};

/** An item's key as the screens print it: the project's key, a dash, its number. */
export const keyOf = (project: ProjectDetail, item: { readonly number: number | null }): string =>
  `${project.key}-${String(item.number)}`;

/** The List's row of an item, by its title. */
export const itemRow = (page: Page, title: string): Locator =>
  page.getByRole('main').locator('[data-item-row]', { hasText: title });

/** The List's heading row of a stage, by its title. */
export const stageRow = (page: Page, title: string): Locator =>
  page
    .getByRole('main')
    .locator('[data-stage-row]')
    // Its button is named by what it shows: the stage's title, then how many items are directly under it.
    .filter({
      has: page.getByRole('button', {
        name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\d+$`),
      }),
    });

/** Switches a project's view as a person does: the head's switch, at every width (D-379). It writes `?view=`. */
export const chooseView = async (page: Page, name: 'List' | 'Board'): Promise<void> => {
  await page
    .getByRole('main')
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name, exact: true })
    .click();
};

/** The project's screen is drawn: its title, and its List or Board with rows or cards in it. */
export const projectReady = async (page: Page, name: string): Promise<void> => {
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(
    main.locator('[data-stage-row], [data-item-row], [data-board-column]').first(),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

/**
 * Gives a person a name of the test's choosing, written into the scratch database (there is no request a person changes
 * their own name with: it is GitHub's or the account's). A face's colour follows the username, so a photograph's faces are
 * the same on every run only when both are fixed. A username another person holds from an earlier run against the same
 * server is taken from them first.
 */
export const nameAs = (
  database: string,
  userId: string,
  username: string,
  displayName: string,
): void => {
  const script = `
    const sql = new Bun.SQL(process.env.DATABASE_URL);
    const [userId, username, displayName] = process.argv.slice(1);
    await sql.begin(async (tx) => {
      await tx\`update users set username = left(id::text, 39) where username = \${username} and id <> \${userId}::uuid\`;
      await tx\`update users set username = \${username}, display_name = \${displayName} where id = \${userId}::uuid\`;
    });
    await sql.close();
  `;
  const ran = spawnSync('bun', ['--no-env-file', '-e', script, userId, username, displayName], {
    cwd: join(import.meta.dirname, '../../..'),
    env: { ...process.env, DATABASE_URL: database },
    encoding: 'utf8',
  });
  if (ran.status !== 0) throw new Error(`naming ${username} failed: ${ran.stdout}\n${ran.stderr}`);
};

/** Today as the page reads it (the browser tests' zone is UTC): its navigation's own clock, not this process's. */
export const todayOf = async (page: Page): Promise<string> =>
  new Date(await page.evaluate(() => performance.timeOrigin + performance.now()))
    .toISOString()
    .slice(0, 10);

/** A day `days` after `day` (before when negative). */
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * A portfolio with something behind each of the hero's lists (dashboard v1.7 §2): a populated project with two tasks done today
 * and two due in the next 7 days; a project whose first stage closed today; and a project delivered today, three days after its
 * due date, which the week records as finished late.
 */
export const deliveriesWorld = async (
  client: ApiClient,
  workspace: { readonly id: string; readonly slug: string },
  leadId: string,
  today: string,
): Promise<{ readonly delivered: MadeProject }> => {
  const depot = await makeProject(client, workspace, 'Depo açılışı — İzmir', { leadId });
  await populate(client, workspace.id, depot, leadId);
  const prepare = depot.stages[1];
  if (prepare === undefined) throw new Error('the project has no second stage');
  await addItem(client, workspace.id, depot.detail.id, 'Tabela onayı', {
    parentId: prepare.id,
    dueOn: today,
    assigneeId: leadId,
  });
  await addItem(client, workspace.id, depot.detail.id, 'Raf kontrolü', {
    parentId: prepare.id,
    dueOn: dayAfter(today, 2),
  });
  const identity = await makeProject(client, workspace, 'Kurumsal kimlik yenileme', { leadId });
  const plan = identity.stages[0];
  if (plan === undefined) throw new Error('the project has no stage');
  await client.patch(`/api/workspaces/${workspace.id}/work-items/${plan.id}`, { state: 'done' });
  const delivered = await makeProject(client, workspace, 'Bayi broşürü 2027', {
    templateId: 'simple-list',
    leadId,
    dueOn: dayAfter(today, -3),
  });
  const print = await addItem(client, workspace.id, delivered.detail.id, 'Baskı onayı');
  await client.patch(`/api/workspaces/${workspace.id}/work-items/${print.id}`, { state: 'done' });
  return { delivered };
};
