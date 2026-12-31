/** What a Board says it is grouped by: what its columns are made of, then what cuts them across (D-542). */
import type { Translate } from '../../../i18n/types';
import { boardLaneField, boardOwnGrouping } from './board-field-group';
import { groupingWords } from './grouping-choices';

type Asked = Parameters<typeof groupingWords>[1];

/** What the Board’s columns are made of: a field’s name, or the grouping’s. */
const columnsWord = (t: Translate, { shown, fields }: Asked): string =>
  boardLaneField(shown.grouping, fields)?.name ??
  t(`projects.work.group.${boardOwnGrouping(shown.grouping, fields) ?? 'status'}`);

/** Its two groupings' names, the second only where something cuts its columns across. */
export const boardGroupingWords = (
  t: Translate,
  asked: Asked,
): ReturnType<typeof groupingWords> => ({
  group: columnsWord(t, asked),
  subgroup: groupingWords(t, asked).subgroup,
});

/** The same as one phrase, where nothing draws them: the button's tip, a phone's options, a line said politely. */
export const boardGroupingPhrase = (t: Translate, asked: Asked): string => {
  const { group, subgroup } = boardGroupingWords(t, asked);
  return subgroup === null ? group : t('projects.toolbar.groupThen', { group, subgroup });
};
