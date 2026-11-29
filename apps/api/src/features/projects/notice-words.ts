/**
 * What a push says of projects' notices (D-286 §9): who, and why it needs the person, never the title. The words are the web's
 * `projects.*` voice for the same fact, and the notice lands on the screen of the items with no project.
 */
import type { NoticeWords } from '../../modules/push/notices';

const ASSIGNED = {
  en: '{name} assigned an item to you',
  tr: '{name} size bir iş atadı',
} as const;

export const projectsNoticeWords: NoticeWords = (kind, locale, actor) =>
  kind === 'work_item_assigned'
    ? { body: ASSIGNED[locale].replace('{name}', actor), path: 'projects/none' }
    : undefined;
