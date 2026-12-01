/**
 * How a typed name finds a person in the Projects screens: the comment's `@` and the assignee picker ask the same, so `ış`, `IŞ`
 * and `is` find Işıl in both. Turkish case first (`ça` is Çağla, `İ` is `i`), then marks folded and the dotless `ı` as `i`.
 */
import type { User } from '@purlay/types';

/** A name as a search compares it: no case, no marks, Turkish dotless and dotted i alike. */
export const foldName = (name: string): string =>
  name.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

/** No match. */
export const NO_MATCH = -1;

/**
 * How well a person matches what was typed, best first (0): a name starting with it as typed, then one starting with it once
 * marks are folded, then a later word of the name or the username starting with it, then a name or username only holding it;
 * `NO_MATCH` otherwise.
 */
export const personMatchRank = (
  person: Pick<User, 'displayName' | 'username'>,
  typed: string,
): number => {
  const exact = typed.toLocaleLowerCase('tr');
  const folded = foldName(typed);
  const name = person.displayName;
  const foldedName = foldName(name);
  const username = foldName(person.username);
  if (name.toLocaleLowerCase('tr').startsWith(exact)) return 0;
  if (foldedName.startsWith(folded)) return 1;
  if (
    foldedName.split(/\s+/u).some((word) => word.startsWith(folded)) ||
    username.startsWith(folded)
  )
    return 2;
  if (foldedName.includes(folded) || username.includes(folded)) return 3;
  return NO_MATCH;
};

/** The people matching what was typed, best match first, each rank keeping the order they came in. */
export const peopleMatching = <Person>(
  people: readonly Person[],
  typed: string,
  userOf: (person: Person) => Pick<User, 'displayName' | 'username'>,
): readonly Person[] =>
  people
    .map((person, at) => ({ person, at, rank: personMatchRank(userOf(person), typed) }))
    .filter((each) => each.rank !== NO_MATCH)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map((each) => each.person);
