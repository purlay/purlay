/** What an item that repeats makes each time (D-521): of the item it is being set on, and of the copy a repeat keeps; and its words. */
import {
  ITEM_TEMPLATE_DAYS_MAX,
  daysBetween,
  type ItemTemplateDefinition,
  type SnapshotItem,
} from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { factsOf, type ProjectItems } from '../item-templates/template-facts';
import { itemItself } from '../item-templates/template-fill';
import { listed, underWords } from '../item-templates/template-words';

export interface Makes {
  readonly assigneeId: string | null;
  /** The days from the one it is made on to its due date; null for none. */
  readonly dueAfter: number | null;
  readonly under: number;
  readonly labels: number;
  readonly fields: number;
  readonly estimateMinutes: number | null;
}

/** Of an item as it is now; its days are counted from its start, or from the day it was made, as the server counts them. */
export const makesOfItem = (item: SnapshotItem, has: ProjectItems, madeOn: string): Makes => {
  const facts = factsOf(item, has, false);
  const after = item.dueOn === null ? null : daysBetween(item.startsOn ?? madeOn, item.dueOn);
  return {
    assigneeId: item.assigneeId,
    dueAfter: after === null || after < 0 || after > ITEM_TEMPLATE_DAYS_MAX ? null : after,
    under: facts.under,
    labels: facts.labels.length,
    fields: facts.fields.length,
    estimateMinutes: item.estimateMinutes,
  };
};

export const makesOfCopy = (definition: ItemTemplateDefinition): Makes => {
  const node = itemItself(definition);
  const each = definition.items;
  return {
    assigneeId: node.assigneeId ?? null,
    dueAfter: node.dueOffsetDays ?? null,
    under: each.length - 1,
    labels: new Set(each.flatMap(({ labelIds }) => labelIds)).size,
    fields: new Set(each.flatMap(({ fieldValues }) => Object.keys(fieldValues))).size,
    estimateMinutes: node.estimateMinutes ?? null,
  };
};

export const dueWords = (t: Translate, { dueAfter }: Makes): string => {
  if (dueAfter === null) return t('projects.itemRepeats.noDue');
  return dueAfter === 0
    ? t('projects.itemRepeats.dueSameDay')
    : t('projects.itemRepeats.due', { count: dueAfter });
};

/** What comes along with it, in one sentence; null for nothing more. */
export const withWords = (t: Translate, locale: string, makes: Makes): string | null => {
  const under = underWords(t, makes.under);
  const things = [
    ...(under === undefined ? [] : [under]),
    ...(makes.labels === 0
      ? []
      : [t('projects.itemTemplates.brings.labels', { count: makes.labels })]),
    ...(makes.fields === 0
      ? []
      : [t('projects.itemTemplates.brings.fields', { count: makes.fields })]),
    ...(makes.estimateMinutes === null
      ? []
      : [
          t('projects.itemTemplates.brings.estimate', {
            time: timeWords(t, makes.estimateMinutes),
          }),
        ]),
  ];
  return things.length === 0
    ? null
    : t('projects.itemRepeats.with', { things: listed(locale, things) });
};
