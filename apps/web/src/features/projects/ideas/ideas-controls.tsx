/**
 * What a person chooses in Fikirler over the ideas themselves (D-451): the tab, and on a list its kind, its source and its order.
 * Every choice is an address; the screen draws what the address names.
 */
import type { IdeaKind, IdeaSort, IdeaSource } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { PageTabs } from '../../../ui/page-tabs';
import { PRESS_AREA } from '../../../ui/press-area';
import { useWorkspace } from '../../shell/workspace';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, WorkMenuChoice } from '../parts/work-menu';
import {
  IDEA_SORT_CHOICES,
  IDEA_SOURCE_CHOICES,
  IDEA_TABS,
  ideasSearch,
  onTab,
  type IdeasAddress,
} from './ideas-model';

const TAB_GLYPH = { awaiting: 'tray', decided: 'check', lifecycle: 'trend' } as const;

const menuTrigger = (label: string, value: string): React.ReactElement => (
  <WorkButton className={PRESS_AREA}>
    <span>{label}</span>
    <span className="font-normal text-ink-tertiary">{value}</span>
  </WorkButton>
);

const FilterMenu = <T extends string>({
  label,
  value,
  choices,
  words,
  onChoose,
}: {
  readonly label: string;
  readonly value: T | null;
  readonly choices: readonly T[];
  readonly words: (choice: T) => string;
  readonly onChoose: (choice: T | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenu
      label={label}
      trigger={menuTrigger(label, value === null ? t('projects.ideas.filter.all') : words(value))}
    >
      <WorkMenuChoice
        checked={value === null}
        onSelect={() => {
          onChoose(null);
        }}
      >
        {t('projects.ideas.filter.all')}
      </WorkMenuChoice>
      {choices.map((choice) => (
        <WorkMenuChoice
          key={choice}
          checked={value === choice}
          onSelect={() => {
            onChoose(choice);
          }}
        >
          {words(choice)}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

const SortMenu = ({
  value,
  onChoose,
}: {
  readonly value: IdeaSort;
  readonly onChoose: (sort: IdeaSort) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.ideas.filter.sort');
  return (
    <WorkMenu label={label} trigger={menuTrigger(label, t(`projects.ideas.sort.${value}`))}>
      {IDEA_SORT_CHOICES.map((sort) => (
        <WorkMenuChoice
          key={sort}
          checked={value === sort}
          onSelect={() => {
            onChoose(sort);
          }}
        >
          {t(`projects.ideas.sort.${sort}`)}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

/** The place's three views, each an address of its own. */
export const IdeaTabs = ({ address }: { readonly address: IdeasAddress }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <div className="mt-5">
      <PageTabs
        label={t('projects.ideas.tabs')}
        value={address.tab}
        choices={IDEA_TABS.map((tab) => ({
          value: tab,
          label: t(`projects.ideas.tab.${tab}`),
          glyph: <WorkGlyph name={TAB_GLYPH[tab]} size="sm" />,
        }))}
        link={(tab, given) => (
          <Link
            {...given}
            to="projectsIdeas"
            params={{ slug: workspace.slug }}
            search={ideasSearch(onTab(address, tab)).slice(1)}
          />
        )}
      />
    </div>
  );
};

/** What a list shows and in which order. */
export const IdeaFilters = ({
  address,
  onChange,
}: {
  readonly address: IdeasAddress;
  readonly onChange: (next: IdeasAddress) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <FilterMenu<IdeaKind>
        label={t('projects.ideas.filter.kind')}
        value={address.kind}
        choices={['idea', 'bug']}
        words={(kind) => t(`projects.ideas.kind.${kind}`)}
        onChoose={(kind) => {
          onChange({ ...address, kind, ideaId: null });
        }}
      />
      <FilterMenu<IdeaSource>
        label={t('projects.ideas.filter.source')}
        value={address.source}
        choices={IDEA_SOURCE_CHOICES}
        words={(source) => t(`projects.ideas.source.${source}`)}
        onChoose={(source) => {
          onChange({ ...address, source, ideaId: null });
        }}
      />
      <SortMenu
        value={address.sort}
        onChoose={(sort) => {
          onChange({ ...address, sort });
        }}
      />
    </div>
  );
};
