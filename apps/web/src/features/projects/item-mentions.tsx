/**
 * An item's "Mentioned in" in the panel (D-391, D-395): where the item was named, in two groups that load, page and fail on
 * their own: the messages of chat (`record-mentions`), and the descriptions, comments and finishing reasons of Projects
 * (`work-items/:id/mentions`).
 *
 * - **Only what the server answers.** Every row comes from an answer filtered for this reader; a place the reader may not
 *   open is not a row, and nothing here counts, hints at or draws a placeholder for one. The fixed line under the groups is
 *   the same for everyone and says nothing about this item.
 * - **One line of each place**: who, where, when, and the words around the reference with this item's key set apart. A
 *   message is read into plain words here (a reference as the label its author typed); a Projects place's line is the
 *   server's. Neither ever holds an item's title.
 * - **A row is the link**: a message opens in its channel or thread, scrolled to and marked; a Projects place opens that
 *   item, at the comment for a comment.
 * - **Show more** reads the next page of its own group; the first page is short so the panel stays a panel.
 */
import { useInfiniteQuery, type UseInfiniteQueryResult } from '@tanstack/react-query';
import { excerptAround, excerptOf, plainItemReferences } from '@purlay/markdown';
import {
  ITEM_MENTION_EXCERPT_MAX,
  type ItemMention,
  type MessageMention,
  type User,
} from '@purlay/types';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { keys } from '../../data/keys';
import { useId } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { handledByBrowser, useRoute } from '../../router/router-provider';
import { itemHref } from '../../router/project-addresses';
import { messageHref } from '../../router/routes';
import { systemClock } from '../../system-clock';
import { cn } from '../../ui/cn';
import { LoadingStatus, SkeletonRow } from '../../ui/skeleton';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useRunsIfAny } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { Face } from './parts/face';
import { WorkButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { SkeletonBar } from './parts/work-states';

/** The note an item nobody mentions shows, and the frame its mentions wait in. */
const emptyNoteClasses =
  'grid gap-1 rounded-md border-hairline border-dashed border-table-border p-4 text-meta text-ink-secondary';

/** A group's first page is short, and each Show more reads a longer one. */
const FIRST_PAGE = 5;
const NEXT_PAGE = 25;

interface MessagesPage {
  readonly before?: string;
  readonly limit: number;
}
interface PlacesPage {
  readonly cursor?: string;
  readonly limit: number;
}
const FIRST_MESSAGES: MessagesPage = { limit: FIRST_PAGE };
const FIRST_PLACES: PlacesPage = { limit: FIRST_PAGE };

const ROW =
  'flex items-start gap-3 rounded-md px-2 py-2 text-left no-underline transition-colors duration-hover ease-standard hover:bg-table-hover max-phone:min-h-touch';
const LINE = 'flex min-w-0 flex-wrap items-baseline gap-x-1 text-meta text-ink-secondary';
const EXCERPT = 'm-0 truncate text-meta text-ink-secondary';
/** The line and the excerpt, beside the row's face. */
const TEXT = 'flex min-w-0 flex-1 flex-col';

/** The bidirectional controls and zero-width characters: in words a stranger wrote they could hide or reorder what is read. */
const UNSAFE = /[​‎‏‪-‮⁠⁦-⁩﻿]/gu;

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** The words with this item's key set apart (as text, never as markup): the key as a whole word only, `WEB-12` and not `WEB-120`. */
const Keyed = ({
  words,
  itemKey,
}: {
  readonly words: string;
  readonly itemKey: string | null;
}): React.JSX.Element => {
  const clean = words.replace(UNSAFE, '');
  if (itemKey === null) return <>{clean}</>;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}-])(${escapeForPattern(itemKey)})(?![\\p{L}\\p{N}-])`,
    'giu',
  );
  return (
    <>
      {clean.split(pattern).map((part, at) =>
        at % 2 === 1 ? (
          <span
            key={at}
            data-mention-key=""
            className="font-mono text-caption font-medium text-ink"
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
};

/** A message read into one line around this item's reference, in the words the reader sees. */
const lineOfMessage = (content: string, itemId: string): string =>
  excerptAround(
    excerptOf(content),
    plainItemReferences(content).find((reference) => reference.id === itemId)?.label,
    ITEM_MENTION_EXCERPT_MAX,
  );

const useLink = (href: string): React.AnchorHTMLAttributes<HTMLAnchorElement> => {
  const { navigate } = useRoute();
  return {
    href,
    onClick: (event: React.MouseEvent<HTMLAnchorElement>): void => {
      if (handledByBrowser(event)) return;
      event.preventDefault();
      navigate(href);
    },
  };
};

const placeOf = (t: Translate, message: MessageMention): string => {
  const thread = message.parentId !== null;
  if (message.channelName === null)
    return t(thread ? 'mentions.inDirectThread' : 'mentions.inDirect');
  return t(thread ? 'mentions.inThread' : 'mentions.inChannel', {
    channel: `#${message.channelName}`,
  });
};

