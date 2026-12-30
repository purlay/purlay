/** What New item says of what it made: the item, how many under it, and what its template named that the project no longer has. */
import { itemKeyOf, type ItemTemplateLeft, type WorkItem } from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { leftWords } from './template-words';

/** How long what was left out, or not taken, stays said: a sentence to read, not a word to see. */
const LEFT_OUT_MS = 12_000;

export interface MadeItem {
  /** What it was asked for under. */
  readonly id: string;
  readonly item: WorkItem;
  readonly under: number;
  readonly left: readonly ItemTemplateLeft[];
  /** Whether an earlier press had made it, with what was written then. */
  readonly earlier: boolean;
}

/** `projectKey` is `null` for an item in no project, said by its title. */
const addedWords = (t: Translate, { item, under }: MadeItem, projectKey: string | null): string => {
  if (projectKey === null) return t('projects.newItem.addedNoProject', { title: item.title });
  if (item.number === null) return t('projects.work.addedTitled', { title: item.title });
  const key = itemKeyOf(projectKey, item.number);
  return under > 0
    ? t('projects.itemTemplates.addedUnder', { item: key, count: under })
    : t('projects.work.added', { key });
};

/** A toast's words: with something left out, what was added is its title and what was left out the sentence under it. */
export const madeWords = (
  t: Translate,
  locale: string,
  made: MadeItem,
  projectKey: string | null,
): { readonly title?: string; readonly message: string; readonly durationMs?: number } => {
  if (made.earlier)
    return {
      title:
        projectKey === null || made.item.number === null
          ? t('projects.newItem.madeEarlier', { title: made.item.title })
          : t('projects.itemTemplates.madeEarlier', {
              item: itemKeyOf(projectKey, made.item.number),
            }),
      message: t('projects.itemTemplates.madeEarlierKept'),
      durationMs: LEFT_OUT_MS,
    };
  const added = addedWords(t, made, projectKey);
  const left = leftWords(t, locale, made.left);
  return left === null
    ? { message: added }
    : { title: added, message: left, durationMs: LEFT_OUT_MS };
};
