# D-517. How the server sends mail or signs people in, and who administers it, is changed from a recent sign-in — amends D-179, D-239, D-504

*Amended by D-570: asking for a workspace's deletion from the console is an act of the list.*

**Decided (the maintainer, 2026-12-29).** These settings decide who can reach every account of the server. Changing them asks what
erasing an account (D-139 §5) and choosing a first password (D-481) ask: a sign-in made a short while ago, and not only an open session.

**The rule.**

1. **What asks**: connecting, changing or disconnecting the mail server, single sign-on, GitHub and Google; letting passwords
   sign in where they did not; making somebody an
   administrator; turning off somebody else's two-step verification. `SERVER_CHANGE_SIGN_IN_MINUTES`, fifteen, is how recent.
   Older is `403 REAUTHENTICATION_REQUIRED`, and nothing is changed.
2. **What does not ask**: whatever takes access away or gives it back after that (removing the role, ending sessions, suspending and
   lifting it), because it must not wait; and the settings that open no way in and reach nobody's account. Of the sign-in
   policy only the value that lets passwords in asks, and only where it changes something: turning them off, and the policy's
   other rules, open nothing.
3. **One list.** `ACTS_ASKING_RECENT_SIGN_IN` (`modules/auth/administrator-recent-sign-in.ts`) names the acts. A test goes over every route
   of the administrator and holds for each that it asks, or the reason it does not. **A new route is put in that table in the change
   that adds it**; one that decides how people are reached or let in, or who decides it, asks.
4. **Asked twice.** Before a letter or a call goes out, and again in the transaction that saves, where the session is held in the order
   of `auth/person-locks.ts`, since a try takes time. Where nothing goes out, once,
   in that transaction. A session handed to the native application is as old as the sign-in it came
   from (D-356).
5. **The first setup of a server does not ask.** Its steps are held by the setup's own claim (D-179 §4).
6. **It is said before anything is typed.** `GET /api/me/sign-in` says how many seconds the session's sign-in stays recent
   (`recentSignInSeconds`). Where none are left, a form or a question opens with that and the button to sign in again. When the time
   runs out while somebody types, the form stays as it is, says that signing in clears it, and takes no other try. What is typed is
   never stored to survive the sign-in: it holds secrets.

**Nobody is locked out by it.** An administrator whose only way in is the provider that is to be mended, and does not answer, sets a
password on the server: `bun run admin:reset-password <address>`. It gives one to an account that has none, turns password sign-in on
again (the server is then restarted) and turns two-step verification off. The page names the command where it asks for the sign-in, to
be run before signing out; `docs/CONFIG.md` has the steps.

**An administrator who lost the role** is given it back by another administrator: the server always keeps one. Where none of those left
can sign in or be asked, whoever runs the server names one in the database (`docs/CONFIG.md`, *Recovery when there is no server
administrator*).

**Rejected.** *Asking for the password or a code in the form:* an administrator who comes in through a provider has neither, and there
would be two rules for one question. *Asking for every setting:* a question that comes at each change is answered without being read.
*Asking for the acts that take access away:* they are used when there is no time.

**Cost of reversing.** The check, the list and the notice go; the field of the answer is optional. No migration.
