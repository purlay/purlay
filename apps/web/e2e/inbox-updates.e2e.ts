/**
 * The inbox's Updates section, end to end (D-286): somebody assigns a work item through the API, the assignee's inbox carries a dot
 * and lists it under Updates in the person's words, opening it reads it on the server and goes to the items with no project, and a second assignment
 * reaches the open page live. The real routes, the real database, the real page, on every engine the suite runs.
 *
 * The people are newcomers in a workspace of their own, so the dot is not on the seeded people's inbox for the other specs.
 */
import { expect, test, workspaceFor } from './fixtures';
import { isNarrow, openNav, railLink, shellReady } from './support';

interface InboxCount {
  readonly unreadCount: number;
}

test.describe('the inbox’s Updates', () => {
  test('an assignment is listed, opening it reads it and goes to the items with no project, and the next one arrives live @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    const owner = await newcomer('assigns');
    const reader = await newcomer('assigned');
    const workspace = await workspaceFor(owner, reader);
    const workItems = `/api/workspaces/${workspace.id}/work-items`;
    await owner.api.post(workItems, { title: 'Ship the bus', assigneeId: reader.userId });

    const page = await reader.page();
    await page.goto(`/w/${workspace.slug}`);
    await shellReady(page);

    // The inbox's count says it before anything is opened.
    const unread = async (): Promise<number> =>
      (
        await reader.api.get<InboxCount>(
          `/api/workspaces/${workspace.id}/inbox?unreadOnly=true&limit=1`,
        )
      ).unreadCount;
    expect(await unread()).toBe(1);
    const inbox = (): ReturnType<typeof page.getByRole> =>
      page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: /^Inbox/ });
    if (!isNarrow(page)) {
      await openNav(page);
      await expect(inbox()).toContainText('1');
    }
    await (await railLink(page, 'Inbox')).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    // All holds the conversations; it says where the waiting update is rather than that nothing waits.
    await expect(
      page.getByRole('button', { name: '1 unread update is under Updates' }),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Updates', exact: true }).click();

    const row = page.getByRole('button', { name: /assigned you “Ship the bus”/ });
    await expect(row).toContainText('unread');
    await expectNoAxe(page.getByRole('list', { name: 'Updates' }));

    await row.click();
    // The notice opens its item in the panel, beside the List of the items with no project.
    await expect(page).toHaveURL(
      new RegExp(`/w/${workspace.slug}/projects/none\\?item=[0-9a-f-]{36}$`),
    );
    await expect(page.locator('[data-item-panel]')).toContainText('Ship the bus');
    // Read on the server, not only on this screen.
    await expect.poll(unread).toBe(0);
    // The inbox is chat's place on the rail, and only there (D-438): back through Chat's door, with no reload, its count is
    // gone. On a phone the door closes the drawer, as any choice does, so it is opened again to read the inbox.
    await (await railLink(page, 'Chat')).click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspace.slug}(/c/[0-9a-f-]{36})?$`));
    if (isNarrow(page)) await openNav(page);
    await expect(inbox()).toBeVisible();
    await expect(inbox()).not.toContainText('1');

    // A second assignment, to the open page: told live, the count is back with no reload.
    await owner.api.post(workItems, { title: 'Ship the second', assigneeId: reader.userId });
    await expect.poll(unread).toBe(1);
    if (isNarrow(page)) await openNav(page);
    await expect(inbox()).toContainText('1');
  });
});

/** Whether the words are painted where they lie: clipped words have a box too, but something else is under its middle. */
const drawn = (words: string): boolean => {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    const at = node.textContent?.indexOf(words) ?? -1;
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + words.length);
    const box = range.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit !== null && hit === node.parentElement;
  }
  return false;
};

const LONG = 'The lease and the deposit of the İzmir Alsancak branch, '.repeat(3);
const BESIDE = [
  { kind: 'work_item_assigned', params: { title: LONG, others: 39 }, words: 'and 39 more items' },
  {
    kind: 'work_item_reminder',
    params: { title: LONG, dueOn: '2027-01-08' },
    words: 'due Jan 8, 2027',
  },
] as const;

for (const { kind, params, words } of BESIDE)
  test(`a notice with a long title keeps “${words}” in sight, on a phone and at a desk`, async ({
    page,
    signIn,
    tenant,
  }) => {
    await page.route('**/api/**/inbox*', (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              module: 'projects',
              kind,
              actorId: null,
              subject: { type: 'work_item', id: '00000000-0000-4000-8000-000000000101' },
              params,
              readAt: null,
              createdAt: '2026-12-20T09:00:00.000Z',
            },
          ],
          nextCursor: null,
          unreadCount: 1,
        },
      }),
    );
    await signIn();
    await page.goto(`/w/${tenant.slug}/updates`);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => page.evaluate(drawn, words)).toBe(true);
    }
  });
