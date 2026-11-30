/**
 * Follow and stop following an item (design §6.16; D-366): a toggle that keeps one name and says its state (`aria-pressed`),
 * read from `GET …/follow`, disabled while its request is in flight, so a double click is one request.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { useToast } from '../../ui/toast';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

export const FollowButton = ({ itemId }: { readonly itemId: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const key = [...keys.workItems(workspace.id), 'follow', itemId] as const;
  const follow = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.itemFollow(workspace.id, itemId, signal),
  });
  const set = useMutation({
    mutationFn: (following: boolean) => api.setItemFollow(workspace.id, itemId, following),
    onSuccess: (answer) => {
      client.setQueryData(key, answer);
    },
    onError: (failure) => {
      show({ message: `${t('projects.follow.failed')} ${describe(failure)}` });
    },
  });
  const following = follow.data?.following ?? false;
  return (
    <Button
      variant={following ? 'secondary' : 'ghost'}
      glyph={following ? 'notify-all' : 'notifications'}
      aria-pressed={following}
      busy={set.isPending}
      disabled={follow.data === undefined}
      onClick={() => {
        set.mutate(!following);
      }}
    >
      {t(following ? 'projects.follow.following' : 'projects.follow.follow')}
    </Button>
  );
};
