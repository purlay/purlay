# D-565. A person changes the address of their own account, by a link sent to the new one — amends D-507

**Decided (2027-01-01, #2517).** The address of an account is where its links, its letters and the company's look at it meet, and nobody
could change it: whoever lost a mailbox, or left a company, had to erase the account and begin again.

**What changed.**

1. **Asked for in *How you sign in*.** `POST /api/me/email-change` takes the new address and the proof the other changes ask for (D-504): the
   password where there is one, a code where the second step is on, and, without a password, a sign-in of the last
   `EMAIL_CHANGE_SIGN_IN_MINUTES`. Nothing changes by it. The new address gets a link that works once, for
   `EMAIL_CHANGE_TTL_MINUTES`; the old one is told that another was asked for.
2. **Whether an address is somebody's is never said.** The answer is `202` for every address, and is sent before the address is looked up. The
   same row is written and the same counters are raised. Whoever has the address reads in a letter that it was asked for, with no
   link; the person who asked sees a change that waits and runs out.
3. **The link spends nothing by being opened.** Its token is in the fragment, and the page asks for the address by
   `POST /api/auth/email-change/preview` and changes it by `POST /api/auth/email-change/confirm`, so a scanner that follows links changes
   nothing.
4. **Two things make the change: the letter, and an open session of that very account.** A mistyped address is a stranger's mailbox, and
   the letter alone proves only that somebody reads it. Any session of the person will do, not only the one that asked; the server judges it,
   and again inside the transaction. Without one both routes answer `403 EMAIL_CHANGE_SESSION_NEEDED`, alike for nobody signed in and for
   somebody else, and before any other rule, so the answer says neither whose the link is nor what became of it. The link is not used by
   it. The page then says to open the link where one is signed in, or to sign in there and open it again.
5. **Done in one transaction**, in the order of `person-locks.ts`. Every rule is asked again; the address is written and is proven; the links
   sent to the old one go; every session of the person ends but the one it is confirmed in. The old address is then told, with the new one in part (`nu•••@example.org`). Its letter has no link that takes the change back, for the mailbox
   that is left may be the reason.
6. **A sign-in under way by the old address ends with it.** Whom a sign-in found by an address (a password, a mailed link, an identity of
   GitHub, Google or single sign-on that is not linked yet) is asked again with the person's row held, as the session or the identity is
   written (`found-by-address.ts`), and a first step that waits for its code is deleted with the change. An identity is written in the same transaction as
   that question. One that is linked already is known by its own id and goes on. A company's own provider never finds an account by its
   address, so it has nothing to ask.
7. **The page says what the address is for.** To an account no letter and no password signs in to, as one GitHub or Google made, the address is for
   letters alone (`signsIn: false`): the page says so, and *How you sign in* no longer calls it the provider's address.
8. **One change waits for a person, and no longer than the session that asked.** `email_changes` (0146) has the person as its key and the session
   by a key that cascades. So it ends with anything that ends that session, also where the release before serves beside this one and
   does not know the table.

**What ends it, and how.**

| Meanwhile | Then |
| --- | --- |
| The link is opened twice at once | The second waits for the first and opens nothing |
| The session it is confirmed in is signed out at that moment | Nothing is done, and the link is not used |
| A sign-in by the old address is one step from its end | Confirmed first, it opens no session and links no identity; signed in first, its session ends with the others |
| Somebody else's account gets the address | The link opens nothing; of two at the same moment the unique index of `users.email` lets one through |
| Another change is asked for | It replaces the first, whose link opens nothing |
| The session is signed out, a password is chosen, the person is suspended or erased | The change is gone |
| A company's provider or directory takes the account over, the domain is no longer admitted, or mail is turned off | The link opens nothing |
| The letter cannot be sent | The change waits and says so; another link can be asked for; the relay's failure shows in the console as every other does |

A link that opens nothing has one answer to its person, `404 EMAIL_CHANGE_NOT_FOUND`, whatever the reason.

**Whose address may change.** Any account's but one an organisation signs in (single sign-on, a company's provider, its directory): there the
address is the company's. Not where nothing would sign in afterwards, and not where the server sends no mail.

**Where the old address stands, and what becomes of it.**

| Where | What becomes of it |
| --- | --- |
| `users.email` | Changed. The old one is free: whoever proves it may make an account with it |
| `verifications`: mailed links and codes, resets, links of an administrator, a letter before a first password, a second step or an identity that waits | Deleted with the change |
| `admin_email_verification` | Deleted with the change: the new address is proven |
| `workspace_invitation_recipients`, a guest's invitation, `invitation_passports` | Stay. They were sent to a mailbox and not to an account; the person is a member already where they accepted |
| The server's allowed domains | Ask the new address, as of a new account |
| `workspace_identity_domains` | Nothing: they match no account by its address |
| `workspace_directory_scim_users`, `workspace_identity_bindings` | The company's own; such an account's address does not change here |
| `accounts` | GitHub and Google stay linked: they are known by their own id |
| `rate_limits` | Digests of the old address, gone within a day by themselves |
| Letters on their way | In memory alone: one already handed over arrives at the old address, one made later reads the address as it is sent |
| The audit trail, the server's trail, logs | Hold the person's id, and never an address; the three new actions neither |
| The console's accounts, its search and its inventory | Read `users` as they are asked |
| The sign-in library | Keeps no copy of a session's person: each request reads it |
| Chat's and Projects' frames and member lists | Carry no address |
| An authenticator app's label | Keeps the old one: the app wrote it, and it signs nothing |
| Exports made before | Keep what they said when they were made |

**Counted** in the database: five requests an hour from a person and ten for an address, whoever asks. Tokens tried count with those of the other links.

**What the proof rests on.** An account without a password proves itself by a sign-in of the last minutes, as it does before it is erased.
The old address is told at once, and the change can be given up from any session of the person.

**Otherwise than planned.** The plan let the link be confirmed with nobody signed in, and then ended every session. An address is typed by hand
and may be wrong, so the mailbox cannot be the only proof. What it costs: a letter read on a device without a session asks for a sign-in there first.

**Rejected.** *The library's `/change-email`:* it answers in the page whether the address is somebody's, and asks for no proof; it stays closed.
*Telling the person that the address is taken:* it tells anybody with an account who else has one. *A link in the old mailbox that undoes
it:* whoever reads that mailbox would hold the account for ever. *A link from the old mailbox before anything is sent:* a person who lost it is who
this is for. *Changing at the opening of the link:* scanners open links. *A row of `verifications`:* it has no key to the session, so the
release before would leave it open after a sign-out.

**Cost of reversing.** The routes, the two screens and the letters go, and `email_changes` is dropped. Addresses changed by then stay.
