# D-509. Two channel names are one by a rule the database holds — amends D-40, D-123; closes #2260

**Decided (the maintainer, on the owner's standing instruction, 2026-12-28).** With `Özet-x` made, `özet-x` was accepted;
the other way round it was refused. The API lowered the asked name in JavaScript, which knows every letter, and compared it
with `lower(name)` in the "C" collation, which lowers ASCII alone. The unique index held the same half rule, so it did not
help either. In v0.21 the client keeps Turkish letters in a name (#2352), and the gap would be met daily.

**What changed.**

1. **One rule, in one place:** the SQL function `purlay_channel_name_key` (migration `0141`). The unique index is built on it,
   and creating, renaming and restoring ask the database by the same expression
   (`features/chat/channels/names.ts`). The API folds no channel name itself.
2. **What it says.** Two names are one when they are the same but for:
   - *composition*: ö as one character, and o with its mark, are one letter (NFC). A name is also stored composed;
   - *case*, in every script, by ICU's root rules: Ö and ö, Ç and ç, ẞ and ß. The Greek final ς is a σ, since their capital
     is one letter;
   - *the four i's*: I, ı, İ and i are one letter. In English `INFO` is `info`; in Turkish `ISPARTA` is `ısparta`. One
     workspace writes both languages, and a name does not say which it is in. For both to hold, I must be i and ı at once, so
     i and ı are one. A rule by the interface's language would let one person make a channel another person reads as taken.
     Search (D-105) and a project's names (D-431) already read the four as one.

   Everything else makes two names: `calisma` and `çalışma`, `strasse` and `straße`, 🚀 and 🚀🚀.
3. **The same on every deployment.** The rule names its collation (`und-x-icu`, through `purlay_fold`) and never the
   database's, as D-40 asks. That holds for letters Unicode has assigned: one a later version adds may fold there and not
   here. **The index is built again** (`REINDEX INDEX CONCURRENTLY idx_channels_unique_name`) when ICU or PostgreSQL is
   upgraded to a version whose folding or normalization differs, and when `purlay_fold` or this function is replaced: an
   expression index keeps the keys it was built with. A pair that the new rule makes stops the rebuild, and is renamed first.
4. **A pair that is there already stays.** The migration renames nobody and cannot fail on one. The oldest of the pair is held
   by the rule; each other one has its name written in `channels.kept_name`, and while it is called exactly that the index
   lets it stand beside the first. Both are read, written to and set up as before. No other channel can take the name in any
   spelling, as long as one of them has it. Renamed, or archived and restored, such a channel is held by the rule like any
   other. Its own name sent back as it stands is no change, one stored with its marks apart too. An archived channel is not part of a pair: it comes back only to a free name, as before (D-232).
5. **The limit is of the composed name.** A few letters have no composed form and NFC writes them longer (U+0958 becomes
   two characters), so a name of 64 may grow past the column's 64, and is refused.
6. **The release before runs on the new schema.** It knows nothing of the column, and the index keeps its name, by which that
   release turns a refusal into `409 CHANNEL_NAME_TAKEN`.

**Measured** (PostgreSQL 18.7, Apple silicon, durability off): on 100 000 channels with 1 000 pairs the migration takes 344 ms
in one transaction, and a read and a write of `channels` beside it waited 341 ms at most. The marking is 214 ms of it and the
index 123 ms. The check is one index lookup, three pages, in a workspace of 10 000 channels.

**Rejected.**

- *Lowering the stored name.* It changes what people see, and a pair would have to be renamed.
- *Renaming the later one of a pair* (`özet-2`). A name is what a workspace finds a channel by, and nobody asked.
- *The key computed by the API into a column*, as a project's names are. The release before would write rows without it, and
  two copies of one rule are what this fault was.
- *A generated column.* It rewrites the table under the lock; the index's expression does not.
- *The index built `CONCURRENTLY`.* A pair made between the marking and the build would fail it. A channel is one row, and
  even a very large server holds its lock for a third of a second.
- *ß as ss, and compatibility forms (NFKC).* `Masse` and `Maße` are two words, and nobody types ﬁ for fi.
- *Dropping invisible characters from the key.* The client makes none, and only a script could; the contract's `name` format is
  the place to refuse them, for every name at once.

**Cost of reversing.** A migration that builds the old index again and drops the column and the function, after a look for
names that only the old rule tells apart as one.
