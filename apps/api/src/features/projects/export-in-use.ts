/**
 * What is in the trash is left out of a workspace's export, with every row that hangs off it and the people only those rows name
 * (D-508): the export is the workspace's work, and a deleted item left it, as it did when its row went at once. The export says
 * how many were left out.
 */
import type { RawBuilder } from '@purlay/db';
import {
  inWorkspaceBesides,
  namedInWorkspaceBesides,
  type Bounds,
  type Scope,
} from '../../modules/export/catalogue';
import type { ProjectsSchema } from './schema';

export const IN_THE_TRASH = {
  table: 'work_items',
  marked: 'deleted_at',
  why: 'in the trash',
} as const;

/** The rows of `table` whose `items`, the columns that name an item (its own `id` for the items), name none in the trash. */
export const ofItemsInUse = <T extends keyof ProjectsSchema>(
  table: T,
  ...items: readonly (keyof ProjectsSchema[T] & string)[]
): ((scope: Scope) => Bounds) => inWorkspaceBesides(table, items, IN_THE_TRASH);

/** The people `column` names in those rows. */
export const namedByItemsInUse = <T extends keyof ProjectsSchema>(
  table: T,
  column: keyof ProjectsSchema[T] & string,
  scope: Scope,
  ...items: readonly (keyof ProjectsSchema[T] & string)[]
): RawBuilder<unknown> => namedInWorkspaceBesides(table, column, scope, items, IN_THE_TRASH);
