/** What a template brings besides the window's own fields, and what was left out of it, each in one sentence (D-516). */
import type { ItemTemplate, ItemTemplateLeft, ItemTemplateLeftKind } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { itemItself } from './template-fill';

/** Things in one sentence, as the language joins them. */
export const listed = (locale: string, things: readonly string[]): string =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(things);

/** How much a template makes, beside its name; nothing where it makes one item. */
export const underWords = (t: Translate, itemsUnder: number): string | undefined =>
  itemsUnder === 0 ? undefined : t('projects.itemTemplates.under', { count: itemsUnder });

/** Said before it is made: what New item does not show of the template. `null` for nothing more. */
export const bringsWords = (
  t: Translate,
  locale: string,
  { definition }: ItemTemplate,
): string | null => {
  const node = itemItself(definition);
  const under = definition.items.length - 1;
  const fields = Object.keys(node.fieldValues).length;
  const things = [
    ...(under === 0 ? [] : [t('projects.itemTemplates.under', { count: under })]),
    ...(node.labelIds.length === 0
      ? []
      : [t('projects.itemTemplates.brings.labels', { count: node.labelIds.length })]),
    ...(fields === 0 ? [] : [t('projects.itemTemplates.brings.fields', { count: fields })]),
    ...(node.estimateMinutes === undefined
      ? []
      : [
          t('projects.itemTemplates.brings.estimate', { time: timeWords(t, node.estimateMinutes) }),
        ]),
    ...(node.startOffsetDays === undefined ? [] : [t('projects.itemTemplates.brings.start')]),
  ];
  return things.length === 0
    ? null
    : t('projects.itemTemplates.brings', { things: listed(locale, things) });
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
