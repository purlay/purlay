/** The palette's foot: the keys that move, do and leave, as far as each does something in the list that is up. */
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { cn } from '../../ui/cn';
import { Kbd, keyHintsClasses } from '../../ui/kbd';

export const PaletteHints = ({
  enter,
  goesBack,
}: {
  /** What Enter does to the current row; `null` with none current, where it does nothing. */
  readonly enter: PlainKey | null;
  readonly goesBack: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className={cn(keyHintsClasses, 'touch-only:hidden')}>
      <span className="flex items-center gap-1">
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd>
        <span className="ml-1">{t('palette.hint.move')}</span>
      </span>
      {enter === null ? null : (
        <span className="flex items-center gap-2">
          <Kbd>Enter</Kbd>
          {t(enter)}
        </span>
      )}
      <span className="flex items-center gap-2">
        <Kbd>Esc</Kbd>
        {t(goesBack ? 'palette.hint.back' : 'palette.hint.close')}
      </span>
    </div>
  );
};
