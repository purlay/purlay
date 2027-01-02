/**
 * The limited life of a report (D-479): one decided on goes `REPORT_CLOSED_DAYS` after the decision, and one nobody decided on
 * `REPORT_OPEN_DAYS` after it was made, with its copy of the words. Those of a suspended workspace are kept, and for a week
 * after the lift (D-569).
 */
import { sql, tableExists } from '@purlay/db';
import { REPORT_CLOSED_DAYS, REPORT_OPEN_DAYS } from '@purlay/types';
import { DAY_MS, type Clock } from '../../../platform/clock';
import { inWorkspaceThat, retainableWorkspace } from '../../../platform/workspace-standing';
import type { ChatDb } from '../schema';

export const sweepReports = async (
  database: ChatDb,
  clock: Clock,
): Promise<{ removed: number }> => {
  // Chat's own set makes the table, and this job runs whether chat does or not.
  if (!(await tableExists(database, 'content_reports'))) return { removed: 0 };
  const now = clock.now().getTime();
  const gone = await database
    .deleteFrom('content_reports')
    .where((eb) =>
      eb.or([
        eb('closed_at', '<', new Date(now - REPORT_CLOSED_DAYS * DAY_MS)),
        eb.and([
          eb('closed_at', 'is', null),
          eb('created_at', '<', new Date(now - REPORT_OPEN_DAYS * DAY_MS)),
        ]),
      ]),
    )
    .where(
      inWorkspaceThat(
        sql.ref('content_reports.workspace_id'),
        retainableWorkspace(clock.now(), 'workspaces'),
      ),
    )
    .executeTakeFirst();
  return { removed: Number(gone.numDeletedRows) };
};
