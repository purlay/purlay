/** What is said over the list: that a guest only reads here, and that the list stops at its ceiling. */
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkGlyph } from '../parts/work-glyph';

export const ListNotices = ({
  canEdit,
  capped,
  count,
}: {
  readonly canEdit: boolean;
  readonly capped: boolean;
  readonly count: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {canEdit ? null : (
        <p className="m-0 mt-4 flex items-center gap-3 rounded-xl border-hairline border-edge-container bg-table-surface px-4 py-3 text-control font-normal text-ink-secondary">
          <WorkGlyph name="eye" className="shrink-0 text-ink-tertiary" />
          {t('projects.mine.guestBanner')}
        </p>
      )}
      {capped ? (
        <p className="m-0 mt-3 text-control font-normal text-ink-tertiary">
          {t('projects.mine.ceiling', { count })}
        </p>
      ) : null}
    </>
  );
};
