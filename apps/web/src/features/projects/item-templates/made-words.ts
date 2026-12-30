/** What New item says of what it made: the item, how many under it, and what its template named that the project no longer has. */
import {
  itemKeyOf,
  type ItemTemplateLeft,
  type ProjectDetail,
  type ProjectOverview,
  type WorkItem,
} from '@purlay/types';
import type { Translate } from '../../../i18n/types';
import type { NotInIt } from '../new-item-making';
import { leftWords } from './template-words';

/** How long what was left out, or not taken, stays said: a sentence to read, not a word to see. */
const LEFT_OUT_MS = 12_000;

export interface MadeItem {
  readonly item: WorkItem;
  readonly under: number;
  readonly left: readonly ItemTemplateLeft[];
  /** What the last press said that is not in it, where an earlier one had made it. */
  readonly earlier: NotInIt | null;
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
  if (place.at === 'elsewhere' || item.number === null)
    return t('projects.work.addedTitled', { title });
  const key = itemKeyOf(place.key, item.number);
  return under > 0
    ? t('projects.itemTemplates.addedUnder', { item: key, count: under })
    : t('projects.work.added', { key });
};

const earlierWords = (t: Translate, { item }: MadeItem, place: MadeIn): string =>
  place.at === 'here' && item.number !== null
    ? t('projects.itemTemplates.madeEarlier', { item: itemKeyOf(place.key, item.number) })
    : t('projects.newItem.madeEarlier', { title: item.title });

const asFirstWords = (t: Translate, missing: NotInIt, place: MadeIn): string => {
  if (place.at === 'elsewhere' && place.name !== undefined)
    return t(
      missing === 'words'
        ? 'projects.newItem.madeEarlierElsewhere'
        : 'projects.newItem.madeEarlierAsFirstElsewhere',
      { project: place.name },
    );
  return t(
    missing === 'words'
      ? 'projects.itemTemplates.madeEarlierKept'
      : 'projects.newItem.madeEarlierAsFirst',
  );
};

/** What was not added: its title where it `waits` behind the one being written, as those words are not in sight. */
export const failedWords = (t: Translate, waits: string | null): string =>
  waits === null
    ? t('projects.items.new.failed')
    : t('projects.newItem.failedBehind', { title: waits });

/**
 * A toast's words: where there is more to say than that it was added, that is the title, cut to one line, and the rest, which
 * project it is in now and what was left out, is said whole under it.
 */
export const madeWords = (
  t: Translate,
  locale: string,
  made: MadeItem,
  place: MadeIn,
): { readonly title?: string; readonly message: string; readonly durationMs?: number } => {
  if (made.earlier !== null)
    return {
      title: earlierWords(t, made, place),
      message: asFirstWords(t, made.earlier, place),
      durationMs: LEFT_OUT_MS,
    };
  const added = addedWords(t, made, place);
  const rest = [
    place.at === 'elsewhere' && place.name !== undefined
      ? t('projects.newItem.addedElsewhere', { project: place.name })
      : null,
    leftWords(t, locale, made.left),
  ].filter((each) => each !== null);
  return rest.length === 0
    ? { message: added }
    : { title: added, message: rest.join(' '), durationMs: LEFT_OUT_MS };
};
