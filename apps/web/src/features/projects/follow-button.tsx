/**
 * Follow and stop following an item (design §6.16; D-366): a toggle that keeps one name and says its state (`aria-pressed`),
 * read from `GET …/follow`, disabled while its request is in flight, so a double click is one request.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { GROWN_PRESS, workButtonClasses } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { useWorkspace } from '../shell/workspace';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';

export const FollowButton = ({ itemId }: { readonly itemId: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const key = [...keys.workItems(workspace.id), 'follow', itemId] as const;
  const follow = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.itemFollow(workspace.id, itemId, signal),
  });
  const set = useMutation({
    mutationFn: (following: boolean) => api.setItemFollow(workspace.id, itemId, following),
    onSuccess: (answer) => {
      client.setQueryData(key, answer);
      // What following does, said once it is so (design §6.34).
      show({
        glyph: 'eye',
        message: t(answer.following ? 'projects.follow.on' : 'projects.follow.off'),
      });
    },
    onError: (failure) => {
      show({
        message: `${t('projects.follow.failed')} ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    },
  });
  const following = follow.data?.following ?? false;
  return (
    <button
      type="button"
      aria-pressed={following}
      aria-label={t(following ? 'projects.follow.following' : 'projects.follow.follow')}
      aria-busy={set.isPending || undefined}
      disabled={follow.data === undefined || set.isPending}
      onClick={() => {
        set.mutate(!following);
      }}
      className={cn(
        // Following is said in the accent, as the design's pressed eye is; the ghost's own ink otherwise.
        following
          ? workButtonClasses('ghost').replace(
              'text-ink-secondary hover:bg-button-hover hover:text-ink',
              'text-accent-text hover:bg-button-hover',
            )
          : workButtonClasses('ghost'),
        'h-sub-row',
        GROWN_PRESS,
      )}
    >
      <WorkGlyph name="eye" />
      {/* On a phone the eye says it alone; the name is the button's at every width. */}
      <span aria-hidden="true" className="max-phone:hidden">
        {t(following ? 'projects.follow.following' : 'projects.follow.follow')}
      </span>
    </button>
  );
};
