/**
 * Writes what a run of the mutations has to say (`mutations.yml`), and ends red when something is to be mended or was not tried.
 *
 *   GH_TOKEN=… GITHUB_REPOSITORY=<owner>/<name> bun run scripts/mutation-report.ts <run id> [<area>,...]
 *
 * The areas are the ones the run was started for; without them it had the whole list. It imports nothing but this folder's
 * scripts and Bun, so the workflow needs no install to run it.
 */
import { areasNamed } from './mutation-selection';
import { partsOf, weeklyReport } from './mutation-report-run';
import { MUTATIONS_BY_AREA } from './mutations';

const REQUEST_LIMIT_MS = 60_000;
const ATTEMPTS = 3;
const BETWEEN_ATTEMPTS_MS = 5_000;

const [runId, areas = ''] = process.argv.slice(2);
const repository = process.env['GITHUB_REPOSITORY'];
const token = process.env['GH_TOKEN'];
if (runId === undefined || repository === undefined || token === undefined) {
  console.error(
    'usage: GH_TOKEN=… GITHUB_REPOSITORY=<owner>/<name> bun run scripts/mutation-report.ts <run id> [<area>,...]',
  );
  process.exit(2);
}

const request = async (path: string): Promise<string> => {
  // Not `gh api`: it refuses an answer with a terminal's colours in it, which a log has.
  const answer = await fetch(`https://api.github.com/repos/${repository}/actions/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
  });
  if (!answer.ok) throw new Error(`${path}: ${String(answer.status)}`);
  return await answer.text();
};

/** A log may come some seconds after its job has ended; one that does not is said to be missing, and its entries are untried. */
const logOf = async (job: number): Promise<string | undefined> => {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      return await request(`jobs/${String(job)}/logs`);
    } catch (error) {
      console.error(String(error));
      if (attempt < ATTEMPTS) await Bun.sleep(BETWEEN_ATTEMPTS_MS);
    }
  }
  return undefined;
};

const { clean, body } = weeklyReport(
  await partsOf(
    JSON.parse(await request(`runs/${runId}/jobs?per_page=100`)),
    areas === '' ? MUTATIONS_BY_AREA : areasNamed(MUTATIONS_BY_AREA, areas),
    logOf,
  ),
  MUTATIONS_BY_AREA,
  `https://github.com/${repository}/actions/runs/${runId}`,
);
process.stdout.write(body);
process.exitCode = clean ? 0 : 1;
