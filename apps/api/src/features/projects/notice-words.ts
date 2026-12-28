/**
 * What a push says of projects' notices (D-286 §9): who, and why it needs the person, never the title. The words are the web's
 * `projects.*` voice for the same fact, and the push opens the item itself, above the items with no project, as the web's
 * `itemPath` spells it (`router/project-addresses.ts`).
 */
import { type NoticeWords, withName } from '../../modules/push/notices';

const ASSIGNED = {
  en: '{name} assigned an item to you',
  tr: '{name} size bir iş atadı',
} as const;

/** Of an assignment of many. The rest may be of somebody who gave more before, so it does not say whose they are. */
const MORE_WAITING = {
  en: ', with {others} more waiting',
  tr: ', {others} iş daha bekliyor',
} as const;

const MENTIONED = {
  en: '{name} mentioned you on an item',
  tr: '{name} bir işte sizden bahsetti',
} as const;

/** The two kinds a device is told of (`pushed`): an assignment and a mention (D-366, design §6.21). */
const PUSHED = { work_item_assigned: ASSIGNED, work_item_mentioned: MENTIONED } as const;

export const projectsNoticeWords: NoticeWords = (kind, locale, actor, subjectId, others) => {
  const words =
    kind === 'work_item_assigned' || kind === 'work_item_mentioned' ? PUSHED[kind] : undefined;
  const more = others === undefined ? '' : MORE_WAITING[locale].replace('{others}', String(others));
  return words === undefined
    ? undefined
    : {
        body: `${withName(words[locale], actor)}${more}`,
        path: `projects/none?item=${encodeURIComponent(subjectId)}`,
      };
};
