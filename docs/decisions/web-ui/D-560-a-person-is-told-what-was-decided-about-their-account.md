# D-560. A person is told what was decided about their account, and the console counts who waits

**Decided (2026-12-31: the builder's choice, part of issue #2529).** With approval on, neither side was told anything.

**Letters.** A person whose account is approved or denied, who is made a server administrator, or who stops being one, gets
one letter, sent after the change is committed, in their language (D-533).

- It goes as the other letters about an account go: to an address that was proven, and nowhere where the server sends no mail.
  A letter that cannot be made or sent is logged and never undoes the change.
- A suspended account is written nothing, and neither is one whose decision no longer stands when the letter is made.
  Two letters sent within a moment of each other may still arrive in either order.
- A decision already made sends nothing: the change is found under the row's lock, so two requests at once write once.
- It names nobody who decided, gives no reason, and holds nothing anybody typed.
- One button at most (D-252). A denial has none: there is nowhere for the person to go. It says which server it was about.

**The count.** The console's *Users and administrators* entry carries the number of accounts that wait, on every page of the
console, so an administrator of a server without mail sees it too. It is the one badge besides mentions (`UX.md` §2), in the
warning's colours, since it asks for a decision and is not addressed to anybody. On a phone, where the sections are closed,
it stands beside the button that opens them.

- It travels on `GET /api/me` (`waitingAccounts`), which every page already reads, for a session the console would let in: not a company session, not one that still owes its
  second step. No route.
- A decision made in the console reads it again at once. An account that comes to wait is counted when the console's page
  is changed, once the answer held is older than what is fresh.

**The list's rows** hold what can be done to an account at the row's end, and under the person on a phone.

**Cost of reversing.** The letters are one module and three calls; the count one optional field and one component.
