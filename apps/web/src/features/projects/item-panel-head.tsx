/** The item panel's head (`item-panel.tsx`): where the item is, Follow, Copy link, More, the items beside it, and Close. */
import { useEffect, useState } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { KEEPS_FOCUS } from '../../ui/main';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { FollowButton } from './follow-button';
import { ItemMenu, ItemMenuOpener } from './parts/item-menu';
import { ITEM_PANEL_HEAD } from './parts/panel-waiting';
import { PlacePicker } from './parts/place-picker';
import { WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenuItem, WorkMenuSub } from './parts/work-menu';
import type { ItemEdits } from './use-item-edits';
import type { ItemPlaces } from './use-item-places';
import type { ListDrag } from './views/manual-order';
import type { ProjectWork, WorkActions } from './views/project-views';
import type { DrawnView, ViewHandle } from './views/view-handle';

interface Neighbours {
  readonly previousId: string | null;
  readonly nextId: string | null;
}

/** The item's neighbours in the view's order, read once the view has drawn (it sets the step), and again as the items change. */
export const useNeighbours = (
  itemId: string,
  items: readonly SnapshotItem[],
  view: DrawnView<ViewHandle>,
): Neighbours => {
  const [neighbours, setNeighbours] = useState<Neighbours>({ previousId: null, nextId: null });
  useEffect(() => {
    const drawn = view.current;
    setNeighbours({
      previousId: drawn?.stepItem(itemId, -1) ?? null,
      nextId: drawn?.stepItem(itemId, 1) ?? null,
    });
  }, [view, itemId, items]);
  return neighbours;
};

