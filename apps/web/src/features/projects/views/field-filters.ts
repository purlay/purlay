/**
 * More filters' clauses on a project's own fields in the address (D-457, F6): one parameter for them all, so the view's state keeps
 * its fixed set of parameters, each clause a field's id, a letter for what it asks and its values.
 *
 *   field=<id>.o.<option>~none,<id>.p.<person>~none,<id>.t.1,<id>.e.0,<id>.n.10~2500.5,<id>.d.past~this_week~none
 *
 * `o` options (`none`: no value), `p` people (`none`: nobody), `t` ticked or not, `e` empty or filled, `n` a number's least and
 * greatest (either left blank), `d` quick ranges of days. Written in one canonical form (clauses by field, values sorted), so the
 * same filter is the same address. A clause that is not one (a mistyped link, a field twice, bounds the wrong way round) is not
 * read; whether its field is still the project's is the screen's to read (`known-fields.ts`).
 */
import {
  FIELD_NUMBER_MAX,
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
  SAVED_VIEW_ASSIGNEES_MAX,
  fieldRangeReversed,
  type DateRange,
  type FieldClause,
} from '@purlay/types';

/** The ranges of days More filters offers on a date field: today and next week are the contract's (D-542), not offered yet. */
export const OFFERED_DATE_RANGES = [
  'past',
  'this_week',
  'this_month',
] as const satisfies readonly DateRange[];
export type OfferedDateRange = (typeof OFFERED_DATE_RANGES)[number];
export const isOfferedRange = (value: string): value is OfferedDateRange =>
  (OFFERED_DATE_RANGES as readonly string[]).includes(value);

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLAUSES = ',';
const PARTS = '.';
const VALUES = '~';
/** No value: an option or a day not set, nobody. */
const NONE = 'none';
const YES = '1';
const NO = '0';

const sortedText = (values: readonly string[]): string => values.toSorted().join(VALUES);

/** A list of ids, `null` for none, as the address writes it. */
const idsWord = (ids: readonly (string | null)[]): string =>
  sortedText(ids.map((id) => id ?? NONE));

const numberWord = (bound: number | undefined): string =>
  bound === undefined ? '' : String(bound);

const clauseWord = (clause: FieldClause): string => {
  const head = `${clause.field}${PARTS}`;
  if ('options' in clause) return `${head}o${PARTS}${idsWord(clause.options)}`;
  if ('people' in clause) return `${head}p${PARTS}${idsWord(clause.people)}`;
  if ('ticked' in clause) return `${head}t${PARTS}${clause.ticked ? YES : NO}`;
  if ('empty' in clause) return `${head}e${PARTS}${clause.empty ? YES : NO}`;
  if ('dates' in clause) return `${head}d${PARTS}${idsWord(clause.dates)}`;
  return `${head}n${PARTS}${numberWord(clause.atLeast)}${VALUES}${numberWord(clause.atMost)}`;
};

/** The clauses as the address writes them, `null` for none. */
export const fieldFilterAddress = (clauses: readonly FieldClause[] | undefined): string | null =>
  clauses === undefined || clauses.length === 0
    ? null
    : clauses
        .toSorted((a, b) => (a.field < b.field ? -1 : a.field > b.field ? 1 : 0))
        .map(clauseWord)
        .join(CLAUSES);

/**
 * Values each once, `none` read as `null`; one that is not an id, or more than a saved view's clause holds (`most`), reads as no
 * clause, so a clause from the address is always one the schema takes. The whole definition may still be past its bound in
 * octets: Save refuses that with its reason (`definitionFits`).
 */
const idsIn = (written: string, most: number): (string | null)[] | null => {
  const values = [...new Set(written.split(VALUES))];
  if (values.length > most || values.some((value) => value !== NONE && !ID.test(value)))
    return null;
  return values.map((value) => (value === NONE ? null : value));
};

const datesIn = (written: string): (OfferedDateRange | null)[] | null => {
  const dates: (OfferedDateRange | null)[] = [];
  for (const value of new Set(written.split(VALUES))) {
    if (value === NONE) dates.push(null);
    else if (isOfferedRange(value)) dates.push(value);
    else return null;
  }
  return dates;
};

/** A bound as written: blank for none, else a finite number within a field's bounds; `false` for one that is not. */
const boundIn = (written: string | undefined): number | undefined | false => {
  if (written === undefined || written === '') return undefined;
  const number = Number(written);
  return Number.isFinite(number) && Math.abs(number) <= FIELD_NUMBER_MAX ? number : false;
};

const yesNo = (written: string): boolean | null =>
  written === YES ? true : written === NO ? false : null;

/** One clause as written, or none for one that is not. */
const clauseIn = (part: string): FieldClause | null => {
  const [field = '', letter = '', ...rest] = part.split(PARTS);
  const written = rest.join(PARTS);
  if (!ID.test(field) || written === '') return null;
  switch (letter) {
    case 'o': {
      // Every option of a field, and none.
      const options = idsIn(written, FIELD_OPTIONS_MAX + 1);
      return options === null ? null : { field, options };
    }
    case 'p': {
      const people = idsIn(written, SAVED_VIEW_ASSIGNEES_MAX);
      return people === null ? null : { field, people };
    }
    case 't': {
      const ticked = yesNo(written);
      return ticked === null ? null : { field, ticked };
    }
    case 'e': {
      const empty = yesNo(written);
      return empty === null ? null : { field, empty };
    }
    case 'd': {
      const dates = datesIn(written);
      return dates === null ? null : { field, dates };
    }
    case 'n': {
      const [least, most, ...more] = written.split(VALUES);
      const atLeast = boundIn(least);
      const atMost = boundIn(most);
      if (more.length > 0 || atLeast === false || atMost === false) return null;
      if (atLeast === undefined && atMost === undefined) return null;
      const clause: FieldClause = {
        field,
        ...(atLeast === undefined ? {} : { atLeast }),
        ...(atMost === undefined ? {} : { atMost }),
      };
      return fieldRangeReversed(clause) ? null : clause;
    }
    default:
      return null;
  }
};

/** The clauses an address asks for: each read on its own, a field's first clause standing, at most a project's fields' count. */
export const fieldFilterIn = (written: string | null): readonly FieldClause[] => {
  if (written === null || written === '') return [];
  const clauses: FieldClause[] = [];
  for (const part of written.split(CLAUSES)) {
    const clause = clauseIn(part);
    if (clause === null || clauses.some((each) => each.field === clause.field)) continue;
    clauses.push(clause);
    if (clauses.length === FIELDS_PER_PROJECT_MAX) break;
  }
  return clauses;
};
