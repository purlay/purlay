/**
 * The "Görünüm" menu at the filter bar's end (#2386, the approved picture): the built-in open items and the workspace's saved
 * views to show, the order, and what may be done with the one shown. A guest only shows; a shared view is changed by its
 * maker, an owner or an admin, its order by an owner or an admin, and it is made personal by its maker alone (D-547).
 */
import { useRef, useState } from 'react';
import type { SavedViewVisibility, WorkspaceView } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WorkButton } from '../parts/work-button';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuSeparator,
} from '../parts/work-menu';
import { useCanEditProjects } from '../projects-api';
import { NameViewDialog } from './name-view-dialog';
import type { ViewWrites } from './use-item-views';
import { definitionOf, type ListSort, type ListState } from './view-model';

export interface ViewsMenuProps {
  readonly views: readonly WorkspaceView[];
  /** The saved view shown; none for the built-in one. */
  readonly current: WorkspaceView | null;
  readonly state: ListState;
  readonly modified: boolean;
  readonly writes: ViewWrites;
  /** Shows a view, `null` for the built-in one, with no change over it. */
  readonly onShow: (viewId: string | null) => void;
  /** The view now holds what was changed over it: the address no longer does. */
  readonly onSaved: () => void;
  /** Drops what differs from the view shown. */
  readonly onReset: () => void;
  readonly onSort: (sort: ListSort) => void;
}

type Asked = 'saveAs' | 'rename' | 'delete' | null;

/** What the person may do with the view shown (D-547). */
const useRights = (
  current: WorkspaceView | null,
): {
  readonly make: boolean;
  readonly change: boolean;
  readonly order: boolean;
  readonly unshare: boolean;
} => {
  const make = useCanEditProjects();
  const { user } = useSession();
  const { role } = useWorkspace();
  const admin = role !== 'member';
  const own = current?.createdBy === user.id;
  const change = make && (own || (current?.visibility === 'shared' && admin));
  return {
    make,
    change,
    order: make && current !== null && (current.visibility === 'personal' || admin),
    // A shared view is made personal by its maker alone; a personal one is shared by its own.
    unshare: make && own,
  };
};

