/**
 * A project's own fields as its views filter, sort and group by them (D-457, F6). Pure, over the snapshot's compact values (an
 * item's `values` keyed by its field's place, a select's option by its place among the field's options): each reader is built
 * once for a pass or a sort, the field and its options looked up then, never per item or per comparison.
 *
 * - **Sort**: a text, an address and a person's name as the reader's language compares them (`compareTitles`, Turkish İ and ı
 *   in Turkish); a number by value; a day by date; a select by its option's place, the field's own order; a multi-select by its
 *   options in the field's order, compared one by one. An empty value sorts last whichever way the sort runs. A checkbox is never
 *   empty: unticked is "no", before "yes" ascending. A person who has left holds the place their group has: after everyone still
 *   here and before nobody, whichever way the sort runs, each one's items together (#2189).
 * - **Group**: by a select's option, a person, or a checkbox's yes and no; the other kinds are sorted, never grouped (the
 *   owner's decision, 2026-12-22): a multi-select would stand an item in several groups.
 * - **Filter**: each clause any of its values, every clause at once (`fieldsMatcher`); a clause on a field the project no
 *   longer has, or of another kind than its field's, keeps every item (the screen leaves such clauses out first).
 */
import type { SnapshotItem } from './projects';
import { addDays, mondayOf } from './projects-dashboard';
import type { FieldKind, ProjectField, SnapshotFieldValue } from './projects-fields';
import type { DateRange, FieldClause, FieldRef } from './projects-views';

/** The field a reference names: its id, after `f:`. */
export const fieldIdOfRef = (ref: FieldRef): string => ref.slice(2);

/** A field and its place in the project's list, which an item's `values` are keyed by. */
interface Placed {
  readonly field: ProjectField;
  readonly key: string;
}

/** The field an id names among the project's, with its place; none for a field since deleted. */
const placedOf = (fields: readonly ProjectField[], id: string): Placed | undefined => {
  const at = fields.findIndex((field) => field.id === id);
  const field = fields[at];
  return field === undefined ? undefined : { field, key: String(at) };
};

/** The project's field a reference names, or none for one since deleted. */
export const fieldOfRef = (
  fields: readonly ProjectField[],
  ref: FieldRef,
): ProjectField | undefined => placedOf(fields, fieldIdOfRef(ref))?.field;

const valueOf = (item: SnapshotItem, key: string): SnapshotFieldValue | undefined =>
  item.values?.[key];

/** A select's option place, or none for no value or a place the field's options no longer hold. */
const placeIn = (value: SnapshotFieldValue | undefined, count: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count
    ? value
    : null;

/** A multi-select's options in the field's order (their places, sorted), the stale ones left out; none for no option left. */
const placesIn = (
  value: SnapshotFieldValue | undefined,
  count: number,
): readonly number[] | null => {
  if (!Array.isArray(value)) return null;
  const places = value.filter((place) => place >= 0 && place < count).toSorted((a, b) => a - b);
  return places.length === 0 ? null : places;
};

const textIn = (value: SnapshotFieldValue | undefined): string | null =>
  typeof value === 'string' ? value : null;

const numberIn = (value: SnapshotFieldValue | undefined): number | null =>
  typeof value === 'number' ? value : null;

/** One item's key under a field's sort, of the type its comparison reads, or none for an empty value. */
export type FieldSortReader =
  | { readonly by: 'text' | 'person'; readonly read: (item: SnapshotItem) => string | null }
  | { readonly by: 'number'; readonly read: (item: SnapshotItem) => number | null }
  | { readonly by: 'places'; readonly read: (item: SnapshotItem) => readonly number[] | null };

/** Places compared one by one, a shorter list first where one is the start of the other. */
export const comparePlaces = (a: readonly number[], b: readonly number[]): number => {
  const length = Math.min(a.length, b.length);
  for (let at = 0; at < length; at++) {
    const said = (a[at] ?? 0) - (b[at] ?? 0);
    if (said !== 0) return said;
  }
  return a.length - b.length;
};

/**
 * What a field's sort reads of an item, built once for the sort: the field found, a person by id (their name is the sort's to
 * look up), a multi-select's places sorted once an item (kept against its value, which a change replaces). None for a field
 * since deleted: it orders nothing.
 */
export const fieldSortReader = (
  fields: readonly ProjectField[],
  ref: FieldRef,
): FieldSortReader | null => {
  const placed = placedOf(fields, fieldIdOfRef(ref));
  if (placed === undefined) return null;
  const { field, key } = placed;
  switch (field.kind) {
    case 'text':
    case 'url':
    case 'email':
    case 'date':
      return { by: 'text', read: (item) => textIn(valueOf(item, key)) };
    case 'person':
      return { by: 'person', read: (item) => textIn(valueOf(item, key)) };
    case 'number':
      return { by: 'number', read: (item) => numberIn(valueOf(item, key)) };
    case 'checkbox':
      return { by: 'number', read: (item) => (valueOf(item, key) === true ? 1 : 0) };
    case 'select': {
      const count = field.options.length;
      return { by: 'number', read: (item) => placeIn(valueOf(item, key), count) };
    }
    case 'multi_select': {
      const count = field.options.length;
      const sorted = new WeakMap<object, readonly number[] | null>();
      return {
        by: 'places',
        read: (item): readonly number[] | null => {
          const value = valueOf(item, key);
          if (!Array.isArray(value)) return null;
          const known = sorted.get(value);
          if (known !== undefined) return known;
          const places = placesIn(value, count);
          sorted.set(value, places);
          return places;
        },
      };
    }
  }
};

/** Whether two versions of an item hold the same value in every field: what a sort by any field reads. */
export const fieldValuesAlike = (a: SnapshotItem, b: SnapshotItem): boolean => {
  if (a.values === b.values) return true;
  const left = a.values ?? {};
  const right = b.values ?? {};
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => {
    const was = left[key];
    const now = right[key];
    if (Array.isArray(was) && Array.isArray(now))
      return was.length === now.length && was.every((place, at) => place === now[at]);
    return was === now;
  });
};

