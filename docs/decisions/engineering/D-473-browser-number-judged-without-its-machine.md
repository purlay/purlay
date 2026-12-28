# D-473. A browser number is judged with its machine taken out of it — amends D-49, D-443

*Amended by D-497: with the machine taken out the line is 1.2 times the slowest of main's, not 1.5, and past it main's trials judge.*

*Amended by D-512: in a number that ends at a frame, half a display frame is left out of what the machine divides.*

**Decided under the owner's standing instruction to decide and proceed** (#2252). The browser budgets compare a run with main's
last five, each measured on whatever machine CI gave it, and the line is 1.5 times the slowest of them (D-49). The same code
reads 58 ms on one machine and 150 on another, so the line sat far above the numbers, and a slowdown of two times was past it in
71% of them. Until D-472 a commit was looked at twice, which hid that: two looks caught 85.4%.

**What was measured.** The kept output of 4,094 measuring legs: every `ci` run's from 2026-12-13 to 12-19, and the queue's and main's
from 12-20 to 12-23.

- **It is the machine.** A leg's numbers rise and fall together. For most numbers that are script (a branch opened, the
  channel switch, a cold load) the machine is 60 to 90% of the variance between legs: 12 to 20% of spread becomes 5 to 11% once what the
  leg's other numbers did is taken out.
- **It is not the first look.** On one machine the second look was 1.00 times the first at the median, with 8% of spread.
- **Frames are partly the display's.** The List's scroll swings 32%, and about half of its variance is the machine. A movement
  that keeps up with the display takes 16.7 ms a frame on any machine and hardly swings.

**What changed** (`apps/api/src/cli/budget-browser-machine.ts`). How slow the machine was is read from the run itself: the middle
of its script numbers' ratios to main's, each number leaving itself out, so that a slowdown takes none of itself away. The number
is divided by it, main's kept runs by theirs, and the line is as before 1.5 times the slowest of main's. A frame that keeps up
with the display is not divided, and a longer one never to less than the display's time. Nothing more is measured, and what is
kept is what it was.

The 10 ms a jump had to clear and the 20 ms it had to be past were the room for the difference between machines. With that out
of the number they are 5 and 10 ms, here and on the third look (D-443), where the machine is one: a keystroke gone from 9 to
18 ms was under both, and no look would have failed it.

**A change can look like a slow machine**, so two things are never put down to one: script numbers in the middle more than 1.5
times main's, and two or more numbers past the old line as they were measured. A run of fewer than three script numbers cannot
tell the two apart and is judged by the old line. The second look (D-227) and the third (D-443) follow as before.

**The replay.** A slowdown was put into a queue entry's first look, one number at a time or many at once. The rule was chosen on
2026-12-13 to 12-19, and the days after were kept to try it on. They were looked at twice: the first rule met the aim there, but
caught a slower keystroke less often than the old one, so the room above was narrowed, again by the first week alone.

| Caught on the first look | Before D-472, two looks | One look, the old rule | One look, this rule |
|---|---|---|---|
| **12-20 to 12-23**: one number, 2 times | 87.0% | 72.5% | **92.7%** |
| **All of it**: one number, 1.5 times | 24.6% | 14.3% | 22.8% |
| one number, 2 times | 85.4% | 71.0% | **93.0%** |
| one number, 3 times | 99.6% | 98.0% | 99.6% |
| a keystroke, 2 times | 43.6% | 23.3% | 95.8% |
| the List's scrolls, 2 times | 72.4% | 49.3% | 61.5% |
| every number of the leg, 1.5 times | 53.2% | 33.8% | 51.8% |
| every number of the leg, 2 times | 94.5% | 85.9% | 96.6% |
| every projects number at 4× CPU, 1.5 times | 70.6% | 46.9% | 53.6% |
| every projects number at 4× CPU, 2 times | 100% | 99.8% | 99.8% |

| Legs as they were | Two looks' history | One look, the old rule | One look, this rule |
|---|---|---|---|
| sent to a second look, 12-20 to 12-23 | 31 of 1,741 | 37 of 1,741 | **17** |
| sent to a second look, all of it | 58 of 3,787 (1.5%) | 64 of 3,785 (1.7%) | **39** (1.0%) |
| of those, past the line again | 23 of 43 recorded | 13 of 22 recorded | 9 of 14 recorded |

A second look is recorded only where the rule of the day asked for one, so the last row cannot say how often the others would
have repeated. None that did would have failed on the third look, main being modelled as in D-443. A number that has since been
given another name is left out of every column.

So the aim of #2252 is met: one look catches a slowdown of two times more often than two did (85.5%), and fewer runs of unchanged
code are measured again, which is the only time it costs or saves.

**What is left.** The List's scroll keeps half of its swing, and a slowdown of two times in it is caught more often than by one
look before and less often than by two. So are changes that slow many numbers by half at once.

Measured again independently in review: the first look catches a slowdown of two times in 93.7% of the numbers, 77.2% with the old
rule. One number lost by it: a card picked up from a full column, 86% before and 75% now. The List's scrolls are the weakest
group, 56 to 76%.

**Rejected.** *A factor of 1.4:* it catches the List's scroll as often as two looks did (72.0%), and with the narrower room it
sent more legs of the first week to a second look than the old rule did. *A workload of our own measured beside the numbers:*
time on every leg, nothing to try it on in the kept runs, and the leg's own numbers already tell the machine. It is what to try
next for the List. *Counting renders and long tasks in place of time:* another measure, with no history. *The middle of main's
runs as the line:* it caught little more and sent three times the legs to a second look. *Dividing by the machine and nothing
else:* a change that slows everything would pass nearly every time.

**Cost of reversing.** `judge` goes back to its one comparison and the file goes. The kept history is the numbers as measured, so
nothing has to be measured again.
