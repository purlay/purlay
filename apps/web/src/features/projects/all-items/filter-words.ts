/**
 * What the filter's chips say (#2386): each of the five facts by what holds it, and how many conditions there are beyond them,
 * so that no chip reads "all" while something keeps items out. Pure.
 */
import { askedWords, questionOf, type FilterChoices, type Saying } from '../views/filter-choices';
import type { ListClauses, ListFilter } from '../views/list-filter';

export type ChipFact = 'projects' | 'assignees' | 'priorities' | 'due';

const asks = (clauses: ListClauses, fact: keyof ListClauses): boolean => {
  const clause = clauses[fact];
  return clause !== undefined && !(Array.isArray(clause) && clause.length === 0);
};

export type ChipValue =
  | { readonly kind: 'all' }
  /** Held by "or" sets alone: the chip cannot name one value. */
  | { readonly kind: 'sets' }
  | { readonly kind: 'named'; readonly words: string; readonly more: number };

export const chipValue = (
  filter: ListFilter,
  fact: ChipFact,
  choices: FilterChoices,
  saying: Saying,
): ChipValue => {
  if (!asks(filter, fact))
    return (filter.any ?? []).some((set) => asks(set, fact)) ? { kind: 'sets' } : { kind: 'all' };
  const question = questionOf(fact, filter, choices, saying);
  const [first, ...rest] = question === null ? [] : askedWords(question, saying);
  return first === undefined ? { kind: 'all' } : { kind: 'named', words: first, more: rest.length };
};

/** The conditions no chip names: who made it, the start, the estimate, and the "or" sets as one each. */
export const otherConditions = (filter: ListFilter): number =>
  (['makers', 'start', 'estimate'] as const).filter((fact) => asks(filter, fact)).length +
  (filter.any?.length ?? 0);
