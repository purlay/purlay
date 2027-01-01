# D-503. A server administrator adds a person, and sends a link to choose a password — amends D-179, D-363, D-481

*Amended by D-567: a person who has been added can be given a workspace of their own from the console.*
*Amended by D-568: what the console reads of a person’s workspaces is asked in one file.*

*Amended by D-540: whose sign-in an account is has one answer for this link and for the person's own first password; whom the link is refused for is as it was (§4).*

**Decided (the owner, 2026-12-29).** A person asks for a password reset themselves (D-363). Where the server sends no mail, the only
way back is a command on the server, for an administrator's account. The console cannot add anybody, and on a server with
neither mail nor a sign-in provider an invitation leads to a card that offers only *Sign in with your password*: somebody invited has
no way to get an account at all.

**What changed.**

1. **Two acts in the console, one kind of link.** *Add a person* takes an address, and a name if the administrator has one. *Send a
   password link* is on an account there is. Both make a link to a page where whoever opens it, and not the administrator, chooses the
   password. The contracts are `packages/types/src/password-links.ts`.
2. **The server decides how the link travels.** Where it can send mail the link is mailed and never shown. Where it cannot, it is
   answered once, for the administrator to pass on. Never both, and the client cannot ask for one of them. A mailed link proves
   the address and sets `email_verified`; a copied one proves nothing and leaves it.
3. **A new person's account is made when the link is used**, not before: a mistyped address leaves nothing behind and holds nothing.
   It is made by the library's own adapter in our transaction, outside a request of the library, as the setup makes its administrator
   (`auth/password-account.ts` for both), so the user hook gives the username. The hook reads through that same transaction, here and in
   every sign-up of the library, so one connection is enough. `admission_state` is set to `approved` after it: an administrator chose
   the person. The server's list of allowed domains still holds, and an invite-only server asks for no invitation, since the link is one.
   The person says their name with the password, or has the one the administrator gave, or else their username. They are in no
   workspace and are invited as anybody is, since a server administrator has no say in one (D-278). **An address that got an account
   meanwhile**, by a sign-up, a provider or a directory, is that account's: the link opens no more and changes nothing of it.
4. **Who it is refused for**, `409 PASSWORD_LINK_REFUSED` with the reason. Always: a server administrator, oneself included, who has the
   mailed reset and the server's command; an account suspended or not approved; a server whose password sign-in is off. **An account
   without a password** also where GitHub, Google, single sign-on or a company's directory made it or signs it in: D-138 §2,
   D-200 §6 and D-251 stand. An account that has one only gets it replaced. **Without mail** also a server that admits only some
   domains, and an account held until its address is proved, since nothing could prove it. A new person is refused for passwords off,
   for the missing mail, and for a domain that is not on the list (`domain-not-allowed`). An address that has an account is
   `409 EMAIL_TAKEN`, which tells an administrator nothing the console's search does not.
5. **The token** is 32 random bytes in the fragment of `APP_URL/sign-in/password`, kept as its SHA-256 digest in `verifications` under
   `purlay-password-link:`, and opens for 24 hours (`PASSWORD_LINK_TTL_HOURS`): it may be passed on by hand and opened the next day. One
   is open per address, a new one replaces it, any administrator withdraws it, and it is spent once, by `POST`, after a preview that
   spends nothing. The hourly sweep removes expired ones. An erasure deletes them by the account and by the address,
   and those the person made for others.
6. **It stops opening** when, at its use, the administrator who made it no longer is an active one; the account is erased or its address is
   another; or the rule of 4 would refuse it now: the account is suspended or made an administrator, or, having no password, linked to
   single sign-on; password sign-in is off; or, for a copied link, the server has come to admit only some domains, and for a new
   person's of either kind a list without theirs; or a new person's address has an account. All of these are one
   answer with a link never made: `404 PASSWORD_LINK_NOT_FOUND`. The console lists only links that still open, by the same rule. **What is taken back
   within the 24 hours opens none again**: a suspension deletes the account's link, the administrator's role given to the account
   does too, and the role taken from the maker deletes every link they made. Passwords and the list of domains are the server's own
   settings and delete nothing: a link opens again when they are as they were.
7. **Use, in one transaction**, in the order of `auth/person-locks.ts`: the administrators' lock, under which the maker is read again;
   the account's sessions; the person; then the token, which is read again under the lock and deleted. The administrators' lock also puts
   two makers of a link for one address in turn, and two uses. For a new person only the database's own key on the address stands
   between the use and a sign-up of another kind, which takes no such lock: whoever is second there waits for the first and finds the
   account. The password is held to the policy and hashed before any of it. For an account there is, every session
   ends and its open pages are told, native codes not yet traded go, and with them every open reset and link of the account and every
   sign-in that waits for its code. **Two-step verification stays as it was**, and using a link signs nobody in.
8. **A reset and a link do not replace each other when they are made**, so a stranger who asks for a reset cannot cancel an
   administrator's link. When either is used, both kinds go,
   and so they do when the person changes the password themself or chooses a first one (`auth/new-password.ts`).
