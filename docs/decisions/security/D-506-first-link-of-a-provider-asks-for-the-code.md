# D-506. The first link of GitHub, Google or single sign-on asks for the account's code — amends D-179, D-200, D-251, D-504

*Amended by D-507: GitHub and Google can be removed again, and the letter says where.*

**Decided (the maintainer, 2026-12-24).** A provider that vouches for the verified address of an existing account is linked to
it (D-179 §3, D-200 §3, D-251 §3). When that account has two-step verification on, its code is asked first. Linked, the provider
signs the person in by itself, as D-504 says.

**What happens.**

1. **At the callback nothing is written and nobody is signed in.** An identity the account may not have is refused as before
   (`identity_conflict`). Any other waits, and the browser goes to `/sign-in?link=<github|google|oidc>` with the challenge a right
   password opens: ten minutes, the same count of tries, the same lock, an app's code used once, backup codes too (D-236, D-504).
2. **The page says what is linked**: the provider, and the name GitHub knows the person by or the address the provider vouched for.
   It asks the server by the browser's own challenge, `GET /auth/first-link`, never the address bar.
3. **The code's request says what its page showed**, `linking`. If that and what waits differ, either way, nothing is linked, no
   session opens, and the challenge is over. A right code is used by any such refusal, the app's as a backup one.
4. **The right code links and signs in, in one transaction.** The rules of the callback are asked again there, by the same function
   (`allowed`, `modules/auth/first-link.ts`): the account is live, not suspended, its step on; its address is proven and still the
   one vouched for; the provider is still connected, for single sign-on the same issuer; the identity is nobody's, by its
   row and by `users.github_id`; and the account may have it. Any no leaves everything as it was and says to start again. Single sign-on takes a chosen password with it here
   (D-481 §3), and an invitation the browser holds is recorded here.
5. **It is told.** A letter to the account's address, in the person's language, says which provider now signs in and what to do if
   it was not them; the server's trail holds `account.identity_linked`. A server without mail sends nothing.
6. **A link is made at the callback or after its code, nowhere else.** An identity that comes by any other path to an account with
   the step on is refused (`second_step_required`). No device is remembered past the code (D-504).

**Every challenge says what it follows.** The first step's record, one row of `verifications` beside the challenge, is of one kind: a
password, a mailed link, or an identity that waits, with its provider, its id, the address and GitHub's public profile; never a
token. A record that is missing, past its time or of a kind the server does not know opens no session, whichever way in it was.

**While a cluster is upgraded.** The challenge of a waiting identity names nobody: the person stands only in the identity's record.
A node of the release before finds no account for it and says to start again. Such a node answers the callbacks it receives by its
own rules until it stops, so the code is sure to be asked from the moment every node runs this release.

**What does not change.** An identity already linked signs in as before. An account without the step is linked at the callback, and so
is a new one made. A workspace's company single sign-on (D-309) links nothing to the account and is not part of this. Where the
server requires the step and the account has not turned it on (D-239), the person is held at turning it on, after the link.

**Rejected.** *Asking for the code at every sign-in by a provider:* the provider owns that step (D-239), and the person would be asked
twice. *Linking only from Settings, never at the sign-in screen:* a person who presses the button would be told to sign in another
way first; the code is the same proof in one step less. *A record of its own for the waiting identity:* two rows that must agree,
where one read and deleted once cannot disagree with itself. *Linking first and holding the session back:* a code never entered would
leave the link.

**Cost of reversing.** The hook links at the callback again; the page, its route and the letter go. No migration: `verifications` holds
the record as text.
