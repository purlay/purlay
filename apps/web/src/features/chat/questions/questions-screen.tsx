import type { QuestionFilters } from '@purlay/types';
import { useSession } from '../../session/session';
import { useMembers } from '../../../data/queries';
/**
 * The open-questions view (`UX.md` §4.4): the questions your team has not finished
 * answering — every unresolved root that has at least one reply, in the channels you can
 * see, newest first and grouped by channel.
 *
 * It is the product's argument in one screen, and it is not a second kind of list: it is the
 * workspace's `unresolved` read, the same cache entry the count on the tab and in the sidebar
 * counts, kept current by the same `THREAD_UPDATED` frames — a thread resolved anywhere (here
 * included) leaves this list without anyone asking it to.
 *
 * A question is a button, not a drawer: it takes the person to its channel with its thread
 * already open and in view (`?thread=`, `router/routes.ts`), because the answer to *why is
 * this still open* is in the conversation and not in a summary of it.
 *
 * Loading, empty and failed are all designed (§8): a skeleton in the list's own rows, "Every
 * thread is resolved" with the resolved glyph, and a Retry with the reason.
 */
import { useMemo } from 'react';
import type { Channel, Message } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useChannels, useUnresolved, readingOrder } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { channelInSearch, threadHref } from '../../../router/routes';
import { Link, useRoute } from '../../../router/router-provider';
import { Button } from '../../../ui/button';
import { Avatar } from '../../../ui/avatar';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { ErrorState, GlyphEmptyState } from '../../../ui/states';
import { useFeedPorts } from '../channel/feed-ports';
import {
  activeSegmentClasses,
  segmentClasses,
  segmentTrackClasses,
  useChannelLabel,
  useChannelTitle,
} from '../channel/channel-header';
import { ListPage } from '../../shell/list-page';
import {
  ListCard,
  ListFilter,
  ListSkeleton,
  listButtonClasses,
  listRowClasses,
} from '../../../ui/list-column';
import { SlideTrack } from '../../../ui/slide-track';
import { useWorkspace } from '../../shell/workspace';
import { lastChannel } from '../../../data/last-channel';
import { useOpenCount } from './use-open-count';
import { authorOf } from '../../../lib/author';
import { useMessageText } from '../../content/github-event';

interface Group {
  readonly channelId: string;
  readonly questions: readonly Message[];
}

/** Questions grouped by channel; groups ordered by their newest question, questions newest first. */
export const groupByChannel = (questions: readonly Message[]): Group[] => {
  const groups = new Map<string, Message[]>();
  for (const question of questions) {
    const list = groups.get(question.channelId) ?? [];
    list.push(question);
    groups.set(question.channelId, list);
  }
  return [...groups.entries()]
    .map(([channelId, list]) => ({
      channelId,
      questions: [...list].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)),
    }))
    .sort((a, b) => {
      const left = a.questions[0]?.id ?? '';
      const right = b.questions[0]?.id ?? '';
      return left < right ? 1 : left > right ? -1 : 0;
    });
};

