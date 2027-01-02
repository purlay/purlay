/** What the console reads of a workspace's deletion: until when, whether the erasure has begun and who asked (D-570). */
import { sql } from '@purlay/db';
import type { ServerWorkspaceDeletion } from '@purlay/types';
import { administratorsDeletion } from '../../platform/workspace-standing';
import { purgeAtFor } from '../workspaces/deletion';

type Asker = Extract<ServerWorkspaceDeletion['by'], { kind: 'administrator' }>['administrator'];

export interface DeletionRow {
  readonly deleted_at: Date | null;
  readonly purge_started_at: Date | null;
  readonly purged_at: Date | null;
  readonly asked_by_administrator: boolean;
  readonly console_asker: Asker;
}

/**
 * What a statement that reads `workspaces` as `w` selects for it. The administrator's name goes with their account: an erased
 * one leaves none.
 */
export const DELETION_COLUMNS = [
  'w.purge_started_at',
  administratorsDeletion('w').as('asked_by_administrator'),
  sql<Asker>`(select json_build_object('id', u.id, 'displayName', u.display_name) from users u where u.id = w.console_deletion_by and u.deleted_at is null)`.as(
    'console_asker',
  ),
] as const;

export const deletionView = (row: DeletionRow): ServerWorkspaceDeletion | null =>
  row.deleted_at === null || row.purged_at !== null
    ? null
    : {
        purgeAt: purgeAtFor(row.deleted_at),
        started: row.purge_started_at !== null,
        by: row.asked_by_administrator
          ? { kind: 'administrator', administrator: row.console_asker }
          : { kind: 'owner' },
      };
