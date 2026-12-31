# D-82. The client notices a dead socket, stops retrying a refusal, ignores what it does not know, and does not trust a cursor past an unfinished replay

D-76 made reconnecting polite. Four ways the client still failed to come back, or came back wrong
(#239).

**Decided: a heartbeat, with any frame counting as proof of life.** After `PING_AFTER_IDLE_MS`
(25 s) of silence the client sends `PING`; with no frame of any kind within `PONG_DEADLINE_MS` (15 s)
it closes the socket and reconnects *without waiting for the `close` event* — a half-open socket's
may be minutes away, and the late one is ignored by the generation. A busy connection is never
pinged. The first `PING` leaves as the socket opens, and its `PONG` (matched by `refId`) feeds the
server clock (D-33); a sample whose round trip is negative, because the local clock stepped back, is
skipped and measured again at the next `PING`. The real clock is read in
`apps/web/src/system-clock.ts` and nowhere else in the client.

**Decided: refusal and outage are told apart by asking.** The browser hides a handshake's status, so a
401 and a dead server both read as close code 1006. After `CHECK_SESSION_AFTER_FAILURES` (3)
consecutive attempts that never reached `open`, the client calls an injected `checkSession()`
(`GET /api/me`, written where the client is assembled) while the retry timer keeps running. `ended`
means a 401 or an identity response for a different account; the latter ends the old connection
and rereads identity rather than signing the new account out. A network error, a 5xx, a rejected check
or its 30-second diagnostic deadline means `unknown`, and retrying goes on. An outage never means a
sign-out. Each active check owns its AbortController and deadline. Successful socket open, stop or
session end releases the owner before aborting the real HTTP fetch/body. Timeout releases the slot
even when an adapter ignores abort; an obsolete completion cannot end a new connection or release a
replacement check. A completed check cancels its deadline without later aborting the completed
request. One check is in flight at a time.

**Decided: an event the contract does not define is ignored, and still proves the peer is alive.**
`parseServerMessage` replaces `parseServerFrame` with three outcomes: a frame, an `unknown` event
(an object with a string `event` the contract lacks) and `malformed`. A known event with the wrong data
stays malformed and ends the connection, so validation of what the client does understand is not
weakened. Without this a rolling deploy that adds an event makes every older client loop
close-and-reconnect.

**Decided: the cursor is withheld while a replay's continuation is owed.** The cursor advances on any
live frame, and that is unsafe in one case: a replay was one page, a live frame moves the cursor
past the rest, and the socket drops again — the next `SUBSCRIBE` skips the gap silently. The
connection records each channel's `nextCursor` from the `ACK` as pending and ignores live frames
above it for the cursor (still delivering them) until the store calls `continuationDone(channelId,
from)` with the cursor the continuation started from. A mismatching `from` is ignored, so an old
continuation cannot release a newer replay's. Pages the store `observe`s meanwhile advance the
cursor, being contiguous. Each connection discards what the last one owed.

**Decided: `ended` is a state `start()` leaves.** Signing in again is how a session comes back, and
the watched channels and cursors are still what to resume from. Entering `ended` forgets the failures,
so the first retry after it is the shortest delay, not the cap earned by the last session.

**Rejected — waiting for the browser's `close` event after a missed deadline:** that is the bug.
**Rejected — a `PING` on a fixed interval regardless of traffic:** it spends frames, and rate-limit
tokens (§5.5), on connections already proving themselves. **Rejected — ending on the first 1006:** a
restart or a Wi-Fi change is a 1006. **Rejected — checking the session before the third failure:**
every blip would cost a request. **Rejected — one global "unfinished replay" flag:** a hundred
channels, one of them a page behind, would freeze every cursor. **Rejected — dropping live frames
while a continuation is owed:** the user would see messages arrive late for no reason; only the
cursor needs withholding. **Rejected — relaxing `parseServerFrame` to let unknown events through:**
the same function would then let a known event with garbage data through as well.

**Reversibility:** free for the numbers. The `parseServerMessage` rename is a contract change inside
the monorepo, with one caller.

**Amended 2026-10-09 — a large subscription is paced.** A second-round audit drove the real client
against the real server: 2,500 watched channels (25 chunks) got 20 acknowledgements and five
`RATE_LIMITED` errors nothing retried; 3,500 (35 chunks) got a close with `TOO_BUSY` (D-84) on every
attempt, so the client looped for good. All chunks left in one synchronous burst.
**Decided: one `SUBSCRIBE` in flight; the next leaves when the last is acknowledged** (matched by
`refId`). A `RATE_LIMITED` or `DATABASE_UNAVAILABLE` answer to a chunk sends it again, with the channels
still watched, after the reconnect ladder's wait (reset by any acknowledgement); any other error moves
on, because waiting will not change it. A close with `TOO_BUSY` starts the reconnect wait at
`TOO_BUSY_BACKOFF_STEP` (4–8 s), never lower than the failures already counted. Cursors are read when a
chunk leaves, and a chunk is dropped if its channel was unwatched while it waited. **Rejected — a
fixed number in flight, or a fixed gap between chunks:** either needs the server's budget (10 a second,
burst 20, `FRAME_QUEUE_MAX` 32), which lives in `apps/api` and may change; waiting for the answer is
correct at any budget and costs one round trip a chunk. **Rejected — importing the budget into the
contract:** a client written against today's number is wrong the day it changes. **Rejected — only
retrying `RATE_LIMITED`:** pacing alone cannot honour a budget that refills with time, and the
fix for the close is to not cause it. Sustained pacing faster than the budget is still answered
`RATE_LIMITED`; the retry is what makes that safe.

