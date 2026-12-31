/**
 * What the filter card offers and says (D-542): the conditions a project's items can be asked, each with its name and glyph, and
 * what a condition asks as values to choose from and in words. Pure, so a condition's button, its editor and a test read alike.
 */
import {
  DATE_RANGES,
  daysOfRange,
  fieldOfRef,
  isFieldRef,
  type DateRange,
  type DayClause,
  type FieldClause,
  type ItemClauses,
  type ProjectDetail,
  type ProjectField,
  type ProjectLabel,
  type User,
  type WorkItemPriority,
} from '@purlay/types';
import type { Locale, PlainKey, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { glyphOf } from '../fields/field-kinds';
import { numberShown } from '../fields/field-text';
import { dayRangeWords, shortDay } from '../health-words';
import { PRIORITIES_MOST_FIRST } from '../parts/pill';
import type { WorkGlyphName } from '../parts/work-glyph';
import { FACTS, type ClauseKey, type Fact } from './filter-draft';
import type { ListClauses } from './list-filter';

/** What the choices are made of: the project's statuses and work types, and the people an item can be given to. */
export interface FilterChoices {
  readonly statuses: ProjectDetail['statuses'];
  /** The types of work, not the containers: a stage is only ever kept above what a filter finds. */
  readonly types: ProjectDetail['types'];
  readonly people: readonly User[];
  /** The project's labels, in its order (D-439). */
  readonly labels: readonly ProjectLabel[];
  /** The project's own fields, in its order (D-457): a condition each after the item's facts. */
  readonly fields: readonly ProjectField[];
  /** Whether an account deleted for good made an item here (`createdBy` is `null`): only then is it a maker to choose. */
  readonly orphans: boolean;
  /** The projects to choose from: in the list over every project (#2386) alone, where no one project's facts are offered. */
  readonly projects?: readonly { readonly id: string; readonly name: string }[];
  /** The facts that may be asked here; left out, every one of a project's. */
  readonly facts?: readonly Fact[];
}

/** The words a condition is said in, and the day its ranges are read on. */
export interface Saying {
  readonly t: Translate;
  readonly locale: Locale;
  readonly today: string;
}

const FACT: Readonly<
  Record<Fact, { readonly name: PlainKey; readonly glyph: WorkGlyphName; readonly none: PlainKey }>
> = {
  projects: {
    name: 'projects.mine.column.project',
    glyph: 'folder',
    none: 'projects.allItems.noProject',
  },
  statuses: {
    name: 'projects.list.column.status',
    glyph: 'status',
    none: 'projects.fields.value.none',
  },
  assignees: {
    name: 'projects.list.column.assignee',
    glyph: 'user',
    none: 'projects.filter.nobody',
  },
  due: { name: 'projects.list.column.due', glyph: 'calendar', none: 'projects.filter.noDate' },
  start: { name: 'projects.list.column.start', glyph: 'calendar', none: 'projects.filter.noDate' },
  priorities: {
    name: 'projects.list.column.priority',
    glyph: 'signal',
    none: 'projects.priority.none',
  },
  labels: { name: 'projects.list.column.labels', glyph: 'tag', none: 'projects.filter.noLabel' },
  types: { name: 'projects.filter.type', glyph: 'task', none: 'projects.fields.value.none' },
  estimate: {
    name: 'projects.list.column.estimate',
    glyph: 'clock',
    none: 'projects.filter.noEstimate',
  },
  makers: {
    name: 'projects.list.column.createdBy',
    glyph: 'edit',
    none: 'projects.filter.deletedAccount',
  },
};

/** A condition's name and glyph; none for one on a field the project no longer has. */
export const lookOf = (
  on: ClauseKey,
  { fields }: FilterChoices,
  t: Translate,
): { readonly name: string; readonly glyph: WorkGlyphName } | null => {
  if (!isFieldRef(on)) return { name: t(FACT[on].name), glyph: FACT[on].glyph };
  const field = fieldOfRef(fields, on);
  return field === undefined ? null : { name: field.name, glyph: glyphOf(field) };
};

const isOffered = (fact: Fact, { types, labels, projects, facts }: FilterChoices): boolean => {
  if (facts !== undefined && !facts.includes(fact)) return false;
  if (fact === 'projects') return projects !== undefined;
  // One type of work is every item's, and an item of a project without labels wears none: neither keeps anything out.
  if (fact === 'types') return types.length > 1;
  return fact !== 'labels' || labels.length > 0;
};

/** What a condition can be on here: the item's facts, then the project's fields in their order. */
export const factsOffered = (choices: FilterChoices): readonly Fact[] =>
  FACTS.filter((fact) => isOffered(fact, choices));

/** The mark before a value's name, which the editor draws. */
export type ValueMark =
  | { readonly kind: 'status'; readonly status: ProjectDetail['statuses'][number] }
  | { readonly kind: 'person'; readonly person: User }
  | { readonly kind: 'tone'; readonly tone: ProjectLabel['tone'] }
  | { readonly kind: 'priority'; readonly priority: WorkItemPriority }
  | { readonly kind: 'none' };

/** A value to choose, `null` for having none; one held that the project no longer names is still said, so it can be let go. */
export interface ValueChoice {
  readonly value: string | null;
  readonly name: string;
  readonly mark: ValueMark;
  /** What it means today, at the row's end: a range's days. */
  readonly hint?: string;
}

/** A condition whose values are chosen from a list, any number of them (`many`) or one. */
export interface ListQuestion {
  readonly kind: 'list';
  readonly many: boolean;
  readonly choices: readonly ValueChoice[];
  readonly held: readonly (string | null)[];
  readonly asking: (values: readonly (string | null)[]) => ListClauses;
}

const person = (user: User): ValueChoice => ({
  value: user.id,
  name: user.displayName,
  mark: { kind: 'person', person: user },
});

const nothing = (name: string): ValueChoice => ({ value: null, name, mark: { kind: 'none' } });

/** The people to choose from, and any held whom nobody tells this screen (who left the workspace). */
const peopleWith = (
  people: readonly User[],
  held: readonly (string | null)[],
  t: Translate,
): readonly ValueChoice[] => {
  const told = new Set(people.map((each) => each.id));
  return [
    ...people.map(person),
    ...held
      .filter((id): id is string => id !== null && !told.has(id))
      .map((id): ValueChoice => ({
        value: id,
        name: t('projects.picker.former'),
        mark: { kind: 'none' },
      })),
  ];
};

/** The projects offered, and after them one the filter holds that is not among them, archived since: still counted. */
const projectsWith = (
  projects: NonNullable<FilterChoices['projects']>,
  held: readonly (string | null)[],
  t: Translate,
): readonly ValueChoice[] => {
  const told = new Set(projects.map((each) => each.id));
  return [
    ...projects.map((each): ValueChoice => ({
      value: each.id,
      name: each.name,
      mark: { kind: 'none' },
    })),
    ...held
      .filter((id): id is string => id !== null && !told.has(id))
      .map((id): ValueChoice => ({
        value: id,
        name: t('projects.allItems.unknownProject'),
        mark: { kind: 'none' },
      })),
  ];
};

const RANGE_NAME: Readonly<Record<DateRange, PlainKey>> = {
  past: 'projects.fieldViews.date.past',
  today: 'projects.fieldViews.date.today',
  this_week: 'projects.fieldViews.date.this_week',
  next_week: 'projects.fieldViews.date.next_week',
  this_month: 'projects.fieldViews.date.this_month',
};

const lastDayOfMonth = (day: string): string => {
  const [year = 1970, month = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

/** The days a range holds today, in words; none for the past, which has no first day. */
const rangeHint = (range: DateRange, { locale, today }: Saying): string | undefined => {
  if (range === 'past') return undefined;
  if (range === 'today') return shortDay(locale, today);
  const { from, to } = daysOfRange(range, today);
  return dayRangeWords(locale, from, range === 'this_month' ? lastDayOfMonth(today) : to);
};

export const rangeChoices = (saying: Saying): readonly (ValueChoice & { value: DateRange })[] =>
  DATE_RANGES.map((range) => {
    const hint = rangeHint(range, saying);
    return {
      value: range,
      name: saying.t(RANGE_NAME[range]),
      mark: { kind: 'none' },
      ...(hint === undefined ? {} : { hint }),
    };
  });

type ListFact = Exclude<Fact, 'due' | 'start' | 'estimate'>;
const isListFact = (key: ClauseKey): key is ListFact =>
  !isFieldRef(key) && key !== 'due' && key !== 'start' && key !== 'estimate';

const factChoices = (
  fact: ListFact,
  { statuses, types, people, labels, orphans, projects = [] }: FilterChoices,
  held: readonly (string | null)[],
  t: Translate,
): readonly ValueChoice[] => {
  const none = nothing(t(FACT[fact].none));
  switch (fact) {
    case 'projects':
      return [...projectsWith(projects, held, t), none];
    case 'statuses':
      return statuses.map((status) => ({
        value: status.id,
        name: status.name,
        mark: { kind: 'status', status },
      }));
    case 'assignees':
      return [none, ...peopleWith(people, held, t)];
    case 'makers':
      return [...peopleWith(people, held, t), ...(orphans || held.includes(null) ? [none] : [])];
    case 'priorities':
      return PRIORITIES_MOST_FIRST.map((priority) => ({
        value: priority,
        name: t(`projects.priority.${priority}`),
        mark: { kind: 'priority', priority },
      }));
    case 'labels':
      return [
        none,
        ...labels.map((label): ValueChoice => ({
          value: label.id,
          name: label.name,
          mark: { kind: 'tone', tone: label.tone },
        })),
      ];
    case 'types':
      return types.map((type) => ({ value: type.id, name: type.name, mark: { kind: 'none' } }));
  }
};

const YES = 'yes';
const NO = 'no';
const either = (
  names: { readonly yes: string; readonly no: string },
  held: boolean | null,
  make: (value: boolean) => FieldClause,
): ListQuestion => ({
  kind: 'list',
  many: false,
  choices: [
    { value: YES, name: names.yes, mark: { kind: 'none' } },
    { value: NO, name: names.no, mark: { kind: 'none' } },
  ],
  held: held === null ? [] : [held ? YES : NO],
  asking: ([value]) => (value === undefined ? {} : { fields: [make(value === YES)] }),
});

/** A list of a field's values as its clause, none for an empty one. */
const listed = <Value>(
  values: readonly Value[],
  make: (values: Value[]) => FieldClause,
): ItemClauses => (values.length === 0 ? {} : { fields: [make([...values])] });

const isDateRange = (value: string | null): value is DateRange | null =>
  value === null || (DATE_RANGES as readonly string[]).includes(value);

const fieldQuestion = (
  field: ProjectField,
  clause: FieldClause | undefined,
  { people }: FilterChoices,
  saying: Saying,
): ListQuestion | null => {
  const { t } = saying;
  const none = nothing(
    t(field.kind === 'person' ? 'projects.fields.value.nobody' : 'projects.fields.value.none'),
  );
  const many = { kind: 'list', many: true } as const;
  switch (field.kind) {
    case 'select':
    case 'multi_select':
      return {
        ...many,
        choices: [
          ...field.options.map((option): ValueChoice => ({
            value: option.id,
            name: option.name,
            mark: { kind: 'tone', tone: option.tone },
          })),
          none,
        ],
        held: clause !== undefined && 'options' in clause ? clause.options : [],
        asking: (values) => listed(values, (options) => ({ field: field.id, options })),
      };
    case 'person': {
      const held = clause !== undefined && 'people' in clause ? clause.people : [];
      return {
        ...many,
        choices: [none, ...peopleWith(people, held, t)],
        held,
        asking: (values) => listed(values, (ids) => ({ field: field.id, people: ids })),
      };
    }
    case 'date':
      return {
        ...many,
        choices: [...rangeChoices(saying), none],
        held: clause !== undefined && 'dates' in clause ? clause.dates : [],
        asking: (values) =>
          listed(values.filter(isDateRange), (dates) => ({ field: field.id, dates })),
      };
    case 'checkbox':
      return either(
        { yes: t('projects.fields.value.yes'), no: t('projects.fields.value.no') },
        clause !== undefined && 'ticked' in clause ? clause.ticked : null,
        (ticked) => ({ field: field.id, ticked }),
      );
    case 'text':
    case 'url':
    case 'email':
      return either(
        { yes: t('projects.fieldViews.filled'), no: t('projects.fields.value.none') },
        clause !== undefined && 'empty' in clause ? !clause.empty : null,
        (filled) => ({ field: field.id, empty: !filled }),
      );
    case 'number':
      return null;
  }
};

/** What a condition's editor asks: values of a list, a day, an estimate, or a number field's bounds. */
export type Question =
  | ListQuestion
  | { readonly kind: 'day'; readonly on: 'due' | 'start'; readonly held: DayClause | undefined }
  | { readonly kind: 'estimate'; readonly held: ItemClauses['estimate'] }
  | {
      readonly kind: 'number';
      readonly field: ProjectField;
      readonly held: FieldClause | undefined;
    };

export const questionOf = (
  on: ClauseKey,
  asks: ListClauses,
  choices: FilterChoices,
  saying: Saying,
): Question | null => {
  if (on === 'due' || on === 'start') return { kind: 'day', on, held: asks[on] };
  if (on === 'estimate') return { kind: 'estimate', held: asks.estimate };
  if (isListFact(on)) {
    const held = asks[on] ?? [];
    return {
      kind: 'list',
      many: true,
      choices: factChoices(on, choices, held, saying.t),
      held,
      asking: (values) => (values.length === 0 ? {} : { [on]: values }),
    };
  }
  const field = fieldOfRef(choices.fields, on);
  if (field === undefined) return null;
  const clause = asks.fields?.[0];
  return fieldQuestion(field, clause, choices, saying) ?? { kind: 'number', field, held: clause };
};

/** Two bounds in words: both, or the one there is. */
const boundsWords = (
  { atLeast, atMost }: { readonly atLeast?: number; readonly atMost?: number },
  shown: (value: number) => string,
  t: Translate,
): readonly string[] => {
  if (atLeast !== undefined && atMost !== undefined)
    return [t('projects.filter.betweenDays', { from: shown(atLeast), to: shown(atMost) })];
  if (atLeast !== undefined) return [t('projects.filter.least', { value: shown(atLeast) })];
  return atMost === undefined ? [] : [t('projects.filter.most', { value: shown(atMost) })];
};

const dayWords = (clause: DayClause, saying: Saying): string => {
  const { t, locale } = saying;
  switch (clause.kind) {
    case 'range':
      return t(RANGE_NAME[clause.range]);
    case 'none':
      return t('projects.filter.noDate');
    case 'before':
      return t('projects.filter.beforeDay', { date: shortDay(locale, clause.day) });
    case 'between':
      return dayRangeWords(locale, clause.from, clause.to);
  }
};

/** What a condition asks, a name for each value; none until one is chosen. */
export const askedWords = (question: Question, saying: Saying): readonly string[] => {
  const { t, locale } = saying;
  switch (question.kind) {
    case 'list': {
      const held = new Set(question.held);
      return question.choices.filter(({ value }) => held.has(value)).map(({ name }) => name);
    }
    case 'day':
      return question.held === undefined ? [] : [dayWords(question.held, saying)];
    case 'estimate':
      if (question.held === undefined) return [];
      if ('none' in question.held) return [t('projects.filter.noEstimate')];
      return boundsWords(question.held, (minutes) => timeWords(t, minutes), t);
    case 'number': {
      const { field, held } = question;
      if (held === undefined || field.kind !== 'number') return [];
      if (!('atLeast' in held) && !('atMost' in held)) return [];
      return boundsWords(held, (value) => numberShown(value, field.number, locale), t);
    }
  }
};
