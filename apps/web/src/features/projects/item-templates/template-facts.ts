/** What of an item a template holds (D-516): of one to be kept, read from the project's items as the screen has them, and of a template. */
import {
  templateDayOffset,
  type ItemTemplateDefinition,
  type ProjectField,
  type ProjectLabel,
  type SnapshotItem,
  type User,
} from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { itemItself } from './template-fill';
import { listed } from './template-words';

/** Every item of the project, whatever the view shows, and the labels and fields they may have. */
export interface ProjectItems {
  readonly items: readonly SnapshotItem[];
  readonly labels: readonly ProjectLabel[];
  readonly fields: readonly ProjectField[];
}

export interface ItemFacts {
  /** Whether it has a description; an item's row does not say, so it is read. */
  readonly described: boolean;
  /** Whether its status is one a template keeps: an open one. */
  readonly open: boolean;
  readonly prioritised: boolean;
  /** The items under it, on every level. */
  readonly under: number;
  readonly finishedUnder: number;
  readonly labels: readonly string[];
  readonly fields: readonly string[];
  readonly assigned: boolean;
  readonly dated: boolean;
  readonly estimateMinutes: number | null;
}

const itemsUnder = (items: readonly SnapshotItem[], itemId: string): readonly SnapshotItem[] => {
  const byParent = new Map<string | null, SnapshotItem[]>();
  for (const item of items) {
    const beside = byParent.get(item.parentId);
    if (beside === undefined) byParent.set(item.parentId, [item]);
    else beside.push(item);
  }
  const found: SnapshotItem[] = [];
  const next = [itemId];
  for (const id of next)
    for (const child of byParent.get(id) ?? []) {
      found.push(child);
      next.push(child.id);
    }
  return found;
};

export const factsOf = (
  item: SnapshotItem,
  { items, labels, fields }: ProjectItems,
  described: boolean,
): ItemFacts => {
  const under = itemsUnder(items, item.id);
  const all = [item, ...under];
  const refs = new Set(all.flatMap(({ labelRefs = [] }) => labelRefs));
  const held = new Set(all.flatMap(({ values = {} }) => Object.keys(values).map(Number)));
  return {
    described,
    open: item.state === 'open',
    prioritised: item.priority !== 'none',
    under: under.length,
    finishedUnder: under.filter(({ state }) => state === 'done').length,
    labels: labels.filter((_, at) => refs.has(at)).map(({ name }) => name),
    fields: fields.filter((_, at) => held.has(at)).map(({ name }) => name),
    assigned: all.some(({ assigneeId }) => assigneeId !== null),
    dated: all.some(({ startsOn, dueOn }) => startsOn !== null || dueOn !== null),
    estimateMinutes: item.estimateMinutes,
  };
};

/** The same of what a template holds now. */
export const factsOfTemplate = (
  definition: ItemTemplateDefinition,
  { labels, fields }: ProjectItems,
): ItemFacts => {
  const all = definition.items;
  const node = itemItself(definition);
  const worn = new Set(all.flatMap(({ labelIds }) => labelIds));
  const held = new Set(all.flatMap(({ fieldValues }) => Object.keys(fieldValues)));
  return {
    described: node.body.trim() !== '',
    // It keeps none but an open one; without one, an item starts in the first of them.
    open: node.statusId !== undefined,
    prioritised: node.priority !== 'none',
    under: all.length - 1,
    finishedUnder: 0,
    labels: labels.filter(({ id }) => worn.has(id)).map(({ name }) => name),
    fields: fields.filter(({ id }) => held.has(id)).map(({ name }) => name),
    assigned: all.some(({ assigneeId }) => assigneeId !== undefined),
    dated: all.some(
      ({ startOffsetDays, dueOffsetDays }) =>
        startOffsetDays !== undefined || dueOffsetDays !== undefined,
    ),
    estimateMinutes: node.estimateMinutes ?? null,
  };
};

/** Who is assigned in what a template holds, and on which days after the day it is used: named where two are set side by side. */
export interface HeldValues {
  readonly assignees: readonly string[];
  readonly days: readonly number[];
}