/** The page and its head: the name with what it lists, and the views it is one of. */
const QuestionsPage = ({
  narrowed,
  children,
}: {
  readonly narrowed: string | null;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const channels = useChannels(workspace.id);
  const open = useOpenCount(workspace.id, narrowed);
  const joined = (channels.data ?? []).filter((c) => c.state !== null);
  const remembered = narrowed ?? lastChannel(workspace.id);
  // Narrowed to a channel, Feed goes back to it, whether or not the person is in it.
  const back =
    (channels.data ?? []).find((c) => c.id === narrowed) ??
    joined.find((c) => c.id === remembered) ??
    joined[0];
  const count =
    open !== null && open.count > 0 ? (
      <span className="text-caption text-ink-muted tabular-nums">
        {format.number(open.count)}
        {open.more && '+'}
      </span>
    ) : null;
  // On a narrow window the view this is goes without its segment, so the title carries its count and Feed is a
  // glyph with its name, as the channel's header draws Open questions there (#624).
  const feed = (
    <>
      <span aria-hidden="true" className="hidden max-narrow:inline-flex">
        <Icon name="channels" />
      </span>
      <span className="max-narrow:hidden">{t('header.feed')}</span>
    </>
  );

  return (
    <ListPage
      title={t('questions.title')}
      lede={t('questions.lede')}
      count={count}
      views={
        <SlideTrack
          as="nav"
          memory="views"
          aria-label={t('header.views')}
          className={segmentTrackClasses}
        >
          {back === undefined ? (
            <Link
              to="workspace"
              params={{ slug: workspace.slug }}
              aria-label={t('header.feed')}
              className={cn(segmentClasses, 'text-ink-muted')}
            >
              {feed}
            </Link>
          ) : (
            <Link
              to="channel"
              params={{ slug: workspace.slug, channelId: back.id }}
              aria-label={t('header.feed')}
              className={cn(segmentClasses, 'text-ink-muted')}
            >
              {feed}
            </Link>
          )}
          <Link
            to="questions"
            params={{ slug: workspace.slug }}
            aria-current="page"
            className={cn(segmentClasses, activeSegmentClasses)}
          >
            {t('header.questions')}
            {count}
          </Link>
        </SlideTrack>
      }
    >
      {children}
    </ListPage>
  );
};

const GroupTitle = ({
  channel,
  count,
  id,
}: {
  readonly channel: Channel | undefined;
  readonly count: number;
  readonly id: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  // A hook cannot be called conditionally, so a channel the person can no longer see gets a
  // stand-in that never reaches `useChannelTitle`.
  return channel === undefined ? (
    <h2 id={id} className="text-label text-ink-muted">
      {t('questions.unnamed')}
    </h2>
  ) : (
    <KnownGroupTitle channel={channel} count={count} id={id} />
  );
};

const KnownGroupTitle = ({
  channel,
  count,
  id,
}: {
  readonly channel: Channel;
  readonly count: number;
  readonly id: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const title = useChannelTitle(channel);
  return (
    // The name gives way on a narrow screen; the count is never broken.
    <h2 id={id} className="flex min-w-0 items-center gap-1 text-label text-ink-muted">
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
      <span className="min-w-0 truncate" title={title}>
        {title}
      </span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0 whitespace-nowrap">{t('questions.count', { count })}</span>
    </h2>
  );
};

const QuestionRow = ({
  question,
  now,
}: {
  readonly question: Message;
  readonly now: Date;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const textOf = useMessageText();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const members = useMembers(workspace.id);
  const owner = members.data?.find(
    (member) => member.user.id === question.thread?.knowledge?.assigneeId,
  );
  const age = Math.max(
    0,
    Math.floor((now.getTime() - new Date(question.createdAt).getTime()) / 86_400_000),
  );
  const replyCount = question.thread?.replyCount ?? 0;
  const lastReply = ` · ${t('questions.lastReply', {
    when: format.time(question.thread?.lastReplyAt ?? question.createdAt, now),
  })}`;
  return (
    <li className={listRowClasses}>
      <button
        type="button"
        onClick={() => {
          navigate(threadHref(workspace.slug, question.channelId, question.id));
        }}
        className={listButtonClasses()}
      >
        <Avatar
          name={authorOf(question, t('user.erased')).displayName}
          username={authorOf(question, t('user.erased')).username}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-label font-semibold text-ink">
              {authorOf(question, t('user.erased')).displayName}
            </span>
            <time
              dateTime={question.createdAt}
              className="ml-auto shrink-0 text-caption text-ink-muted tabular-nums"
            >
              {format.time(question.createdAt, now)}
            </time>
          </span>
          <span className="block truncate text-body text-ink max-narrow:line-clamp-2 max-narrow:whitespace-normal">
            {textOf(question)}
          </span>
          {/* How far it got: the warning's colour is kept for a question nobody has answered. One line, and on a phone two where
              the owner's name needs them; when the last reply came is not drawn there, and a screen reader still says it. */}
          <span className="mt-1 block truncate text-caption text-ink-muted tabular-nums max-narrow:line-clamp-2 max-narrow:whitespace-normal">
            {replyCount === 0 ? (
              <span className="font-medium text-warning-text">{t('knowledge.unanswered')}</span>
            ) : (
              <>
                {t('thread.replies', { count: replyCount })}
                <span className="max-phone:hidden">{lastReply}</span>
                <span className="phone:hidden">
                  <VisuallyHidden>{lastReply}</VisuallyHidden>
                </span>
              </>
            )}
            {' · '}
            {age === 0 ? t('questions.waitingToday') : t('questions.waiting', { count: age })}
            {' · '}
            {owner?.user.displayName ?? t('knowledge.unassigned')}
          </span>
        </span>
      </button>
    </li>
  );
};

/** Narrowed to one channel (from its header): which, and the way back to every channel. */
const Narrowed = ({ channel }: { readonly channel: Channel | undefined }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <p className="flex flex-wrap items-center gap-2 text-label text-ink-muted">
      {channel === undefined ? null : (
        <>
          <NarrowedName channel={channel} />
          <span aria-hidden="true">·</span>
        </>
      )}
      <Link
        to="questions"
        params={{ slug: workspace.slug }}
        className="rounded-sm text-accent-text hover:underline"
      >
        {t('questions.everyChannel')}
      </Link>
    </p>
  );
};

const NarrowedName = ({ channel }: { readonly channel: Channel }): React.JSX.Element => {
  const { t } = useI18n();
  const label = useChannelLabel(channel);
  return <span>{t('questions.only', { name: label })}</span>;
};

/** Which questions are shown, as the address names them (`?show=`). */
const SHOWN = ['all', 'unanswered', 'mine'] as const;
const SHOWN_LABEL = {
  all: 'questions.all',
  unanswered: 'knowledge.unanswered',
  mine: 'questions.mine',
} as const satisfies Record<(typeof SHOWN)[number], string>;
/** What an empty list says, of what was asked for. */
const EMPTY = {
  all: { title: 'state.questions.empty.title', body: 'state.questions.empty.body' },
  unanswered: { title: 'questions.empty.unanswered', body: 'questions.empty.unansweredHint' },
  mine: { title: 'questions.empty.mine', body: 'questions.filteredHint' },
} as const satisfies Record<(typeof SHOWN)[number], { title: string; body: string }>;

export const QuestionsScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { search, navigate } = useRoute();
  const { user } = useSession();
  const params = new URLSearchParams(search);
  const shown = SHOWN.find((choice) => choice === params.get('show')) ?? 'all';
  const oldest = params.get('order') === 'oldest';
  const filters: QuestionFilters = {
    ...(shown === 'unanswered' ? { unanswered: 'yes' as const } : {}),
    ...(shown === 'mine' ? { assigneeId: user.id } : {}),
    ...(oldest ? { order: 'oldest' as const } : {}),
  };
  const changeFilter = (key: string, value: string): void => {
    const next = new URLSearchParams(search);
    if (value === '') next.delete(key);
    else next.set(key, value);
    navigate(`/w/${encodeURIComponent(workspace.slug)}/questions?${next.toString()}`);
  };
  const narrowed = channelInSearch(search);
  const ports = useFeedPorts();
  // Narrowed, the server is asked for that channel's questions: filtered from the workspace's pages,
  // a quiet channel's sat behind other channels' and needed Load more to appear.
  const query = useUnresolved(workspace.id, narrowed, filters);
  const channels = useChannels(workspace.id);
  const questions = useMemo(() => readingOrder(query.data), [query.data]);
  const groups = useMemo(() => {
    const grouped = groupByChannel(questions);
    if (!oldest) return grouped;
    return grouped
      .map((group) => ({ ...group, questions: [...group.questions].reverse() }))
      .sort((left, right) =>
        (left.questions[0]?.id ?? '').localeCompare(right.questions[0]?.id ?? ''),
      );
  }, [questions, oldest]);
  const byId = useMemo(() => new Map((channels.data ?? []).map((c) => [c.id, c])), [channels.data]);
  const now = ports.clock.now();

  let body: React.JSX.Element;
  if (query.isPending) {
    body = <ListSkeleton label={t('state.questions.loading')} />;
  } else if (query.isError && query.data === undefined) {
    body = (
      <ErrorState
        framed
        title={t('state.questions.error.title')}
        body={t('state.questions.error.body')}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  } else if (groups.length === 0 && !query.hasNextPage) {
    body = (
      <>
        <GlyphEmptyState
          glyph="resolved"
          tone="success"
          title={t(EMPTY[shown].title)}
          body={t(EMPTY[shown].body)}
        />
        {narrowed !== null && (
          <div className="flex justify-center pb-6">
            <Narrowed channel={undefined} />
          </div>
        )}
      </>
    );
  } else {
    body = (
      <>
        {narrowed !== null && <Narrowed channel={byId.get(narrowed)} />}
        {groups.map((group) => {
          const id = `questions-${group.channelId}`;
          return (
            <ListCard
              key={group.channelId}
              headingId={id}
              heading={
                <GroupTitle
                  channel={byId.get(group.channelId)}
                  count={group.questions.length}
                  id={id}
                />
              }
            >
              {group.questions.map((question) => (
                <QuestionRow key={question.id} question={question} now={now} />
              ))}
            </ListCard>
          );
        })}
        {query.hasNextPage && (
          <div className="flex justify-center">
            <Button
              variant="secondary"
              busy={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('questions.more')}
            </Button>
          </div>
        )}
        <p className="text-center text-caption text-ink-muted">{t('questions.footer')}</p>
      </>
    );
  }

  return (
    <QuestionsPage narrowed={narrowed}>
      {/* What is shown (left) and in what order (right). */}
      <div className="flex flex-wrap items-center gap-2">
        <ListFilter
          label={t('questions.filter')}
          value={shown}
          choices={SHOWN.map((choice) => ({ value: choice, label: t(SHOWN_LABEL[choice]) }))}
          onChange={(choice) => {
            changeFilter('show', choice);
          }}
        />
        <div className="ml-auto max-narrow:ml-0 max-narrow:w-full">
          <ListFilter
            label={t('questions.sort')}
            value={oldest ? 'oldest' : 'newest'}
            choices={(['newest', 'oldest'] as const).map((choice) => ({
              value: choice,
              label: t(`questions.${choice}`),
            }))}
            onChange={(choice) => {
              changeFilter('order', choice);
            }}
          />
        </div>
      </div>
      {body}
    </QuestionsPage>
  );
};