/** The kinds a List groups by: one value an item, so every item stands in one group (the owner's decision). */
const GROUPED_KINDS: ReadonlySet<FieldKind> = new Set(['select', 'person', 'checkbox']);
export const groupsByKind = (kind: FieldKind): boolean => GROUPED_KINDS.has(kind);

/** A checkbox's two groups, ticked first. */
export const TICKED_GROUP = 'yes';
export const UNTICKED_GROUP = 'no';

/**
 * The group an item stands in under a field: a select's option by its id (a place shifts when options move, an id does not, so
 * a fold kept by it stays), a person by id, a checkbox's yes or no; none for no value. None for every item under a field
 * since deleted or of a kind not grouped by.
 */
export const fieldGroupKeyOf = (
  fields: readonly ProjectField[],
  ref: FieldRef,
): ((item: SnapshotItem) => string | null) => {
  const placed = placedOf(fields, fieldIdOfRef(ref));
  if (placed === undefined) return () => null;
  const { field, key } = placed;
  switch (field.kind) {
    case 'select': {
      const ids = field.options.map((option) => option.id);
      return (item) => {
        const place = placeIn(valueOf(item, key), ids.length);
        return place === null ? null : (ids[place] ?? null);
      };
    }
    case 'person':
      return (item) => textIn(valueOf(item, key));
    case 'checkbox':
      return (item) => (valueOf(item, key) === true ? TICKED_GROUP : UNTICKED_GROUP);
    case 'multi_select':
    case 'number':
    case 'date':
    case 'text':
    case 'url':
    case 'email':
      return () => null;
  }
};

/** Whether a day falls in the week that begins on `monday`. */
const inWeekOf = (day: string, monday: string): boolean =>
  day >= monday && day <= addDays(monday, 6);

/** Whether a day falls in a quick range on `today`. */
const inRange = (day: string, range: DateRange, today: string): boolean => {
  switch (range) {
    case 'past':
      return day < today;
    case 'today':
      return day === today;
    case 'this_week':
      return inWeekOf(day, mondayOf(today));
    case 'next_week':
      return inWeekOf(day, addDays(mondayOf(today), 7));
    case 'this_month':
      return day.slice(0, 7) === today.slice(0, 7);
  }
};

type Test = (value: SnapshotFieldValue | undefined) => boolean;

/** Whether a value holds nothing its field reads, as its cell draws it: a choice whose options are all gone since is empty. */
const emptyTest = (field: ProjectField): Test => {
  if (field.kind === 'select') {
    const count = field.options.length;
    return (value) => placeIn(value, count) === null;
  }
  if (field.kind === 'multi_select') {
    const count = field.options.length;
    return (value) => placesIn(value, count) === null;
  }
  return (value) => value === undefined;
};

