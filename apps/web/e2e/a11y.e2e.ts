/**
 * The accessibility audit (axe, WCAG 2.0/2.1 A and AA, colour contrast included) of the screens
 * and states that only exist once there is something in them: a feed with every kind of content,
 * threads open, collapsed and resolved, a failed send, a refusal, the open questions with entries,
 * the overlays. The empty, loading and error states, the frame, the palette, the create dialog
 * and menus are audited where they are specified (`states`, `frame`, `polish`). Each project is a
 * theme and a width, so every state here is audited in both themes. The projects' screens, with a
 * project that holds every state an item can be in, are audited as the approved design draws them.
 */
import { expect, test } from './fixtures';
import {
  addItem,
  itemRow,
  makeProject,
  populate,
  projectReady,
  saveViews,
  type MadeProject,
} from './projects-world';
import {
  isNarrow,
  leaveSendsUnanswered,
  openNav,
  shellReady,
  uniqueName,
  type ApiClient,
  type Tenant,
} from './support';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

const rich = ({ usernames }: Tenant): readonly string[] => [
  'Plain words with a **bold** claim and a link to https://example.com/a/very/long/path?with=query.',
  `Inline \`code\` and a mention of @${usernames.alice} and @${usernames.bob}, and a long unbroken token ` +
    'x'.repeat(120),
  '```ts\nconst answer: number = 42;\nconsole.log(`the answer is ${answer}`);\n```',
  'A line\nand another line\n\nand a paragraph after a blank one',
];

const ready = shellReady;

