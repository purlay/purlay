# D-546. Signing in again for a protected act returns to the page it was asked on — builds on D-517, D-138, D-191

**Decided (2026-12-31, issue #3006).** The button that asks for a newer sign-in (D-517, D-139 §5, D-481, D-507) signed the person out,
and after signing in they were in the chat: the console or settings page had to be found by hand (#3006).

**What changed.**

1. **What is kept.** That button keeps the page's path, the person's id and which act was asked, in the tab's `sessionStorage`, written
   just before signing out. Nothing typed is kept (D-517 §6), no query and no fragment. Any other sign-out, and a refused one, keeps
   nothing.
2. **What is returned to.** Only a page of this app: the path must be spelled exactly as the router spells the route it matches, with no
   dot segment. It is never read from the address.
3. **Who.** Only the same person. Whoever signs in next, the record is forgotten once it has been read: it is used once.
4. **The order at the front door.** An invitation in hand and a native application waiting come first (D-115, D-191); then this page;
   then the first workspace. A sign-in made for a named workspace goes there.
5. **Nothing is done on return.** No dialog opens and no request is sent. The page says once that nothing was done yet and how long the
   new sign-in serves; the person presses the button again. The sentence is put away when something is done.

A provider's sign-in leaves the page and comes back in the same tab, so the record is there. **A mailed link opened in another tab does
not return**: the other tab has no record, and lands where a sign-in lands.

The first-password page reached by a letter is not returned to: its token is gone from the address. The native sign-in keeps its own
pair (D-191).

**Rejected.** *A `returnTo` in the address:* a link somebody else makes would choose where a person lands. *Keeping it on the server:*
a row and a clean-up for something that lasts one sign-in. *`localStorage`:* it would outlive the tab and follow into another one.
*Asking for the password in the question:* D-517 rejected it. *Opening the question again on return:* an act on somebody's account would
stand one press away without the person having asked for it.

**Cost of reversing.** The record, the notice and the words go. No migration and no server change.
