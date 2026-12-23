/**
 * Fikirler's review and its road through the real server (D-450 §5, §8, D-452): an owner reviews from the critical bug on, scores
 * and decides an idea from the keyboard (3 5 8, Y, a reason, ↵) and follows the summary's Do 1 to the Yap decisions; a decision
 * changed on the way back (K) is written "changed the decision" in its history, as the panel writes it; and Fikirden ürüne puts
 * a shipped idea under its release, its row saying its stage in words beside the open panel. A desk's halves: the phone's are
 * the unit tests' and the screenshots'. Every screen is held to axe.
 *
 * Each test is a newcomer in a workspace of their own (`workspaceFor`), so what it counts is its own.
 */
import type { Page } from '@playwright/test';
import { messageId, type Idea, type ProjectDetail } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { addItem, makeProject } from './projects-world';
import { isNarrow, shellReady, skipReleaseNotes, wallClock } from './support';

interface Place {
  readonly owner: Newcomer;
  readonly member: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
}

const aPlace = async (newcomer: (label: string) => Promise<Newcomer>): Promise<Place> => {
  const owner = await newcomer('review-owner');
  const member = await newcomer('review-member');
  const workspace = await workspaceFor(owner, member);
  return { owner, member, workspace };
};

const capture = async (
  who: Newcomer,
  workspaceId: string,
  title: string,
  detail: Record<string, unknown> = { kind: 'idea' },
): Promise<Idea> =>
  await who.api.post<Idea>(`/api/workspaces/${workspaceId}/ideas`, {
    id: messageId(wallClock()),
    title,
    detail,
    source: 'web',
  });

const openIdeas = async (page: Page, slug: string, search = ''): Promise<void> => {
  await skipReleaseNotes(page.context());
  await page.goto(`/w/${slug}/projects/ideas${search}`);
  await shellReady(page);
  await expect(
    page.getByRole('main').getByRole('heading', { level: 1, name: 'Ideas' }),
  ).toBeVisible();
};

const sessionOf = (page: Page): ReturnType<Page['locator']> => page.locator('[data-idea-review]');

