/**
 * How many options the typed words leave, said in the frame's live region once the typing rests (#2179): a count said at every
 * letter would talk over the letters.
 */
import { useEffect } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { announce } from '../../../ui/announcer';

/** How long the words stand still before the count is said. */
export const COUNT_SAID_AFTER_MS = 500;

export const useSaidCount = (typed: string, count: number): void => {
  const { t } = useI18n();
  const words =
    typed === ''
      ? null
      : count === 0
        ? t('projects.fields.editor.noMatch')
        : t('projects.fields.editor.found', { count });
  useEffect(() => {
    if (words === null) return undefined;
    const rest = setTimeout(() => {
      announce('polite', words);
    }, COUNT_SAID_AFTER_MS);
    return (): void => {
      clearTimeout(rest);
    };
  }, [typed, words]);
};
