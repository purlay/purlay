# D-524. An item gives its branch name and itself as Markdown

**Decided (the builder's choice within the owner's full authority for #2374, 2026-12-30).** An item could be copied as its key or its link.
Whoever starts work on it typed a branch name by hand, a Turkish title letter by letter, and whoever handed it to a pull request, a
document or an assistant copied the title and the description apart (#2382).

**What changed.**

- **Two item actions after Copy link**, *Copy branch name* and *Copy as Markdown*, in the one list every item menu and ⌘K draw from
  (D-417, D-420). A reader and a guest have them: they change nothing and give only what is on the screen. For one item only.
- **The branch name** is `kmy-7-odeme-ekrani`: the key, then the title's words in plain small letters and digits, a hyphen between them,
  60 characters at most, cut at a word. Letters lose their marks by the rule every search goes by (`searchFold`), and the few
  that are letters of their own are spelt (ß ss, ø o, ł l, æ ae). A title in another script gives the key alone. Every character is
  one git and a shell take as it is, and a key is read in either case (`parseItemKey`).
- **An item in no project has no key**, so neither a branch name nor, in *No project*, a Copy ID: that one copied nothing and
  said so with no word in it.
- **The Markdown** is `# KMY-7 Title`, an empty line, and the description as it is written. The title's marks are escaped, and so
  are a plain description's, or it is given as typed where Markdown cannot say it exactly (D-384). A reference to another item
  (D-391) is given the web address that opens it: the one it is stored with means nothing outside.
- **It is read when it is asked for.** No screen's list holds descriptions. The browser is given a promise within the press, since
  Safari lets nobody write to the clipboard after it; one that takes no promise is given the words once they are there. A read
  that fails copies nothing and says why.

**Rejected.**

- **A submenu "Copy ▸"** (taken after all by D-529, once the menu no longer fitted a window). It would put the key and the link, copied every day, a level deeper, and change a menu people know.
- **The person's name before the key**, or a pattern a workspace sets. Teams differ, and nobody asked; a pattern can be added later.
- **The key in capitals.** The rest is in small letters, and two branches that differ in case alone are one on a Mac's disk.
- **Several items at once.** A branch is of one item, and each description is a read of its own.
- **Keys of their own.** Single letters are few, and ⌘K finds both by name.

**Cost of reversing.** The two entries, `item-words.ts` and `use-copy-item-words.ts` go; nothing is stored or sent.
