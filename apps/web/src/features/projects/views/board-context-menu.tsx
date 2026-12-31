/** The Board's one context menu, opened for the card asked (D-417): that card's own, or the chosen cards' where it is one of several. */
import { Fragment } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { ContextAnchor, type ItemContextMenu } from '../parts/item-context-menu';
import { CardMenu, type CardMenuBoard } from './board-card-menu';
import type { ChosenChanges } from './chosen-changes';
import { ChosenMenu, type ChosenSubject } from './chosen-menu';
import type { CardLook } from './use-card-look';

const NO_CARDS: readonly SnapshotItem[] = [];

export const BoardContextMenu = ({
  menu,
  board,
  look,
  changes,
}: {
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly board: CardMenuBoard;
  readonly look: CardLook;
  readonly changes: ChosenChanges;
}): React.JSX.Element | null => {
  const { work, actions, me } = board;
  const { target } = menu;
  if (target === null) return null;
  // The card it is open for, as the board holds it now; one gone meanwhile has nothing left to act on.
  const card = work.items.find((item) => item.id === target.subject.itemId);
  if (card === undefined) return null;
  // The cards chosen with it where it was asked among several chosen, as the board holds them now; else none.
  const together = new Set(target.subject.chosen);
  const chosen =
    together.size === 0 ? NO_CARDS : work.items.filter((item) => together.has(item.id));
  const onOpenChange = (open: boolean): void => {
    if (!open) menu.close(target.n);
  };
  const onClosed = (): void => {
    menu.closed(target.n, () => {
      actions.view.current?.focusItem(card.id);
    });
  };
  if (chosen.length > 0)
    // A card among several chosen opens the menu for them all, as the List's row does (D-417).
    return (
      <ChosenMenu
        target={target}
        work={work}
        items={chosen}
        me={me}
        keyOf={(item) => itemKeyOf(work.project.key, item.number)}
        bulk={changes.change}
        onDelete={changes.remove}
        onOpenChange={onOpenChange}
        onClosed={onClosed}
      />
    );
  return (
    <ContextAnchor box={target.box}>
      {/* Keyed by the opening: one opened anew never carries the last one's picker. */}
      <Fragment key={target.n}>
        <CardMenu
          board={board}
          item={card}
          facts={look.factsOf(card)}
          context={{ target, onOpenChange, onClosed }}
        />
      </Fragment>
    </ContextAnchor>
  );
};
