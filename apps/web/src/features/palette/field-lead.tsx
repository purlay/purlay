/** What stands before the palette's field: the glyph or the way back, and on a second list what it acts on (D-420, D-531). */
import { useI18n } from '../../i18n/i18n-provider';
import { Icon } from '../../components/icon';

interface FieldLeadProps {
  /** What the list acts on ("KMY-7", "2 selected"); `null` on the first list. */
  readonly subject: string | null;
  /** Whether there is a first list to go back to. */
  readonly goesBack: boolean;
  readonly onBack: () => void;
}

export const FieldLead = ({ subject, goesBack, onBack }: FieldLeadProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {goesBack ? (
        // Back where there is no Escape or Backspace to press (a phone): the glyph's column, a finger's size on a narrow screen.
        // Out of the Tab order: the keyboard has Escape and Backspace, and the field keeps the focus and its ring.
        <button
          type="button"
          tabIndex={-1}
          aria-label={t('palette.back')}
          onMouseDown={(event) => {
            // The field keeps the focus, as a click on an option leaves it.
            event.preventDefault();
          }}
          onClick={onBack}
          className="-ml-1 inline-flex size-control shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface-200 hover:text-ink max-narrow:-ml-3 max-narrow:size-touch"
        >
          <Icon name="back" />
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="inline-flex size-avatar-sm shrink-0 items-center justify-center"
        >
          <Icon name="search" />
        </span>
      )}
      {subject === null ? null : (
        <span className="max-w-1/3 shrink-0 truncate rounded-sm bg-surface-200 px-1-5 text-caption font-medium text-ink-muted">
          {subject}
        </span>
      )}
    </>
  );
};