test.describe('Fikirler’s review and road', () => {
  test('an owner reviews from the critical bug, decides Do with ↵ and follows the summary to the Do decisions @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const page = await owner.page();
    test.skip(isNarrow(page), 'the desk’s half of the scenario');
    await capture(member, workspace.id, 'Ek yüklerken sayfa donuyor', {
      kind: 'bug',
      severity: 'critical',
    });
    const idea = await capture(member, workspace.id, 'Projeyi şablon olarak kaydet');
    await openIdeas(page, workspace.slug);

    await page.getByRole('main').getByRole('button', { name: 'Review' }).click();
    const session = sessionOf(page);
    await expect(
      session.getByRole('heading', { level: 2, name: 'Ek yüklerken sayfa donuyor' }),
    ).toBeFocused();
    await expectNoAxe(session);

    await page.keyboard.press('j');
    await expect(session.getByRole('heading', { level: 2, name: idea.title })).toBeFocused();
    for (const key of ['3', '5', '8']) await page.keyboard.press(key);
    await expect(session.getByText('3,0').or(session.getByText('3.0'))).toBeVisible();
    await page.keyboard.press('y');
    const reason = session.getByRole('textbox', { name: 'Reason' });
    await expect(reason).toBeFocused();
    await page.keyboard.type('Her yeni projede yarım gün kazandırır.');
    await page.keyboard.press('Enter');

    // The last idea decided: the summary, its heading focused.
    await expect(
      session.getByRole('heading', { level: 2, name: '1 idea still awaits a decision' }),
    ).toBeFocused();
    const counts = session.getByLabel('Decisions in this review');
    await expect(counts.locator('div').filter({ hasText: 'Do' })).toContainText('1');
    await expect(counts.locator('div').filter({ hasText: 'Skipped' })).toContainText('1');
    await expectNoAxe(session);
    const decided = await owner.api.get<{ idea: Idea }>(
      `/api/workspaces/${workspace.id}/ideas/${idea.id}`,
    );
    expect(decided.idea.state.status).toBe('decided');
    expect(decided.idea.score).toMatchObject({ impact: 3, effort: 2, confidence: 2 });

    await session.getByRole('button', { name: 'Go to Do decisions (1)' }).click();
    await expect(session).toHaveCount(0);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Decisions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(main.getByRole('heading', { level: 2, name: /^Do/ })).toBeVisible();
    await expect(page.locator('[data-idea-row]', { hasText: idea.title })).toBeVisible();
  });

  test('a decision changed in the session is written “changed the decision” in its history', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const page = await owner.page();
    test.skip(isNarrow(page), 'the desk’s half of the scenario');
    const first = await capture(member, workspace.id, 'Karanlık temada grafikler');
    await capture(member, workspace.id, 'CSV olarak dışa aktar');
    await openIdeas(page, workspace.slug, '?review=1');
    const session = sessionOf(page);
    await expect(session.getByRole('heading', { level: 2, name: first.title })).toBeFocused();

    await page.keyboard.press('y');
    await page.keyboard.press('Enter');
    await expect(
      session.getByRole('heading', { level: 2, name: 'CSV olarak dışa aktar' }),
    ).toBeFocused();
    await page.keyboard.press('k');
    await expect(session.getByRole('heading', { level: 2, name: first.title })).toBeFocused();
    await page.keyboard.press('s');
    await page.keyboard.type('Önce tema renkleri.');
    await page.keyboard.press('Enter');
    await expect(
      session.getByRole('heading', { level: 2, name: 'CSV olarak dışa aktar' }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(session.getByText(/^You looked at 2 ideas\. You skipped 1;/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(session).toHaveCount(0);

    const read = await owner.api.get<{ idea: Idea; events: { kind: string }[] }>(
      `/api/workspaces/${workspace.id}/ideas/${first.id}`,
    );
    expect(read.idea.state).toMatchObject({ status: 'decided', decision: { value: 'later' } });
    expect(read.events.map((event) => event.kind)).toContain('decision_changed');
    // As the panel shows it.
    await page.goto(`/w/${workspace.slug}/projects/ideas?tab=decided&idea=${first.id}`);
    const panel = page.locator('[data-idea-panel]');
    await panel.getByRole('tab', { name: 'History' }).click();
    await expect(panel.getByText(/changed the decision/)).toBeVisible();
  });

  test('Fikirden ürüne puts a shipped idea under its release; beside the open panel a row says its stage in words @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const { owner, member, workspace } = await aPlace(newcomer);
    const page = await owner.page();
    test.skip(isNarrow(page), 'the panel beside the road is a desk’s');
    const shipped = await capture(
      member,
      workspace.id,
      'Modülün yerleri raydaki kapısının altında',
    );
    const waiting = await capture(member, workspace.id, 'Takvimde hafta pazartesi başlasın');
    const base = `/api/workspaces/${workspace.id}`;
    await owner.api.post(`${base}/ideas/${shipped.id}/decision`, { value: 'do', basedOn: null });
    const project = await makeProject(owner.api, workspace, 'Purlay 0.16', {
      templateId: 'software-team',
    });
    const detail: ProjectDetail = project.detail;
    const milestoneType = detail.types.find((type) => type.glyph === 'milestone');
    expect(milestoneType).toBeDefined();
    const release = await addItem(owner.api, workspace.id, detail.id, 'v0.15.0', {
      typeId: milestoneType?.id,
    });
    const converted = await owner.api.post<{ items: { id: string }[] }>(
      `${base}/ideas/${shipped.id}/convert`,
      { id: messageId(wallClock()), projectId: detail.id, shape: 'single' },
    );
    const work = converted.items[0]?.id ?? '';
    await owner.api.patch(`${base}/work-items/${work}`, { parentId: release.id });
    await owner.api.patch(`${base}/work-items/${work}`, { state: 'done' });
    await owner.api.patch(`${base}/work-items/${release.id}`, { state: 'done' });

    await openIdeas(page, workspace.slug, '?tab=lifecycle');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 2, name: /^Shipped: v0\.15\.0/ }),
    ).toBeVisible();
    await expect(main.getByRole('list', { name: 'Ideas at each stage' })).toContainText(
      '1 Shipped',
    );
    await expect(main.getByRole('heading', { level: 2, name: /^Waiting/ })).toBeVisible();
    await expectNoAxe(page.locator('html'));

    const row = page.locator('[data-idea-row]', { hasText: shipped.title });
    await expect(row.locator('[data-mark]')).toHaveCount(6);
    // The work it became is a link of its own on the row, never inside the row's (#2192).
    const workLink = page.locator('li', { has: row }).locator('a[data-item-reference]');
    await expect(workLink).toHaveAttribute('href', new RegExp(work));
    await expect(row.locator('a')).toHaveCount(0);
    await row.click();
    const panel = page.locator('[data-idea-panel]');
    await expect(panel.getByRole('heading', { level: 2, name: shipped.title })).toBeFocused();
    // Beside the panel: no step drawn, the stage in words, every row clear of the panel.
    await expect(page.locator('[data-idea-row] [data-mark]')).toHaveCount(0);
    await expect(row).toContainText('Shipped');
    await expect(page.locator('[data-idea-row]', { hasText: waiting.title })).toContainText('New');
    const rowBox = await row.boundingBox();
    const panelBox = await panel.boundingBox();
    expect((rowBox?.x ?? 0) + (rowBox?.width ?? 0)).toBeLessThanOrEqual(panelBox?.x ?? 0);
    await expectNoAxe(page.locator('html'));
  });
});
