/** The Overview head's Export: a button with its words, which names itself in a tooltip where a narrow head leaves its glyph. */
import { lengthPx } from '@purlay/tokens';
import { Tooltip } from '../../../ui/tooltip';
import { useNarrowerThan } from '../../../ui/use-narrower-than';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton } from '../parts/work-button';

/**
 * Narrower than a finger's width, the button is its glyph: the stylesheet folds it (`work-dash-head`), and what it did is read
 * off the button, so the widths that fold it are said in one place.
 */
const GLYPH_ALONE_UNDER_PX = lengthPx['size-touch'];

export const HeadExport = ({
  disabled,
  onClick,
}: {
  readonly disabled: boolean;
  readonly onClick: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { ref, narrower } = useNarrowerThan(GLYPH_ALONE_UNDER_PX);
  const words = t('projects.dashboard.export.button');
  const button = (
    <WorkButton
      ref={ref}
      glyph="export"
      press="grown"
      aria-label={words}
      disabled={disabled}
      onClick={onClick}
    >
      <span>{words}</span>
    </WorkButton>
  );
  return (
    <span data-d="icon-phone export">
      {narrower ? (
        <Tooltip look="slip" side="bottom" content={words}>
          {button}
        </Tooltip>
      ) : (
        button
      )}
    </span>
  );
};
