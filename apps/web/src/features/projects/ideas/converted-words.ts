/** What the toast says once an idea is work: made now, or by an earlier press whose answer was lost and without what was named since. */
import { ideaKey, itemKeyOf, type Idea, type ProjectDetail, type WorkItem } from '@purlay/types';
import type { Translate } from '../../../i18n/types';

export const convertedWords = (
  t: Translate,
  converted: {
    readonly idea: Pick<Idea, 'number'>;
    readonly items: readonly Pick<WorkItem, 'title' | 'number'>[];
  },
  project: Pick<ProjectDetail, 'key'> | undefined,
  left: boolean,
): { readonly message: string; readonly detail?: string } => {
  const idea = ideaKey(converted.idea.number);
  // The contract's answer holds one item at least: the idea's own, first.
  const [first] = converted.items;
  const key =
    first === undefined
      ? idea
      : project === undefined || first.number === null
        ? first.title
        : itemKeyOf(project.key, first.number);
  return left
    ? {
        message: t('projects.ideas.convert.madeEarlier', { key }),
        detail: t('projects.ideas.convert.madeEarlierKept'),
      }
    : { message: t('projects.ideas.convert.created', { key, idea }) };
};