const MessageRow = ({
  message,
  itemId,
  itemKey,
}: {
  readonly message: MessageMention;
  readonly itemId: string;
  readonly itemKey: string | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const link = useLink(messageHref(workspace.slug, message.channelId, message.messageId));
  const name = message.sender?.displayName ?? t('projects.comments.former');
  return (
    <li className="m-0 min-w-0 list-none">
      <a {...link} data-ring-on="" className={ROW}>
        {message.sender === null ? (
          <span aria-hidden="true" className="size-face shrink-0 rounded-pill bg-surface-well" />
        ) : (
          <Face name={name} username={message.sender.username} size="md" />
        )}
        <span className={TEXT}>
          <span className={LINE}>
            <b className="font-medium text-ink">{name}</b>
            <span className="min-w-0 break-words">{placeOf(t, message)}</span>
            <time
              dateTime={message.sentAt}
              title={format.absolute(message.sentAt)}
              className="ml-1 text-fine text-ink-tertiary tabular-nums"
            >
              {format.time(message.sentAt, systemClock.now())}
            </time>
          </span>
          <p className={EXCERPT}>
            <Keyed words={lineOfMessage(message.content, itemId)} itemKey={itemKey} />
          </p>
        </span>
        <VisuallyHidden>{t('mentions.goToMessage')}</VisuallyHidden>
      </a>
    </li>
  );
};

const PlaceRow = ({
  mention,
  people,
  itemKey,
}: {
  readonly mention: ItemMention;
  readonly people: readonly User[];
  readonly itemKey: string | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const link = useLink(itemHref(workspace.slug, mention.item.id, mention.commentId ?? undefined));
  const writer = people.find((person) => person.id === mention.referencedBy);
  const name =
    writer?.displayName ?? (mention.referencedBy === null ? null : t('projects.comments.former'));
  return (
    <li className="m-0 min-w-0 list-none">
      <a {...link} data-ring-on="" className={ROW}>
        <span
          aria-hidden="true"
          className="grid size-face shrink-0 place-items-center rounded-md bg-surface-well text-ink-tertiary"
        >
          <WorkGlyph name={mention.source === 'comment' ? 'comment' : 'task'} />
        </span>
        <span className={TEXT}>
          <span className={LINE}>
            <span>
              {t(mention.source === 'comment' ? 'mentions.comment' : 'mentions.description')}
            </span>
            {mention.item.key === null ? null : (
              <span className="font-mono text-caption font-medium text-ink">
                {mention.item.key}
              </span>
            )}
            <span className="min-w-0 truncate text-ink">{mention.item.title}</span>
            <time
              dateTime={mention.referencedAt}
              title={format.absolute(mention.referencedAt)}
              className="ml-1 text-fine text-ink-tertiary tabular-nums"
            >
              {format.time(mention.referencedAt, systemClock.now())}
            </time>
          </span>
          <p className={EXCERPT}>
            {name === null ? null : <span className="text-ink-tertiary">{`${name}: `}</span>}
            <Keyed words={mention.excerpt} itemKey={itemKey} />
          </p>
        </span>
        <VisuallyHidden>{t('mentions.goToItem')}</VisuallyHidden>
      </a>
    </li>
  );
};

interface GroupProps<Row> {
  readonly id: string;
  readonly glyph: React.ReactNode;
  readonly title: string;
  readonly loading: string;
  readonly failed: string;
  readonly more: string;
  readonly query: UseInfiniteQueryResult<{ pages: readonly { data: readonly Row[] }[] }>;
  readonly rows: readonly Row[];
  readonly draw: (row: Row) => React.JSX.Element;
}

const Group = <Row,>({
  id,
  glyph,
  title,
  loading,
  failed,
  more,
  query,
  rows,
  draw,
}: GroupProps<Row>): React.JSX.Element | null => {
  const { t } = useI18n();
  if (query.isPending)
    return (
      <div className="mt-1">
        <LoadingStatus label={loading} className="flex flex-col">
          <SkeletonRow />
          <SkeletonRow />
        </LoadingStatus>
      </div>
    );
  if (query.isError && rows.length === 0)
    return (
      <div className="mt-1">
        <h4 className="m-0 flex items-center gap-2 px-2 text-meta font-medium text-ink-tertiary">
          {glyph}
          {title}
        </h4>
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2 text-meta text-ink-secondary"
        >
          <b className="font-medium text-pill-red-ink">{failed}</b>
          <WorkButton
            tier="ghost"
            height="small"
            press="grown"
            phone="touch"
            onClick={() => {
              void query.refetch();
            }}
          >
            {t('projects.action.retry')}
          </WorkButton>
        </div>
      </div>
    );
  if (rows.length === 0) return null;
  return (
    <div className="mt-1">
      <h4
        id={id}
        className="m-0 flex items-center gap-2 px-2 pb-1 text-meta font-medium text-ink-tertiary"
      >
        {glyph}
        {title}
      </h4>
      <ul aria-labelledby={id} className="m-0 flex flex-col p-0">
        {rows.map(draw)}
      </ul>
      {query.isFetchNextPageError ? (
        <p role="alert" className="m-0 px-2 py-1 text-meta text-pill-red-ink">
          {t('mentions.moreFailed')}
        </p>
      ) : null}
      {query.hasNextPage ? (
        <WorkButton
          tier="ghost"
          height="small"
          press="grown"
          phone="touch"
          className="mt-1 ml-1"
          aria-busy={query.isFetchingNextPage || undefined}
          disabled={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {more}
        </WorkButton>
      ) : null}
    </div>
  );
};

export const ItemMentions = ({
  itemId,
  itemKey,
  people,
}: {
  readonly itemId: string;
  /** This item's key, set apart in the words around a reference; none for an item in no project. */
  readonly itemKey: string | null;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const { workspace } = useWorkspace();
  const headingId = useId();
  const runsChat = useRunsIfAny('chat');
  const messages = useInfiniteQuery({
    queryKey: keys.messageMentions(workspace.id, itemId),
    enabled: runsChat,
    queryFn: ({ pageParam, signal }) => api.recordMentions(workspace.id, itemId, pageParam, signal),
    initialPageParam: FIRST_MESSAGES,
    getNextPageParam: (last) =>
      last.nextCursor === null ? undefined : { before: last.nextCursor, limit: NEXT_PAGE },
  });
  const places = useInfiniteQuery({
    queryKey: keys.itemMentions(workspace.id, itemId),
    queryFn: ({ pageParam, signal }) => api.itemMentions(workspace.id, itemId, pageParam, signal),
    initialPageParam: FIRST_PLACES,
    getNextPageParam: (last) =>
      last.nextCursor === null ? undefined : { cursor: last.nextCursor, limit: NEXT_PAGE },
  });
  const messageRows = messages.data?.pages.flatMap((page) => page.data) ?? [];
  const placeRows = places.data?.pages.flatMap((page) => page.data) ?? [];
  const settled = (!runsChat || !messages.isPending) && !places.isPending;
  const empty =
    settled &&
    !messages.isError &&
    !places.isError &&
    messageRows.length === 0 &&
    placeRows.length === 0;
  // Nothing come yet: wait in the frame most items end in, the empty note's, so what is under it does not move (D-369).
  const waiting =
    !settled &&
    !messages.isError &&
    !places.isError &&
    messageRows.length === 0 &&
    placeRows.length === 0;
  const how = t('mentions.how', { key: itemKey ?? '' });
  const emptyHint = t(runsChat ? 'mentions.emptyHint' : 'mentions.emptyHintNoChat', {
    how: itemKey === null ? '#' : how,
  });
  return (
    <section aria-labelledby={headingId} aria-busy={settled ? undefined : true} className="mt-8">
      <div className="mb-3 flex items-center gap-2">
        <h3 id={headingId} className="m-0 text-row font-semibold text-ink">
          {t('mentions.title')}
        </h3>
      </div>
      {waiting ? (
        <LoadingStatus
          // What is still on its way, by name, as the groups' own placeholders say it.
          label={t(
            !places.isPending
              ? 'mentions.loadingMessages'
              : runsChat && messages.isPending
                ? 'mentions.loading'
                : 'mentions.loadingPlaces',
          )}
          className={cn(emptyNoteClasses, 'relative')}
        >
          {/* The note's words, unseen, hold its height at any width and in either language; the bars stand on them. */}
          <span data-mentions-waiting="" aria-hidden="true" className="invisible contents">
            <b className="font-medium">{t('mentions.empty')}</b>
            <span>{emptyHint}</span>
          </span>
          <span aria-hidden="true" className="absolute inset-4 flex flex-col gap-2 pt-1">
            <SkeletonBar className="w-1/3" />
            <SkeletonBar className="w-3/4" />
          </span>
        </LoadingStatus>
      ) : empty ? (
        <div className={emptyNoteClasses}>
          <b className="font-medium text-ink">{t('mentions.empty')}</b>
          <span>{emptyHint}</span>
        </div>
      ) : (
        <>
          {runsChat ? (
            <Group
              id={`${headingId}-messages`}
              glyph={<Icon name="channel" size="sm" />}
              title={t('mentions.messages')}
              loading={t('mentions.loadingMessages')}
              failed={t('mentions.messagesFailed')}
              more={t('mentions.moreMessages')}
              query={messages}
              rows={messageRows}
              draw={(message) => (
                <MessageRow
                  key={message.messageId}
                  message={message}
                  itemId={itemId}
                  itemKey={itemKey}
                />
              )}
            />
          ) : null}
          <div className={cn(runsChat && 'mt-3')}>
            <Group
              id={`${headingId}-places`}
              glyph={<WorkGlyph name="task" size="sm" />}
              title={t('mentions.places')}
              loading={t('mentions.loadingPlaces')}
              failed={t('mentions.placesFailed')}
              more={t('mentions.morePlaces')}
              query={places}
              rows={placeRows}
              draw={(mention) => (
                <PlaceRow
                  key={`${mention.item.id}-${mention.commentId ?? ''}`}
                  mention={mention}
                  people={people}
                  itemKey={itemKey}
                />
              )}
            />
          </div>
        </>
      )}
      <p className="m-0 mt-3 px-2 text-fine text-ink-tertiary">{t('mentions.note')}</p>
    </section>
  );
};
