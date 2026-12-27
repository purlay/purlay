/**
 * The scheduled jobs of projects (`bun run job <name>`, D-30), named in its manifest: `purge:trash` keeps the trash to its days (D-508)
 * in every process and for every workspace (`retention`, `MODULES.md` §2). One that lost the grant of projects, or whose module the
 * administrator stopped, still has its rows, and what was deleted there was promised to go.
 */
import type { JobWork } from '../../modules/jobs/jobs';
import { purgeTrashOfAll } from './trash-purge';

export const projectsJobWork: Readonly<Record<string, JobWork>> = {
  'purge:trash': async ({ database, clock }) => await purgeTrashOfAll(database, clock),
};
