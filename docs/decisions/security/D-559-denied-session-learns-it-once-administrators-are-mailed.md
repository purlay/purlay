# D-559. A session ended by a denial learns that once, and administrators are mailed that accounts wait — amends D-278

**Decided (2026-12-31, #2529).** With approval on, nobody told an administrator that an account waited: three waited
on a server with working mail. A denial ended the person's sessions, so the page that had waited went to sign-in without a word.

**What changed.**

1. **The session that a denial ends is told once.** In the denial's transaction each of the person's sessions leaves a one-time
   row in `verifications`, under the digest of its token and until it would have expired. `GET /api/admission`, asked with that
   session's cookie, signed by this server, takes the row and answers `denied` with the day. Asked again it answers as to nobody. A `HEAD`
   takes nothing, since it has no body to say it in. The page keeps the answer until somebody is signed in or it leaves the page.
2. **It opens nothing else.** The session's row is deleted as before. No reader of a session looks in `verifications`, and only this
   one route asks there. A test puts the cookie to every route the server has, before the answer and after, and each answers
   as it answers nobody.
3. **Nobody else learns of a denial.** A session that ended otherwise left no row; a token without this server's signature is not looked
   up; sign-in answers a denied address as it answers any other. A person approved since is told nothing.
4. **Administrators are mailed that accounts wait** (`mail:waiting`, every quarter hour): one letter to each, at most one an hour, with
   everybody who came since the one before and still waits, ten by name and the rest counted. On until an administrator turns
   it off for themselves, on the Users page. To those alone who may sign in now and whose address is proved; to
   another the page says why none comes, in place of the choice.
5. **Marked before it is sent**, under the administrator's row (`users.waiting_letter_at`): two nodes send one letter. A relay that
   refuses, or is never reached, puts the mark back, and the next run tries again under the same `Message-ID`, as in D-297. A connection
   that ends or falls silent once it was set up may have done so after the relay took the letter: the mark stays, so that the hour holds, and
   where the letter was not taken its people are in no other. The console shows them, and the log says that it was not sent again. An account is left out for its first minute, so that one made as a letter
   went is in the next.

**Rejected.** *Keeping the session's row, marked as denied*: every reader of a session would have to know the mark, and one that did not
would let the person in. *Telling at sign-in*: a stranger who typed the address would learn it too. *The answer for as long as the cookie
lives*: a copied cookie would go on answering. *A table of its own*: `verifications` already holds rows that are read once, is
swept hourly and is part of an erasure. *A letter for each account*: a hundred sign-ups would be a hundred letters. *Sending again after any failure*, as D-297 does: a relay
that takes letters and answers too late would send one every quarter hour, and here no person's own message is lost with one. *Marking after the
sending*: two nodes would both send; a node that ends between the mark and the letter loses that one letter, and the console still
shows who waits.

**What it leaves.** An account that was suspended when its letter was due is in no later letter once the suspension is lifted: nothing
says when it was, and the console shows that it waits.

**Cost of reversing.** The rows need no clearing: they lapse. The letters end with the job; the three columns of migration 0144 can stay.
