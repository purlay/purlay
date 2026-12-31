/**
 * The query an operator runs before a rollback under D-542 is the one the API's own suite runs against stored views: that suite
 * may not read a document (a change of documents alone does not run it, `ci-proof.ts`), so the two texts are compared here.
 */
import { expect, test } from 'bun:test';
import { join } from 'node:path';

const text = async (path: string): Promise<string> =>
  await Bun.file(join(import.meta.dir, '..', path)).text();

test('the rollback runbook gives the query the saved views’ integration test proves', async () => {
  const runbook = await text('docs/runbooks/saved-view-rollback.md');
  const proven = /const VIEWS_OLDER_RELEASES_HIDE = `\n([^`]+)`;/.exec(
    await text('apps/api/src/features/projects/http/saved-views.integration.test.ts'),
  )?.[1];
  expect(proven).toContain('subgroup');
  expect(runbook).toContain(`\`\`\`sql\n${proven ?? ''}\`\`\``);
});
