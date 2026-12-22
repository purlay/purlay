### Fixed

- **Search** — in a workspace of many messages, a rare or misspelled word no longer takes the search or the find through every older message: a word with three plain letters or digits in a row (a to z, ı and İ among them) is looked for in the word index. Words without, such as `!!!` or one in Cyrillic or Chinese, are searched as before, #2240 (D-105)
