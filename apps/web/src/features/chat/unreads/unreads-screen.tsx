/**
 * All unreads (D-216): what is new in every channel the person has not read, on one screen, channel by
 * channel — Slack's "Unreads".
 *
 * - **Only what is new**: the server's oldest unread roots in the membership's join/historical scope,
 *   20 at a time, plus separately paginated waiting threads (D-282).
 * - **Mark read reads what was shown**, up to its newest: nothing the person did not see is marked read,
 *   and a channel with more waiting shows its next page. It goes by the messages drawn, not by the count, which a new
 *   message moves before the message itself is here.
 * - **What is shown stays while it is asked again** (#2560): a new message joins the card with its answer, and the card does
 *   not fall back to its loading shape, which would move everything under it twice.
 * - **Replies wait in their threads** (D-147): their roots provide context; the primary link opens the
 *   exact first unread reply. A thread read leaves the feed and other threads waiting.
 * - **Quiet channels are not here**: one set to tell nothing (D-107) is not asking to be caught up on.
 * - **A channel is asked for as its card comes near what is in view** (#2619), so opening the screen asks for about as much
 *   with three hundred waiting as with ten. Its name and its count are there from the start.
 * - **In the sidebar's order**, so a channel is where the person expects it; the state is the channels'
 *   cache, so a frame that reads one elsewhere takes it off this screen too.
 */
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CATCH_UP_PAGE,
  type Channel,
  type ChannelCatchUp,
  type Message,
  type UnreadThread,
} from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useActions } from '../../../data/actions-provider';
import { useApi } from '../../../data/api-provider';
import { unreadsRefused } from '../../../data/cache';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useChannels, useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { Avatar } from '../../../ui/avatar';
import { Button } from '../../../ui/button';
import { ListCard, ListSkeleton } from '../../../ui/list-column';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { ErrorState, GlyphEmptyState } from '../../../ui/states';
import { useToast } from '../../../ui/toast';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useChannelTitle } from '../channel/channel-header';
import { useFeedPorts } from '../channel/feed-ports';
import { renderContent } from '../../content/render-content';
import { authorOf } from '../../../lib/author';
import { useSession } from '../../session/session';
import { ListPage } from '../../shell/list-page';
import { useWorkspace } from '../../shell/workspace';
import { FailureRow } from './failure-row';
import { useHeldPlace } from './held-place';
import { useNearView } from './near-view';
import { waitingChannels } from './waiting';
import { BlockedMessageNote } from '../profile/block-person';
import { Attachments } from '../messages/attachments';
import { GitHubEventCard } from '../../content/github-event';
import { GitHubCards } from '../../content/github-cards';
import { WebLinkCards } from '../../content/web-link-cards';
import { MessageCards } from '../../content/message-cards';

/** How many new messages a channel shows at once: enough to catch up, few enough to scan. */
export const UNREADS_PAGE = CATCH_UP_PAGE;

