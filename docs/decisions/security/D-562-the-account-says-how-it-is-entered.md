# D-562. The account's page says each way in, when it last signed in, and how each session was opened — amends D-193, D-507

**Decided (2027-01-01, #2517).** *Sessions & account* answered "how is my account entered, and from where?" on four cards, and not
whole: two browsers could not be told apart but by their dates, and nothing said whether a linked provider was ever used.

**What changed.**

1. **One list of the ways in, and one of the sessions.** The address, the password and each outside account are rows of *How you sign in*.
   Each says what is known of it and holds its own button. The password is changed, or a first one set, in a dialog. *Where you are
   signed in* begins with this session, ends any of them, and ends them all from its foot.
2. **When each way last signed in** is kept: `accounts.last_sign_in_at` for a password or a provider, `users.email_sign_in_at` for a letter to the
   address, which has no row in `accounts` (0145). It is written in the transaction that makes the session, and never moved back, so two
   sign-ins at once leave the later one. On the row it belongs to, the date goes when the provider is removed or the account
   erased. Version 0.21.0, which does not know the columns, deletes the rows of `accounts` all the same, but leaves the letter's date on the
   erased row of `users`: the hourly `sweep:email-sign-ins` of this version clears it.
3. **What is a sign-in by a way.** A session handed to the application, a second step confirmed in an open session, and a password or a letter
   that still waits for its code are not. A company's sign-in is no way of the account's own: its binding keeps when it last was.
4. **How a session was opened has no second copy.** `session_authentication_evidence` holds it (D-310): written once
   with the session, its method and its time immutable by a trigger, and gone with the session. The list reads it in the same query. A column on
   `sessions` would be a second answer to one question, and the two could differ. The last sign-in cannot be read from that record, which ends with its session;
   so that alone has columns.
5. **What is not known is not said.** An account from before 0145 has no days until it signs in again, a session without a record
   says only when it was opened, and no other date stands in. While two versions serve, a sign-in through the older one is not written. The word
   for how a session was opened is open in the contract: one a page does not know is not shown, and the list still is.
6. **One rule for the last way in**, `modules/auth/ways-in.ts`: the server refuses by it, and tells the page by it (`removable`).
7. **Still no address, no place and no user agent** (D-193).

**Who reads it.** The person, on their page and in their own export, which now carries the ways in (`accounts`: which, since when, when last;
never the hash, nor the provider's id). No administrator, and no workspace's export.

**What was not done.** Passkeys and a change of the address have no place on the page until they exist.

**Cost of reversing.** The page's rows and the optional fields of the two answers go; two nullable columns are dropped in a new migration, and with
them the days, which nothing else holds.
