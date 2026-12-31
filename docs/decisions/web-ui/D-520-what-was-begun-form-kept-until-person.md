# D-520. What was begun in a form is kept until the person lets it go

*Amended by D-549: Cancel in New item and New idea lets the draft go too, as in every other form.*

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
   or refused still has them. One that was taken ends what it was made from as it was pressed, whatever shape was sent in the end;
   only what was written since stays. A field put back to its old value over a save that is then refused is no change: it is not sent
   with a later save, over what somebody else wrote since.
4. **Brought back, the form says so** with New idea's line and its Clear (`ui/begun-notice.tsx`). A field whose saved value is another
   one since is named before a save puts the person's in its place, and is read out. What the person's own save made of a field is no
   news to them, on its way or answered. The line stands under the first field that keeps anything, or before the form where what
   comes first is a choice that would push it off a phone's screen. **A window never opens with the focus on its Clear**, where the
   first Enter would let go what has just come back. Clear takes with the words what was said of them, a refusal too. The line is
   read out as it comes and as something new is in it, not as the person enters what it asked for.
5. **A form no frame keeps fresh reads what it edits anew as it opens, and again as Save is pressed, before anything is sent.** A save
   of a project tells no other page. Where a field the person changed is another one since, that is said, nothing is sent, and the next
   Save sends theirs. A reading that fails is said as a refused save is. **A list that is saved whole is laid on the one saved now**
   (`data/laid-list.ts`): what the person added, renamed, moved or removed is theirs, every other row is as it is
   saved, so a type somebody else added stays.
6. **A write the browser's storage refuses** keeps the newest words on the page and takes the older record out, so an older text never
   comes back in their place.
7. **A sign-in link no longer forgets what was begun.** It empties the cache as before; the identity read next forgets the words
   before anybody else's first screen, as after a session that ended by itself. The same person finds theirs.
8. **An act on an idea refused once by a 401** reads the identity again. While the session holds, the act is said as not saved, and an
   Undo as not done; only when it is over does the sign-in screen speak for it.
