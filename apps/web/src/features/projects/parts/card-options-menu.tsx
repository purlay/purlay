/**
 * The Board's card options (UI-C, 2026-12-08), in its toolbar where the List has Group, Sort and density: the fields a card shows,
 * each on or off with the menu kept open so several are set in one visit, the colour of a card's left edge, and the cards' size,
 * which is the density every Projects table shares (`density.ts`). A person's own, kept on this device (`card-options.ts`); a
 * reader has them too, since they change nothing but how the Board looks to them. On a phone the button is its glyph alone.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { CARD_ACCENTS, CARD_FIELDS, useCardOptions, type CardField } from './card-options';
import { setDensity, useDensity, type Density } from './density';
import { WorkButton } from './work-button';
import {
  WorkMenu,
  WorkMenuCheck,
  WorkMenuChoice,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './work-menu';

const DENSITIES: readonly Density[] = ['comfortable', 'compact'];

export const CardOptionsMenu = (): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const [options, choose] = useCardOptions(user.id);
  const density = useDensity();
  const toggle = (field: CardField, shown: boolean): void => {
    const hidden = new Set(options.hidden);
    if (shown) hidden.delete(field);
    else hidden.add(field);
    choose({ ...options, hidden });
  };
  return (
    <WorkMenu
      align="end"
      label={t('projects.board.cardOptionsLabel')}
      trigger={
        <WorkButton glyph="eye" aria-label={t('projects.board.cardOptionsLabel')}>
          <span className="max-phone:hidden">{t('projects.board.cardOptionsLabel')}</span>
        </WorkButton>
      }
    >
      <WorkMenuLabel>{t('projects.board.cardFields')}</WorkMenuLabel>
      {CARD_FIELDS.map((field) => (
        <WorkMenuCheck
          key={field}
          checked={!options.hidden.has(field)}
          onCheckedChange={(shown) => {
            toggle(field, shown);
          }}
        >
          {t(`projects.board.field.${field}`)}
        </WorkMenuCheck>
      ))}
      <WorkMenuSeparator />
      <WorkMenuLabel>{t('projects.board.accent')}</WorkMenuLabel>
      {CARD_ACCENTS.map((accent) => (
        <WorkMenuChoice
          key={accent}
          checked={options.accent === accent}
          onSelect={() => {
            choose({ ...options, accent });
          }}
        >
          {t(`projects.board.accent.${accent}`)}
        </WorkMenuChoice>
      ))}
      <WorkMenuSeparator />
      <WorkMenuLabel>{t('projects.board.density')}</WorkMenuLabel>
      {DENSITIES.map((choice) => (
        <WorkMenuChoice
          key={choice}
          checked={density === choice}
          onSelect={() => {
            setDensity(choice);
          }}
        >
          {t(`projects.board.density.${choice}`)}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};
