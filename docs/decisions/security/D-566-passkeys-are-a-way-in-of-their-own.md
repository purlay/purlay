# D-566. Passkeys are a way into an account, kept in a table of their own — amends D-507

**Decided (2027-01-01, #2517).** A person is to sign in with a passkey. A key is a credential of the account, so every place that lists
the ways in, erases an account or exports it has to know it before the first one can be made.

**What changed.**

1. **`passkeys` (0147), not rows of `accounts`.** A provider in `accounts` that this server does not know by name is a company's own, and
   would make the account an organisation's. A key keeps the host it was made for (`rp_id`), and neither whether it is backed up nor the
   authenticator's model: nothing would read them.
2. **The relying party is the host of `APP_URL`.** Passkeys are offered where that host is `localhost`, or a name, never an IP address,
   over https. A key of another host signs nobody in and is no way in.
3. **One rule for the ways in** (`modules/auth/ways-in.ts`). A key of today's host counts beside the password, the mailed link and the
   providers, and counts for nothing where an organisation signs the person in (single sign-on, a company's provider, its directory). So
   the last provider may be removed from an account that keeps such a key (amends D-507), and the removal of a provider does not say that a
   mailed link is all that is left.
4. **A session can say it was opened by `passkey`.** `session_authentication_evidence.method` takes the word; the check is replaced as
   `NOT VALID` and then validated, so the table is not locked while its rows are read. A passkey's day is written on its own row.
5. **Life cycle.** An erasure deletes the keys, the addition that waits and the person's counter of additions. An erasure by an earlier
   release leaves the keys, since the person's row stays: the hourly sweep takes them. A person's own export has each key's name, the day it
   was added and last used, never the key or its id; a workspace's export has nothing of them.

**The sign-in** (`modules/auth/passkey-sign-in.ts`, `passkey-ceremony.ts`; `API.md` has the routes).

6. **The person is found by the key.** No address is asked for and no key is listed, so the options say nothing of who has an account.
   The device's own word on whom the key is for has to be there and has to be the person's. Both ceremonies are for a page of the
   server's own origin that stands in no frame of another one.
7. **A challenge is answered once, by the browser that asked.** It lives five minutes in `verifications`, under the digest of a token
   that only a cookie of that browser holds, and is deleted before anything of the answer is looked at:
   signed in or refused, it is spent. A request that is turned away before it is read as an answer (another origin, a body that is no
   JSON or too large, past the limit) leaves it, and so does a failure of the server, which undoes all of the answer.
8. **The signature is checked with nobody's row held; then the person's row and the key's are held and everything is asked again**: that
   the key is still theirs, that its counter rose, that its backup flag is as it was, and that it is a way in by the one rule (3). The
   counter is compared there alone: the library's own comparison reads what another sign-in may be writing. Both 0 is a key that keeps
   none. A counter that did not rise is refused and written to the log as a warning; the key stays, since a device may also count badly.
9. **The session is made by the sign-in library**, through its hooks, as `passkey`. All of an answer is one transaction, and the day the
   key was last used is written after the session.
10. **One refusal**, `401 PASSKEY_REFUSED`, whatever was wrong; only the log has the reason, with ids and no address.
11. **No code is asked for at the sign-in**: the key is something the person has, and the device has verified that it is they who hold it,
    which is asked for and checked. It does not stand for the second step where a workspace requires one, and a server that requires the
    step of accounts with a password goes on requiring it (D-239): no time of a second step is written for the session.
12. **A passkey is an independent way in for the recovery of a workspace's policy**, as a password or a provider is.
13. **Counted by network**, a hundred challenges and a hundred answers in fifteen minutes, given back by a sign-in that works. There is no
    count by person: an answer that is not theirs names nobody.

**Adding and naming** (`modules/auth/passkeys.ts`; `API.md` has the routes).

14. **Proof before the options**, as for a change of address: the password where the account has one, a code where its second step is on,
    and without a password a sign-in of the last 15 minutes. The finished addition asks for the same session and the challenge, no more:
    a device that is asked again needs no second code.
15. **One challenge a person**, of the session that asked. Another session's answer neither passes nor spends it; it is spent before the
    answer is read.
    The request holds what the server reads of the device’s answer and no other field: the client picks them from the browser’s
    answer, which holds more and may hold new ones tomorrow. One with another field is refused before anything is spent.
16. **Twenty keys, ten additions an hour.** Both are asked before a device makes a key the server would refuse, and again with the
    person's row held, where the rule about an organisation is asked again too.
17. **A key that is held already, by anybody, is an addition that failed** (`400 PASSKEY_NOT_ADDED`), which says no more than that.
18. **Adding sends a letter and writes `account.passkey_added`**, neither with a name; the letter goes to an address that was
    proven, as every word about how a person signs in does. It ends no session.
19. **Whether a key may be removed** is the rule of (3) asked of the account without it. Naming one asks for the session alone.

20. **An addition that waits ends with what proved it.** Whatever ends what a password opened ends it, in the same transaction (a
    reset, a link, the operator, the person’s own change, a change of address), and so does turning the second step on or off; new
    codes change neither. One that is being answered at that moment adds nothing.

**Removing** (`modules/auth/remove-passkey.ts`).

21. **Proof as for adding**, asked before the locks and again under them; the code is used last.
22. **The last way in stays** (`409 LAST_WAY_IN`), by the one rule (3, 19). A key that signs nobody in goes wherever something else signs
    in.
23. **Every other session of the person ends**, whatever opened it, and their sockets are told. The native application’s codes, the sign-in
    letters sent before and the addition that waits go with them. The session that asks goes on, also where the removed key opened it.
24. **A server that takes no passkeys any more still removes them.** Adding and naming are `404` there; a key that signs nobody in is still
    the person’s to remove.
25. **A letter and `account.passkey_removed`.** The answer is the key’s host and credential id, for a client to tell the device.

**The screens.** The account page sees, adds, names and removes keys, and the sign-in screen offers one where `passkey` of `AuthMethods` is true and the browser has passkeys. The flag says whether this server takes them, not whether anybody has one.

**Linking asks the same rule.** Linking a company's identity, its directory's included, makes the account an organisation's, and its keys
then count for nothing. The link asks the rule about the account as it will stand once linked, before it writes anything and with the
person's row held, and is refused (`409 LAST_WAY_IN`) where it would leave nothing of the account's own that signs in. An account nothing
signs in to already loses nothing by a link.

**Rejected.**

- Better Auth's passkey plugin: it compares and writes the counter under no lock, answers an unknown key and a wrong signature differently,
  and its table is checked by the library's own schema check. The routes are to be our own, over `@simplewebauthn/server`.
- A new password removing the keys: it does not remove Google either, and a key was added with a proof of its own.

**Cost of reversing.** Dropping `passkeys`; the wider check stays, since a session that says `passkey` would break the narrow one.
