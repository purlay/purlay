/**
 * A quick drop (#1952): the pointer's moves and its release arrive in one task, before React has drawn anything of the drag. On
 * the Board, the List and My work the card or row lands where it was let go, nothing stays in the air, and one change is sent.
 *
 * The events are dispatched rather than made with `page.mouse`, whose every step is a task of its own: the browser would draw
 * between two of them on a quick machine and not on a slow one, which is how the fault hid.
 */
import type { Locator, Page } from '@playwright/test';
import type { ProjectSnapshot } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, gripX, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, shellReady, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Presses at `from`, moves past a click's wobble and on to `to`, and lets go there, all in one task of the page. */
const dropAtOnce = (page: Page, from: Point, to: Point): Promise<void> =>
  page.evaluate(
    ([start, end]) => {
      const held = document.elementFromPoint(start.x, start.y);
      if (held === null) throw new Error('nothing is drawn where the press is');
      const say = (type: string, at: { x: number; y: number }, buttons: number): void => {
        held.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            button: type === 'pointermove' ? -1 : 0,
            buttons,
            clientX: at.x,
            clientY: at.y,
          }),
        );
      };
      say('pointerdown', start, 1);
      say('pointermove', { x: start.x, y: start.y + 12 }, 1);
      say('pointermove', end, 1);
      say('pointerup', end, 0);
    },
    [from, to] as const,
  );

/** Every change the page sends to an item or to its place in My work, from now on. */
const changesSent = (page: Page): string[] => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && /\/(work-items|my-work)\b/.test(request.url()))
      sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  return sent;
};

const boxOf = async (
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('not drawn');
  return box;
};

test.describe('a drop made in one task', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'a card or a row is carried by a pointer at a desk');
  });

  test('on the Board the card lands in the column it is let go in', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Hızlı pano');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId: 'blank',
    });
    const done = made.detail.statuses[2];
    if (done === undefined) throw new Error('the template made fewer than three statuses');
    const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Kira sözleşmesi');
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, name);
    const main = page.getByRole('main');
    const card = main.locator('[data-board-card]').filter({ hasText: 'Kira sözleşmesi' });
    const column = main.getByRole('region', { name: new RegExp(`^${done.name}, `) });
    const from = await boxOf(card);
    const to = await boxOf(column);
    const sent = changesSent(page);

    await dropAtOnce(
      page,
      { x: from.x + from.width / 2, y: from.y + from.height / 2 },
      { x: to.x + to.width / 2, y: to.y + to.height / 2 },
    );

    await expect(column.locator('[data-board-card]')).toHaveCount(1);
    await expect(page.locator('[data-lifted-card]')).toHaveCount(0);
    await expect
      .poll(async () => {
        const read = await owner.get<ProjectSnapshot>(
          `/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/items`,
        );
        return read.items.find((each) => each.id === item.id)?.statusId;
      })
      .toBe(done.id);
    expect(sent).toHaveLength(1);
  });

  test('in the List the row lands among its siblings where it is let go', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Hızlı liste');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      templateId: 'blank',
    });
    const titles = ['Kira sözleşmesi', 'Raf montajı', 'Tabela tasarımı', 'Kasa kurulumu'];
    for (const title of titles) await addItem(owner, tenant.workspaceId, made.detail.id, title);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    // The rows in the order they are drawn, top to bottom: the window may keep its elements in another.
    const drawn = (): Promise<string[]> =>
      page
        .getByRole('main')
        .locator('[data-item-row][data-item-id]')
        .evaluateAll(
          (rows, known) =>
            rows
              .toSorted((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
              .map((row) => known.find((title) => row.textContent.includes(title)) ?? '?'),
          titles,
        );
    const before = await drawn();
    const [first, second, third, fourth] = before;
    if (first === undefined || third === undefined) throw new Error('the rows are not drawn');
    const x = await gripX(page, first);
    const from = await boxOf(itemRow(page, first));
    const to = await boxOf(itemRow(page, third));
    const sent = changesSent(page);

    await dropAtOnce(page, { x, y: from.y + from.height / 2 }, { x, y: to.y + to.height / 2 });

    await expect.poll(drawn).toEqual([second, third, first, fourth]);
    await expect(page.locator('[data-item-row][aria-hidden="true"]')).toHaveCount(0);
    await expect.poll(() => sent.length).toBe(1);
    await page.reload();
    await projectReady(page, name);
    await expect.poll(drawn).toEqual([second, third, first, fourth]);
    expect(sent).toHaveLength(1);
  });

  test('in My work the row lands in the section it is let go in', async ({ newcomer }) => {
    const person = await newcomer('drop-at-once');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Hızlı bırakma',
      slug: `drop-at-once-${crypto.randomUUID().slice(0, 8)}`,
    });
    const title = uniqueName('Envanter listesi');
    const item = await person.api.post<{ id: string }>(
      `/api/workspaces/${workspace.id}/work-items`,
      { title, assigneeId: person.userId },
    );
    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    const row = main.locator('[data-item-row]', { hasText: title });
    await expect(row).toHaveAttribute('data-section', 'plan');
    const from = await boxOf(row);
    const to = await boxOf(main.locator('[data-line="head"][data-section="today"]'));
    const sent = changesSent(page);

    await dropAtOnce(
      page,
      { x: from.x + 200, y: from.y + from.height / 2 },
      { x: from.x + 200, y: to.y + to.height / 2 },
    );

    await expect(row).toHaveAttribute('data-section', 'today');
    await expect(page.locator('[data-lifted]')).toHaveCount(0);
    await expect
      .poll(async () => {
        const read = await person.api.get<{
          readonly placements: Readonly<Record<string, { readonly section: string } | null>>;
        }>(`/api/workspaces/${workspace.id}/my-work?state=open`);
        return read.placements[item.id]?.section;
      })
      .toBe('today');
    expect(sent).toHaveLength(1);
  });
});
