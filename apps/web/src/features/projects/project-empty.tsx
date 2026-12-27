/** What stands in the view's place where there is nothing to draw: a project with no items yet, or a search or filter that left none. */
import type { ProjectDetail } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { Locale, Translate } from '../../i18n/types';
import { WorkButton } from './parts/work-button';
import { WorkState } from './parts/work-states';
import { addContainerWords } from './project-work';
import { filterCountOf, type ToolbarFilter } from './views/filter-menu';

type Container = ProjectDetail['types'][number];

/** The empty project's words name the container its button adds: a stage, or the epic or milestone it has instead (G0a O16). */
const emptyBody = (t: Translate, locale: Locale, container: Container | undefined): string => {
  if (container === undefined) return t('projects.list.emptyBodyItems');
  if (container.glyph === 'stage') return t('projects.list.emptyBody');
  return t('projects.list.emptyBodyContainer', {
    // Lower-cased mid-sentence where the language writes it so, as the button's words are (`addContainerWords`).
    type: locale.startsWith('en') ? container.name.toLocaleLowerCase('en') : container.name,
  });
};

/** A project with no items: what goes in it, with New item and, for who may add one, its container. */
export const EmptyProject = ({
  name,
  noProject,
  editable,
  container,
  onNewItem,
  onAddContainer,
}: {
  readonly name: string;
  /** The items in no project, which has no name to say. */
  readonly noProject: boolean;
  /** Whether the person may change the project's items; one who may not is told how they come. */
  readonly editable: boolean;
  /** The container the person may add: a stage, or what the project has instead. */
  readonly container: Container | undefined;
  /** None where the person may make no item. */
  readonly onNewItem: (() => void) | undefined;
  readonly onAddContainer: (typeId: string) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const invitation = noProject ? t('projects.none.emptyBody') : emptyBody(t, locale, container);
  return (
    <WorkState
      className="mt-6"
      glyph="projects"
      title={noProject ? t('projects.items.empty.all') : t('projects.list.emptyTitle', { name })}
      body={editable ? invitation : t('projects.list.emptyBodyRead')}
      {...(onNewItem === undefined
        ? {}
        : {
            actions: (
              <>
                <WorkButton tier="primary" glyph="plus" press="grown" onClick={onNewItem}>
                  {t('projects.toolbar.newItem')}
                </WorkButton>
                {container === undefined ? null : (
                  <WorkButton
                    glyph="flag"
                    press="grown"
                    onClick={() => {
                      onAddContainer(container.id);
                    }}
                  >
                    {addContainerWords(t, locale, container)}
                  </WorkButton>
                )}
              </>
            ),
          })}
    />
  );
};

/** Nothing left of the project's items: by what, and the one step that brings them back (r5 Coord 8). */
export const NothingFound = ({
  query,
  filter,
  onClearSearch,
  onClearFilter,
}: {
  readonly query: string;
  readonly filter: Pick<ToolbarFilter, 'only' | 'filter'>;
  readonly onClearSearch: () => void;
  readonly onClearFilter: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const words = query.trim();
  // Blocked only, and nothing waits on open work (G2 design §3.3).
  const blockedAlone = filter.filter.blocked === true && filterCountOf(filter) === 1;
  const filterWords = blockedAlone
    ? t('projects.filter.blockedEmpty')
    : t('projects.toolbar.noFilterMatch');
  const clearFilterWords = blockedAlone
    ? t('projects.filter.showAll')
    : t('projects.toolbar.clearFilter');
  const searched = words !== '';
  return (
    <p className="px-2 py-12 text-center text-row text-ink-tertiary">
      {searched ? t('projects.toolbar.noMatch', { query: words }) : filterWords}{' '}
      <button
        type="button"
        onClick={searched ? onClearSearch : onClearFilter}
        className="font-medium text-accent-text hover:underline"
      >
        {searched ? t('projects.toolbar.clearSearch') : clearFilterWords}
      </button>
    </p>
  );
};
