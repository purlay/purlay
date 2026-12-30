# D-533. The server writes to a person in the language their page shows — amends D-126

**Decided (2026-12-30: the builder's choice, within the owner's order to drive every account flow and mend what is wrong; issue
#2941).** D-126 §3 had the client say the language when a person turned notifications on, and when they changed it with
notifications on. Letters came later and read the same `users.locale`. Somebody who never turned notifications on was `en` for
good: driven on a real server, a person whose every page was Turkish had the letters about their password and their second step
in English.

**What changed.**

- `GET /api/me` says which language the server holds (`locale`, optional: an older server leaves it out).
- Every signed-in page compares it with the one it shows, chosen or taken from the browser (D-41), and tells the server when
  they differ (`PUT /api/me/locale`, `features/session/told-language.ts`). Nothing is sent while they agree, which is nearly
  every load.
- Changes go one at a time in the order made. One made offline waits for the network. One the server refuses is not said to the
  person: the page reads as they chose, and the next load tells it again.
- The notifications' own copy of this is gone: turning them on still says the language with the device, and a change is this
  part's alone.
- A person held back until their second step is on (D-239) is not asked for it, since every other change is refused them until
  then: a letter sent meanwhile is in the language the server had.

**Rejected.**

- **Reading `Accept-Language` on each request:** it is the browser's list and not what the person chose here, and it makes every
  read a possible write.
- **Remembering in the browser what was told:** a second record of the same fact, wrong as soon as another device tells another.
- **A setting of its own for letters:** one more choice to make, for a person who has already chosen the language.

**Known cost.** A person who reads one device in Turkish and another in English is written to in the language of the page
they opened last.

**Cost of reversing.** Remove the hook and the field, and put the change back beside the notifications' switch. Nothing stored changes shape.
