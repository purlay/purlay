/** The four questions of `workspace-standing.ts` against rows (D-569). */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type RawBuilder } from '@purlay/db';
import { aUniqueSlug } from '../testing/users';
import { DAY_MS } from './clock';
import {
  existingWorkspace,
  KEPT_AFTER_LIFT_DAYS,
  openWorkspace,
  retainableWorkspace,
  suspendedWorkspace,
} from './workspace-standing';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2027-01-02T12:00:00.000Z');
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);
const SUSPENDED = { suspended_at: ago(1), suspension_reason: 'a reason' };

/** Each state, and the questions it answers with yes. */
const STATES: readonly [
  string,
  {
    readonly deleted_at?: Date;
    readonly suspended_at?: Date;
    readonly suspension_reason?: string;
    readonly suspension_lifted_at?: Date;
  },
  string,
][] = [
  ['open', {}, 'existing open retainable'],
  ['suspended', SUSPENDED, 'existing suspended'],
  ['deleted', { deleted_at: NOW }, ''],
  ['suspended and deleted', { ...SUSPENDED, deleted_at: NOW }, ''],
  ['lifted just now', { suspension_lifted_at: NOW }, 'existing open'],
  [
    'lifted a millisecond short of the days it is kept',
    { suspension_lifted_at: ago(KEPT_AFTER_LIFT_DAYS * DAY_MS - 1) },
    'existing open',
  ],
  [
    'lifted that many days ago',
    { suspension_lifted_at: ago(KEPT_AFTER_LIFT_DAYS * DAY_MS) },
    'existing open retainable',
  ],
  [
    'suspended again, long after a lift',
    { ...SUSPENDED, suspension_lifted_at: ago(30 * DAY_MS) },
    'existing suspended',
  ],
];

describe('integration: whether a workspace stands', () => {
  test.each(STATES)('%s', async (_name, state, answers) => {
    await withRollback(async (db) => {
      const { id } = await db
        .insertInto('workspaces')
        .values({ name: 'Standing', slug: aUniqueSlug('standing'), ...state })
        .returning('id')
        .executeTakeFirstOrThrow();
      const asked = async (question: (alias?: string) => RawBuilder<boolean>): Promise<boolean> => {
        const bare = await db
          .selectFrom('workspaces')
          .select('id')
          .where('id', '=', id)
          .where(question())
          .executeTakeFirst();
        const aliased = await db
          .selectFrom('workspaces as w')
          .select('w.id')
          .where('w.id', '=', id)
          .where(question('w'))
          .executeTakeFirst();
        expect(aliased).toEqual(bare);
        return bare !== undefined;
      };
      const yes: string[] = [];
      if (await asked(existingWorkspace)) yes.push('existing');
      if (await asked(openWorkspace)) yes.push('open');
      if (await asked(suspendedWorkspace)) yes.push('suspended');
      if (await asked((alias) => retainableWorkspace(NOW, alias))) yes.push('retainable');
      expect(yes.join(' ')).toBe(answers);
    });
  });
});