9. **A form for something new uses `begunDraft` and `useBegunDraft`** (`apps/web/src/data/use-begun-draft.ts`). What is made has one
   id from its first word on, kept with the words, so a try again after a lost answer makes it once, from a form opened again too. Once
   it is made, what it was made from is ended, and words written since the press begin the next one under an id of its own. A choice
   alone (a kind, a template) or blanks are no draft. **Where an earlier press had made it, the answer is what that one asked for:**
   that is said, and what was written since is kept (a view's name, the sub-items of an idea turned into work). A project's request
   takes that id as the others do (#2830), so nothing has to be looked for before it is asked again. So does an item's (#2850): sent
   again as it was, it is made once. In an add line other words are the next item, under an id of its own; in New item's window they
   are the same item's: the one made then is opened and said, and what was changed since stays New item's draft.
   **New item keeps with its words what became of the ones sent**, in the window and in its draft alike, by one set of rules
   (`new-item-making.ts`), held to every order of presses and answers by a walk through random ones (`new-item-walk.test.ts`). An id
   is of one making. It goes when the outcome is known, or when the person lets those words go: emptied and closed, or cleared.
   Another project or another template lets nothing go: the next press asks first what became of it. An id taken by one in the trash
   is changed there, so the next press knows it; one another press was told of is not made anew, though it was binned since. A title
   typed after a press is the next item's, the same words too. A title refused meanwhile waits behind it, is said by name, and is in
   the window once the next one is made, with all that was chosen for it and a line that it is the one not added. Clear while Create
   waits takes the words in sight; the item on its way is there again if it is refused. What was changed in the title or the
   description stays a draft; a project, a priority or a date alone does not, as it is chosen on the item, which is opened: kept, it
   would be the same item a second time. An item somebody moved since is said with the project it is in.
   An item in the trash keeps its id taken, and is refused as any other's: the page asks at once again under a new one, as the
   person asks for the item. A project has no trash, so a deleted one's id is free.
   **Items and projects are listed by their ids, so one from the future is refused** where it is about to be made: Chat's five seconds
   (D-33), and no bound behind, as a window begun this morning has had its id since then. The page makes its ids by the server's time,
   which it knows from the `Date` of every answer (`apps/web/src/data/server-time.ts`), so a computer whose clock is a day ahead makes
   them too. While a release goes out, a new page that meets a server of the one before is refused an item (`400` on `id`) until that
   server is replaced; it was so for a project's id, and is taken as it is.
10. **A choice that gives somebody a right never comes back by itself**, for it could be sent unseen days later: a new project's lead
    and who sees a new view are chosen again. The notice names what is to be chosen again, where one had been.
    The addresses in the invitation forms (Invite people, Settings' Invitations, a guest's invitation) are not kept at all: an
    address there is who is given a right, and it is somebody else's.
11. **A save the server took in part** leaves the words, and what it made is no news. A field's edit is several calls: tried again,
    it sends what is left. An option somebody else removed stays gone, as its values went with it.
12. **A form that connects to another service says of every field what it is** (`features/settings/connection-keeping.ts`), and what may
    be kept is asked of the value: a mail host only where it is a host and nothing more, a port only as a number, an issuer without a
    user, a query or a fragment, a name or an id without an address in it. Such forms are filled by pasting, and a whole address with
    its password goes into any field. A new field does not compile until it is named. **What was typed and not kept is asked for
    again** by name, never a part of it: a password, a key, a mail server's user name (some providers put a token there, and no answer
    shows it), an address pasted whole. An address that is not read whole leaves nothing in the fields, or the start of a password with
    a `/` in it would stand as the port. The leave a directory has to create accounts is a right (10).
    **A form that asks for a link** (a bookmark, a GitHub issue, a runbook, a decision's reference) keeps an ordinary address, and none
    with a user in it, with a password or alone, as a token stands there too (`https://ayse:s3cret@…`, `https://token@…`), whichever
    field it was pasted in (`data/address-with-password.ts`), and with a `/` in the password too, unless it begins as a port does
    (`3000/`), which is a page's address. Only a whole address counts, or a note would be lost for an e-mail address
    in it. **A token in the query of such an address, or typed as the name a webhook posts as, does stay**, in the memory of that tab
    alone and for the same person, and is gone with a reload or a sign-out: accepted, as an ordinary address has a query too.
13. **A server's connection is saved whole**, so its words are held with the state they were begun over, as the settings' answer shows
    it: where that is another by then, nothing is tried until Save is pressed again, whichever field it was, also when the form was
    left between. The mail server's own address is named so, though no field shows it. What the person's own save made of it is no news
    to them, and once their save is found to have been taken after a lost answer it is done and not sent again. Two things cannot be
    told, as no answer shows them: that somebody replaced a password alone, and whether a lost save of a secret alone was taken, so that
    one is sent again. A connection and a directory of a company need no reading before a save: the server refuses one made over an
    older version.

The first forms on it are Edit project, a message's edit and an item template's (D-516). These forms of Projects followed: New
project, New view, New idea, an idea's note and its edit, an idea turned into work, a field made or edited, and the reason of Finish
anyway. An edit of an idea opened from its toast offers the toast again when it is left with words, as nothing else leads back to it.
Settings and Administration came after them: the profile and the name, a workspace's name, the words to forbid, the quiet hours, a
company's domain, sign-in connection and directory, the server's connections and what the server is called. How long messages are
kept is one choice that erases and holds no words, so it opens with what is saved; who may join, roles and policies are not kept
(10). Chat's followed: New channel with its Private tick (without it the channel would be made for everybody), a channel's name and
topic, a channel group, a bookmark, a report, a forward's note, a reminder's time, a thread's question and decision, a GitHub issue
and a link to one, a saved search's name, an incident's runbook link, a repository to hear from, and a webhook without its address,
which often carries a token. The last three connect to another service, so each of their fields is declared (12). Where a forward goes is chosen anew, and so is the tick that lets a private
channel's words out to GitHub (10). **A request for a GitHub issue has one id for one exact body**, kept as it was sent: one GitHub has not
answered, or whose answer was lost, is sent again as it was, whatever the thread says since; other words, or a refusal for good, end
the id, as the server holds it for the first ones. A repository, a responsible person or an answer that is no choice any more is
neither shown nor sent, and is named to be chosen again. A form in a dialog that stays on
the page is a new one at each opening (`ui/per-opening.tsx`), so the answer to an earlier press never closes the one being written
in. New item's window is on it too.

**Rejected.** Asking before a form closes: a question at every Escape, and Back cannot be held. Browser storage for every form: words
about other people's work would lie on a shared machine with nobody having chosen it. Keeping whole forms: a field the person never
touched would undo what somebody else saved meanwhile. A list of fields not to keep: a secret added later would be kept by default. A
new frame for a saved project: the reading before a save is needed with it too, as a frame can be late or lost.

**Known limits.** Somebody else's save in the moment between the reading and the save itself is not seen: the contract carries no
version of a project to refuse it by. The words of an edit whose message is deleted meanwhile have no place to come back to. Cancel in New idea and New item still keeps the draft, as it did. A message's hint still says that Esc cancels, though
the words wait. If another person opens a sign-in link and stops at their second step, words in the browser's storage stay unread there
until an identity is read. The composer's drafts, an item's description and the weekly review keep ways of their own.

**Cost of reversing.** One pull request: the two forms hold their fields in state again, and the older stores their own maps. Records in
the browser are as they were, and no contract changes.