/** One clause as a test of an item's value, its option ids read into places once; none where it does not fit its field. */
const clauseTest = (clause: FieldClause, field: ProjectField, today: string): Test | null => {
  if ('options' in clause) {
    if (field.kind !== 'select' && field.kind !== 'multi_select') return null;
    const asked = new Set(clause.options);
    const none = asked.has(null);
    const places = new Set<number>();
    field.options.forEach((option, at) => {
      if (asked.has(option.id)) places.add(at);
    });
    const count = field.options.length;
    if (field.kind === 'select')
      return (value) => {
        const place = placeIn(value, count);
        return place === null ? none : places.has(place);
      };
    return (value) => {
      const held = placesIn(value, count);
      return held === null ? none : held.some((place) => places.has(place));
    };
  }
  if ('people' in clause) {
    if (field.kind !== 'person') return null;
    const asked = new Set(clause.people);
    return (value) => asked.has(textIn(value));
  }
  if ('ticked' in clause) {
    if (field.kind !== 'checkbox') return null;
    return (value) => (value === true) === clause.ticked;
  }
  if ('empty' in clause) {
    const empty = emptyTest(field);
    return (value) => empty(value) === clause.empty;
  }
  if ('dates' in clause) {
    if (field.kind !== 'date') return null;
    const ranges = clause.dates;
    return (value) => {
      const day = textIn(value);
      return ranges.some((range) =>
        range === null ? day === null : day !== null && inRange(day, range, today),
      );
    };
  }
  if (field.kind !== 'number') return null;
  const { atLeast, atMost } = clause;
  return (value) => {
    const number = numberIn(value);
    return (
      number !== null &&
      (atLeast === undefined || number >= atLeast) &&
      (atMost === undefined || number <= atMost)
    );
  };
};

/**
 * Whether an item passes every clause on the project's fields, built once for a pass over the items: each clause's field found
 * and its options read into places here. A clause on a field since deleted, or that does not fit its field's kind, keeps every
 * item. None where no clause tests anything.
 */
export const fieldsMatcher = (
  clauses: readonly FieldClause[],
  fields: readonly ProjectField[],
  today: string,
): ((item: SnapshotItem) => boolean) | null => {
  const tests = clauses.flatMap((clause) => {
    const placed = placedOf(fields, clause.field);
    const test = placed === undefined ? null : clauseTest(clause, placed.field, today);
    return placed === undefined || test === null ? [] : [{ key: placed.key, test }];
  });
  if (tests.length === 0) return null;
  return (item) => tests.every(({ key, test }) => test(valueOf(item, key)));
};

/**
 * How many rules the clauses hold, as the Filter button counts them (the approved prototype): each option, person and quick
 * range ticked, a checkbox's or a text's choice, each bound typed.
 */
export const fieldRules = (clauses: readonly FieldClause[]): number =>
  clauses.reduce((count, clause) => {
    if ('options' in clause) return count + clause.options.length;
    if ('people' in clause) return count + clause.people.length;
    if ('dates' in clause) return count + clause.dates.length;
    if ('ticked' in clause || 'empty' in clause) return count + 1;
    return count + (clause.atLeast === undefined ? 0 : 1) + (clause.atMost === undefined ? 0 : 1);
  }, 0);

/**
 * Whether a clause fits the field it names as it is now: a field of its kind, and any option or nothing it names held by it.
 * What the screen keeps of a filter (`knownFilter`): a clause that does not fit is left out, and the options a field no longer
 * holds are taken off the clause.
 */
export const fittedClause = (
  clause: FieldClause,
  fields: readonly ProjectField[],
): FieldClause | null => {
  const field = placedOf(fields, clause.field)?.field;
  if (field === undefined) return null;
  if ('options' in clause) {
    if (field.kind !== 'select' && field.kind !== 'multi_select') return null;
    const ids = new Set(field.options.map((option) => option.id));
    const options = clause.options.filter((id) => id === null || ids.has(id));
    if (options.length === 0) return null;
    return options.length === clause.options.length ? clause : { field: clause.field, options };
  }
  if ('people' in clause) return field.kind === 'person' ? clause : null;
  if ('ticked' in clause) return field.kind === 'checkbox' ? clause : null;
  if ('empty' in clause) return clause;
  if ('dates' in clause) return field.kind === 'date' ? clause : null;
  return field.kind === 'number' ? clause : null;
};
