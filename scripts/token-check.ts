/** Temporary: asks the live GitHub about open pull requests as if each head were its queue entry. Never merged. */
import { run } from './ci-changes';
import { pullRequestProof } from './ci-scope';

const REPOSITORY = 'purlay/purlay';
const read = (path: string, jq: string): string => run(['gh', 'api', path, '--jq', jq]).stdout.trim();
for (const number of ['2232', '2237', '2239', '2243', '2244']) {
  const head = read(`repos/${REPOSITORY}/pulls/${number}`, '.head.sha');
  const base = read(`repos/${REPOSITORY}/compare/main...${head}`, '.merge_base_commit.sha');
  const verdict = pullRequestProof(
    {
      REPOSITORY,
      BRANCH: `gh-readonly-queue/main/pr-${number}-${base}`,
      BASE_SHA: base,
      COMMIT: head,
    },
    run,
    new Date(),
  );
  console.log(number, head, base, JSON.stringify(verdict));
}
const events = run(['gh', 'api', `repos/${REPOSITORY}/issues/2232/events`, '--jq', 'length']);
console.log('events', events.exitCode, events.stdout.trim(), events.stderr.trim());