const Line = ({
  message,
  names,
  repository,
  unreadThread,
}: {
  readonly message: Message;
  readonly unreadThread?: UnreadThread;
  /** The channel's repository, for its code references (D-223). */
  readonly repository: string | null;
  /** Members by id, as usernames: who the message mentions, highlighted as the feed does. */
  readonly names: ReadonlyMap<string, string>;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { clock } = useFeedPorts();
  const { user: me } = useSession();
  const { workspace } = useWorkspace();
  const author = authorOf(message, t('user.erased'));
  const mentioned = new Set(
    message.mentions.flatMap((id) => {
      const name = names.get(id);
      return name === undefined ? [] : [name.toLowerCase()];
    }),
  );
  return (
    <li className="flex gap-3 px-5 py-3 not-first:border-t-hairline border-border-subtle max-narrow:px-4">
      <Avatar name={author.displayName} username={author.username} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-label font-semibold text-ink">{author.displayName}</span>
          <time dateTime={message.createdAt} className="tabular-nums text-caption text-ink-muted">
            {format.time(message.createdAt, clock.now())}
          </time>
        </div>
        {message.blockedSender === true ? (
          <BlockedMessageNote person={message.sender} />
        ) : message.deletedAt !== null ? (
          <p className="text-body text-ink-muted">{t('message.deleted')}</p>
        ) : (
          <>
            {message.githubEvent !== null ? (
              <GitHubEventCard event={message.githubEvent} />
            ) : (
              renderContent(message.content, {
                mentioned,
                me: me.username.toLowerCase(),
                repository,
              })
            )}
            {message.githubEvent === null && <GitHubCards content={message.content} />}
            {message.githubEvent === null && (
              <WebLinkCards
                channelId={message.channelId}
                messageId={message.id}
                content={message.content}
              />
            )}
            {message.githubEvent === null && <MessageCards content={message.content} />}
            <Attachments
              attachments={message.attachments}
              sharedBy={author.displayName}
              sharedAt={message.createdAt}
            />
          </>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-caption">
          {unreadThread !== undefined && (
            <Link
              to="channel"
              params={{ slug: workspace.slug, channelId: message.channelId }}
              search={new URLSearchParams({
                message: unreadThread.firstUnreadMessageId,
              }).toString()}
              className="inline-flex items-center font-medium text-accent-text hover:underline max-narrow:min-h-touch"
            >
              {t('unreads.openReplies')} · {t('unreads.count', { count: unreadThread.unreadCount })}
            </Link>
          )}
          {message.deletedAt === null && (
            <Link
              to="channel"
              params={{ slug: workspace.slug, channelId: message.channelId }}
              search={new URLSearchParams({ message: message.id }).toString()}
              className="inline-flex items-center font-medium text-accent-text hover:underline max-narrow:min-h-touch"
            >
              {t('unreads.openMessage')}
            </Link>
          )}
          {unreadThread === undefined &&
            message.thread !== null &&
            message.thread.replyCount > 0 && (
              <Link
                to="channel"
                params={{ slug: workspace.slug, channelId: message.channelId }}
                search={new URLSearchParams({ thread: message.id }).toString()}
                className="inline-flex items-center font-medium text-accent-text hover:underline max-narrow:min-h-touch"
              >
                {t('thread.show')} · {t('thread.replies', { count: message.thread.replyCount })}
              </Link>
            )}
        </div>
      </div>
    </li>
  );
};

/** The channel is not the person's to read any more: left, deleted or closed to them. */
const isClosed = (failure: unknown): boolean =>
  isApiError(failure) && (failure.status === 403 || failure.status === 404);

type ChannelUnreadsPage = UseInfiniteQueryResult<InfiniteData<ChannelCatchUp, string | undefined>>;

/**
 * A channel's new messages past the person's position, asked for once its card is near and again whenever their count is not
 * the one asked for. A card near as the page opens is read a second time when the socket has subscribed: what changed between
 * the first read and that is in no frame (`engine.ts`).
 */
const useChannelUnreads = (
  channelId: string,
  position: string | null,
  unread: number,
  near: boolean,
): ChannelUnreadsPage => {
  const api = useApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const askedFor = useRef(unread);
  const page = useInfiniteQuery({
    queryKey: keys.unreads(channelId, position),
    queryFn: async ({ pageParam, signal }) => {
      if (pageParam === undefined)
        // From the cache: a frame asks again before this card has drawn the count it brought.
        askedFor.current =
          client
            .getQueryData<Channel[]>(keys.channels(workspace.id))
            ?.find((channel) => channel.id === channelId)?.state?.unreadCount ?? unread;
      try {
        return await api.unreads(
          channelId,
          { limit: UNREADS_PAGE, ...(pageParam === undefined ? {} : { afterThread: pageParam }) },
          signal,
        );
      } catch (failure) {
        if (isClosed(failure)) unreadsRefused(client, channelId);
        throw failure;
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextThreadCursor ?? undefined,
    // Kept from an earlier visit, it may be behind the count by now. Asked again, every page of threads loaded is, one after
    // the other: a page's cursor is in the answer before it, and a reply can move a thread from one page to another.
    staleTime: 0,
    enabled: near,
  });
  const { refetch, isFetching } = page;
  useEffect(() => {
    // A frame has the list asked for again by itself (`channelStateChanged`); a count that came with the channel list has not.
    if (near && !isFetching && askedFor.current !== unread) void refetch({ cancelRefetch: false });
  }, [near, unread, isFetching, refetch]);
  return page;
};

/** Marks read what is drawn, up to `newest`; what came since waits. */
const MarkShownRead = ({
  channelId,
  newest,
}: {
  readonly channelId: string;
  readonly newest: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { markRead } = useActions();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [reading, setReading] = useState(false);
  return (
    <span className="ml-auto">
      <Button
        variant="ghost"
        glyph="confirm"
        busy={reading}
        onClick={() => {
          setReading(true);
          markRead(channelId, newest)
            .catch((failure: unknown) => {
              show({ message: `${t('unreads.readFailed')} ${describe(failure)}` });
            })
            .finally(() => {
              setReading(false);
            });
        }}
      >
        {t('unreads.markRead')}
      </Button>
    </span>
  );
};

/** The threads with unread replies under the messages, a page at a time. */
const WaitingThreads = ({
  page,
  threads,
  names,
  repository,
}: {
  readonly page: ChannelUnreadsPage;
  readonly threads: readonly UnreadThread[];
  readonly names: ReadonlyMap<string, string>;
  readonly repository: string | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {threads.length > 0 && (
        <li className="border-t-hairline border-border-subtle px-5 py-3">
          <h3 className="text-label font-semibold text-ink-muted">{t('unreads.threadsTitle')}</h3>
        </li>
      )}
      {threads.map((thread) => (
        <Line
          key={`thread-${thread.root.id}`}
          message={thread.root}
          unreadThread={thread}
          names={names}
          repository={repository}
        />
      ))}
      {page.hasNextPage && (
        <li className="px-5 py-3">
          {page.isFetchNextPageError && (
            <p className="mb-2 text-label text-danger-text">{t('unreads.failed')}</p>
          )}
          <Button
            variant="secondary"
            busy={page.isFetchingNextPage}
            onClick={() => {
              void page.fetchNextPage();
            }}
          >
            {page.isFetchNextPageError ? t('common.retry') : t('unreads.moreThreads')}
          </Button>
        </li>
      )}
    </>
  );
};

/**
 * The shape of the row that will land here: its avatar, its author line and its words. Said to be loading once it is: until
 * the card is near, nothing is under way.
 */
const LineToCome = ({ loading }: { readonly loading: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  const shape = (
    <>
      <span aria-hidden="true" className="block size-avatar shrink-0 rounded-row bg-surface-200" />
      <span className="flex min-w-0 flex-1 flex-col gap-3 py-1">
        <Skeleton className="w-1/3" />
        <Skeleton className="w-3/4" />
      </span>
    </>
  );
  return (
    <li className="px-5 py-3 max-narrow:px-4">
      {loading ? (
        <LoadingStatus label={t('unreads.loading')} className="flex gap-3">
          {shape}
        </LoadingStatus>
      ) : (
        <span className="flex gap-3">
          {shape}
          <VisuallyHidden>{t('unreads.notLoaded')}</VisuallyHidden>
        </span>
      )}
    </li>
  );
};

const ChannelUnreads = ({
  channel,
  names,
}: {
  readonly channel: Channel;
  readonly names: ReadonlyMap<string, string>;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const title = useChannelTitle(channel);
  const headingId = useId();
  const state = channel.state;
  const position = state?.lastReadMessageId ?? null;
  const unread = state?.unreadCount ?? 0;
  const client = useQueryClient();
  const { target, near } = useNearView<HTMLElement>();
  const page = useChannelUnreads(channel.id, position, unread, near);
  const threads = useMemo(
    () => [
      ...new Map(
        (page.data?.pages.flatMap((part) => part.threads) ?? []).map((thread) => [
          thread.root.id,
          thread,
        ]),
      ).values(),
    ],
    [page.data],
  );
  if (state === null) return null;
  const roots = page.data?.pages[0]?.roots;
  const shown = roots?.data ?? [];
  const newest = shown.at(-1);
  const failed = page.isError && !page.isFetchNextPageError;
  // Nothing to show and a read that failed: the row stays, busy, while it is asked again.
  const bare = page.data === undefined && page.errorUpdateCount > 0;
  const failure = (
    <FailureRow
      busy={page.isFetching}
      onRetry={() => {
        void page.refetch({ cancelRefetch: false });
      }}
    />
  );
  return (
    <ListCard
      ref={target}
      headingId={headingId}
      heading={
        // As tall as Mark read from the start, so its coming with the messages moves nothing.
        <div className="flex min-h-control flex-wrap items-center gap-3 max-narrow:min-h-touch">
          {/* Named as the open questions name a channel's group: its mark, then its name. */}
          <h2 id={headingId} className="flex min-w-0 flex-1 basis-16 text-label text-ink-muted">
            <Link
              to="channel"
              params={{ slug: workspace.slug, channelId: channel.id }}
              className="inline-flex min-w-0 items-center gap-1 rounded-sm transition-colors duration-hover ease-standard hover:text-ink"
            >
              <Icon
                name={
                  channel.type === 'direct_message'
                    ? 'person'
                    : channel.type === 'private'
                      ? 'private-channel'
                      : 'channel'
                }
                size="sm"
              />
              <span className="truncate">{title}</span>
            </Link>
          </h2>
          <span className="shrink-0 text-caption text-ink-muted tabular-nums">
            {t('unreads.count', { count: unread })}
          </span>
          {newest !== undefined && <MarkShownRead channelId={channel.id} newest={newest.id} />}
        </div>
      }
    >
      {bare ? (
        failure
      ) : page.isPending ? (
        <LineToCome loading={near} />
      ) : (
        <>
          {shown.map((message) => (
            <Line
              key={message.id}
              message={message}
              names={names}
              repository={channel.codeRepository}
            />
          ))}
          <WaitingThreads
            page={page}
            threads={threads}
            names={names}
            repository={channel.codeRepository}
          />
          {shown.length === 0 && threads.length === 0 && !failed && (
            <li className="flex flex-wrap items-center gap-3 px-5 py-3 text-label text-ink-muted">
              {t('unreads.changed')}
              <Button
                variant="secondary"
                onClick={() => {
                  void client.invalidateQueries({ queryKey: keys.channels(workspace.id) });
                  void page.refetch();
                }}
              >
                {t('common.retry')}
              </Button>
            </li>
          )}
          {failed && failure}
          {roots?.nextCursor != null && (
            <li className="px-5 py-3 not-first:border-t-hairline border-border-subtle">
              <Link
                to="channel"
                params={{ slug: workspace.slug, channelId: channel.id }}
                className="inline-flex items-center text-label font-medium text-accent-text hover:underline max-narrow:min-h-touch"
              >
                {t('unreads.more', { channel: title })}
              </Link>
            </li>
          )}
        </>
      )}
    </ListCard>
  );
};

const WaitingCards = ({
  channels,
  names,
}: {
  readonly channels: readonly Channel[];
  readonly names: ReadonlyMap<string, string>;
}): React.JSX.Element => (
  <div ref={useHeldPlace()} className="flex flex-col gap-6">
    {channels.map((channel) => (
      <ChannelUnreads key={channel.id} channel={channel} names={names} />
    ))}
  </div>
);

export const UnreadsScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const channels = useChannels(workspace.id);
  const waiting = useMemo(() => waitingChannels(channels.data ?? []), [channels.data]);
  const members = useMembers(workspace.id).data;
  const names = useMemo(
    () => new Map((members ?? []).map((member) => [member.user.id, member.user.username])),
    [members],
  );
  return (
    <ListPage title={t('unreads.title')}>
      {channels.isPending ? (
        <ListSkeleton label={t('unreads.loading')} />
      ) : channels.isError ? (
        <ErrorState
          framed
          title={t('unreads.failed')}
          body={t('unreads.failedBody')}
          retryLabel={t('common.retry')}
          onRetry={() => {
            void channels.refetch();
          }}
        />
      ) : waiting.length === 0 ? (
        <GlyphEmptyState
          glyph="confirm"
          tone="success"
          title={t('unreads.empty.title')}
          body={t('unreads.empty.body')}
        />
      ) : (
        <WaitingCards channels={waiting} names={names} />
      )}
    </ListPage>
  );
};
