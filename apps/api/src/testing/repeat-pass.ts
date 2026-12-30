/**
 * One whole pass of `make:repeats` (D-521), as `projects-pass.ts` has it. An integration test calls `passAt`; a browser test runs this
 * file against its server's scratch database, for one workspace:
 *
 *     DATABASE_URL=… bun run apps/api/src/testing/repeat-pass.ts <workspace id> <moment>
 */
import type { RunningWorker } from '../modules/workers/module-workers';
import { passForOneWorkspace, passOf, projectsWorker } from './projects-pass';

const MAKE_REPEATS = 'make:repeats';

export const makeRepeats = (): RunningWorker => projectsWorker(MAKE_REPEATS);

export const passAt = passOf(MAKE_REPEATS);

if (import.meta.main) await passForOneWorkspace(MAKE_REPEATS, Bun.argv.slice(2));
