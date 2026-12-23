/**
 * The last job of the board workflow: when the daily run is broken twice in a row, or none has worked for two days, it opens
 * one issue, keeps it up to date, and closes it when the run works again (D-474). It reads how the jobs ended, so it is
 * started after them. An event's run looks at the same daily runs: only it can notice that GitHub starts none any more.
 */
import { alarmFor } from './board-alarm-run';
import {
  addComment,
  closeIssue,
  fetchDailyRuns,
  fetchJobs,
  fetchOwnOpenIssue,
  ghHere,
  isDailyRun,
  orLater,
  rewriteIssue,
} from './board-github';
import { completeIssue, createIssue, currentVersion, openMilestones } from './file-issue-run';
import { say } from './repairs';

const run = process.env['GITHUB_RUN_ID'];
if (run === undefined || !/^\d+$/.test(run)) {
  console.error('this is for the board workflow: it looks at the run it is a part of');
  process.exit(2);
}

const TITLE = 'The board: its daily run is broken';
const address = `https://github.com/purlay/purlay/actions/runs/${run}`;
const body = `**Türkçe:** Panonun günlük bakımı üst üste iki kez bozuldu ya da iki gündür hiç çalışmadı; düzelene kadar pano, etiketler ve sürüm devri geride kalabilir.

The board workflow's daily run broke twice in a row, or none has worked for two days. Last seen by this run: ${address}

Until it works, issues can lack their note and their defaults, and a released version keeps its open issues. Nothing that was
written is wrong: the next daily run that works does the rest and closes this issue. When the workflow's list of runs shows no
scheduled one of the last two days, GitHub does not start it: look whether the workflow is disabled.
`;

orLater(() => {
  const now = new Date();
  const before = fetchDailyRuns()
    .filter(({ id }) => id !== run)
    .map(({ id, at, byHand }) => ({ at, byHand, jobs: fetchJobs(id) }));
  const byHand = process.env['GITHUB_EVENT_NAME'] === 'workflow_dispatch';
  const runs = isDailyRun()
    ? [{ at: now.toISOString(), byHand, jobs: fetchJobs(run) }, ...before]
    : before;
  const open = fetchOwnOpenIssue(TITLE);
  const action = alarmFor({ runs, now, open });

  if (action === 'open') {
    const issue = createIssue(ghHere, {
      title: TITLE,
      milestone: currentVersion(openMilestones(ghHere)),
      labels: ['ci'],
      body,
    });
    completeIssue(ghHere, issue, { Priority: 'High', Effort: 'Low' });
    say(`the daily run is broken: #${issue} is opened`);
  } else if (action === 'update' && open !== undefined) {
    rewriteIssue(open, body);
    say(`the daily run is still broken: #${String(open)} names this run`);
  } else if (action === 'close' && open !== undefined) {
    addComment(open, `The daily run works again: ${address}`);
    closeIssue(open);
    say(`the daily run works again: #${String(open)} is closed`);
  } else {
    console.log('nothing to say of the daily run');
  }
});