9. **A copied link to an existing account asks for a recent sign-in.** It is one more act of D-517's list, `ACTS_ASKING_RECENT_SIGN_IN`,
   not a rule of its own, and joins the list with its route. A mailed link does not ask, nor does a link for a new person, whose
   account is empty.
10. **Limits**, counted in the database before anything is made: sixty links an hour for an administrator, five an hour for an address from
    all of them. Preview and use count per client with a reset's, sixty in fifteen minutes.
11. **The trail** has seven actions: `server.person_link_mailed` and `server.person_link_copied`, `server.password_link_mailed` and
    `server.password_link_copied`, `server.password_link_withdrawn`, and for a use `server.person_added` and
    `account.password_set_by_link`, both with the administrator who made the link as actor and the account as target: who held the
    link is not known, whose it was is. A new person's link has no target until it is used, and none carries an address, a token or a
    link.
12. **The person is told.** Where there is mail and the address is proved, by a letter, as after a reset; a new person's says that the
    account was made. Everywhere, in the application, in two places:
    - **A notice**, until it is dismissed. Dismissing writes the use the person was shown (`users.password_link_used_at`) as the one seen
      (`users.password_link_seen_at`, migration 0142), and the notice stands while the two differ. They are never ordered, since a later
      use can be written by a node whose clock is behind.
    - **A line on the password's card** in Settings, for as long as that password is the account's, dismissed or not: the credential was
      written at the instant of the use. It goes when another password is chosen, by a change or by a reset.

    **Dismissing takes away the notice and nothing else**, because whoever used the link can sign in and dismiss it. Who made the link is
    read from the use's own row on the trail; the notice names up to three uses before too. A trail that no longer says takes the names
    away and never the fact. Both are left out of a session limited to one company, which has no say in the account's password. Somebody
    who did not choose the password does not know it, so both lead to a reset by mail, or where none would be sent to the people who run
    the server. **A person who made their own account by a link is shown neither**: the password is their own, and that use writes neither
    instant.
13. **A server without mail or a provider can be set up**: with passwords on and no list of domains, password sign-in counts as the way in
    that was tried, and the setup says that others are added by a link.
14. **On a server without mail, a person who was added may be made a server administrator** (*added 2026-12-30, the owner; #3010*).
    The role asks for a verified address, and such a server verifies none, so it stayed with the one administrator of the setup. There it
    is now given also to an account whose address is not verified, once its person has chosen a password by the link and while nothing
    but that password signs it in: not one of a company's provider or directory. A suspended account, one not approved, and one
    held until its address is proved are refused as before, and so is one whose link was not used. A server that sends mail keeps its rule.
    The rest is as it was: a recent sign-in of who gives it (D-517), the second step where it is required (D-239), and the trail's row.
    The address stays unverified. `ServerUser.mayAdministrate` tells the console, by the same rule as the act.

    **What is accepted by it.** On such a server the address is only the administrator's word: nobody has shown that it is the
    person's. Whoever used the link is who gets the role, so an administrator gives it to somebody they know has the account. A
    server that sends mail later takes the role from nobody.

**What it does to earlier decisions.** D-179 §3: a server administrator's link is the one exception to "nobody makes a password account over
HTTP"; `/auth/sign-up/email` stays closed. D-179 §5: an ordinary invitation, which names nobody, may be accepted by an account whose
address is not verified, as the code has always had it. Only a guest's, which names an address, asks for a verified one. Without this a
person added by a copied link could join no workspace. D-363 §2 stands for the reset a person asks for: it never makes a password. D-481 §1
and §4: a first password may come from an administrator's link too, also where no mail can be sent.

**What it does not prevent.** On a server without mail, an administrator can copy a link to somebody's account and turn its second step off
(D-504), and so enter it. Whoever hands a link over could always have used it first, a new person's too: that account is then theirs, its
address stays unproved, and the trail names who made the link. It is made visible rather than impossible: both acts
ask for a recent sign-in and leave a row on the trail, the person is signed out everywhere with a password that no longer works, and
the notice tells them what happened. Without mail there is no letter, and whoever used the link can dismiss the notice. The line in Settings
then remains, until they choose another password, which they can, since they know this one. After that only the server's trail says it,
and what the owner of the account has is a password that does not work.

**Rejected.** *A password the administrator types or is shown:* they would know it (D-481). *Making the account at once:* every typing mistake
leaves an account and holds an address. *Opening `/auth/sign-up/email` under a setting:* it has none of the rules above. *The reset's
token with a longer life:* D-363's promise that it never makes a password would end. *Calling a copied link's address verified:* nobody
has shown it is theirs. *A table of its own:* the trail says what became of a link, and `verifications` is for tokens that live
a short while. *Letting the administrator choose to copy where there is mail:* the link would pass through one more hand for
nothing. *Adding the person to a workspace in the same act:* its people are its owners' to choose.

**Cost of reversing.** Remove the routes, the page and the console's acts. Open links stop working at once and are swept. Accounts made this way
stay, with their passwords. The two columns are dropped by a new migration.
