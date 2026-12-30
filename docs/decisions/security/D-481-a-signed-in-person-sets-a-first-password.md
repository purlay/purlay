# D-481. A person signed in to an account without a password may set its first — amends D-179 §4

*Amended by D-540: an account GitHub or Google made may choose one too, after a letter to its address; one a company's provider or directory signs in may not (§2).*

*Amended by D-507: GitHub or Google removed from the account, its first password needs a sign-in made after that.*

*Amended by D-503: a first password may also come from a link a server administrator sends, also where no mail can be sent (§1, §4). An administrator still never sets one for somebody.*

**Decided (the owner, 2026-12-23).** Since D-179 one account has a password: the administrator's, made by the setup. Everybody
else signs in with GitHub, Google, single sign-on or a mailed link. A mailed link needs the mailbox at hand on the device, and
some people cannot have that: somebody who reviews the application for a store is given an address and a password and
nothing else, and so is a shared device in a workshop. The owner asked that a person who is signed in can give their own
account a password. How it is guarded was decided in building it, and is open to their reversal.

**What changed.**

1. **One route, `POST /api/me/password`, for the caller's own account only** (`modules/auth/first-password.ts`), and a card on
   Settings → Sessions & account in the place of *Password*. After it the library's sign-in and change and the reset of D-363
   serve the account as they do the administrator's. D-179 §3 stands: no request without a session, no mail and no administrator
   gives an account a password, and a reset still never makes one (D-363 §2). An account that has one is refused with
   `409 PASSWORD_NOT_OFFERED`, `already-set`, and changes it, which asks for the current one.
2. **Only for an account a mailed link signs in already**: made by email, its address verified, no single sign-on identity on it.
   A password is reset by a letter to the address, so giving one makes the mailbox a way in. For an account GitHub or Google
   made that would be new, and D-138 §2 and D-251 refuse it; for one single sign-on is linked to, D-200 §6 does. Those
   accounts are not offered it, `other-sign-in`. Somebody invited by address or by a link made for it has such an account.
3. **Single sign-on linked later takes the password away**, in the same act, from everybody but the server's administrator. D-200
   §6 says such an account is signed into by its provider alone; until now nobody but the administrator, whom R30 exempts, had a
   password to contradict it. Without this, somebody the organisation's provider let go would still have a way in.
4. **Only while passwords sign in (D-239), and only where the server can send mail.** Without a relay nobody could be told
   (§5) and nobody but the administrator could be let back in: the server's command resets that one account.
5. **A stolen session must not quietly gain a lasting password.** A session is a cookie that ends; a password is not. Three things
   the server did already are asked of it together:
   - *A sign-in from the last minutes* (`FIRST_PASSWORD_SIGN_IN_MINUTES`, fifteen), as erasing the account asks (D-139 §5,
     D-356), read the same way (`recent-sign-in.ts`): the session issued within it and, where it says when the person signed
     in, that too, so a session handed to the native application by an old browser does not pass. Else `403
     REAUTHENTICATION_REQUIRED`. There is no current password to ask for, which is what guards a change.
   - *Every other session of the person ends*, as on a change. Somebody who does it with a stolen session signs the owner out
     where they are, which is noticed.
   - *A letter to the address*, in the person's language: a password was set, and a button to choose another. That reset ends
     every session, the thief's too. The letter leaves after the commit; one the relay refuses is in the log, as after a reset.
6. **Policy, limits and trail are the ones there were**: `passwordProblem` before anything is written; ten tries in fifteen
   minutes for an account, counted in the database and before anything is hashed, then `429`; `account.password_set` on the
   server's trail with the person as actor and target, never a value. One transaction, under locks of the person's sessions and
   then their row as an erasure takes them: from two devices at once one password is written and the other is told there is one.
7. **Where the server requires two-step verification (D-239), such an account comes under the rule by having a password**: from
   its next request, on whatever session, it is held back until it turns the second step on, with the password it just
   chose. The card says so beforehand. Whoever is to sign in with an address and a password and nothing else therefore needs
   a server where the rule is off: there is no exemption for one account, and none is made here.
8. **A client is told**: `MySignIn.canSetPassword`, optional, so an older server is a server that does not offer it. It says
   what stays true of the account; a sign-in that is too old is said when the password is sent, since it is a minute's state.

**Rejected.** *The library's `setPassword`:* it is of the API alone, takes any password and none of the checks above; a test
holds that nothing calls it. *A link mailed to confirm the choice:* the account is one a mailbox opens, and a session signed in
minutes ago by a link has shown that already; for somebody without the mailbox at hand it is the obstacle this removes. *Letting
an administrator set it for somebody:* the administrator would know it. *Allowing it to every account with a warning:* the reset
would open an account its provider guards. *Asking for the second step before the password:* two-step verification belongs to a
password here (D-236) and has nothing to guard before there is one. *Ending the caller's session too:* a change does not, and it
would hide the hold of §7 behind a second sign-in.

**Cost of reversing.** Remove the route, the card and the field. Passwords people chose would go on working until they are
deleted: `accounts` rows with `provider_id = 'credential'` of accounts that do not run the server.
