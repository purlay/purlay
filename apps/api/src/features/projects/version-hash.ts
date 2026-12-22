/**
 * What the dashboard's and the overview's validators are made with (`dashboardVersion`, `overviewVersion`). Each names the
 * columns its own answer reads; how a table's rows become one hash, the tables both answers read alike, and how the hashes
 * become a validator are here once, so neither can change without the other and keep a stale copy as `304`.
 */
import { createHash } from 'node:crypto';
import type {
  AliasableExpression,
  AliasedSelectQueryBuilder,
  Expression,
  ExpressionBuilder,
} from '@purlay/db';
import manifest from '../../../../../package.json' with { type: 'json' };
import { rowHash } from './row-hash';
import type { ProjectsSchema } from './schema';

/**
 * A query's rows as one hash: how many there are and the sum of each one's. Each row's hash is seeded by its id (`rowHash`), so
 * rows that trade a value are not a sum that stays the same.
 */
export const hashOf = <Table extends keyof ProjectsSchema>(
  builder: ExpressionBuilder<ProjectsSchema, Table>,
  id: Expression<string>,
  columns: readonly Expression<unknown>[],
): AliasableExpression<string> =>
  builder.fn<string>('concat', [
    builder.fn.countAll(),
    builder.cast(builder.val(':'), 'text'),
    builder.fn.sum(rowHash(builder, id, columns)),
  ]);

type SharedHash = AliasedSelectQueryBuilder<{ hash: string }, 'types' | 'links' | 'people'>;

/** The hashes of what both answers read alike: the types of work, the links that decide what is blocked, the members' names. */
export const sharedHashes = (
  builder: ExpressionBuilder<ProjectsSchema, never>,
  workspaceId: string,
): SharedHash[] => [
  builder
    .selectFrom('project_types')
    .select((inner) => hashOf(inner, inner.ref('id'), [inner.ref('contains')]).as('hash'))
    .where('workspace_id', '=', workspaceId)
    .as('types'),
  builder
    .selectFrom('work_item_links')
    .select((inner) =>
      hashOf(inner, inner.ref('id'), [
        inner.ref('kind'),
        inner.ref('source_id'),
        inner.ref('target_id'),
      ]).as('hash'),
    )
    .where('workspace_id', '=', workspaceId)
    .as('links'),
  builder
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select((inner) =>
      hashOf(inner, inner.ref('users.id'), [
        inner.ref('users.username'),
        inner.ref('users.display_name'),
        inner.ref('users.avatar_url'),
        inner.ref('users.deleted_at'),
      ]).as('hash'),
    )
    .where('workspace_members.workspace_id', '=', workspaceId)
    .as('people'),
];

/**
 * The validator of an answer made of `parts`: what was asked and the hashes of what was read, with the release's version (the
 * root manifest's, D-185), which a change to how the answer is made ships with.
 */
export const validatorOf = (parts: readonly (string | null)[]): string =>
  createHash('sha256')
    .update(JSON.stringify([manifest.version, ...parts]))
    .digest('base64url')
    .slice(0, 32);