/** Where the item is: its stage, the item it is under, and its key. It takes the focus as the panel opens. */
export const ItemPlaceLine = ({
  itemId,
  work,
  row,
  stage,
  parent,
  heading,
  onOpen,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly row: SnapshotItem | undefined;
  readonly stage: SnapshotItem | undefined;
  readonly parent: SnapshotItem | undefined;
  readonly heading: React.Ref<HTMLDivElement>;
  readonly onOpen: (itemId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      ref={heading}
      id={`panel-${itemId}`}
      tabIndex={-1}
      // An item opened by its own address comes to its project as the page changes: the panel keeps the focus on a phone too.
      {...{ [KEEPS_FOCUS]: true }}
      className="flex min-w-0 items-center gap-1 text-control font-normal text-ink-tertiary outline-none"
    >
      {/* The panel's own heading: its sections are a level under it. */}
      <VisuallyHidden asChild>
        <h2>{row?.title ?? t('projects.panel.label')}</h2>
      </VisuallyHidden>
      {stage !== undefined && (
        <>
          <WorkGlyph name="flag" size="xs" className="max-phone:hidden" />
          <button
            type="button"
            onClick={() => {
              onOpen(stage.id);
            }}
            className="-my-1 min-w-0 truncate py-1 hover:text-ink max-phone:hidden"
          >
            {stage.title}
          </button>
        </>
      )}
      {parent !== undefined && (
        <>
          <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
          <button
            type="button"
            onClick={() => {
              onOpen(parent.id);
            }}
            className="relative shrink-0 tabular-nums after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:text-ink max-phone:hidden"
          >
            {itemKeyOf(work.project.key, parent.number)}
          </button>
        </>
      )}
      {row !== undefined && (
        <>
          {stage !== undefined && (
            <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
          )}
          <span
            aria-hidden="true"
            // A long key gives way on a phone, never under the buttons.
            className="shrink-0 text-ink-secondary tabular-nums max-phone:min-w-0 max-phone:shrink max-phone:truncate"
          >
            {itemKeyOf(work.project.key, row.number)}
          </span>
        </>
      )}
    </div>
  );
};

/**
 * More's Move under…, offered where the item may go under another item. A component of its own so the places are asked for
 * only when the menu draws its entries, not every time the panel draws.
 */
const MoveUnderOpener = ({
  anywhere,
  onOpen,
}: {
  readonly anywhere: () => boolean;
  readonly onOpen: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (!anywhere()) return null;
  return (
    <ItemMenuOpener glyph="sub" onOpen={onOpen}>
      {t('projects.panel.moveUnder')}
    </ItemMenuOpener>
  );
};

/** More, and the picker its Move under… opens where the menu was. */
export const ItemMore = ({
  work,
  actions,
  item,
  order,
  canEdit,
  edits,
  places,
  projects,
  onMoveUnder,
  onMoveTo,
  onCopyLink,
  onDelete,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly item: SnapshotItem;
  readonly order: ListDrag;
  readonly canEdit: boolean;
  readonly edits: ItemEdits;
  readonly places: ItemPlaces;
  /** The other projects, which an item with nothing under it may move to. */
  readonly projects: readonly { readonly projectId: string; readonly name: string }[];
  readonly onMoveUnder: (item: SnapshotItem, parent: SnapshotItem | null) => void;
  readonly onMoveTo: (project: { readonly projectId: string; readonly name: string }) => void;
  readonly onCopyLink: () => void;
  readonly onDelete: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const holds = work.items.some((each) => each.parentId === item.id);
  return (
    <PlacePicker
      label={t('projects.panel.moveUnder')}
      projectKey={work.project.key}
      places={places.listed}
      outLabel={places.outLabel}
      value={item.parentId}
      open={places.placing}
      onOpenChange={(open) => {
        if (open) edits.begin('parentId');
        else edits.end('parentId');
        places.setPlacing(open);
      }}
      onChange={(parentId) => {
        if (parentId === item.parentId) return;
        onMoveUnder(item, parentId === null ? null : (places.placeById(parentId) ?? null));
      }}
      trigger={
        <ItemMenu
          work={work}
          actions={actions}
          item={item}
          place="panel"
          me={user.id}
          order={order}
          label={t('projects.panel.more')}
          trigger={<WorkIconButton glyph="more" label={t('projects.panel.more')} />}
          onCopyLink={onCopyLink}
          onMove={(parent) => {
            onMoveUnder(item, parent);
          }}
          onDelete={onDelete}
        >
          {/* Under another item, where the shared Move to stage… lists the stages alone. */}
          {canEdit && places.staged && (
            <MoveUnderOpener
              anywhere={places.anywhere}
              onOpen={() => {
                edits.begin('parentId');
                places.setPlacing(true);
              }}
            />
          )}
          {canEdit && !holds && projects.length > 0 && (
            <WorkMenuSub glyph="arrow-right" label={t('projects.panel.moveToProjectMenu')}>
              {projects.map((each) => (
                <WorkMenuItem
                  key={each.projectId}
                  onSelect={() => {
                    onMoveTo(each);
                  }}
                >
                  {each.name}
                </WorkMenuItem>
              ))}
            </WorkMenuSub>
          )}
        </ItemMenu>
      }
    />
  );
};

export const ItemPanelHead = ({
  itemId,
  work,
  row,
  actions,
  neighbours: { previousId, nextId },
  place,
  more,
  onCopyLink,
  onClose,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly row: SnapshotItem | undefined;
  readonly actions: WorkActions;
  readonly neighbours: Neighbours;
  readonly place: React.ReactNode;
  readonly more: React.ReactNode;
  readonly onCopyLink: () => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // J and K are single keys: their caps go with them while they are off (D-453).
  const { shown } = useSingleKeys();
  return (
    <div className={ITEM_PANEL_HEAD}>
      {place}
      <span className="flex-1" />
      {/* Following is a read (a guest follows too), but nothing of an archived project is followed (D-371). */}
      {row !== undefined && work.project.archivedAt === null && <FollowButton itemId={row.id} />}
      <WorkIconButton glyph="link" label={t('projects.list.copyLink')} onClick={onCopyLink} />
      {more}
      {/* The previous and the next item in the view's order, as K and J walk them; disabled at the ends (addendum Q7). */}
      <WorkIconButton
        glyph="chevron-up"
        label={t('projects.panel.prev')}
        shortcut={shown('K')}
        disabled={previousId === null}
        onClick={() => {
          const previous = actions.view.current?.stepItem(itemId, -1) ?? null;
          if (previous !== null) actions.open(previous);
        }}
      />
      <WorkIconButton
        glyph="chevron"
        label={t('projects.panel.next')}
        shortcut={shown('J')}
        disabled={nextId === null}
        onClick={() => {
          const next = actions.view.current?.stepItem(itemId, 1) ?? null;
          if (next !== null) actions.open(next);
        }}
      />
      <WorkIconButton
        glyph="close"
        label={t('projects.panel.close')}
        shortcut="Esc"
        onClick={onClose}
      />
    </div>
  );
};
