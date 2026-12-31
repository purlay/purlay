/**
 * Empties the trash (D-508): asked with the number of items that go, those under a deleted one among them, and only what the
 * person saw goes. Cut off half way, what went is gone and the rest is still there to be emptied again.
 */
import { useState, type RefObject } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { isNowhere } from '../../../ui/focus-home';
import { useWorkspace } from '../../shell/workspace';
import { WorkButton } from '../parts/work-button';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { useReadItemsAgain } from '../trash-acts';
import { emptyOutcomeOf } from '../trash-outcome';

export const EmptyTrashButton = ({
  projectId,
  items,
  through,
  title,
}: {
  readonly projectId: string | null;
  readonly items: number;
  /** The newest deletion on the screen: one made since is not emptied unseen. */
  readonly through: string;
  /** The page's title, which has the focus once the button has gone with the last item. */
  readonly title: RefObject<HTMLHeadingElement | null>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const readAgain = useReadItemsAgain();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const [asking, setAsking] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const empty = async (): Promise<void> => {
    setEmptying(true);
    const outcome = await emptyOutcomeOf(api, workspace.id, { projectId, through });
    if (outcome.state === 'done')
      show({
        glyph: 'trash',
        message:
          outcome.answer === null
            ? t('projects.trash.none.title')
            : t('projects.trash.emptied', { count: outcome.answer }),
      });
    else
      show({
        tone: 'error',
        message:
          outcome.state === 'unsure'
            ? t('projects.trash.emptyUnknown')
            : `${t('projects.trash.emptyFailed')} ${describe(outcome.failure)}`,
        ...requestDetail(t, outcome.failure),
      });
    await readAgain();
    setEmptying(false);
    if (isNowhere()) focusOnArrival(title.current);
  };
  return (
    <>
      <WorkButton
        glyph="trash"
        phone="touch"
        aria-disabled={emptying}
        onClick={() => {
          if (!emptying) setAsking(true);
        }}
      >
        {t(emptying ? 'projects.trash.emptying' : 'projects.trash.empty')}
      </WorkButton>
      <WorkConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.trash.emptyTitle')}
        description={t('projects.trash.emptyBody', { count: items })}
        confirmLabel={t('projects.trash.empty')}
        confirmGlyph="trash"
        onConfirm={() => {
          void empty();
        }}
      />
    </>
  );
};
