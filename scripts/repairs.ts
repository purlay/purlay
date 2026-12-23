/**
 * What holds every repair the board's workflow makes by itself (D-474): a limit, one path for a dry run, and a
 * line for each in the run's log and on its page.
 *
 * What a repair is, each command decides. The handover of a released version is not held to this limit: its own is
 * what GitHub counts in the milestone (`release-milestone-run.ts`).
 */
import { appendFileSync } from 'node:fs';

export interface Repair {
  /** One line, with no text of an issue in it: a runner reads commands in its log. */
  readonly what: string;
  readonly run: () => void;
}

const MOST = 20;

/** The most repairs one run may make: `MOST`, or the number whoever starts the workflow by hand gives it. */
export const mostRepairs = (said: string | undefined): number => {
  if (said === undefined || said === '') return MOST;
  if (!/^[1-9]\d{0,3}$/.test(said)) throw new Error(`'${said}' is not a number of repairs`);
  return Number(said);
};

/** Makes them all, or none: more than the limit is a sign that something was read wrong, or needs a person. */
export const applyRepairs = (
  repairs: readonly Repair[],
  {
    dryRun,
    most,
    say,
  }: { readonly dryRun: boolean; readonly most: number; readonly say: (line: string) => void },
): void => {
  if (repairs.length > most) {
    throw new Error(
      `${String(repairs.length)} repairs in one run, and ${String(most)} is the most: none is made. If they are right, start the board workflow by hand with a higher limit.\n${repairs.map(({ what }) => `- ${what}`).join('\n')}`,
    );
  }
  for (const { what, run } of repairs) {
    if (!dryRun) run();
    say(dryRun ? `would be done: ${what}` : what);
  }
};

/** Says a line in the log and, in a workflow, on the run's page. */
export const say = (line: string, page = process.env['GITHUB_STEP_SUMMARY']): void => {
  console.log(line);
  if (page !== undefined && page !== '') appendFileSync(page, `- ${line}\n`);
};
