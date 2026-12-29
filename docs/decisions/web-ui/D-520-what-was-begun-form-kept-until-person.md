# D-520. What was begun in a form is kept until the person lets it go

**Decided 2026-12-29, under the owner's mandate for v0.21 (#2483, with #2400).** A form with something typed in it lost it when the
person left without meaning to: by a toast's Open, a press outside, Escape or Back. Seven places already kept a draft, each by a map or
a storage key of its own, and three of them lost words in rare cases.

**What changed.**

1. **One way to keep begun words** (`apps/web/src/data/begun-words.ts`), by person and by what they are about. On the page by
   default (`begunOnPage`), gone when another person signs in or the person signs out. In the browser's storage only where it already
   was (`begunInBrowser`: a comment on an item, an idea's decision), under the same keys and in the same shape, so a record an
   earlier version wrote is read. New item, New idea, an idea's note and an incident's write-up are on it too.
2. **A form over something saved uses `begunForm` and `useBegunForm`** (`apps/web/src/data/use-begun-form.ts`). It names the fields
   it keeps, and the default is none. **A password, a token, a webhook's secret or a code is never named.** Only a field the person
   changed is kept, with the value it was written over, and only those fields are sent by a save.
3. **Words are let go only when the person asks:** Cancel, Clear, emptying the field, or a save the server took. A save on its way
   or refused still has them.
4. **Brought back, the form says so** with New idea's line and its Clear (`ui/begun-notice.tsx`). A field whose saved value is another
   one since is named before a save puts the person's in its place, and is read out.
5. **A write the browser's storage refuses** keeps the newest words on the page and takes the older record out, so an older text never
   comes back in their place.
6. **A sign-in link no longer forgets what was begun.** It empties the cache as before; the identity read next forgets the words
   before anybody else's first screen, as after a session that ended by itself. The same person finds theirs.
7. **An act on an idea refused once by a 401** reads the identity again. While the session holds, the act is said as not saved; only
   when it is over does the sign-in screen speak for it.

The first forms on it are Edit project and a message's edit. The rest follow in two more changes.

**Rejected.** Asking before a form closes: a question at every Escape, and Back cannot be held. Browser storage for every form: words
about other people's work would lie on a shared machine with nobody having chosen it. Keeping whole forms: a field the person never
touched would undo what somebody else saved meanwhile. A list of fields not to keep: a secret added later would be kept by default.

**Known limits.** Cancel in New idea and New item still keeps the draft, as it did. A message's hint still says that Esc cancels, though
the words wait. If another person opens a sign-in link and stops at their second step, words in the browser's storage stay unread there
until an identity is read. The composer's drafts, an item's description and the weekly review keep ways of their own.

**Cost of reversing.** One pull request: the two forms hold their fields in state again, and the older stores their own maps. Records in
the browser are as they were, and no contract changes.
