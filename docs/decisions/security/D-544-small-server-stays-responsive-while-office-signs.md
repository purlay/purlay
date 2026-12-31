# D-544. A small server stays responsive while an office signs in — amends D-81, D-138, D-179, D-231, D-236, D-363

*Amended by D-551: a full line says that it is full (point 3).*

**Decided (the owner, 2026-12-31; #3058).** An office shares one address, and on a Monday morning it signs in together. A limit meant for
one person should count a person, and a limit for an address should leave room for everybody behind it. A password's hash is slow on
purpose, so how many are weighed at once is what keeps a small server answering everybody else meanwhile.

**What changed.**

1. **A person is an address and a network**: ten wrong passwords in fifteen minutes, as D-179 §4 has it. A network, an IPv4 address or an
   IPv6 /64, made of the client's address once, at the edge (`limitKeyFor`), may send a hundred wrong ones in the same time, whatever the addresses. An address is still never counted alone, for the
   reason D-179 §4 gives, and a right password gives back its own attempt and nothing else.
2. **Two passwords at once in a process** (`PASSWORDS_AT_ONCE`, `modules/auth/password-turns.ts`). The rest wait their turn, before anything is
   counted for them and before their transaction is open. Networks take turns: after one password the next network goes, so somebody
   alone is weighed soon however many wait from an office. Every request that weighs or makes a password takes one turn: a sign-in, a
   change, the second step begun, turned off or given new backup codes, a reset, a first password, an administrator's link, and the
   removal of a provider. The setup makes its one administrator once in a
   server's life, so it takes none. The operator's command is a process of its own, so it takes none either.
3. **The line is bounded**: a hundred of one network, four hundred in all, fifteen seconds. Past any of them the answer is
   `429 RATE_LIMITED` with `Retry-After`. Whoever has no attempt left is told so before they wait and takes no place. Whoever hangs up leaves
   the line and is neither counted nor weighed. A server that stops lets everybody waiting go.
4. **Two-step verification counts the person** (D-236): five wrong codes in one sign-in, ten in a row and then fifteen minutes. Turning it
   on or off and new backup codes count ten wrong passwords and, where a code is asked, ten wrong codes. The library's three requests in
   ten seconds from an address is off on all of them.
5. **Letters**: a network may ask for a hundred sign-in links and a hundred resets an hour. What one address is sent stays: five from one
   network, and twenty links or ten resets from all.
6. **Sign-in traffic in general** (`AUTH_BUDGET`): two hundred requests at once from a network, then two a second.
7. **A known and an unknown address go the same way**: the same line, the same counts, the same statements and the same hash. A test holds
   the statements.

**Rejected.** *An address counted over all networks*, or more room for a network the person has signed in from: the first lets a stranger
keep somebody out, which D-179 §4 refuses, and the second is a second rule for the same count. *Clearing a person's count at a right
password*: whoever guesses from the same network would get ten more each time the person signs in. *One line for everybody, first come
first served*: a single person would wait behind the whole office. *A line in the database or in Redis, over every process*: what is kept
free is one process's own processor, and each process knows that by itself. *More than two at once*: with four, on slow cores, other
requests waited over a second.

**Cost of reversing.** Low: the numbers are constants and the line is one file, called where a password is weighed or made. Nothing is
stored and no contract changed.
