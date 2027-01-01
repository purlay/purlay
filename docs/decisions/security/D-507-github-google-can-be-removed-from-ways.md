# D-507. GitHub and Google can be removed from the ways an account signs in — amends D-176, D-179, D-251, D-481, D-506

*Amended by D-562:* each provider's row says when it last signed in too, and the only way in says what to do first where a password may be set.

*Amended by D-565:* an open session can change the account's address, by a link sent to the new one; it asks for the proof a removal asks for, and without a password always for a recent sign-in.

*Amended by D-566:* a passkey made for the server's host is a way in too, so the last provider may be removed from an account that keeps one.

**Decided (the maintainer, 2026-12-24).** A provider is linked by signing in with it (D-179 §3), and nothing took it away again:
a person whose GitHub or Google account changed hands could only ask an administrator. *How you sign in* now says since when each
provider is linked and lets the person remove GitHub and Google.

**What happens**, by `POST /api/me/sign-in/remove` (`modules/auth/remove-identity.ts`), in one transaction.

1. **It asks for what the other changes of how one signs in ask for** (D-504): the password where the account has one, and a code
   where its second step is on. An account with neither needs a sign-in of the last minutes, as a first password does (D-481).
   Wrong ones are counted where the others are. The code is weighed last: it is used by the removal it allowed and by nothing else.
2. **The last way in stays.** The identity goes, and then the function that fills the card is asked what signs in to the account as
   it now stands (`waysIn`, `modules/auth/ways-in.ts`): a password this server takes, a link it can mail to a proven address, another
   linked provider it is connected to. None, and everything is as it was: `409 LAST_WAY_IN`. The card shows no button there and says
   why. Two removals at once wait for each other at the person's row, so the second is asked about what the first left.
3. **What the provider wrote on the account goes with it**: the `accounts` row; for GitHub `github_id`, `github_login` and
   `github_connected_at`, for Google `google_made`. An account a provider made is from then on one signed in to by its address. The
   names and the picture stay, and the name GitHub gave is the person's own to change (D-235). A server that names by GitHub login
   who may create workspaces (`WORKSPACE_CREATORS`, D-169) no longer knows the person by it. The permission to create issues as
   the person (D-246) is another card and stays; the question says so to whoever gave it.
4. **What was opened ends**: the person's other sessions, whose sockets are told, the native application's codes not yet traded, and
   any identity of that provider that waits for the account's code (D-506). The session that asked goes on.
5. **A sign-in under way with the same provider ends with nothing.** Its session is made only if the link still stands, asked in the
   session's own transaction with the person's row held. If the link was gone before that, a record of the removal says,
   for the ten minutes a sign-in may take, that the sign-in began before it, and it links nothing. The person is told to start
   again.
6. **It is told**: a letter to the address in the person's language, and `account.identity_removed` on the server's trail. The letter
   about a new link (D-506 §5) now names this as the way to undo it.
7. **A first password after it needs a sign-in made after it.** An account a provider made has none to choose while that provider is
   linked (D-481 §2), and may choose one once it is gone. The sign-in that allows it is by what is left, so the session that asked
   for the removal is told to sign in again: `403 REAUTHENTICATION_REQUIRED`, and the card offers the way. A session handed to the
   native application is as old as the sign-in it came from. The record of the removal is kept past the fifteen minutes such a
   sign-in counts as recent. Turning the second step on asks for the account's password, so it comes after this as well.

   What else reads whether a provider is linked was gone through with it. A mailed link, a password reset and a new link of a
   provider each need the mailbox or the provider itself. No route changes the account's address or links GitHub or Google from an
   open session, and there are no personal API tokens. A company's identity can be linked from one: it opens that company's
   workspace alone (D-309), and no session of it sets a first password. An erasure asks for the same recent sign-in with a provider
   linked or without. The name GitHub gave becomes the person's own to change, and no way in.

**Signing in with it again links it again.** A provider that vouches for the verified address of an account is linked to it (D-179
§3), and a removal does not change that rule: the mailbox is a way in by itself. With the second step on, its code is asked first
(D-506), which is why the question offers to turn the step on where it is off.

**Single sign-on is not the person's to remove.** The organisation's provider decides who still works there (D-200 §6). Its row says
that an administrator of the server can change it; the administrator's part is #2515. A session limited to one company's workspace
removes nothing (D-309).

**Rejected.** *Remembering a removed identity and refusing it from then on:* a second list of who may sign in, which the person would
have to find and clear to come back. *Asking for a password to be chosen first:* an account whose only way in is a provider cannot
choose one (D-481 §2), so the row says that nothing else signs in. *Showing the Google address:* Purlay keeps only Google's id for the
person, and the account's address may no longer be that one.

**Cost of reversing.** The route, the dialog and the letter go; the rows go on saying since when. No migration: the record of a removal
is a row of `verifications` that runs out.
