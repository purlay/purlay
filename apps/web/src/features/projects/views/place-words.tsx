/** What the place of a card carried by the keys says (D-542): what they do there, or why it is refused. A screen reader is told apart. */
import { useI18n } from '../../../i18n/i18n-provider';
import { Kbd } from '../../../ui/kbd';
import { WorkGlyph } from '../parts/work-glyph';

export const PlaceWords = ({ refusal }: { readonly refusal: string | null }): React.JSX.Element => {
  const { t } = useI18n();
  if (refusal !== null)
    return (
      <span aria-hidden="true" className="flex min-w-0 items-start gap-1 text-fine-loose text-ink">
        <span className="inline-flex h-lh shrink-0 items-center text-pill-red-ink">
          <WorkGlyph name="ban" size="xs" />
        </span>
        <span className="min-w-0 break-words">{refusal}</span>
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-fine-loose text-ink-secondary"
    >
      <span className="flex items-center gap-1 whitespace-nowrap">
        <Kbd>Enter</Kbd>
        {t('projects.board.across.drop')}
      </span>
      <span className="flex items-center gap-1 whitespace-nowrap">
        <Kbd>Esc</Kbd>
        {t('projects.board.across.back')}
      </span>
    </span>
  );
};