const ViewActions = ({
  props,
  ask,
}: {
  readonly props: ViewsMenuProps;
  readonly ask: (asked: Asked) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { views, current, state, modified, writes, onReset, onSaved } = props;
  const rights = useRights(current);
  const part = views.filter((view) => view.visibility === current?.visibility);
  const at = part.findIndex((view) => view.id === current?.id);
  if (!rights.make && !modified) return null;
  return (
    <>
      <WorkMenuSeparator />
      {modified && rights.change && current !== null ? (
        <WorkMenuItem
          glyph="check"
          onSelect={() => {
            void writes
              .update(current.id, {
                definition: definitionOf(state, current.definition),
                expectedUpdatedAt: current.updatedAt,
              })
              .then((saved) => {
                if (saved) onSaved();
              });
          }}
        >
          {t('projects.allItems.view.save')}
        </WorkMenuItem>
      ) : null}
      {rights.make ? (
        <WorkMenuItem
          glyph="plus"
          onSelect={() => {
            ask('saveAs');
          }}
        >
          {t('projects.allItems.view.saveAs')}
        </WorkMenuItem>
      ) : null}
      {modified ? (
        <WorkMenuItem glyph="reset" onSelect={onReset}>
          {t('projects.allItems.view.reset')}
        </WorkMenuItem>
      ) : null}
      {rights.change && current !== null ? (
        <WorkMenuItem
          glyph="edit"
          onSelect={() => {
            ask('rename');
          }}
        >
          {t('projects.allItems.view.rename')}
        </WorkMenuItem>
      ) : null}
      {rights.unshare && current !== null ? (
        <WorkMenuItem
          glyph="user"
          onSelect={() => {
            void writes.share(current.id, current.visibility !== 'shared');
          }}
        >
          {t(
            current.visibility === 'shared'
              ? 'projects.allItems.view.unshare'
              : 'projects.allItems.view.share',
          )}
        </WorkMenuItem>
      ) : null}
      {rights.order && current !== null && part.length > 1 ? (
        <>
          <WorkMenuItem
            glyph="chevron"
            disabled={at <= 0}
            onSelect={() => {
              void writes.move(current, -1);
            }}
          >
            {t('projects.allItems.view.up')}
          </WorkMenuItem>
          <WorkMenuItem
            glyph="chevron"
            disabled={at === part.length - 1}
            onSelect={() => {
              void writes.move(current, 1);
            }}
          >
            {t('projects.allItems.view.down')}
          </WorkMenuItem>
        </>
      ) : null}
      {rights.change && current !== null ? (
        <WorkMenuItem
          glyph="trash"
          danger
          onSelect={() => {
            ask('delete');
          }}
        >
          {t('projects.allItems.view.delete')}
        </WorkMenuItem>
      ) : null}
    </>
  );
};

const ViewDialogs = ({
  props: { current, state, writes, onShow },
  asked,
  onClose,
  returnFocus,
}: {
  readonly props: ViewsMenuProps;
  readonly asked: Asked;
  readonly onClose: () => void;
  readonly returnFocus: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (asked === 'saveAs')
    return (
      <NameViewDialog
        title={t('projects.views.saveAsNewTitle')}
        initial=""
        asksWho
        onClose={onClose}
        onSubmit={async (name, visibility: SavedViewVisibility) => {
          const id = crypto.randomUUID();
          const made = await writes.create({
            id,
            name,
            kind: 'list',
            visibility,
            definition: definitionOf(state, current?.definition),
          });
          if (made) onShow(id);
          return made;
        }}
      />
    );
  if (current === null) return null;
  if (asked === 'rename')
    return (
      <NameViewDialog
        title={t('projects.views.rename')}
        initial={current.name}
        asksWho={false}
        onClose={onClose}
        onSubmit={(name) =>
          writes.update(current.id, { name, expectedUpdatedAt: current.updatedAt })
        }
      />
    );
  return (
    <WorkConfirmDialog
      open={asked === 'delete'}
      onOpenChange={onClose}
      title={t('projects.allItems.view.deleteTitle', { name: current.name })}
      description={t(
        current.visibility === 'shared'
          ? 'projects.allItems.view.deleteShared'
          : 'projects.allItems.view.deletePersonal',
      )}
      confirmLabel={t('projects.views.delete')}
      confirmGlyph="trash"
      returnFocus={returnFocus}
      onConfirm={() => {
        // Left only once it is gone: a refusal is said and the view stays on screen.
        void writes.remove(current.id).then((removed) => {
          if (removed) onShow(null);
        });
      }}
    />
  );
};

export const ViewsMenu = (props: ViewsMenuProps): React.JSX.Element => {
  const { t } = useI18n();
  const { views, current, state, modified, onShow, onSort } = props;
  const [asked, setAsked] = useState<Asked>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Opened once the menu has gone, so the dialog takes the focus and gives it back to the button.
  const next = useRef<Asked>(null);
  const name = current?.name ?? t('projects.allItems.open');
  const parts: readonly { readonly visibility: SavedViewVisibility; readonly label: string }[] = [
    { visibility: 'shared', label: t('projects.allItems.view.shared') },
    { visibility: 'personal', label: t('projects.allItems.view.mine') },
  ];
  return (
    <>
      <WorkMenu
        label={t('projects.allItems.view.menu')}
        align="end"
        trigger={
          <WorkButton ref={button} tier="ghost" glyph="bookmark" press="grown">
            {t('projects.dashboard.saved.view')}{' '}
            <span className="max-w-list-who truncate font-normal text-ink-tertiary">{name}</span>
            {modified ? (
              // A mark, not words: the chips and the menu stay on one line. A screen reader hears the words.
              <>
                <span aria-hidden="true" className="text-accent-text">
                  •
                </span>
                <VisuallyHidden>{t('projects.allItems.view.modified')}</VisuallyHidden>
              </>
            ) : null}
            <WorkGlyph name="chevron" className="text-ink-tertiary" />
          </WorkButton>
        }
        onCloseAutoFocus={(event) => {
          if (next.current === null) return;
          event.preventDefault();
          setAsked(next.current);
          next.current = null;
        }}
      >
        <WorkMenuChoice
          checked={current === null}
          onSelect={() => {
            onShow(null);
          }}
        >
          {t('projects.allItems.open')}
        </WorkMenuChoice>
        {parts.map(({ visibility, label }) => {
          const part = views.filter((view) => view.visibility === visibility);
          return part.length === 0 ? null : (
            <WorkMenuGroup key={visibility} label={label}>
              {part.map((view) => (
                <WorkMenuChoice
                  key={view.id}
                  checked={current?.id === view.id}
                  onSelect={() => {
                    onShow(view.id);
                  }}
                >
                  {view.name}
                </WorkMenuChoice>
              ))}
            </WorkMenuGroup>
          );
        })}
        <WorkMenuSeparator />
        <WorkMenuGroup label={t('projects.allItems.sort')}>
          {(['due', 'created'] as const).map((sort) => (
            <WorkMenuChoice
              key={sort}
              checked={state.sort === sort}
              onSelect={() => {
                onSort(sort);
              }}
            >
              {t(`projects.allItems.sort.${sort}`)}
            </WorkMenuChoice>
          ))}
        </WorkMenuGroup>
        <ViewActions
          props={props}
          ask={(ask) => {
            next.current = ask;
          }}
        />
      </WorkMenu>
      <ViewDialogs
        props={props}
        asked={asked}
        onClose={() => {
          setAsked(null);
          button.current?.focus();
        }}
        returnFocus={() => {
          button.current?.focus();
        }}
      />
    </>
  );
};
