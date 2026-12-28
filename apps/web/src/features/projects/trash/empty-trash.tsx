/**
 * Empties the trash (D-508): asked with the number of items that go, those under a deleted one among them, and only what the
 * person saw goes. Cut off half way, what went is gone and the rest is still there to be emptied again.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState, type RefObject } from 'react';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { useWorkspace } from '../../shell/workspace';
import { WorkButton } from '../parts/work-button';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';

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
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const [asking, setAsking] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const empty = async (): Promise<void> => {
    setEmptying(true);
    try {
      const { items: gone } = await api.emptyTrash(workspace.id, projectId, through);
      show({ glyph: 'trash', message: t('projects.trash.emptied', { count: gone }) });
    } catch (failure) {
      show({
        tone: 'error',
        message: `${t('projects.trash.emptyFailed')} ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    }
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    setEmptying(false);
    if (document.activeElement === document.body) focusOnArrival(title.current);
  };
  return (
    <>
      <WorkButton
        glyph="trash"
        press="grown"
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
