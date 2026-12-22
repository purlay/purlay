/**
 * The words of the List's sorts (D-432, spec §12): a key's name, the Sort button's value, the sentence said when the sort
 * changes, and a sorted column head's name, which says where the column stands in a chain of two or more.
 */
import {
  fieldOfRef,
  isFieldRef,
  type ProjectField,
  type SortKey,
  type TreeSort,
} from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { placeInChain } from './sort-chain';

/** A place in the chain, from the first. */
const PLACE_WORDS = [
  'projects.list.sortPlace.1',
  'projects.list.sortPlace.2',
  'projects.list.sortPlace.3',
] as const;

/**
 * A key's name, as the Sort menu and the sentences say it: a project's field by its own name (D-457, F6), one since deleted as
 * fields are named (the screen passes such a key over first, `known-fields.ts`).
 */
export const sortKeyWord = (t: Translate, key: SortKey, fields: readonly ProjectField[]): string =>
  isFieldRef(key)
    ? (fieldOfRef(fields, key)?.name ?? t('projects.work.field.fields'))
    : t(`projects.work.sort.${key}`);

/** What the Sort button says after its label: Manual order, or the chain's keys in order ("Priority, Due"). */
export const sortValue = (
  t: Translate,
  chain: TreeSort,
  fields: readonly ProjectField[],
): string =>
  chain.length === 0
    ? t('projects.work.sort.manual')
    : chain.map((link) => sortKeyWord(t, link.key, fields)).join(', ');

/** What is said politely once the sort changes: "Sorted by Priority, descending, then Due, ascending", or Manual order. */
export const sortSentence = (
  t: Translate,
  chain: TreeSort,
  fields: readonly ProjectField[],
): string => {
  const [first, ...rest] = chain;
  if (first === undefined) return t('projects.work.sort.manual');
  return [
    t('projects.list.sortedBy', {
      key: sortKeyWord(t, first.key, fields),
      way: t(`projects.list.sortWay.${first.dir}`),
    }),
    ...rest.map((link) =>
      t('projects.list.sortedThen', {
        key: sortKeyWord(t, link.key, fields),
        way: t(`projects.list.sortWay.${link.dir}`),
      }),
    ),
  ].join(', ');
};

/**
 * A column head's name: its label, and, while the chain holds two keys or more and this column is one of them, where it stands
 * and which way ("Due, sorted 2nd, ascending"). One key is said by `aria-sort` alone; every cell of the column is read with
 * this name, so it says no more than it must.
 */
export const headName = (
  t: Translate,
  label: string,
  chain: TreeSort,
  key: SortKey | undefined,
): string => {
  const at = placeInChain(chain, key);
  const place = at === null ? undefined : PLACE_WORDS[at.place - 1];
  if (at === null || place === undefined || chain.length < 2) return label;
  return t('projects.list.sortedHead', {
    column: label,
    place: t(place),
    way: t(`projects.list.sortWay.${at.link.dir}`),
  });
};
