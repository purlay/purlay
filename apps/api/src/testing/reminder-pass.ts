/**
 * One whole pass of `deliver:item-reminders` (D-522), as `projects-pass.ts` has it. An integration test calls `passAt`; a browser test
 * runs this file against its server's scratch database, for one workspace:
 *
 *     DATABASE_URL=… bun run apps/api/src/testing/reminder-pass.ts <workspace id> <moment>
 */
import { passForOneWorkspace, passOf } from './projects-pass';

const DELIVER_REMINDERS = 'deliver:item-reminders';

export const passAt = passOf(DELIVER_REMINDERS);

if (import.meta.main) await passForOneWorkspace(DELIVER_REMINDERS, Bun.argv.slice(2));
