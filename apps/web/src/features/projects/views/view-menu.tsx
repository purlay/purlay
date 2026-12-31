/**
 * A view's own menu (D-389): whose it is, then every action on it, each that the person may not take said disabled with why.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import { useWorkCopier } from '../parts/work-toast';
import { VIEW_PARAM } from './project-views';
import {
  mayChange,
  mayDefaultForProject,
  mayReorder,
  mayShare,
  type BarView,
  type ViewRights,
  type ViewsRead,
} from './saved-views';
import type { ViewPlacing } from './use-view-placing';
import { MenuOwner } from './view-bar';
import { isStandardId } from './view-names';

export interface ViewMenuProps extends Pick<
  ViewPlacing,
  'setDefault' | 'share' | 'partIds' | 'move' | 'remove'
> {
  readonly id: string;
  /** The saved view; none for a standard view. */
  readonly view: BarView | undefined;
  readonly defaults: ViewsRead['defaults'] | undefined;
  readonly rights: ViewRights;
  /** A person's name by id: who shared a view. */
  readonly nameOfPerson: (userId: string) => string | null;
  readonly pathname: string;
  readonly rename: (id: string) => void;
  readonly duplicate: (id: string) => Promise<void>;
}

export const ViewMenu = (props: ViewMenuProps): React.JSX.Element => {
  const { id, view, rights, pathname, rename, duplicate, share } = props;
  const { t } = useI18n();
  const copy = useWorkCopier();
  const changeable = view !== undefined && mayChange(view, rights);
  return (
    <>
      <Owner {...props} />
      {changeable ? (
        <WorkMenuItem
          glyph="edit"
          shortcut="F2"
          onSelect={() => {
            rename(id);
          }}
        >
          {t('projects.views.rename')}
        </WorkMenuItem>
      ) : view !== undefined && rights.write ? (
        <WorkMenuItem glyph="edit" disabled description={t('projects.views.whyChange')}>
          {t('projects.views.rename')}
        </WorkMenuItem>
      ) : null}
      {rights.write ? (
        <WorkMenuItem glyph="copy" onSelect={() => void duplicate(id)}>
          {t('projects.views.duplicate')}
        </WorkMenuItem>
      ) : null}
      <WorkMenuItem
        glyph="link"
        onSelect={() => {
          const params = new URLSearchParams({ [VIEW_PARAM]: id });
          copy(
            `${window.location.origin}${pathname}?${params.toString()}`,
            t('projects.views.linkCopied'),
          );
        }}
      >
        {t('projects.views.copyLink')}
      </WorkMenuItem>
      {rights.write ? <Defaults {...props} /> : null}
      {view !== undefined && mayShare(view, rights) ? (
        <WorkMenuItem
          glyph={view.visibility === 'personal' ? 'people' : 'lock'}
          onSelect={() => {
            share(view);
          }}
        >
          {t(view.visibility === 'personal' ? 'projects.views.share' : 'projects.views.unshare')}
        </WorkMenuItem>
      ) : null}
      <Order {...props} />
      <Deletion {...props} />
    </>
  );
};

const Owner = ({ view, rights, nameOfPerson }: ViewMenuProps): React.JSX.Element => {
  const { t } = useI18n();
  const sharedBy = (userId: string | null): string => {
    const name = userId === null ? null : nameOfPerson(userId);
    return name === null
      ? t('projects.views.sharedWithProject')
      : t('projects.views.sharedBy', { name });
  };
  const words =
    view === undefined
      ? t('projects.views.standard')
      : view.visibility === 'personal'
        ? t('projects.views.onlyYou')
        : view.createdBy === rights.me
          ? t('projects.views.sharedByYou')
          : sharedBy(view.createdBy);
  return (
    <MenuOwner
      words={words}
      glyph={view === undefined ? 'layers' : view.visibility === 'shared' ? 'people' : 'lock'}
    />
  );
};

/** The person's default and the project's, each a choice this view holds or not. */
const Defaults = ({ id, view, defaults, rights, setDefault }: ViewMenuProps): React.JSX.Element => {
  const { t } = useI18n();
  const mine = defaults?.mine;
  const projects = defaults?.project;
  const isChoice = (choice: typeof mine): boolean =>
    choice != null && ('kind' in choice ? choice.kind === id : choice.viewId === id);
  const forProject = mayDefaultForProject(view ?? (isStandardId(id) ? id : 'list'), rights);
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuChoice
        toggle
        mark={<WorkGlyph name="home" className="text-ink-tertiary" />}
        checked={isChoice(mine)}
        onSelect={() => {
          setDefault('me', id, !isChoice(mine));
        }}
        description={t('projects.views.myDefaultHint')}
      >
        {t('projects.views.myDefault')}
      </WorkMenuChoice>
      {forProject ? (
        <WorkMenuChoice
          toggle
          mark={<WorkGlyph name="flag" className="text-ink-tertiary" />}
          checked={isChoice(projects)}
          onSelect={() => {
            setDefault('project', id, !isChoice(projects));
          }}
          description={t('projects.views.projectDefaultHint')}
        >
          {t('projects.views.projectDefault')}
        </WorkMenuChoice>
      ) : !rights.leads && view?.visibility !== 'personal' ? (
        // A personal view is never a project's default, whoever asks: nothing to explain there.
        <WorkMenuItem glyph="flag" disabled description={t('projects.views.whyProjectDefault')}>
          {t('projects.views.projectDefault')}
        </WorkMenuItem>
      ) : null}
    </>
  );
};

/** Move left and right within the view's part. */
const Order = ({ view, rights, partIds, move }: ViewMenuProps): React.JSX.Element | null => {
  const { t } = useI18n();
  if (view === undefined) return null;
  const ids = partIds(view.visibility);
  const at = ids.indexOf(view.id);
  const ordering = mayReorder(view.visibility, rights);
  // A view alone in its part has nowhere to go: no Move at all, rather than two that do nothing.
  if (ordering && at !== -1 && ids.length > 1)
    return (
      <>
        <WorkMenuSeparator />
        <WorkMenuItem
          glyph="arrow-left"
          disabled={at === 0}
          onSelect={() => {
            move(view, -1);
          }}
        >
          {t('projects.views.moveLeft')}
        </WorkMenuItem>
        <WorkMenuItem
          glyph="arrow-right"
          disabled={at === ids.length - 1}
          onSelect={() => {
            move(view, 1);
          }}
        >
          {t('projects.views.moveRight')}
        </WorkMenuItem>
      </>
    );
  if (ordering || !rights.write) return null;
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuItem glyph="move" disabled description={t('projects.views.whyOrder')}>
        {t('projects.views.move')}
      </WorkMenuItem>
    </>
  );
};

const Deletion = ({ view, rights, remove }: ViewMenuProps): React.JSX.Element | null => {
  const { t } = useI18n();
  if (view === undefined) return null;
  const changeable = mayChange(view, rights);
  if (!changeable && !rights.write) return null;
  return (
    <>
      <WorkMenuSeparator />
      {changeable ? (
        <WorkMenuItem
          glyph="trash"
          danger
          onSelect={() => {
            remove(view);
          }}
        >
          {t('projects.views.delete')}
        </WorkMenuItem>
      ) : (
        <WorkMenuItem glyph="trash" disabled description={t('projects.views.whyChange')}>
          {t('projects.views.delete')}
        </WorkMenuItem>
      )}
    </>
  );
};
