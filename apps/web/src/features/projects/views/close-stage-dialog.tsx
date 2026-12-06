/**
 * Closing a stage (G0c, after UX-H5, PM-8, CO-P6): with nothing open in it, a question and Close; with items still open, never a
 * Close that the server must refuse. It says how many are open and offers what can be done about them: show them; mark the
 * rest with the project's second way of being done (its "Not needed"), then close; or, where the project has no such status,
 * move them to the next stage, then close. Where neither is possible, showing them is the way on.
 */
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { useI18n } from '../../../i18n/i18n-provider';

export interface CloseStageChoice {
  readonly stage: string;
  /** How many items under it, at any depth, are open. */
  readonly open: number;
  /** The status the rest can be marked with (a second done status), or null where the project has none. */
  readonly rest: string | null;
  /** The next stage open items can be moved to, or null where there is none. */
  readonly next: string | null;
}

export const CloseStageDialog = ({
  choice,
  onCancel,
  onClose,
  onShow,
  onMarkRest,
  onMoveToNext,
}: {
  readonly choice: CloseStageChoice;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly onShow: () => void;
  readonly onMarkRest: () => void;
  readonly onMoveToNext: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const settled = choice.open === 0;
  return (
    <WorkDialog
      // A question is narrow; with its three ways on it takes the form's width, so the primary never runs past the edge.
      narrow={settled}
      onClose={onCancel}
      title={t('projects.list.closeStageTitle', { stage: choice.stage })}
      description={
        settled
          ? t('projects.list.closeStageBody')
          : t('projects.list.closeStageOpen', { count: choice.open })
      }
      closeLabel={t('common.close')}
      note={
        settled ? null : (
          <WorkButton tier="ghost" glyph="list" onClick={onShow}>
            {t('projects.list.closeStageShow')}
          </WorkButton>
        )
      }
      footer={
        <>
          <WorkButton height="primary" onClick={onCancel}>
            {t('common.cancel')}
          </WorkButton>
          {settled ? (
            <WorkButton tier="primary" height="primary" glyph="check" onClick={onClose}>
              {t('projects.list.closeStage')}
            </WorkButton>
          ) : choice.rest !== null ? (
            <WorkButton tier="primary" height="primary" glyph="check" onClick={onMarkRest}>
              {t('projects.list.closeStageMarkRest', { status: choice.rest })}
            </WorkButton>
          ) : choice.next !== null ? (
            <WorkButton tier="primary" height="primary" glyph="sub" onClick={onMoveToNext}>
              {t('projects.list.closeStageMoveRest', { stage: choice.next })}
            </WorkButton>
          ) : null}
        </>
      }
    >
      {null}
    </WorkDialog>
  );
};
