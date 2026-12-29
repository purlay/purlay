# D-504. The second step is asked for its own changes and after a mailed link, and each change is told by letter — amends D-236, D-239, D-138

*Amended by D-506: the first link of a provider asks for the code too.*

*Amended by D-517: an administrator turns off somebody else’s second step from a recent sign-in.*

**Decided (the maintainer, 2026-12-23).** D-236 gave an account with a password a second step at its password's sign-in. This says
where else the step is asked, how a person hears that it changed, and who lets back in somebody who lost it.

**What changed.**

1. **Turning it off and new backup codes take the password and a code**: one from the authenticator app, or an unused backup
   code. The library's two routes take a `code` beside the `password`, weighed in Purlay's hook before the library acts
   (`modules/auth/second-step-code.ts`) and in the transaction of the change, so either both hold or nothing changes.
   Turning it on asks for the password and the app's first code, as before; while it is on it is not begun again
   (`400 TOTP_ALREADY_ENABLED`), whatever the factor's own row says, so a new app means turning it off first, with a code, and
   a step whose row is gone is an administrator's to turn off (§6). Whether the step is on, and so whether a code is needed, is
   read under the person's row lock in the transaction of the change; the confirming code takes that lock too. Begun and never
   confirmed, it starts over freely. A wrong code is `400 INVALID_CODE`; none sent is refused the same way and not counted.
   What needs a connection of its own is read before that transaction opens, so a request holds one at a time.
2. **A code is used once**, at a sign-in as for a change. The app's code counts only past the last period that was used,
   `two_factors.last_assurance_counter`, which turning the step on, a sign-in and a change each move; a used one is refused and
   counted as any wrong one. A person who signs in again within the same half minute waits for the app's next code. A backup code goes with the change it allowed, since both changes delete or replace them all.
   The person's row and the factor's are locked in that order, so of two requests with one code one is made. A right code
   beside a wrong password stays unused.
3. **Ten wrong codes for an account in fifteen minutes** on an open session (`TWO_FACTOR_CHANGE_FAILURES`), whatever the client,
   and then `429` with `Retry-After`; the two verifying routes count there too when a session sends them. It is a counter of its
   own, apart from the lock of a sign-in: a session cannot be used to keep the person from signing in elsewhere.
4. **A mailed link asks for the code when the account has the step on**, in the browser and for the native applications.
   `POST /auth/email/consume` then answers `200 { twoFactorRedirect: true }`, the challenge's cookie and no session, as a password's
   sign-in does, and the code goes to the same two routes under the same lock. The page the link opened asks for it. An
   invitation the link carried and an application waiting for the sign-in are kept by that page until the code is right.
   The link is spent by then: a step that ran out, or was left, needs a new link, and the page says so.
5. **A letter says that it was turned on, turned off, or given new backup codes**, to the account's address, in the person's
   language, after the change is committed; an administrator's change says it was an administrator's. It has no code, key or address
   in it. Only to an address that was verified. A server without mail sends nothing and the screens promise nothing; a letter the
   relay refuses is in the log, and the change stands.
6. **The way back, in order.** A backup code. Then an administrator of the server: Administration → Users, **Turn off two-step
   verification**, `POST /api/server/users/:userId/two-factor/off`, on the server's trail as `server.two_factor_turned_off`. Then,
   for an administrator with no other administrator, `bun run admin:reset-password` on the server, as in D-236. The sign-in card
   says beside the backup code's field whom to ask. An administrator cannot turn off their own from the console: that asks for the
   code in their settings, as of everybody.
7. **Sessions already open stay open** through each of these changes, an administrator's included. Whoever wants them ended has
   *Sign out everywhere* and the console's own action.

**Every route that touches the step, and what it takes.**

| Route | Answer |
|---|---|
| `/two-factor/enable` | The password; refused while the step is on (§1). The method is always the app's |
| `/two-factor/verify-totp`, `verify-backup-code` | A code. With a session: turns on a step that was begun, changes nothing of one that is on. Without: only against a challenge |
| `/two-factor/disable`, `generate-backup-codes` | The password and a code (§1) |
| `/two-factor/get-totp-uri`, `send-otp`, `verify-otp` | Closed, `404`: a key is shown once, and no code goes by mail |
| A trusted device | None: `trustDevice` is overwritten, and no route makes one |
| `POST /api/server/users/:userId/two-factor/off` | Another administrator of the server, on its trail, told by letter (§6) |
| A password reset by mail, a changed or a first password | Leaves the step on and opens no session |
| A workspace's company single sign-on (D-309) | Asks for no code: the company's provider owns that sign-in's second step. Its session reaches that workspace alone and changes nothing of the account's step |
| The native sign-in | Goes through the browser's own sign-in, so the same two routes; it has none of its own |
| `bun run admin:reset-password` | Shell on the server; an administrator's account only; turns the step off and ends every session |
| Erasing the account | Deletes the step with the account |

**What it means for earlier decisions.** D-236: §1 says what turning off and new codes take, and §4 where the code is asked; the rest of
it stands. D-138: a link proves the address, and for such an account the code follows. D-239: a link still
counts as a provider that owns its second step for an account **without** the step — the requirement asks nothing new of anybody —
and while the server requires the step it cannot be turned off, with a code or without one; an administrator turning it off for
somebody leaves them held back until they turn it on again. D-179 and D-363 stand: a reset by mail leaves the step on.

**An account with the step on and no password.** Single sign-on linked later takes a password away (D-481 §3), and the step stays on.
While the provider is connected it signs the person in and owns the second step. Once it is not, a mailed link does, and asks for the
code. Such an account cannot turn the step off itself, which takes a password; an administrator can. Sessions & account shows it
the step as on, with nothing to press, and says whom to ask.

**After a rotated `ENCRYPTION_KEY`** the app's key and the backup codes cannot be opened, so no code is right: the log says so
without a value, and the way back is §6's administrator, then the command (`CONFIG.md`).

**Rejected.** *A code in place of the password:* they are two things, and one of them is what a person signed in has at hand. *The sign-in's
lock for these routes too:* §3. *A sign-in from the last minutes, as erasing asks (D-139 §5):* the code already shows who is there.
*Ending the other sessions with the change:* it would sign a person out everywhere for making new backup codes. *Not spending the
link until the code is right:* the link would stay live in a mailbox while codes are tried, and the library opens the challenge
from a session it has made. *A letter from the server's command:* it runs with no mail relay of its own; it says on the terminal
what it did.

**Cost of reversing.** Take out the hook's check, the widened matcher and the console's action. No migration: the columns were there.
