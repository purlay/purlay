/**
 * A new grouping, of one level or two, said politely with how many groups it makes (spec §11), from the Group menu and a
 * column's menu alike: a List's, and what a Board's columns are cut across by (D-542). Said on the next frame: a line said while
 * the grouping is drawn would draw the whole screen twice before it is seen (D-445).
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import type { WorkActions, WorkView } from './project-views';

/** What is said of a grouping, read when it is said and not on every render. */
export type GroupingSaid = (t: Translate) => { readonly grouping: string; readonly count: number };

export const useGroupingSaid = (
  { grouping, subgrouping = null }: Pick<WorkView, 'grouping' | 'subgrouping'>,
  words: GroupingSaid,
  say: WorkActions['say'],
): void => {
  const { t } = useI18n();
  const latest = useRef({ words, say, t });
  latest.current = { words, say, t };
  const groupedAs = useRef({ grouping, subgrouping });
  useEffect(() => {
    const was = groupedAs.current;
    if (was.grouping === grouping && was.subgrouping === subgrouping) return;
    groupedAs.current = { grouping, subgrouping };
    const frame = requestAnimationFrame(() => {
      const now = latest.current;
      now.say?.(now.t('projects.list.grouped', now.words(now.t)));
    });
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [grouping, subgrouping]);
};
