/**
 * The Board's card options (UI-C, 2026-12-08), in its toolbar after Fields (the view's, shared with the List): the colour of a
 * card's left edge, and the density, which every Projects table shares (`density.ts`). Every choice keeps the
 * menu open and shows on the board at once, as Linear's Display and Asana's Customize do; Escape, a click outside or the button
 * closes it. A person's own, kept on this device (`card-options.ts`); a reader has them too, since they change nothing but how
 * the Board looks to them. Changed from the defaults, the button carries a dot and the menu ends with Reset. On a phone the
 * button is its glyph alone.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { DEFAULT_CARD_OPTIONS, offeredAccents, shownAccent, useCardOptions } from './card-options';
import { setDensity, useDensity, type Density } from './density';
import { WorkButton } from './work-button';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './work-menu';

const DENSITIES: readonly Density[] = ['comfortable', 'compact'];

export const CardOptionsMenu = ({
  columnsAreStatuses,
  moveHint,
}: {
  /** Whether the cards stand in columns of statuses, where a status colour is not offered (by person, it is). */
  readonly columnsAreStatuses: boolean;
  /** How a card is moved, said at the menu's foot for who may move one (views gap V2: no room for it on the toolbar). */
  readonly moveHint?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const [options, choose] = useCardOptions(user.id);
  const density = useDensity();
  const accent = shownAccent(options.accent, columnsAreStatuses);
  const changed = accent !== DEFAULT_CARD_OPTIONS.accent;
  const label = changed
    ? t('projects.board.cardOptionsChanged')
    : t('projects.board.cardOptionsLabel');
  return (
    <WorkMenu
      align="end"
      label={t('projects.board.cardOptionsLabel')}
      trigger={
        <WorkButton
          glyph="layers"
          aria-label={label}
          className="relative max-phone:min-h-touch max-phone:min-w-touch"
        >
          <span className="max-phone:hidden">{t('projects.board.cardOptionsLabel')}</span>
          {changed ? (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 size-dot rounded-pill bg-accent"
            />
          ) : null}
        </WorkButton>
      }
    >
      <WorkMenuLabel>{t('projects.board.accent')}</WorkMenuLabel>
      {offeredAccents(columnsAreStatuses).map((choice) => (
        <WorkMenuChoice
          key={choice}
          keepOpen
          checked={accent === choice}
          onSelect={() => {
            choose({ ...options, accent: choice });
          }}
        >
          {t(`projects.board.accent.${choice}`)}
        </WorkMenuChoice>
      ))}
      <WorkMenuSeparator />
      <WorkMenuLabel>{t('projects.board.density')}</WorkMenuLabel>
      {DENSITIES.map((choice) => (
        <WorkMenuChoice
          key={choice}
          keepOpen
          checked={density === choice}
          onSelect={() => {
            setDensity(choice);
          }}
        >
          {t(`projects.board.density.${choice}`)}
        </WorkMenuChoice>
      ))}
      {changed ? (
        <>
          <WorkMenuSeparator />
          <WorkMenuItem
            glyph="reset"
            onSelect={() => {
              choose(DEFAULT_CARD_OPTIONS);
            }}
          >
            {t('projects.board.cardOptionsReset')}
          </WorkMenuItem>
        </>
      ) : null}
      {moveHint === undefined ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuLabel>{moveHint}</WorkMenuLabel>
        </>
      )}
    </WorkMenu>
  );
};
