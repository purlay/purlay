# D-551. A full line of passwords says that it is full — amends D-544

**Decided (2026-12-31, #3078).** Somebody who finds the line of D-544 full made no attempt, and a few seconds are enough. The answer was the
same `429 RATE_LIMITED` as after too many wrong passwords, so the sign-in card said *Too many attempts* and asked for a minute.

**What changed.**

1. **The answer names its reason**, `many-signing-in` (`MANY_SIGNING_IN`, `packages/types`): as `reason` in the sign-in library's own shape,
   and as `details.reason` in the contract's. Every route that takes a turn has it, for they all ask in one of two places. The status, the
   code and `Retry-After` are as they were.
2. **Each screen that sends a password says it**: *Many people are signing in right now. Try again in 15 seconds.* The sign-in card counts
   it down. It is everybody's wait, so it is told also to somebody who typed another address meanwhile.
3. **A wait below a minute is counted in seconds** wherever the card counts a wait down. A wait said once keeps its whole minutes.

**Rejected.**
- *A code of its own*: an older client that knows `RATE_LIMITED` would no longer know that it may ask again.
- *Telling them apart by the length of the wait*: an allowance about to open again has a short wait too.

**Known limit.** A page loaded before the server was updated does not know the reason. On the routes of the contract's shape it says its
general words for a failure, until it is loaded again.

**Cost of reversing.** Low: one optional field and its words.
