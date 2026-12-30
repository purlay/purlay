/** What New item says of what it made: the item, how many under it, and what its template named that the project no longer has. */
import {
  itemKeyOf,
  type ItemTemplateLeft,
  type ProjectDetail,
  type ProjectOverview,
  type WorkItem,
} from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import { leftWords } from './template-words';

/** How long what was left out, or not taken, stays said: a sentence to read, not a word to see. */
const LEFT_OUT_MS = 12_000;

export interface MadeItem {
  readonly item: WorkItem;
  readonly under: number;
  readonly left: readonly ItemTemplateLeft[];
  /** Whether an earlier press had made it, with what was written then. */
  readonly earlier: boolean;
}

/** Where the item is: in no project, in the window's own, or in another, where somebody has moved it since the first press. */
export type MadeIn =
  | { readonly at: 'none' }
  | { readonly at: 'here'; readonly key: string }
  /** `name` is missing where the person's projects do not name it. */
  | { readonly at: 'elsewhere'; readonly name: string | undefined };

export const placeOf = (
  { item }: MadeItem,
  /** The window's project, or `null` for none. */
  here: Pick<ProjectDetail, 'id' | 'key'> | null,
  projects: ProjectOverview['rows'],
): MadeIn => {
  if (item.projectId === null) return { at: 'none' };
  if (item.projectId === here?.id) return { at: 'here', key: here.key };
  return {
    at: 'elsewhere',
    name: projects.find(({ projectId }) => projectId === item.projectId)?.name,
  };
};

const addedWords = (t: Translate, { item, under }: MadeItem, place: MadeIn): string => {
  const { title } = item;
  if (place.at === 'none') return t('projects.newItem.addedNoProject', { title });
  if (place.at === 'elsewhere' && place.name !== undefined)
    return t('projects.newItem.addedElsewhere', { title, project: place.name });
  if (place.at === 'elsewhere' || item.number === null)
    return t('projects.work.addedTitled', { title });
  const key = itemKeyOf(place.key, item.number);
  return under > 0
    ? t('projects.itemTemplates.addedUnder', { item: key, count: under })
    : t('projects.work.added', { key });
};

const earlierWords = (t: Translate, { item }: MadeItem, place: MadeIn): string => {
  const { title } = item;
  if (place.at === 'here' && item.number !== null)
    return t('projects.itemTemplates.madeEarlier', { item: itemKeyOf(place.key, item.number) });
  return place.at === 'elsewhere' && place.name !== undefined
    ? t('projects.newItem.madeEarlierElsewhere', { title, project: place.name })
    : t('projects.newItem.madeEarlier', { title });
};

/** A toast's words: with something left out, what was added is its title and what was left out the sentence under it. */
export const madeWords = (
  t: Translate,
  locale: string,
  made: MadeItem,
  place: MadeIn,
): { readonly title?: string; readonly message: string; readonly durationMs?: number } => {
  if (made.earlier)
    return {
      title: earlierWords(t, made, place),
      message: t('projects.itemTemplates.madeEarlierKept'),
      durationMs: LEFT_OUT_MS,
    };
  const added = addedWords(t, made, place);
  const left = leftWords(t, locale, made.left);
  return left === null
    ? { message: added }
    : { title: added, message: left, durationMs: LEFT_OUT_MS };
};
