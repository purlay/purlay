/** What a template brings besides the window's own fields, and what was left out of it, each in one sentence (D-516). */
import { ITEM_TEMPLATE_TOO_LARGE_MESSAGE } from '@purlay/types';
import { isApiError } from '../../../data/errors';
import {
  addDays,
  type ItemTemplate,
  type ItemTemplateLeft,
  type ItemTemplateLeftKind,
  type ItemTemplateNode,
} from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import { itemItself } from './template-fill';

/** Things in one sentence, as the language joins them. */
export const listed = (locale: string, things: readonly string[]): string =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(things);

/** How much a template makes, beside its name; nothing where it makes one item. */
export const underWords = (t: Translate, itemsUnder: number): string | undefined =>
  itemsUnder === 0 ? undefined : t('projects.itemTemplates.under', { count: itemsUnder });

/** What an item of a template has that no field of either form shows. */
const unshownOf = (t: Translate, node: ItemTemplateNode): readonly string[] => {
  const fields = Object.keys(node.fieldValues).length;
  return [
    ...(node.labelIds.length === 0
      ? []
      : [t('projects.itemTemplates.brings.labels', { count: node.labelIds.length })]),
    ...(fields === 0 ? [] : [t('projects.itemTemplates.brings.fields', { count: fields })]),
    ...(node.estimateMinutes === undefined
      ? []
      : [
          t('projects.itemTemplates.brings.estimate', { time: timeWords(t, node.estimateMinutes) }),
        ]),
  ];
};

/** Said before it is made: what New item does not show of the template. `null` for nothing more. */
export const bringsWords = (
  t: Translate,
  locale: Locale,
  { definition }: ItemTemplate,
  /** The day it is used on, which its start is counted from. */
  today: string,
): string | null => {
  const under = definition.items.length - 1;
  const itself = itemItself(definition);
  const things = [
    ...(under === 0 ? [] : [t('projects.itemTemplates.under', { count: under })]),
    ...unshownOf(t, itself),
    ...(itself.startOffsetDays === undefined
      ? []
      : [
          t('projects.itemTemplates.brings.start', {
            day: shortDay(locale, addDays(today, itself.startOffsetDays)),
          }),
        ]),
  ];
  return things.length === 0
    ? null
    : t('projects.itemTemplates.brings', { things: listed(locale, things) });
};

/** Under a template's own form: what else its item has, which the form has no field for. `null` for nothing. */
export const alsoHeldWords = (
  t: Translate,
  locale: string,
  node: ItemTemplateNode,
): string | null => {
  const things = unshownOf(t, node);
  return things.length === 0
    ? null
    : t('projects.itemTemplates.alsoHeld', { things: listed(locale, things) });
};

const LEFT_WORD = {
  type: 'projects.itemTemplates.left.type',
  status: 'projects.itemTemplates.left.status',
  label: 'projects.itemTemplates.left.label',
  field: 'projects.itemTemplates.left.field',
  option: 'projects.itemTemplates.left.option',
  person: 'projects.itemTemplates.left.person',
} as const satisfies Record<ItemTemplateLeftKind, string>;

/** Said after: what the template named that the project no longer has. `null` for nothing. */
export const leftWords = (
  t: Translate,
  locale: string,
  left: readonly ItemTemplateLeft[],
): string | null =>
  left.length === 0
    ? null
    : t('projects.itemTemplates.left', {
        things: listed(
          locale,
          left.map(({ kind, count }) => t(LEFT_WORD[kind], { count })),
        ),
      });

/** Whether a write was refused because the descriptions of the item it reads are too long to keep together. */
export const tooLongToKeep = (failure: unknown): boolean =>
  isApiError(failure) && failure.fields['fromItemId'] === ITEM_TEMPLATE_TOO_LARGE_MESSAGE;
