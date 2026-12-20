// Diagnosis for #2035 only (a draft PR that is never merged): the priority's conflict dialog met again and again on WebKit,
// with the order of focus, the menu, the dialog and the app's own conflict steps logged for every round that misses it.
import type { Locator, Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { uniqueName } from './support';

const ROUNDS = 60;

const ontoCell = async (page: Page, row: Locator, column: string): Promise<void> => {
  await row.focus();
  const cell = row.locator(`[data-cell="${column}"]`);
  for (let step = 0; step < 8; step++) {
    if (await cell.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('ArrowRight');
  }
  await expect(cell).toBeFocused();
};

test('diagnosis #2035: the same-field dialog, met again and again', async ({
  page,
  browserName,
  signIn,
  api,
  tenant,
}) => {
  test.skip(browserName !== 'webkit', 'WebKit only');
  test.setTimeout(600_000);
  const log: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('[2035]')) log.push(message.text());
  });
  await page.addInitScript(() => {
    const at = (): string => performance.now().toFixed(1);
    const name = (node: EventTarget | null): string =>
      node instanceof Element
        ? `${node.tagName}[${node.getAttribute('role') ?? ''}]{${node.getAttribute('data-cell') ?? ''}}`
        : String(node);
    const watched = '[role="alertdialog"],[role="menu"],[role="alert"]';
    const whichOf = (node: Node): Element | null =>
      node instanceof Element ? (node.matches(watched) ? node : node.querySelector(watched)) : null;
    document.addEventListener(
      'focusin',
      (event) => {
        console.info(`[2035] ${at()} focusin ${name(event.target)}`);
      },
      true,
    );
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const which = whichOf(node);
          if (which !== null) console.info(`[2035] ${at()} added ${name(which)}`);
        }
        for (const node of record.removedNodes) {
          const which = whichOf(node);
          if (which !== null) console.info(`[2035] ${at()} removed ${name(which)}`);
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const owner = api('dogancan');
  const other = api('alice');
  const name = uniqueName('Teşhis depo');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.dogancan,
  });
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
    parentId: made.stages[0]?.id,
  });
  const itemUrl = `/api/workspaces/${tenant.workspaceId}/work-items/${item.id}`;
  await signIn();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${made.path}?cols=status,assignee,start,due,priority,estimate`);
  await projectReady(page, name);
  const row = page.locator(`[data-item-id="${item.id}"]`);
  const theirsOf = ['urgent', 'high', 'medium'] as const;
  const missed: string[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    log.length = 0;
    await ontoCell(page, row, 'priority');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    const now = await owner.get<WorkItem>(itemUrl);
    const theirs = theirsOf[round % 3] ?? 'urgent';
    await other.patch(itemUrl, { priority: theirs, expectedUpdatedAt: now.updatedAt });
    await page.keyboard.press(now.priority === 'low' ? '0' : '4');
    const dialog = page.getByRole('alertdialog');
    try {
      await expect(dialog).toBeVisible({ timeout: 4000 });
      if (round < 2) console.log(`[2035] seen round ${String(round)}:\n${log.join('\n')}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    } catch {
      missed.push(`round ${String(round)}:\n${log.join('\n')}`);
      // The next round starts from a quiet List: any line or dialog left is let go.
      await page.reload();
      await projectReady(page, name);
    }
  }
  console.log(`[2035] missed ${String(missed.length)} of ${String(ROUNDS)}\n${missed.join('\n\n')}`);
  expect(missed).toEqual([]);
});
