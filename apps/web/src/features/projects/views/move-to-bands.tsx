/**
 * Move to group in a card's menu, on a Board cut across (D-542): the bands drawn, the card's own checked, and one that takes no such
 * card saying why. How touch moves a card to another band, the drag being the pointer's.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkMenuChoice, WorkMenuSub } from '../parts/work-menu';
import type { BandMove } from './use-crossing';

export interface BandChoice {
  readonly band: BandMove;
  /** The card stands in it. */
  readonly own: boolean;
  /** Why it takes no such card. */
  readonly reason: string | null;
}

export const MoveToBands = ({
  choicesOf,
  onMove,
}: {
  /** Asked as the menu is drawn, not of every card that has one. */
  readonly choicesOf: () => readonly BandChoice[];
  readonly onMove: (to: BandMove) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const choices = choicesOf();
  const own = choices.find((choice) => choice.own)?.band.title;
  return (
    <WorkMenuSub
      glyph="layers"
      label={t('projects.board.across.moveTo')}
      {...(own === undefined ? {} : { trail: own, trailGives: true })}
    >
      {choices.map(({ band, own: here, reason }) => (
        <WorkMenuChoice
          key={band.fold}
          checked={here}
          disabled={reason !== null}
          {...(reason === null
            ? {}
            : { description: reason.charAt(0).toLocaleUpperCase(locale) + reason.slice(1) })}
          onSelect={() => {
            if (!here) onMove(band);
          }}
        >
          {band.title}
        </WorkMenuChoice>
      ))}
    </WorkMenuSub>
  );
};
