# D-49. Deterministic budgets block; noisy ones block on regression

*Amended by D-196: The initial JavaScript is a backstop, not a ceiling for features.*
*Amended by D-370: the web build's sizes are reported, not limited; the runtime budgets remain the gate.*

*Amended by D-227: A budget regression is measured alone, and must happen twice.*

*Amended by D-381: the API's idle memory bound is 128 MiB.*

*Amended by D-267: The latency budget judges the lowest of its trials, with the spread of the floor allowed for.*

*Amended by D-443: the browser budgets still compare with main's kept runs first, but a regression that repeats is judged against main measured on the same runner.*

*Amended by D-473: a browser number is compared with main's kept runs with the speed of each run's machine taken out of its numbers.*

*Amended by D-497: that comparison only suspects a browser number; main and the change measured in turn on one runner, in the dark theme alone, judge it.*

*Amended by D-477: a latency number fails only if it is over on both looks, and then past main measured again on the same runner.*

`PRD.md` §5 lists seven performance budgets and calls every one CI-enforceable. **None was being
measured.** That is precisely the failure D-17 was written to prevent, reproduced by the document
that contains D-17.

They do not all have the same measurement maturity, and treating them identically is how the whole
gate loses credibility.

**Blocking, measured on every pull request:**

| Budget | Why it can block |
|---|---|
| Initial JS bundle, gzipped < 250 KB | A single deterministic number from a build. It does not vary between runs. |
| API idle RSS < 128 MiB (D-381; 120 MB at first) | Measured by starting the process and reading it. Stable enough to threshold. *Since 2026-10-12, `bun run budget:api` (#73): 80.6 MiB on its first run.* |

*Amended 2026-11-13 (the API runtime):* every API launcher, including the production image,
development, demo, restore rehearsal and budget processes, uses Bun's default heap policy.
The real memory and latency measurements run independently of the coverage suite, and remain
required by CI. Pull requests measure their actual main base and proposed code sequentially on
the same runner, using separate checkouts and pinned dependencies; both raw measurements are kept.
Pushes on main retain the cached previous passing baseline *(replaced 2026-12-12, below: a push measures main on its own runner too)*. The 120 MiB RSS limit and latency
regression bounds are unchanged; no forced collection or measurement-only runtime flag is added.

**Blocking on regression, not on an absolute threshold:** ACK round-trip p95, fan-out p95, cold
load, channel switch, keystroke→paint. Each is recorded per commit and compared with the previous
measurement; a **jump** fails, a number near the line does not. *Since 2026-10-12 the first two are
`bun run budget:latency` (#73): 19.7 ms and 19.7 ms on its first run against budgets of 120 and 200; a
jump is more than 1.5× the recorded p95 and past 20 ms. CI judges every run against the last
measurement main kept (`actions/cache`, written only by a passing run on main, so a regression that
lands there fails and is not adopted as the baseline).*
*Since 2026-10-21 the other three are `bun run budget:browser` (#727), per browser project, by the same
rule, on each run's median — five cold loads, twenty keystrokes, twenty switches: judged on a p95, a
documents-only change failed on one stall. Until then the browser tests held them to the line on the runner too, where the channel switch
measured 120–170 ms against a laptop's 33; there they are now judged on a jump, and the tests keep the
line on a developer's machine.*

**Why not threshold everything.** A p95 latency measured on a shared CI runner moves by tens of
percent between identical runs. Make that blocking and within two weeks the team is saying "flaky,
re-run it" — and that habit does not stay confined to one check. It spreads to the whole gate, and
then nothing is enforced. **A gate people learn to re-run has already stopped being a gate.**

**The bundle budget is the urgent one and it is architectural.** The markdown renderer, the
syntax highlighter and the i18n approach are all still unchosen (D-36, D-41), and 250 KB is the
constraint that decides them. Measuring after they are wired in is sitting the exam with the
answers already written.

**This is also the honest answer to why the incumbent is heavy.** Slack is not slow because of how
it renders; it is slow because of how much it ships and how much it holds. The remedy is these two
numbers, enforced from the first build — not a different rendering architecture (D-50).

*Amended 2026-10-26 (browser budgets):* "a regression against main's last run" meant one run, and one run is not what is
normal: the channel switch measured 58 ms in one run of main and 107 in the next, identical, so a lucky run kept as the
baseline failed the browser job of every change after it — a change to the API included — until somebody re-ran it, which is
the gate D-49 says people learn to ignore. The kept file is now the last five runs that passed, and a regression is a
jump past 1.5 times the *slowest* of them: the same code measured 58, 72 and 124 ms on one kind of runner, so the spread
is the envelope (a first version judged against the middle and still failed at 109 ms against 72). While there are
fewer than three runs to see a spread in, the factor is 2. A regression is still never
adopted, and the line itself is still held where it means something, by the tests on a developer's machine.

*Amended 2026-10-28 (API latency trials):* [main run 40662081925](https://github.com/purlay/purlay/actions/runs/40662081925)
reported ACK and fan-out p95 of 57.3 ms against a 14.8 ms baseline, after a CI-only change with no
API or database runtime diff. Three unchanged local runs measured ACK p95 of 24.01, 23.56 and
23.98 ms; they did **not** reproduce the hosted slowdown or prove its cause. The old log held only
one p95 per metric, so it could not distinguish a single disturbed run from sustained slowness.
[The next main run, 40666696134](https://github.com/purlay/purlay/actions/runs/40666696134), passed
at 14.4 ms ACK and 14.0 ms fan-out against the same 14.8 ms baseline, with no message-path change.
That supports run-to-run variability rather than a persistent code regression; it does not identify
the hosted disturbance's cause.

The command now always measures **three independent API processes sequentially**, each with sixty
messages at the same pace, and compares the **median of their p95s per metric**. This is not a pooled
percentile of 180 messages. Every trial is printed and saved alongside the summary. One isolated
slow trial does not decide the verdict; a sustained slowdown in two or three trials still fails
against the unchanged **1.5× factor and 20 ms floor**. Trials are neither retried until green nor
discarded on failure: an interrupted or incomplete measurement fails the command. Existing flat
baseline files remain readable and are compared, rather than reset. Only a passing summary replaces
`--keep`; CI separately records the current summary and trials, even on regression, in a seven-day
artifact. The cost is roughly sixteen more seconds per budget invocation, including the invocation
inside the integration tests. The first comparison may still be against a legacy single-run baseline.

**Rejected:** raising the factor/floor, deleting the baseline, using the minimum trial, retrying until
a pass, or dropping cold messages: each would hide evidence or change the performance being measured.
The repeated-trial design follows [pyperf's guidance on independent processes and multiple values](https://pyperf.readthedocs.io/en/latest/run_benchmark.html);
the trial count and all raw p95s remain visible. A runner consistently slower than the baseline will
still fail; investigating its environment remains necessary if that occurs.

*Amended 2026-11-26: the Bun runtime stays on 1.4.4.* The idle-memory budget (120 MiB, `bun run budget:api`) failed
on the update of every dependency at 124.3 MiB, where `main` read 113.8–115.4 MiB in CI. Seven runs per variant,
the median of the API's idle RSS, on Linux (containers from this repository's own `oven/bun` bases, arm64, so
every figure is about 4 MiB above CI's x64) and on macOS:

| Runtime | Dependencies | Linux | macOS |
|---|---|---|---|
| 1.4.4 | before | 120.3 | 152.7 |
| 1.4.4 | updated | 120.1 | 152.0 |
| 1.4.5 | updated | 126.2 | 157.4 |
| 1.4.5 | before | 128.1 | 154.5 |

The dependencies cost nothing; the runtime costs 6–8 MiB. An empty `bun -e` process goes from 13.9 to 22.7 MiB
between the two with the JavaScript heap unchanged (1.7 MiB), so it is the runtime's own native baseline and not
something this code can give back. **Rejected:** raising the budget, and starting the API with `--smol` or another
flag only to read lower, which changes what runs and what is measured in order to pass. Bun stays at 1.4.4 (`packageManager`,
`@types/bun`, the three `FROM`s in the `Dockerfile`) until a later release measures back under the budget; each
release is measured with `bun run budget:api` before it is taken.

*Amended 2026-12-12 (#1439): a push to main measures main on its own runner too.* The push run of `api-measurements`
compared with the numbers the last passing push kept in the Actions cache, measured on another runner. A number is kept
only when it passes, so the kept one drifts toward the quickest runner main has met: `projects/dashboard` with the others
busy went 147.3, 124.3, 126.5 ms. From a7900f9ed, whose change since that last passing push (4c76a46ca) touched no API
code, every push failed against it: `projects/dashboard` at 192.5 to 240.3 ms against a limit of 189.8, and
`projects/overviewUnchanged` at 83.2 to 111.9 ms against 81.0, on the first look and the second, on five commits up to the
release v0.10.2. The same code measured on other runners, in the queue's own comparisons:

| Code | On the push that kept or failed it | Measured as main or candidate in a queue entry |
|---|---|---|
| 4c76a46ca | 135.0, then 126.5 ms (kept) | 213.3 ms (main of run 48836301382), 200.5 ms (candidate of 48803535547) |
| 530b2da70 | 221.1, then 240.3 ms (failed) | 141.8 ms (main of 48856344847) |
| d4e037f34 | 224.5, then 239.0 ms (failed) | 160.6, then 158.2 ms (candidate of 48941301044) |

Within one runner, main and the candidate measured within the limit in every one of those queue entries. So the failure
was the comparison across runners, which this record already says a shared runner moves by tens of percent, and not
code; why the runners differ by that much is not known (the ACK floor was lower on the slow runs, the reads with the
others busy higher). **Decision:** every event measures main and the change on the same runner, sequentially, as pull
requests have since 2026-11-13: a pull request its base, a queue entry its group's base, and a push the last commit
whose push passed (`scripts/ci-latency-reference.ts`). The cache keeps that commit, not its numbers, and only a
passing push on main writes it, so a regression that reached main is still measured against the code before it and is
not adopted (#73). With nothing kept, a push measures the commit main was before it; that is also what happens if the
cache has evicted the kept commit (an entry unread for some days, in a repository at its cache limit), so a regression
that stays red on main through a quiet spell that long would be adopted by the next push. D-267's spread of the floor
between runners (10 ms) was measured on chat's ACK; for a read with the others busy the runners here lay about 90 ms
apart, which is why no spread is widened and no runner's number is kept. The factor, the floors and their spreads
(D-267, D-333), the lowest of three and the second look (D-227) are unchanged. **Cost:** a push run measures twice,
about two minutes more of `api-measurements`, as a queue entry already does. **Rejected:** a wider limit or spread,
which loosens what a regression is to hide a comparison that should not be made; a history of kept numbers, as the
browser budgets keep, which narrows but does not remove the gap between runners; and re-running until a quick runner
comes, D-49's re-run habit. The browser budgets still compare with numbers kept from other runners (the last five
passing runs); that is not changed here.

*Amended 2026-12-31 (#2306): the Bun runtime moves to 1.5.0.* The bound is D-381's 128 MiB, unchanged. On Linux CI,
50 readings of each version as `budget:api` takes them, the idle API read 124.9 / 126.6 / 128.2 MiB (least, median,
most) on 1.4.4 and 123.8 / 125.2 / 127.5 MiB on 1.5.0. The room is under 3 MiB at the median: `budget:api` judges
every change as before, and the next release of Bun is measured before it is taken.
