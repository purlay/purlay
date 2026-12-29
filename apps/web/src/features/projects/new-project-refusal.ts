/** Why a project was not made, in words, and the field they are said under. */
import { isApiError } from '../../data/errors';
import type { Translate } from '../../i18n/types';
import { PerhapsMade } from './new-project-sent';

const FIELDS = ['name', 'key', 'leadId', 'startsOn', 'dueOn', 'templateId'] as const;
type FieldName = (typeof FIELDS)[number];

export interface ProjectRefusal {
  /** `null` for one of no field, whose words are a sentence of their own. */
  readonly field: FieldName | null;
  readonly words: string;
}

/**
 * The server's own words for a refused key name why: a key another project of the workspace holds is said as that, any
 * other refusal of the key as the rule a key follows. Its words are English and for a log; the person reads the catalogue's.
 */
const TAKEN_KEY = /has this key/i;
const keyRefusal = (t: Translate, serverWords: string): string =>
  TAKEN_KEY.test(serverWords)
    ? t('projects.newProject.keyTaken')
    : t('projects.newProject.keyInvalid');

export const projectRefusal = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
): ProjectRefusal => {
  if (failure instanceof PerhapsMade)
    return {
      field: null,
      words: t('projects.newProject.perhapsMade', { name: failure.projectName }),
    };
  const fields = isApiError(failure) && failure.code === 'VALIDATION_FAILED' ? failure.fields : {};
  const field = FIELDS.find((each) => each in fields) ?? null;
  if (field === 'key') return { field, words: keyRefusal(t, fields['key'] ?? '') };
  const words = describe(failure);
  // Neither the lead nor the template has a line of its own to say it on.
  return field === null || field === 'leadId' || field === 'templateId'
    ? { field: null, words: `${t('projects.newProject.failed')} ${words}` }
    : { field, words };
};
