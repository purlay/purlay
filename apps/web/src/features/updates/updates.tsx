/**
 * The Updates section of the inbox (D-286): what the modules the server runs told the person, in a list of its own beside
 * the conversations' notifications and never merged into them (D-283 §8.3) — the two are different things with different
 * rules (a notification is bound to a message and a channel; an update is a module's short sentence about its own subject).
 *
 * A kind this page knows (`notices` in a running module's manifest) is said in the person's language and opens its place; a
 * kind it does not know — a newer server's — is said plainly by the module's name and opens nothing, so it never breaks the
 * page. Reading is painted at once and then asked, and refused, the list is read again and the toast says why.
 *
 * The core's (design §8.1): chat's inbox shows it as a category where chat runs, and `/w/:slug/updates` is the same view, the
 * rail's place for it where chat does not. This file is its own chunk where the shell reaches for it, so the shell carries the
 * dot and none of the list.
 */
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { PAGE_LIMIT, type InboxEntry, type InboxPage } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { Icon, type GlyphName } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import type { Formatters } from '../../i18n/format';
import type { Translate } from '../../i18n/types';
import type { ModuleNotice, NoticeSentences } from '../../modules/manifest';
import { noticesOf } from '../../modules/registry';
import { useRoute } from '../../router/router-provider';
import { Avatar } from '../../ui/avatar';
import { Button } from '../../ui/button';
import { PageAction } from '../../ui/page-head';
import { useToast } from '../../ui/toast';
import { cn } from '../../ui/cn';
import { ListCard, ListSkeleton, listButtonClasses, listRowClasses } from '../../ui/list-column';
import { ErrorState, GlyphEmptyState } from '../../ui/states';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { systemClock } from '../../system-clock';

type Cached = InboxPage | InfiniteData<InboxPage>;

/** Reads these in every cached view of the workspace's updates; `'all'` reads every one, and the count falls with them. */
const paintRead = (
  client: QueryClient,
  workspaceId: string,
  ids: readonly string[] | 'all',
  at: string,
): void => {
  const waiting = new Set(ids === 'all' ? [] : ids);
  const readIn = (page: InboxPage): InboxPage => ({
    ...page,
    data: page.data.map((entry) =>
      entry.readAt === null && (ids === 'all' || waiting.has(entry.id))
        ? { ...entry, readAt: at }
        : entry,
    ),
    unreadCount: ids === 'all' ? 0 : Math.max(0, page.unreadCount - waiting.size),
  });
  client.setQueriesData<Cached>({ queryKey: keys.inbox(workspaceId) }, (data) =>
    data === undefined
      ? data
      : 'pages' in data
        ? { ...data, pages: data.pages.map(readIn) }
        : readIn(data),
  );
};

