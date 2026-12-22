/**
 * A sort chain as one line of words, each direction drawn as the head's arrow beside its word (D-432): the line under the key
 * chosen in a phone's options and the Board's Sort menu, where no column head shows the arrow. "↑ Ascending, then Due ↓
 * descending, Item ↑ ascending"; the words alone are what is said. Each key keeps its direction on its own line when the line
 * wraps, and every part sits on one centre line, the arrows with the words.
 */
import type { ProjectField, SortDirection, SortLink } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkGlyph } from '../parts/work-glyph';
import { sortKeyWord } from './sort-words';

/** One key's part of the line: what leads it, its arrow, its direction's word and what follows, never broken apart. */
const SortWay = ({
  dir,
  lead,
  word,
  last,
}: {
  readonly dir: SortDirection;
  readonly lead: string;
  readonly word: string;
  readonly last: boolean;
}): React.JSX.Element => (
  <span data-sort-way={dir} className="inline-flex items-center gap-1 whitespace-nowrap">
    {lead === '' ? null : `${lead} `}
    <WorkGlyph name={dir === 'asc' ? 'arrow-up' : 'arrow-down'} size="xs" />
    {last ? word : `${word},`}
  </span>
);

export const SortChainLine = ({
  first,
  kept,
  fields,
}: {
  readonly first: SortLink;
  readonly kept: readonly SortLink[];
  /** The project's own fields, which a kept key may name (D-457, F6). */
  readonly fields: readonly ProjectField[];
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-x-1">
      <SortWay
        dir={first.dir}
        lead=""
        word={t(
          first.dir === 'asc'
            ? 'projects.toolbar.sortAscending'
            : 'projects.toolbar.sortDescending',
        )}
        last={kept.length === 0}
      />
      {kept.map((link, place) => (
        // The space between parts is a word break for what is said; the row's gap draws it.
        <span key={link.key} className="contents">
          {' '}
          <SortWay
            dir={link.dir}
            lead={`${place === 0 ? `${t('projects.toolbar.sortThen')} ` : ''}${sortKeyWord(t, link.key, fields)}`}
            word={t(`projects.list.sortWay.${link.dir}`)}
            last={place === kept.length - 1}
          />
        </span>
      ))}
    </span>
  );
};