**Amended 2026-12-28 (#2628): a send without an answer in three seconds goes once more over HTTP.** The heartbeat
finds a silent socket after 25 to 40 s and reconnects, but a send that had already timed out was left to the
person's Retry: a dead socket, a lost frame or a lost answer showed *Failed to send* for good, the last one over a
message that was stored. **Decided:** when `ACK_DEADLINE_MS` is out the row says it failed, as before, and the
same id is sent once by HTTP behind it. The server keeps one message whichever arrives first, also when both are
in its transactions at once (D-8, D-33); the answer of either door settles the row.

**One rule says who has a send: it has one carrier, and the newest takes it over.** The carrier is the socket for its
three seconds, then a request over HTTP. To take over is to let go of the one before (its request is aborted), and to
settle the row lets go of the last. A request may hang for the 30 s of a write (#604) on a network that is dead, so
nothing waits for it:

| What happens while the send has no answer | Who has it then |
|---|---|
| Three seconds without an answer on the socket | HTTP, when its turn comes |
| The answer of either door, a refusal too | nobody; the row says it |
| A new socket opens, the request hanging, waiting or ended without a server | the new socket |
| **Retry**, the same | the socket if it is open, at once; else HTTP |
| **Delete** | nobody. What the server had already read is stored and shows, as a sent frame did before |
| HTTP finds no server | nobody until a socket opens. The row promises that only when none is open |
| Known to be offline | nobody until a socket opens; nothing is asked |
| A reload | nobody; Retry, as before (D-8) |

**One at a time.** The requests of a client leave in order, each after the last has ended, as the socket's frames are
handled; one whose send was answered before its turn is not made. All at once, 25 sends to a workspace that stood still
took the connections of everybody else's reads.

**Too old is not yet "not stored".** The server looks at an id's age as it begins on a copy, so one begun in time may be
stored after the id is refused as `INVALID_MESSAGE_ID`, and a fresh id beside it would be the message twice. The fresh id
is taken only `MESSAGE_SEND_LIFE_MS` (30 s) after the id aged out: at chat's deadline of 20 s (D-270) the server gives a
send up on either door, asks the database to cancel it and sends nothing more for it but a `rollback` (#2661). What is left is a
`commit` already on its way as the deadline passed, which the margin allows for. Until then the send waits and asks under the same id. One that waited out an outage of 60 to
90 s may so arrive up to 30 s later.

**The tabs of a browser agree on the fresh id (2026-12-31, #2660).** Every tab opened while a message waits holds it. Under
one id that is harmless (D-8); each taking a fresh id for itself made as many messages. The first tab to need one now writes
in the browser's storage which id came after which, and the others take that one, reading and writing being one step under a
lock of the browser's (Web Locks). Every tab still sends, so one that is closed leaves nothing unsent. An id another tab took
goes over HTTP, whose answer settles the row whether its echo came before or not. If that id has aged too it was perhaps never
sent: it is asked for once, and the next one is agreed on in the same way. Without the lock API, or when the lock is not
given in three seconds, a tab does without it: the message is sent, and only two tabs that ask in the same instant
may differ. What is written is one person's, the newest two hundred, and goes at a sign-out. **Rejected:** one tab that sends for
all, since the others cannot tell a tab that is slow from one that is gone; a fresh id worked out from the old one, since it
carries the time, and two tabs refused at different times would work out two.

**What waits is kept message by message (2026-12-31, #3080).** The messages that wait were one list in the browser's storage, and
each tab wrote the whole of it from what it held itself, at every message that arrived. A tab that held nothing so took away
what a closed one had kept. Each message now has an entry of its own (`purlay.pending.<person>.<message>`). A tab writes the
entry of a message it begins to send, and removes that of one it sent, deleted or heard that the server has; it touches no
other, but for the oldest past the bound of fifty, which holds for all tabs together. One that only failed is not written
again, since another tab may have deleted it meanwhile. An older page's list is read and split at the next load.
**Rejected:** the one list read again under a lock before each write, since a browser without the lock API would still lose
messages; one tab told by another what it holds, since a closed tab tells nothing.

**A waiting message is sent only by the account that wrote it.** A browser's tabs share one cookie, so a tab may hold what
one person wrote when another has signed in since. The client cannot rule it out: whatever it checks, it checks before the
cookie leaves. So a send says whose it is, and the server refuses it with `UNAUTHENTICATED` when the session of that same
request is somebody else's: a header over HTTP (`PERSON_HEADER`), a query on the socket's address (`SOCKET_PERSON_PARAM`),
which holds for its frames as a socket's identity is fixed when it opens. Refused, the page asks who is signed in and is
theirs. Neither is a field of the body or a frame, which refuse what they do not know: a new client beside an older server
would have every send refused. **What stays:** an older server takes no notice of either. The unsent message itself goes when its writer signs out or
another person signs in there (#694); when the session merely ended and the same person returns, it is there with **Retry**.

**Every change a page makes for a signed-in person says it too (#2668)**, not only a message: a schedule, a file, a
reaction, an edit, a setting. A client belongs to one person for life: it is made for the person in the tab's own session
query, never storage's, which the tabs share, and puts their name on whatever is not a read. The next person on the page
gets another client and every screen anew, so what began before them (a change of many items, a delete waiting for its
Undo, a retry) goes on naming the one who began it, and is refused. A page that knows nobody yet names nobody, as the
setup wizard does, whose server has no accounts. A run of many stops at the first `401` and says what was done and what
was not; a delete still held for its Undo is given up, its view back. **What the page keeps of a person outside the query
cache** (notices, what was read out, words begun, where a module was left) goes by one rule, whichever way they leave, by signing out or because
another account signed in: `lib/page-person.ts` forgets it all, and work of theirs that ends later shows nothing (#694). A
session that only ended keeps it for the same person. The server asks where a session is required
(`requireSessionFromHeaders`) and where its administrator is (`requireServerAdmin`, whose answer stays its one `404`). A
read names nobody: it changes nothing, and the session's own read must answer whoever is signed in. Signing out ends the
session the cookie names, whatever page asked: a refusal would leave the browser signed in. A refused change counts
against a write limit of its own, not the signed-in person's. The sign-in library's own routes (`/auth/change-password`,
the second step) do not ask, and want the account's password or code. **Rejected — naming it at each endpoint:** a new one
would be forgotten. **Rejected — reading the name as each request leaves:** the rest of a run would be written under the
next person's name.

The heartbeat's own times stay, and so does the server: a repeated id is still told to the room again, which repairs a lost
event (D-88), and readers keep one message for an id. **Rejected — a longer *Sending*:** the person would wait longer to
learn the same. **Rejected — closing the socket on an unanswered send:** a server that is only slow would be met with every
client reconnecting. **Rejected — asking until answered:** a server that stands still would get more to do the longer it
stands. **Rejected — Retry joining the request that is out:** on a dead network it showed *Sending* and sent nothing.
