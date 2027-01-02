/** What the console reads of a workspace's suspension: since when, by whom and why (D-569). */
import { sql } from '@purlay/db';
import type { ServerWorkspace } from '@purlay/types';

type Suspension = NonNullable<ServerWorkspace['suspension']>;

export interface SuspensionRow {
  readonly suspended_at: Date | null;
  readonly suspension_reason: string | null;
  readonly suspended_by: Suspension['by'];
}

/** Who did it, for a statement that reads `workspaces` as `w`. An erased account leaves no name. */
export const suspendedBy = sql<
  Suspension['by']
>`(select json_build_object('id', u.id, 'displayName', u.display_name) from users u where u.id = w.suspended_by and u.deleted_at is null)`;

export const suspensionView = (row: SuspensionRow): Suspension | null =>
  row.suspended_at === null || row.suspension_reason === null
    ? null
    : {
        suspendedAt: row.suspended_at.toISOString(),
        by: row.suspended_by,
        reason: row.suspension_reason,
      };
