# D-512. The wait for the next frame is not the machine's — amends D-473

**Decided under the owner's standing instruction to decide and proceed (2026-12-28)** (#2601). A change to other code was put out of
the merge queue by one number: a card picked up from a full column, 39.7 ms, under the 51.4 of main's slowest kept run. The machine
was 0.64 times as slow as main's, so the first look read 63.3 against a line of 61.7 and suspected it; the trials that followed
called it slower. Such a number is the time of the script and then of the wait for the frame that shows it. The wait is the
display's and as long on any machine, and dividing it by a fast one's speed makes a slowdown of it. The smaller the number, the more
of it is the wait. D-473 left the display's part out of a movement's mean frame and not out of these.

**What changed.** In a number that ends at a frame, half a display frame, 8.3 ms, stays as it was measured and the rest is divided by
the machine, in the change's run and in main's alike. Half, because the wait is anything from none to a whole frame. Which numbers
end at a frame is told by where the browser tests write them (`clockOf` in `budget-browser.ts`), and a test holds every one whose
name says so to it. Script numbers, frame means, the factors, the floors and the trials are as they were.

**What was measured.** The first look itself, with the old rule and the new, over 3,787 kept legs of unchanged and changed code, each
against the five runs of main before it, and with every number that ends at a frame made slower in the merge queue's legs (7,142 numbers):

| | Legs suspected | of them by a number that ends at a frame | 1.3 times | 1.5 times | 1.7 times | 2 times |
|---|---|---|---|---|---|---|
| Before | 189 | 62 | 43.8% | 82.4% | 93.4% | 99.0% |
| **Half a frame left out** | 181 | 52 | 43.3% | 82.3% | 94.8% | 99.3% |

The refused leg is in the budget's test with the five runs it was held to, rebuilt from the kept measurements: the slowest of the
five is the "was" of the leg's log in all 13 numbers. It is not suspected any more, and the same number made 1.3, 1.5 and 1.7
times as slow there is.

**What it does not do.** The rule was chosen on the same legs it is measured on, and the gain is small: most suspected legs are suspected
by other numbers. It does not touch the trials, which called this one slower on 35.0, 36.6 and 41.4 ms against 29.1, 27.9 and 37.6.

**Rejected.** *A whole frame left out:* one leg fewer, and between 17 and 50 ms a slowdown of 1.7 times is caught in 84.5% and not 89.0%.
*Small numbers not divided at all:* a slow machine's wait is then a slowdown too, 64 legs instead of 62, and fewer real ones are caught.
*A wider line for small numbers:* it hides the slowdowns of exactly those (D-48).

**Cost of reversing.** Take the third clock out of `budget-browser-machine.ts` and `clockOf`, with its tests and its mutation.
