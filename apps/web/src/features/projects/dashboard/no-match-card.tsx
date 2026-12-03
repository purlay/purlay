/**
 * A filter that keeps nothing (spec v1.7 §4): one card in place of a page of zeros, on the Dashboard and in the Table alike.
 * It names why in one sentence, shows each filter as the filter line's chip, and offers Clear filters and the nearest wider
 * results. `FilterChip` is the one chip both draw.
 */
import { useId } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { HealthGlyph } from '../parts/pill';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { healthWord, typeName } from './export';
import type { DashboardFilters } from './model';
import type { NoMatch, NoMatchFilter, NoMatchWhy } from './no-match';

/** A filter as a chip: its name and value, and a button that takes it away. The filter line's and the card's. */
export const FilterChip = ({
  mark,
  name,
  value,
  remove,
  onRemove,
}: {
  /** A glyph before the words, as the card draws them. */
  readonly mark?: React.ReactNode;
  /** The filter's name; a health is its own name. */
  readonly name?: string;
  readonly value: string;
  /** What the remove button says to a screen reader. */
  readonly remove: string;
  readonly onRemove: () => void;
}): React.JSX.Element => (
  <span data-d="fchip">
    {mark}
    {name === undefined ? null : (
      <>
        <span data-d="k">{name}</span>{' '}
      </>
    )}
    {value}
    <button type="button" aria-label={remove} onClick={onRemove}>
      <WorkGlyph name="close" size="xs" />
    </button>
  </span>
);

const whyWords = (t: Translate, why: NoMatchWhy, name: string, type: string): string => {
  switch (why.kind) {
    case 'leadsNone':
      return t('projects.dashboard.noneMatch.leadsNone', { name });
    case 'leadType':
      return t('projects.dashboard.noneMatch.leadType', { name, count: why.count, type });
    case 'leadHealth':
      return t(`projects.dashboard.noneMatch.${why.health}`, { name, count: why.count });
    case 'every':
      return t('projects.dashboard.noneMatch.every');
  }
};

const CLOSEST_WORD = {
  lead: 'projects.dashboard.noneMatch.withoutLead',
  type: 'projects.dashboard.noneMatch.withoutType',
  health: 'projects.dashboard.noneMatch.everyHealth',
} as const;

export const NoMatchCard = ({
  noMatch,
  where,
  filters,
  leadName,
  onRemove,
  onClear,
}: {
  readonly noMatch: NoMatch;
  /** The last sentence differs: the dashboard shows nothing, the table is empty. */
  readonly where: 'dashboard' | 'table';
  readonly filters: DashboardFilters;
  /** A lead's name, or null for an id no one known has (a sentence about them is not said). */
  readonly leadName: (lead: string) => string | null;
  readonly onRemove: (filter: NoMatchFilter) => void;
  readonly onClear: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const titleId = useId();
  const { lead, type, health } = filters;
  const named = lead === null ? null : leadName(lead);
  // A sentence about a lead nobody knows would name no one: the plain sentence instead.
  const why =
    noMatch.why.kind !== 'every' && named === null ? { kind: 'every' as const } : noMatch.why;
  const typeWord = type === null ? '' : typeName(t, type);
  return (
    <section data-d="w nomatch" aria-labelledby={titleId}>
      <span data-d="art" aria-hidden="true">
        <WorkGlyph name="filter" />
      </span>
      {/* Only the words are said when they change, never the controls under them. */}
      <div role="status">
        <h2 id={titleId}>{t('projects.dashboard.noneMatch')}</h2>
        <p>
          {whyWords(t, why, named ?? '', typeWord)}{' '}
          {t(
            where === 'table'
              ? 'projects.dashboard.noneMatch.onTable'
              : 'projects.dashboard.noneMatch.onDashboard',
          )}
        </p>
      </div>
      <div data-d="chips">
        {lead === null ? null : (
          <FilterChip
            mark={<WorkGlyph name="user" size="xs" />}
            name={t('projects.dashboard.filters.lead')}
            value={named ?? t('projects.overview.lead.former')}
            remove={t('projects.overview.tline.removeLead')}
            onRemove={() => {
              onRemove('lead');
            }}
          />
        )}
        {type === null ? null : (
          <FilterChip
            mark={<WorkGlyph name="folder" size="xs" />}
            name={t('projects.dashboard.filters.type')}
            value={typeWord}
            remove={t('projects.overview.tline.removeType')}
            onRemove={() => {
              onRemove('type');
            }}
          />
        )}
        {health === null ? null : (
          <FilterChip
            mark={<HealthGlyph health={health} size="sm" />}
            value={healthWord(t, health)}
            remove={t('projects.dashboard.noneMatch.removeHealth')}
            onRemove={() => {
              onRemove('health');
            }}
          />
        )}
      </div>
      <div data-d="acts">
        <WorkButton glyph="close" onClick={onClear}>
          {t('projects.dashboard.filters.clear')}
        </WorkButton>
      </div>
      {noMatch.closest.length === 0 ? null : (
        <div data-d="near">
          <span>{t('projects.dashboard.noneMatch.closest')}</span>
          {noMatch.closest.map(({ filter, count }) => (
            <button
              key={filter}
              type="button"
              onClick={() => {
                onRemove(filter);
              }}
            >
              {t(CLOSEST_WORD[filter], { count })}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
