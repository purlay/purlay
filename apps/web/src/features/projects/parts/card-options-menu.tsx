/**
 * The Board's card options (UI-C, 2026-12-08), in its toolbar where the List has Group, Sort and density: the fields a card shows,
 * the colour of a card's left edge, and the density, which every Projects table shares (`density.ts`). Every choice keeps the
 * menu open and shows on the board at once, as Linear's Display and Asana's Customize do; Escape, a click outside or the button
 * closes it. A person's own, kept on this device (`card-options.ts`); a reader has them too, since they change nothing but how
 * the Board looks to them. Changed from the defaults, the button carries a dot and the menu ends with Reset. On a phone the
 * button is its glyph alone.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useSession } from '../../session/session';
import {
  CARD_ACCENTS,
  CARD_FIELDS,
  DEFAULT_CARD_OPTIONS,
  useCardOptions,
  type CardField,
} from './card-options';
import { setDensity, useDensity, type Density } from './density';
import { WorkButton } from './work-button';
import { WorkGlyph } from './work-glyph';
import {
  WorkMenu,
  WorkMenuCheck,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
  workMenuItemClasses,
} from './work-menu';

const DENSITIES: readonly Density[] = ['comfortable', 'compact'];

/**
 * One of a group's choices: a radio that keeps the menu open, its tick in the same leading place as the fields' boxes, so the
 * whole menu reads down one column of marks and one of words.
 */
const OptionChoice = ({
  checked,
  onChoose,
  children,
}: {
  readonly checked: boolean;
  readonly onChoose: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.CheckboxItem
    checked={checked}
    role="menuitemradio"
    onSelect={(event) => {
      event.preventDefault();
      onChoose();
    }}
    className={cn(workMenuItemClasses, 'text-ink')}
  >
    <span aria-hidden="true" className="inline-grid size-check shrink-0 place-items-center">
      {checked ? <WorkGlyph name="check" className="text-accent-text" /> : null}
    </span>
    <span className="min-w-0 flex-1 truncate">{children}</span>
  </RadixMenu.CheckboxItem>
);

export const CardOptionsMenu = (): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const [options, choose] = useCardOptions(user.id);
  const density = useDensity();
  const changed = options.hidden.size > 0 || options.accent !== DEFAULT_CARD_OPTIONS.accent;
  const toggle = (field: CardField, shown: boolean): void => {
    const hidden = new Set(options.hidden);
    if (shown) hidden.delete(field);
    else hidden.add(field);
    choose({ ...options, hidden });
  };
  const label = changed
    ? t('projects.board.cardOptionsChanged')
    : t('projects.board.cardOptionsLabel');
  return (
    <WorkMenu
      align="end"
      label={t('projects.board.cardOptionsLabel')}
      trigger={
        <WorkButton
          glyph="eye"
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
        <OptionChoice
          key={accent}
          checked={options.accent === accent}
          onChoose={() => {
            choose({ ...options, accent });
          }}
        >
          {t(`projects.board.accent.${accent}`)}
        </OptionChoice>
      ))}
      <WorkMenuSeparator />
      <WorkMenuLabel>{t('projects.board.density')}</WorkMenuLabel>
      {DENSITIES.map((choice) => (
        <OptionChoice
          key={choice}
          checked={density === choice}
          onChoose={() => {
            setDensity(choice);
          }}
        >
          {t(`projects.board.density.${choice}`)}
        </OptionChoice>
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
    </WorkMenu>
  );
};
