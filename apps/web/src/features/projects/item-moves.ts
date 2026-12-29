/**
 * An item moved under another place (G0c CO-P7, G1.2), wherever it was asked from — the item menu of a row, a card or the panel,
 * the panel's Stage — said one way: once the server has taken it, the List opens down to where it went and a toast names the
 * place, a stage by its words and never by its key (UX-M4), with Undo, which puts it back under the parent it left, in its place
 * among its siblings there (r3 M8): manual order is the List's first order, and a move's Undo must not change it. A refused move
 * is said only as the refusal, by the place that asked (beside the row, in the panel).
 */
import { itemKeyOf, type SnapshotItem, type UpdateWorkItemRequest } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkToast } from './parts/work-toast';
import { isContainer, noContainerWords, stageType } from './project-work';
import { usePutBack } from './put-back';
import { placeAfter, siblingBefore } from './views/manual-order';
import type { ItemChange, ProjectWork, WorkActions } from './views/project-views';

/** A change of the item's parent, sent the way the asking place sends its changes; `accepted` once the server took it. */
export type ParentChange = (
  item: SnapshotItem,
  shown: Parameters<ItemChange>[1],
  request: UpdateWorkItemRequest,
  accepted: () => void,
  /** The item an Undo was asked of, which its change is guarded against. */
  seen?: SnapshotItem,
) => void;

/** The screen's own way: a refusal is said beside the item's row. */
export const screenParentChange =
  (actions: WorkActions): ParentChange =>
  (item, shown, request, accepted, seen) => {
    actions.change(
      item,
      shown,
      request,
      (end) => {
        if (end === 'accepted') accepted();
      },
      undefined,
      seen,
    );
  };

/**
 * A row or card moved by its menu is drawn anew where it went, and the focus the menu held went with the old one: once it is
 * drawn there (two frames), the focus goes to it, so the keys carry on from it. A focus somewhere else is the person's own, and
 * stays.
 */
const followWithFocus = (actions: WorkActions, itemId: string): void => {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) actions.focusItem.current?.(itemId);
    });
  });
};

export const useMoveUnder = (
  work: ProjectWork,
  actions: WorkActions,
  change: ParentChange,
): ((item: SnapshotItem, parent: SnapshotItem | null) => void) => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const container = stageType(work.project);
  const putBack = usePutBack(work.project, actions);
  return (item, parent) => {
    const key = itemKeyOf(work.project.key, item.number);
    const was = item.parentId;
    const to = parent?.id ?? null;
    const before = siblingBefore(work.allItems ?? work.items, item);
    change(item, { parentId: to }, { parentId: to }, () => {
      actions.revealItem?.current?.(item.id);
      followWithFocus(actions, item.id);
      show({
        glyph: 'check',
        message:
          parent === null
            ? container === undefined
              ? t('projects.work.movedTop', { key })
              : t('projects.work.movedOut', {
                  key,
                  place: noContainerWords(t, locale, container),
                })
            : isContainer(work.project, parent)
              ? t('projects.work.movedToStage', { key, stage: parent.title })
              : t('projects.work.movedUnder', {
                  key,
                  parent: `${itemKeyOf(work.project.key, parent.number)} ${parent.title}`,
                }),
        // One toast an item: a later move takes the earlier one's place, so no Undo says one move and takes back two.
        tag: `move:${item.id}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          putBack({
            item,
            left: { parentId: to },
            back: (items) => {
              const place = placeAfter(items, item.id, was, before);
              return {
                shown: { parentId: was, ...(place.rank === null ? {} : { rank: place.rank }) },
                request: {
                  parentId: was,
                  ...(place.after === undefined ? {} : { after: place.after }),
                },
              };
            },
            send: (now, { shown, request }) => {
              change(
                now,
                shown,
                request,
                () => {
                  actions.revealItem?.current?.(item.id);
                },
                now,
              );
            },
          });
        },
      });
    });
  };
};