test.describe('a populated channel', () => {
  test('with every kind of content in its feed, reactions, and an unread marker @look', async ({
    page,
    signIn,
    room,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const made = await room({ members: ['dogancan', 'alice', 'bob'] });
    const texts = rich(tenant);
    const first = await api('carol').say(made.id, texts[0] ?? '');
    for (const text of texts.slice(1)) await api('bob').say(made.id, text);
    await api('carol').react(first.id, '🚀');
    await api('bob').react(first.id, '🚀');
    await api('bob').react(first.id, '👀');
    await signIn();
    await page.goto(made.path);
    await ready(page);
    await expect(page.locator('pre')).toBeVisible();
    await expect(page.locator('[data-feed-marker]')).toBeVisible();
    await expectNoAxe();
  });

  test('with a thread collapsed, open, and resolved @look', async ({
    page,
    signIn,
    room,
    api,
    expectNoAxe,
  }) => {
    const made = await room({ members: ['dogancan', 'alice', 'bob'] });
    const open = await api('carol').say(made.id, 'a question that stays open?');
    await api('bob').say(made.id, 'an answer', { parentId: open.id });
    const closed = await api('carol').say(made.id, 'a question that was settled?');
    await api('bob').say(made.id, 'yes', { parentId: closed.id });
    await api('carol').resolve(closed.id);
    await signIn();
    await page.goto(made.path);
    await ready(page);
    await expect(page.getByRole('button', { name: /Open · 1 reply/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Resolved by Carol Reyes/ })).toBeVisible();
    await expectNoAxe();

    await page.getByRole('button', { name: /Open · 1 reply/ }).click();
    await expect(page.locator(`[data-thread-root="${open.id}"]`)).toBeVisible();
    await expectNoAxe();
  });

  test('with a message that failed to send, and a draft that was refused @look', async ({
    page,
    signIn,
    room,
    expectNoAxe,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await leaveSendsUnanswered(page);
    await page.goto(made.path);
    await ready(page);
    const box = page.getByRole('textbox', { name: /^Message/ });
    await box.fill('this one will not get an answer');
    await box.press('Enter');
    await expect(page.getByText('Failed to send', { exact: true })).toBeVisible();
    await expectNoAxe();

    await box.fill('@here nobody is notified of everybody');
    await box.press('Enter');
    await expect(page.getByText(/is not available/).first()).toBeVisible();
    await expectNoAxe();
  });

  test('scrolled up, with the pill that says how much is waiting @look', async ({
    page,
    signIn,
    room,
    api,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const made = await room({ members: ['dogancan', 'alice'] });
    for (let index = 0; index < 40; index++)
      await api('carol').say(made.id, `line ${String(index)}`);
    await signIn();
    await page.goto(made.path);
    await ready(page);
    await page
      .getByRole('feed')
      .locator('..')
      .evaluate((el) => {
        el.scrollTop = 0;
      });
    await api('carol').say(made.id, 'arrives while reading up');
    await expect(page.getByRole('button', { name: /new message/ })).toBeVisible();
    await expectNoAxe();
  });
});

test.describe('the other screens', () => {
  test('the open questions, with entries in several channels @look', async ({
    page,
    signIn,
    room,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const made = await room({ members: ['dogancan', 'alice', 'bob'] });
    const root = await api('carol').say(made.id, 'is this audited?');
    await api('bob').say(made.id, 'yes', { parentId: root.id });
    await signIn();
    await page.goto(`/w/${tenant.slug}/questions`);
    await ready(page);
    await expect(page.getByText('is this audited?').first()).toBeVisible();
    await expectNoAxe();
  });

  test('the shortcuts reference, and the reply box of an open thread @look', async ({
    page,
    signIn,
    room,
    api,
    expectNoAxe,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    const root = await api('carol').say(made.id, 'can I reply here?');
    await api('carol').say(made.id, 'you can', { parentId: root.id });
    await signIn();
    await page.goto(`${made.path}?thread=${root.id}`);
    await ready(page);
    await expect(page.locator(`[data-thread-root="${root.id}"]`)).toBeVisible();
    await expectNoAxe();
    await page.keyboard.press('ControlOrMeta+/');
    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await expectNoAxe();
  });
});

test.describe('the projects screens', () => {
  /** A project of the test's own, led by the viewer, holding every state an item can be in; the viewer signed in. */
  const aProject = async ({
    signIn,
    api,
    tenant,
  }: {
    signIn: () => Promise<void>;
    api: (persona: 'dogancan') => ApiClient;
    tenant: Tenant;
  }): Promise<{ made: MadeProject; name: string; busy: string }> => {
    const owner = api('dogancan');
    const name = uniqueName('Erişilebilir depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    return { made, name, busy: busy.id };
  };

  test('the Overview @look', async ({ page, signIn, api, tenant, expectNoAxe }) => {
    const { name } = await aProject({ signIn, api, tenant });
    // The table, one switch from the dashboard the Overview opens as (the dashboard's own sweep is in the AA tests).
    await page.goto(`/w/${tenant.slug}/projects?view=table`);
    await shellReady(page);
    await expect(
      page.getByRole('main').locator('[data-project-row]', { hasText: name }),
    ).toBeVisible();
    await expectNoAxe();
  });

  test('a project’s List, and a row chosen with the bar the chosen share @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(made.path);
    await projectReady(page, name);
    await expect(itemRow(page, 'Yangın tüpü denetimi')).toBeVisible();
    // Every part of the List inside a landmark, too (axe's `region`, a best practice the WCAG tags leave out).
    await expectNoAxe(undefined, ['region']);
    const row = itemRow(page, 'Kira sözleşmesi');
    await row.hover();
    await row.getByRole('checkbox', { name: 'Select Kira sözleşmesi' }).click();
    await expect(
      page.getByRole('main').getByRole('toolbar', { name: 'Selected items' }),
    ).toBeVisible();
    await expectNoAxe(undefined, ['region']);
  });

  test('a project’s List grouped by status, a tree grid with its head row, sorted by due @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?group=status&sort=due`);
    await projectReady(page, name);
    const grid = page.getByRole('main').getByRole('treegrid');
    await expect(grid.getByRole('columnheader', { name: 'Due' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await expect(itemRow(page, 'Yangın tüpü denetimi')).toHaveAttribute('aria-level', '2');
    await expectNoAxe();
  });

  test('an item’s panel, with its sub-items and a comment @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made, busy } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?item=${busy}`);
    await expect(
      page.locator('[data-item-panel]').getByRole('list', { name: 'Comments' }),
    ).toContainText('Çarşamba ışıklandırma ekibi geliyor.');
    await expectNoAxe();
  });

  test('a row’s menu and the people with overdue work are named by the words they show @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made, name } = await aProject({ signIn, api, tenant });
    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, 'Kira sözleşmesi');
    // A right click opens the same entries as the row's ⋯ (D-417).
    await row.click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Move up', exact: true })).toHaveAttribute(
      'aria-keyshortcuts',
      'Alt+ArrowUp',
    );
    await expectNoAxe(menu);
    // A person's face in a button: its initials are a picture, not words the name leaves out.
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await expect(page.getByRole('button', { name: /: \d+ overdue/ }).first()).toBeVisible();
    await expectNoAxe();
  });

  test('a project’s Board @look', async ({ page, signIn, api, tenant, expectNoAxe }) => {
    const { made } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=board`);
    await expect(
      page.getByRole('main').getByRole('listitem', { name: /Raf sistemi kurulumu/ }),
    ).toBeVisible();
    await expectNoAxe();
  });

  test('a project’s Calendar, its day’s list and its quick add @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made } = await aProject({ signIn, api, tenant });
    await page.goto(`${made.path}?view=calendar`);
    const grid = page.getByRole('main').getByRole('grid', { name: /^Calendar of / });
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('gridcell').first()).toBeVisible();
    await expectNoAxe();
    // The day's list over the grid, and the add line in a day: each a state a person is in.
    await grid.getByRole('gridcell').nth(10).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /^Items on / })).toBeVisible();
    await expectNoAxe();
    await page.keyboard.press('Escape');
    // The day has the focus back a frame after its list closes, and N is the day's key.
    await expect(grid.getByRole('gridcell').nth(10)).toBeFocused();
    await page.keyboard.press('n');
    await expect(page.getByPlaceholder(/^New item due /)).toBeVisible();
    await expectNoAxe();
  });

  test('the New project dialog @look', async ({ page, signIn, tenant, expectNoAxe }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/new`);
    await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
    await expectNoAxe();
  });

  test('the Overview’s dashboard, and the list behind one of its figures @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    await aProject({ signIn, api, tenant });
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await shellReady(page);
    await expect(page.locator('#w-att')).toBeVisible();
    await expect(page.locator('#w-burn')).toBeVisible();
    await expectNoAxe();
    await page
      .locator('#w-health')
      .getByRole('button', { name: /^Due in (the next )?7 days/ })
      .click();
    const sheet = page.locator('[data-d~="drill"][data-d~="on"]');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-d~="drill-list"][aria-busy="true"]')).toHaveCount(0);
    // A modal sheet hides the page behind it, which axe would read as the page's fault: the sheet itself is held.
    await expectNoAxe(sheet);
  });

  test('the view bar with thirteen saved views, the sidebar with its project, and the palette’s find @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    const { made, name } = await aProject({ signIn, api, tenant });
    await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 13);
    await page.goto(made.path);
    await projectReady(page, name);
    await expect(
      page.getByRole('main').getByRole('navigation', { name: 'Views' }).getByRole('link').nth(3),
    ).toBeVisible();
    await expectNoAxe();
    // On a narrow window the sidebar is behind its toggle, in the drawer: it is opened to be audited, and closed again.
    await expectNoAxe(await openNav(page));
    if (isNarrow(page)) {
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Workspace' })).toHaveCount(0);
    }
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await page.keyboard.type(name.slice(0, 12));
    await expect(palette.getByRole('option', { name, exact: true })).toBeVisible();
    await expectNoAxe(palette);
  });

  test('the panel’s Dependencies with a link, its Add link popover, and the Finish anyway dialog @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const { made, name } = await aProject({ signIn, api, tenant });
    const owner = api('dogancan');
    const under = { parentId: made.stages[0]?.id };
    const blocker = await addItem(
      owner,
      tenant.workspaceId,
      made.detail.id,
      'Belediye izni',
      under,
    );
    const blocked = await addItem(owner, tenant.workspaceId, made.detail.id, 'Tabela', under);
    await owner.post(`/api/workspaces/${tenant.workspaceId}/work-items/${blocker.id}/links`, {
      kind: 'blocks',
      otherId: blocked.id,
    });
    await page.goto(`${made.path}?item=${blocked.id}`);
    await projectReady(page, name);
    const deps = page.locator('[data-item-panel]').getByRole('region', { name: /^Dependencies/ });
    await expect(deps).toContainText('Belediye izni');
    await expectNoAxe();
    await deps.getByRole('button', { name: 'Add link' }).click();
    const popover = page.getByRole('dialog', { name: 'Add link' });
    await expect(popover).toBeVisible();
    await popover.getByRole('combobox', { name: /Find an item/ }).fill('Bel');
    await expect(popover.getByRole('option').first()).toBeVisible();
    await expectNoAxe(popover);
    await page.keyboard.press('Escape');

    await page.goto(made.path);
    await projectReady(page, name);
    await itemRow(page, 'Tabela')
      .getByRole('button', { name: /^Status of Tabela/ })
      .click();
    await page
      .getByRole('menu', { name: 'Status', exact: true })
      .getByRole('menuitemradio', { name: /^Done/ })
      .click();
    await page
      .locator(`[data-refusal-line="${blocked.id}"]`)
      .getByRole('button', { name: 'Finish anyway…' })
      .click();
    const dialog = page.getByRole('dialog', { name: /anyway\?$/ });
    await expect(dialog).toBeVisible();
    await expectNoAxe(dialog);
  });
});
