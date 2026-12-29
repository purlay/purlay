# D-518. What a fill alone tells keeps an edge in forced colours

**Decided (#2785).** A Windows contrast theme drops fills, and whatever a fill alone told is then told by nothing. Measured in
Chromium under forced colours, each row photographed with and without the keys on it: the command palette, the composer's
emoji and commands, the pickers drawn as a menu is and the find of Add link showed the same pixels either way; a chosen radio's
dot was painted black on black; Members | Guests and an emoji already given looked like their neighbours. The menus did not
need anything: a menu's item is focused, and the focus ring stays.

**What changed.** All of it inside `@media (forced-colors: active)`, so nothing else looks different (`index.css`).

1. A row of a list that the keys or the pointer stand on says so with `data-highlighted`, as a menu's item already does, and
   takes `reached-forced`: the inward edge of 2px in `Highlight`. `aria-selected` keeps saying what each picker had it say.
2. What is chosen or pressed takes `chosen-forced` (#2031): the list filter and the emoji grid's tiles joined it.
3. A mark that is a fill takes `mark-forced`: the radio's dot joined it.

**Rejected.** *One selector for every `role="option"` and `aria-selected`:* in the Projects pickers `aria-selected` says what
the item holds, not where the keys are. *The focus ring on the row:* the focus stays in the field. *A ring on every menu item
too:* they have one.

**Cost of reversing.** Removing one utility and three class names.
