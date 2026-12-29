import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { BAND_PRESS } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';

/** Writes an `@` at the caret; refused, and still focused, while the comment is on its way. */
export const MentionButton = ({
  busy,
  onPress,
}: {
  readonly busy: boolean;
  readonly onPress: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onPress();
      }}
      // Pressed over a control's 32 high, a finger's 44 on a phone, where it is drawn as tall as the row's 40px Comment beside
      // it: its press, like Comment's, reaches 2px above and below the row, never sideways onto it (G0a audit B4).
      className={cn(
        BAND_PRESS,
        'inline-flex items-center gap-1 rounded-sm after:-inset-x-0-5 hover:text-ink max-phone:h-10',
        'aria-disabled:cursor-not-allowed aria-disabled:text-disabled-ink',
      )}
    >
      <WorkGlyph name="mentions" size="sm" />
      {t('projects.comments.mention')}
    </button>
  );
};
