/** A Board card's quick actions, on the raised strip at its top right. */
import { cn } from '../../../ui/cn';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkIconButton, type IconPressArea } from '../parts/work-button';
import { livelyIconClasses } from './lively-icon';

/**
 * A card's quick actions (Board design v1): Assign to me, Change due date and Open, then its menu, small buttons on a raised
 * strip at its top right, shown on hover and on focus within the card; on a touch screen always, and on a phone its menu
 * alone, which holds the same actions at a finger's size. Who may not change the item has Open and the menu. The quick
 * buttons are drawn only for the card the person is at (`live`): a board of thousands mounts their tips and pickers for one card,
 * not every one (the Board's 4× CPU budget, `projects-performance.e2e.ts`).
 */
export const CardToolbar = ({
  label,
  live,
  edit,
  mine,
  onAssignMe,
  pickDue,
  onOpen,
  menu,
}: {
  readonly label: string;
  /** The card is under the pointer, pressed or focused: its quick buttons are drawn. */
  readonly live: boolean;
  readonly edit: boolean;
  /** Already the person's own: Assign to me does nothing then, and is not offered. */
  readonly mine: boolean;
  readonly onAssignMe: () => void;
  readonly pickDue: (trigger: React.ReactElement) => React.ReactNode;
  readonly onOpen: () => void;
  readonly menu: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const quick = cn('max-phone:hidden', livelyIconClasses);
  // The strip's first button leads the run's press areas out to the left; the menu, always last, trails them out to the right.
  const first = live && edit && !mine ? 'assign' : live && edit ? 'due' : 'open';
  const pressOf = (button: typeof first): IconPressArea => (button === first ? 'lead' : 'inner');
  const stop = (event: React.SyntheticEvent): void => {
    event.stopPropagation();
  };
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-card-toolbar=""
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      className={cn(
        // Raised with its own edge, so it stands off the card in every theme, a dark one too.
        'absolute top-2 right-2 z-raised flex items-center gap-0-5 rounded-2 bg-table-surface p-0-5 shadow-raised-edge',
        // On a phone only the menu stands, a finger's 44 in the card's corner, over its key line, no strip over its title.
        'max-phone:top-0 max-phone:right-0 max-phone:bg-transparent max-phone:p-0 max-phone:shadow-none',
        'opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 has-aria-expanded:opacity-100 touch-only:opacity-100',
        // Not there while the board carries a card, over the card picked up and the cards it passes alike. Hidden by the board's
        // one attribute, not taken away: a strip drawn anew for every card at each pickup and drop held the page for half a
        // second on a column of a hundred cards (D-369).
        'in-data-board-dragging:invisible',
      )}
    >
      {live && edit && !mine ? (
        <WorkIconButton
          glyph="user"
          size="sm"
          press={pressOf('assign')}
          tabIndex={-1}
          label={t('projects.list.assignMe')}
          className={quick}
          onClick={onAssignMe}
        />
      ) : null}
      {live && edit
        ? pickDue(
            <WorkIconButton
              glyph="calendar"
              size="sm"
              press={pressOf('due')}
              tabIndex={-1}
              label={t('projects.menu.changeDue')}
              className={quick}
            />,
          )
        : null}
      {live ? (
        <WorkIconButton
          glyph="arrow-right"
          size="sm"
          press={pressOf('open')}
          tabIndex={-1}
          label={t('projects.list.open')}
          className={quick}
          onClick={onOpen}
        />
      ) : null}
      {menu}
    </div>
  );
};
