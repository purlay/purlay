# D-534. An account in no workspace has its own page, and a way to sign out — amends D-146

**Decided (2026-12-30: the builder's choice, within the owner's order to drive every account flow and mend what is wrong; issue
#2943).** D-146 put a person's settings inside a workspace (`/w/:slug/settings`). Somebody in none — added by an administrator
and not invited yet, left, removed, or signed up where only some may make a workspace — saw one card, "Ask for an invitation",
and nothing else: no sign-out on a shared computer, no password, second step, sessions, export or erasure. The server
answered all of these already; only the page was missing.

**What changed.**

- The page without a workspace (`/`) ends with two buttons: **Sessions & account** and **Sign out**.
- **`/account`** draws Sessions & account without a workspace: the same cards (`pages/account-cards.tsx`), on the ground the
  other screens without the shell stand on, with the way back above them. What only a workspace has is not there: its company
  identities, writing to GitHub from a thread, and leaving it.
- Nothing else of the settings moves. A company session, which belongs to its workspace, finds nothing at `/account`.

**Rejected.**

- **Moving every personal setting out of the workspace's address:** profile, notifications and the rest are of use only among
  people; it is a change of the whole settings' map, for the owner to decide (#2517 looks at the account as one page).
- **Signing out alone on the card:** a person who left could still not erase their account or end a lost device's session.
- **Redirecting `/account` to a workspace's settings for somebody who has one:** the page is as true for them, and an address
  that opens two places is harder to explain than one that opens one.

**Cost of reversing.** Remove the route, its screen and the two buttons, and fold the cards back into the settings' page.