/** One name each, in the order they are first met; one nobody here can be named by is left to the bare word. */
const namesOf = (
  ids: readonly (string | null | undefined)[],
  people: readonly Pick<User, 'id' | 'displayName'>[],
): readonly string[] =>
  [...new Set(ids)].flatMap((id) => {
    const person = people.find((each) => each.id === id);
    return person === undefined ? [] : [person.displayName];
  });

const daysOf = (days: readonly (number | undefined)[]): readonly number[] =>
  days.filter((day) => day !== undefined);

/** Of an item and what is under it, as it would be kept: its days counted from its start, or the day it was made. */
export const valuesOfItem = (
  item: SnapshotItem,
  { items }: ProjectItems,
  madeOn: string,
  people: readonly Pick<User, 'id' | 'displayName'>[],
): HeldValues => {
  const all = [item, ...itemsUnder(items, item.id)];
  const first = item.startsOn ?? madeOn;
  return {
    assignees: namesOf(
      all.map(({ assigneeId }) => assigneeId),
      people,
    ),
    days: daysOf(
      all.flatMap(({ startsOn, dueOn }) => [
        templateDayOffset(first, startsOn),
        templateDayOffset(first, dueOn),
      ]),
    ),
  };
};

export const valuesOfTemplate = (
  definition: ItemTemplateDefinition,
  people: readonly Pick<User, 'id' | 'displayName'>[],
): HeldValues => ({
  assignees: namesOf(
    definition.items.map(({ assigneeId }) => assigneeId),
    people,
  ),
  days: daysOf(
    definition.items.flatMap(({ startOffsetDays, dueOffsetDays }) => [
      startOffsetDays,
      dueOffsetDays,
    ]),
  ),
});

/** What the days of a copy are counted from: a template is used, an item that repeats is made. */
const DATES_WORDS = {
  used: {
    same: 'projects.itemTemplates.days.same',
    after: 'projects.itemTemplates.days.after',
    range: 'projects.itemTemplates.days.range',
  },
  made: {
    same: 'projects.itemRepeats.copyDates.same',
    after: 'projects.itemRepeats.copyDates.after',
    range: 'projects.itemRepeats.copyDates.range',
  },
} as const;
type CountedFrom = keyof typeof DATES_WORDS;

const datesWords = (
  t: Translate,
  days: readonly number[],
  from: CountedFrom,
): readonly string[] => {
  if (days.length === 0) return [];
  const first = Math.min(...days);
  const last = Math.max(...days);
  if (last === 0) return [t(DATES_WORDS[from].same)];
  return [
    first === last
      ? t(DATES_WORDS[from].after, { count: last })
      : t(DATES_WORDS[from].range, { first, count: last }),
  ];
};

/** Each thing it holds, in a few words; with `values`, the people and the days are named. */
export const heldWords = (
  t: Translate,
  locale: string,
  facts: ItemFacts,
  values?: HeldValues,
  from: CountedFrom = 'used',
): readonly string[] => {
  const assignee = t('projects.itemTemplates.keeps.assignee');
  const dates =
    values === undefined
      ? facts.dated
        ? [t('projects.itemTemplates.keeps.dates')]
        : []
      : datesWords(t, values.days, from);
  return [
    listed(locale, [
      t('projects.itemTemplates.keeps.title'),
      ...(facts.described ? [t('projects.itemTemplates.keeps.description')] : []),
      t('projects.itemTemplates.keeps.type'),
      ...(facts.open ? [t('projects.itemTemplates.keeps.status')] : []),
      ...(facts.prioritised ? [t('projects.itemTemplates.keeps.priority')] : []),
    ]),
    ...(facts.under === 0 ? [] : [t('projects.itemTemplates.under', { count: facts.under })]),
    ...(facts.assigned
      ? [
          values === undefined || values.assignees.length === 0
            ? assignee
            : `${assignee}: ${listed(locale, values.assignees)}`,
        ]
      : []),
    ...dates,
    ...(facts.estimateMinutes === null
      ? []
      : [`${t('projects.panel.estimate')}: ${timeWords(t, facts.estimateMinutes)}`]),
    ...(facts.labels.length === 0
      ? []
      : [`${t('projects.list.column.labels')}: ${listed(locale, facts.labels)}`]),
    ...(facts.fields.length === 0
      ? []
      : [`${t('projects.itemTemplates.keeps.fields')}: ${listed(locale, facts.fields)}`]),
  ];
};
