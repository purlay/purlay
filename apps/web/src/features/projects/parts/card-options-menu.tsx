/**
 * The Board's card options (Board design v1, D-394), in its toolbar after Sort: the cards' density and the fields they show,
 * which are the view's (kept with a saved view and said Modified as any change of it is), then the colour of a card's left
 * edge, the person's own on this device (`card-options.ts`). Every choice keeps the menu open and shows on the board at once,
 * as Linear's Display and Asana's Customize do; Escape, a click outside or the button closes it. A reader has it too: it
 * changes nothing but how the Board looks to them. A colour changed from the default puts a dot on the button and Reset at the
 * menu's foot. On a phone the button is its glyph alone, and the only way to the fields there.
 */
import type { SavedViewDensity } from '@purlay/types';
import { SAVED_VIEW_DENSITIES } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import {
  DEFAULT_CARD_OPTIONS,
  offeredAccents,
  shownAccent,
  useCardOptions,
  type CardAccent,
} from './card-options';
import { DEFAULT_HIDDEN, canonicalHidden, sameHidden, type ViewField } from './view-fields';
import { CardFieldsSection } from '../views/card-fields-menu';
import { WorkButton } from './work-button';
import {
  WorkMenu,
  WorkMenuCheck,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuGroup,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './work-menu';

export const CardOptionsMenu = ({
  fields,
  hidden,
  onHidden,
  card,
  onCard,
  density,
  onDensity,
  columnsSay,
  moveHint,
}: {
  /** The card's fields (`BOARD_FIELDS`), and those the view hides. */
  readonly fields: readonly ViewField[];
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (next: readonly string[]) => void;
  /** The project's fields the cards show, by their columns' keys (F7), and how a check changes them. */
  readonly card: ReadonlySet<string>;
  readonly onCard: (card: readonly string[]) => void;
  /** The view's density. */
  readonly density: SavedViewDensity;
  readonly onDensity: (density: SavedViewDensity) => void;
  /**
   * What the cards' columns say of them: their status or their priority, whose colour is then not offered; `none` (by person,
   * by a field) where every colour is.
   */
  readonly columnsSay: CardAccent;
  /** How a card is moved, said at the menu's foot for who may move one (views gap V2: no room for it on the toolbar). */
  readonly moveHint?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const [options, choose] = useCardOptions(user.id);
  const accent = shownAccent(options.accent, columnsSay);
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
      <WorkMenuGroup label={t('projects.board.density')}>
        {SAVED_VIEW_DENSITIES.map((choice) => (
          <WorkMenuChoice
            key={choice}
            keepOpen
            checked={density === choice}
            onSelect={() => {
              if (choice !== density) onDensity(choice);
            }}
          >
            {t(`projects.board.density.${choice}`)}
          </WorkMenuChoice>
        ))}
      </WorkMenuGroup>
      <WorkMenuSeparator />
      <WorkMenuGroup label={t('projects.board.fields')}>
        {fields.map((field) => (
          <WorkMenuCheck
            key={field.key}
            checked={!hidden.has(field.key)}
            onCheckedChange={(shown) => {
              const next = new Set(hidden);
              if (shown) next.delete(field.key);
              else next.add(field.key);
              onHidden(canonicalHidden([...next]));
            }}
          >
            {t(field.label)}
          </WorkMenuCheck>
        ))}
        {sameHidden([...hidden], DEFAULT_HIDDEN) ? null : (
          <WorkMenuItem
            glyph="reset"
            onSelect={() => {
              onHidden(DEFAULT_HIDDEN);
            }}
          >
            {t('projects.toolbar.fieldsReset')}
          </WorkMenuItem>
        )}
      </WorkMenuGroup>
      <CardFieldsSection card={card} onCard={onCard} />
      <WorkMenuSeparator />
      <WorkMenuGroup label={t('projects.board.accent')}>
        {offeredAccents(columnsSay).map((choice) => (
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
      </WorkMenuGroup>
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
