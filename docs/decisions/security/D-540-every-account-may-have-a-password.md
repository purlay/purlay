# D-540. Any account but an organisation's may have a password, chosen by its person — amends D-138, D-251, D-481, D-503

**Decided (the owner, 2026-12-30; #2516).** D-481 let an account made by email choose a first password. One GitHub or Google made was
refused, because a password is reset by a letter to the address: giving one makes the mailbox a way in, which D-138 §2 and D-251 §6
keep it from being. The owner decided that such an account may set one too, for a verified address.

**The rule for whoever comes in.** Somebody who comes by GitHub or Google signs in directly, and that stays so. The password is an
option in their own sign-in settings. It is never asked for and never suggested on the way in; no step is added after such a sign-up,
and no badge or reminder points at it.

**What changed.**

1. **Whose sign-in it is has one answer**, `signInOwner` (`modules/auth/sign-in-owner.ts`), read by the person's own first password and by an
   administrator's link (D-503). Until now the two read it differently.
   - *An organisation's*: single sign-on, a company's own provider or its directory signs the person in, or a provider the server does
     not know by name. No first password by either way: who still works there is the organisation's to say (D-200 §6).
   - *A provider's*: GitHub or Google made it. The person may choose a password after a letter (§2). An administrator's link stays
     refused, as in D-503 §4: whoever opens it is not asked for the person's session.
   - *Linked*: made by its address, with GitHub or Google linked since. The person may choose one as in D-481; an administrator's link is
     refused as it was.
   - *Its address's*: as in D-481 and D-503.
2. **The mailbox is proved by our own letter, then.** GitHub says that an address is verified, and Google of the addresses it runs. That is
   enough to sign in. It is not enough for a password: the provider may have asked years ago, the server never reads the address again,
   and the person may have left that mailbox since. `POST /api/me/password/letter` sends a link to the account's address, for thirty
   minutes and one use, and `POST /api/me/password` wants what it carries (`proof`). `409 PASSWORD_NOT_OFFERED`, `letter-needed`, without it.
3. **The letter counts only in a session of the same person.** Somebody else at an old mailbox has no session, and somebody with a stolen
   session has no mailbox. Everything D-481 asks is asked as well, of the letter and of the password: a recent sign-in, made since a
   provider was last removed (D-507). The other sessions end, a letter tells the address, and the trail has its row.
4. **The link ends** with its time, with its use, with a newer letter, when the account has another address, when a password is chosen in any
   other way, and when the account is suspended or erased. It is kept as a digest of the token and the address together, with the
   account as its value. Opening it spends nothing: only sending the password does. The token stands in the fragment (D-138 §4).
5. **The address is verified from then on**, whatever the provider had said of it: our letter reached it. That matters for an account Google
   made at an address it does not run (D-251 §3).
6. **Nobody loses a way in.** Somebody an organisation signs in who has a password already keeps it, changes it and resets it as before. Single
   sign-on linked later still takes it away (D-481 §3).
7. **A client is told**: `MySignIn.passwordAfterLetter`. `canSetPassword` is `false` for such an account, so an application that does not know
   the letter offers nothing that would be refused.
8. **Limits**: five letters an hour for an account, counted in the database.

9. **At sign-up by address the password is a choice beside the link**, never a duty. `/sign-up` takes none: nobody has proved the mailbox
   there, and a password typed by whoever knew the address would open the account its owner makes later (D-138 §4). The page the letter
   opens has **Sign in** as before and, where the link makes the account (`mayChoosePassword`), the password beside it, closed until it
   is asked for. The link signs the person in first; then the new session chooses the password, as in D-481. If that fails they
   are in, are told, and may try again or go on. Not offered where a new account waits for approval, which has no session yet, nor to
   somebody who has an account. Only the holder of the link learns which it is.

A link to sign in by email is still not sent to an account GitHub made, or Google while it is connected, with a password or without: its
letter says which provider to use.

**Rejected.** *Believing the provider's word*: it is about the day the provider asked. *Opening the password page from the letter alone*: whoever has
the mailbox now would take the account. *A column that says who verified the address*: it would say that it was once, and the question is
whether it is now. *Sending the password's reset to such an account*: a reset never makes a password (D-363 §2).

**Cost of reversing.** Remove the route and the field, and let `signInOwner` refuse what a provider made. Passwords people chose go on working
until they are deleted, as in D-481.
