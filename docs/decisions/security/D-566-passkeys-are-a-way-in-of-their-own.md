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

**Not yet.** There is no route, no screen and no sign-in by passkey: nothing can make a key, and this decision is about the table and what
already has to know of it.

**Before keys can be added.** Linking a company's identity, its directory's included, makes the account an organisation's, and its keys
then count for nothing. Linking does not ask the rule about the ways in. Before a key can be made, linking has to ask it of the account as
it will stand once linked, with the person's row held, and be refused where no way in of the account's own is left.

**Rejected.**

- Better Auth's passkey plugin: it compares and writes the counter under no lock, answers an unknown key and a wrong signature differently,
  and its table is checked by the library's own schema check. The routes are to be our own, over `@simplewebauthn/server`.
- A new password removing the keys: it does not remove Google either, and a key was added with a proof of its own.

**Cost of reversing.** Dropping `passkeys`; the wider check stays, since a session that says `passkey` would break the narrow one.