/** The caller's updates in the workspace, newest first, a page at a time; only these kinds when named (a server query). */
const useUpdates = (kinds?: string): UseInfiniteQueryResult<InfiniteData<InboxPage>> => {
  const api = useApi();
  const { workspace } = useWorkspace();
  return useInfiniteQuery({
    queryKey: [...keys.inbox(workspace.id), 'list', 'page', kinds ?? 'all'],
    queryFn: ({ pageParam, signal }) =>
      api.inbox(
        workspace.id,
        {
          ...(pageParam === undefined ? {} : { before: pageParam }),
          ...(kinds === undefined ? {} : { kinds }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};

const useReadUpdates = (): {
  readonly readIds: (ids: readonly string[]) => void;
  readonly readAll: () => void;
} => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const clock = systemClock;
  const { show } = useToast();
  const read = (ids: readonly string[] | 'all', ask: () => Promise<void>): void => {
    // What is on its way must not land on top of the paint: cancelled before it, in the same breath.
    void client.cancelQueries({ queryKey: keys.inbox(workspace.id) });
    paintRead(client, workspace.id, ids, clock.now().toISOString());
    ask().then(
      () => client.invalidateQueries({ queryKey: keys.inbox(workspace.id) }),
      (failure: unknown) => {
        void client.invalidateQueries({ queryKey: keys.inbox(workspace.id) });
        show({ message: `${t('inbox.readFailed')} ${describe(failure)}` });
      },
    );
  };
  return {
    readIds: (ids): void => {
      for (let at = 0; at < ids.length; at += PAGE_LIMIT.max) {
        const chunk = ids.slice(at, at + PAGE_LIMIT.max);
        read(chunk, () => api.readInbox(workspace.id, { ids: chunk }));
      }
    },
    readAll: (): void => {
      read('all', () => api.readInbox(workspace.id, { all: true }));
    },
  };
};

/** Mark all read for the updates on screen; drawn only while one waits. */
export const UpdatesReadAll = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const { readAll } = useReadUpdates();
  const first = useUpdates().data?.pages[0];
  if (first === undefined || first.unreadCount === 0) return null;
  return (
    <PageAction glyph="confirm" onClick={readAll}>
      {t('inbox.readAll')}
    </PageAction>
  );
};

/** The due date a notice carries, as the calendar day it names in the reader's own zone; an older or later server may send none. */
const dueOf = (format: Formatters, { params }: InboxEntry): string | undefined => {
  const { dueOn } = params;
  return typeof dueOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueOn)
    ? format.date(format.dayStart(dueOn))
    : undefined;
};

/** The sentence of a notice whose kind this build knows, naming its subject where the notice does. */
const sentenceOf = (
  t: Translate,
  said: NoticeSentences,
  { name, title }: { readonly name: string; readonly title: string | undefined },
): string => {
  if (title === undefined) return said.unsigned === true ? t(said.words) : t(said.words, { name });
  if (said.unsigned !== true)
    return said.titled === undefined ? t(said.words, { name }) : t(said.titled, { name, title });
  return said.titled === undefined ? t(said.words) : t(said.titled, { title });
};

/** What stands beside a notice's sentence: how many more items it is about, or when the one it is about is due. */
const asideOf = (
  t: Translate,
  format: Formatters,
  declared: ModuleNotice | undefined,
  said: NoticeSentences | undefined,
  entry: InboxEntry,
): string | null => {
  // One notice of a write of many items names the first and says how many more there are (`many/notices.ts`).
  const { others } = entry.params;
  if (typeof others === 'number' && others > 0)
    return t(declared?.more ?? 'inbox.updates.more', { count: others });
  const due = dueOf(format, entry);
  return said?.dated === undefined || due === undefined ? null : t(said.dated, { date: due });
};

/** What a notice says and what stands beside it, its glyph, and whether it names nobody: one that does so is drawn with no face. */
const saidOf = (
  t: Translate,
  format: Formatters,
  declared: ModuleNotice | undefined,
  entry: InboxEntry,
  name: string,
): {
  readonly line: string;
  readonly aside: string | null;
  readonly glyph: GlyphName;
  readonly unsigned: boolean;
} => {
  // One kind may say several things by a param (a finish or a reopen): that value's words, else the kind's.
  const by = declared?.byParam;
  const value = by === undefined ? undefined : entry.params[by.param];
  const said: NoticeSentences | undefined =
    declared === undefined
      ? undefined
      : ((typeof value === 'string' ? by?.values[value] : undefined) ?? declared);
  const title = entry.params['title'];
  const sentence =
    said === undefined
      ? t('inbox.updates.unknown', { name: entry.module })
      : sentenceOf(t, said, {
          name,
          title: typeof title === 'string' && title !== '' ? title : undefined,
        });
  return {
    line: sentence,
    aside: asideOf(t, format, declared, said, entry),
    glyph: said?.glyph ?? 'notifications',
    unsigned: said?.unsigned === true,
  };
};

const UpdateRow = ({ entry }: { readonly entry: InboxEntry }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const { modules } = useSession();
  const clock = systemClock;
  const { readIds } = useReadUpdates();
  const members = useMembers(workspace.id).data;
  const actor = members?.find((member) => member.user.id === entry.actorId)?.user;
  const name = actor?.displayName ?? t('user.erased');
  const declared = noticesOf(modules)[entry.kind];
  const unread = entry.readAt === null;
  const { line, aside, glyph, unsigned } = saidOf(t, format, declared, entry, name);
  // One line at a desk; on a phone two, so the item the sentence names is still read before the time.
  const sentence = (
    <span
      className={cn(
        'min-w-0 truncate max-phone:line-clamp-2 max-phone:whitespace-normal',
        unread && 'font-semibold text-ink',
      )}
    >
      {unread ? <VisuallyHidden>{`${t('sidebar.unread')} `}</VisuallyHidden> : null}
      {line}
    </span>
  );
  return (
    <li className={cn('group relative', listRowClasses)}>
      <button
        type="button"
        onClick={() => {
          if (unread) readIds([entry.id]);
          if (declared === undefined) return;
          navigate(`/w/${workspace.slug}/${declared.path(entry.subject.id)}`);
        }}
        className={listButtonClasses()}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-5 left-2 size-dot rounded-pill',
            unread ? 'bg-accent' : 'bg-transparent',
          )}
        />
        {/* Words that name nobody have no face beside them; the column keeps its width, so the rows stay aligned. */}
        {unsigned ? (
          <span aria-hidden="true" className="size-avatar shrink-0" />
        ) : (
          <Avatar name={name} username={actor?.username ?? name} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 text-label text-ink-muted">
            <Icon name={glyph} size="sm" />
            {aside === null ? (
              sentence
            ) : (
              // It stands beside the sentence, under it on a phone: a long title is cut, never the count or the due date (#2749).
              <span className="flex min-w-0 items-baseline gap-2 max-phone:flex-col max-phone:items-start max-phone:gap-0">
                {sentence}
                <span className="shrink-0 text-caption">
                  <VisuallyHidden>, </VisuallyHidden>
                  {aside}
                </span>
              </span>
            )}
            <time
              dateTime={entry.createdAt}
              className="ml-auto shrink-0 whitespace-nowrap tabular-nums text-caption"
            >
              {format.time(entry.createdAt, clock.now())}
            </time>
          </span>
        </span>
      </button>
    </li>
  );
};

export interface UpdatesProps {
  /**
   * Only these kinds (a CSV), as the inbox's Mentions lists the notices that name the person beside the conversations'
   * mentions (D-372); every kind when absent.
   */
  readonly kinds?: string;
  /** What an empty list draws: the Updates' own empty state, Mentions' one, or nothing while the conversations' show some. */
  readonly empty?: 'updates' | 'mentions' | 'nothing';
}

/** The updates, in the states every list has: loading, failed, empty, and the rows with the next page behind a button. */
export const Updates = ({ kinds, empty = 'updates' }: UpdatesProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const query = useUpdates(kinds);
  const rows = (query.data?.pages ?? []).flatMap((page) => page.data);
  if (query.isPending) {
    return <ListSkeleton label={t('state.inbox.loading')} />;
  }
  if (query.isError && query.data === undefined) {
    return (
      <ErrorState
        framed
        title={t('state.inbox.error.title')}
        body={t('state.inbox.error.body')}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  if (rows.length === 0) {
    if (empty === 'nothing') return null;
    return empty === 'mentions' ? (
      <GlyphEmptyState
        glyph="mention"
        tone="success"
        title={t('inbox.category.empty.mentions')}
        body={t('inbox.category.empty.body')}
      />
    ) : (
      <GlyphEmptyState
        glyph="notifications"
        tone="success"
        title={t('inbox.updates.empty.title')}
        body={t('inbox.updates.empty.body')}
      />
    );
  }
  return (
    <>
      <ListCard
        label={t(kinds === undefined ? 'inbox.category.updates' : 'inbox.mentions.updates')}
      >
        {rows.map((entry) => (
          <UpdateRow key={entry.id} entry={entry} />
        ))}
      </ListCard>
      {query.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            busy={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage();
            }}
          >
            {t('inbox.more')}
          </Button>
        </div>
      )}
    </>
  );
};
