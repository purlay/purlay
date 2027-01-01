/**
 * The channel's header: its name, what it is for, and the two ways to look at it —
 * the feed and its open questions, with their live count (`UX.md` §2, §4.4).
 *
 * A channel's name is set in the mono face with a `#`, like the sidebar's (the approved
 * prototype's choice: this is where code gets pasted). A direct message has no name, so it
 * shows the other person; a note to oneself says so. The count beside "Open questions" is
 * this channel's share of the number the sidebar shows, counted from the same cache entry
 * (`use-open-count.ts`), so the two cannot disagree.
 */
import { nameOf } from '../../../lib/author';
import { lazy, Suspense, useState } from 'react';
import { useDeferred } from '../../../app/deferred-door';
import type { Channel } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { narrowedTo } from '../../../router/routes';
import { Avatar } from '../../../ui/avatar';
import { GroupFace } from '../../../ui/group-face';
import { cn } from '../../../ui/cn';
import { useOpenCount } from '../questions/use-open-count';
import { NavToggle } from '../../shell/nav';
import { PhoneCreateHeadButton } from '../../shell/phone-create';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { IconButton } from '../../../ui/icon-button';
import {
  ControlRoom,
  viewsLineClasses,
  viewsNameSideClasses,
  viewsSideClasses,
} from '../../../ui/page-head';
import { SlideTrack } from '../../../ui/slide-track';
import { titleButtonClasses, titleClasses } from './header-title';
import { MutedMark, NotificationLevelMenu } from './notification-level-menu';
import { useMayAddPeople } from './may-add-people';
import { PanelControls } from './panel-controls';
import { useTightHead } from './use-tight-head';
import { PeerHeading } from '../profile/peer-heading';
import { useOpenThread } from '../threads/thread-context';
import { useSidePanel } from './side-panel';
import { StarToggle } from './star-toggle';
import { usePresence } from '../../../realtime/realtime-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';

/**
 * Channel details, a chunk of its own (D-49, #687): opened by a click on the name a few times a
 * week, it is not paid for by every first load. Mounted on first opening and kept, so it closes as a
 * dialog closes and opens again at once.
 */
const ChannelDetailsDialog = lazy(async () => ({
  default: (await import('./channel-details')).ChannelDetailsDialog,
}));

/**
 * One segment of the header's two-way control: the feed, or the open questions. `rounded-md`, as the track's mark is
 * inside its `rounded-xl` and `p-1`, so a segment's focus ring follows the mark's corners.
 */
export const segmentClasses =
  'relative inline-flex h-control items-center gap-2 whitespace-nowrap rounded-md px-4 text-label transition-colors duration-hover ease-standard hover:text-ink max-narrow:h-touch max-narrow:min-w-touch max-narrow:justify-center max-narrow:gap-1 max-narrow:px-3';
/** The segment the person is on: raised out of the track by a one-pixel card shadow (D-110). */
export const activeSegmentClasses = 'text-ink max-narrow:hidden';
/** The track the two segments sit in; the title before it takes the room, so it sits at the right. */
export const segmentTrackClasses =
  'flex shrink-0 gap-1 rounded-xl bg-surface-200 p-1 max-narrow:bg-transparent max-narrow:p-0';
/** The track beside a panel: the questions alone, as on a narrow window. */
const compactTrackClasses = 'flex shrink-0';
/** The questions beside a panel: a glyph and its count, a control as tall as the actions beside it. */
const compactQuestionsClasses =
  'inline-flex h-control items-center gap-1 whitespace-nowrap rounded-md px-2 text-label text-ink-muted transition-colors duration-hover ease-standard hover:bg-surface-200 hover:text-ink max-narrow:h-touch max-narrow:min-w-touch max-narrow:justify-center';

/** The glyph at the head of a header: what this screen is, quiet beside its name (D-110). */
const HeaderTile = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <span aria-hidden="true" className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden">
    {children}
  </span>
);

/** What a person calls this channel: its name, or who they are talking to. */
export const useChannelTitle = (channel: Channel): string => {
  const { t } = useI18n();
  const { user } = useSession();
  if (channel.type !== 'direct_message') return channel.name ?? '';
  const peer = channel.peer;
  // A group is its people, by name (D-127).
  if (peer === null) {
    return channel.peers.length > 0
      ? channel.peers.map((person) => nameOf(person, t('user.erased'))).join(', ')
      : (channel.name ?? '');
  }
  // A person is named by their name, as the sidebar names them; the handle is their profile's.
  const name = nameOf(peer, t('user.erased'));
  return peer.id === user.id ? t('feed.selfDm', { name }) : name;
};

/** How a list of items from many places names one: a channel with its `#`, a conversation without. */
export const useChannelLabel = (channel: Channel): string => {
  const title = useChannelTitle(channel);
  return channel.type === 'direct_message' ? title : `#${title}`;
};

/** That name on its own, beside an item in such a list. */
export const ChannelName = ({ channel }: { readonly channel: Channel }): React.JSX.Element => (
  <span>{useChannelLabel(channel)}</span>
);

/** The way between the conversation and its open questions, with how many are open. */
const ChannelViews = ({
  channel,
  openText,
  beside,
}: {
  readonly channel: Channel;
  readonly openText: string | null;
  /** A panel or a thread is open beside the conversation: the glyph alone. */
  readonly beside: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const questionsName =
    openText === null ? t('header.questions') : `${t('header.questions')} ${openText}`;
  return (
    <SlideTrack
      as="nav"
      memory="views"
      aria-label={t('header.views')}
      className={beside ? compactTrackClasses : segmentTrackClasses}
    >
      {!beside && (
        <Link
          to="channel"
          params={{ slug: workspace.slug, channelId: channel.id }}
          aria-current="page"
          className={cn(segmentClasses, activeSegmentClasses)}
        >
          {t('header.feed')}
        </Link>
      )}
      <Link
        to="questions"
        params={{ slug: workspace.slug }}
        search={narrowedTo(channel.id)}
        aria-label={questionsName}
        className={beside ? compactQuestionsClasses : cn(segmentClasses, 'text-ink-muted')}
      >
        {/* On a narrow window the glyph stands for the words, which the link's name still says:
          a phone's width cannot give them room and keep the channel's name readable (#624). */}
        <span
          aria-hidden="true"
          className={beside ? 'inline-flex' : 'hidden max-narrow:inline-flex'}
        >
          <Icon name="open-question" />
        </span>
        {!beside && <span className="max-narrow:hidden">{t('header.questions')}</span>}
        {/* A space the eye does not need but the text does: what is shown reads as its name. */}
        {openText !== null && ' '}
        {openText !== null && (
          <span className="text-caption text-ink-muted tabular-nums">{openText}</span>
        )}
      </Link>
    </SlideTrack>
  );
};

/** What the channel is for, after its name: the first to give way where the head is narrow. */
const TopicLine = ({
  topic,
  folded,
  onOpen,
}: {
  readonly topic: Channel['topic'];
  /** A head too narrow for the name has no room for it at all. */
  readonly folded: boolean;
  readonly onOpen: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (folded) return null;
  return (
    // What is left after the name: under 96 px of words beside the rule, both go, for a letter or two says nothing.
    <div className="@container min-w-0 flex-1 basis-0 max-narrow:hidden">
      <div className="hidden items-center gap-2 @min-[106px]:flex">
        <span aria-hidden="true" className="h-4 shrink-0 border-l-hairline border-border-subtle" />
        {/* The topic is part of the same target for a pointer; a key reaches it by the name. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="min-w-0 flex-1 truncate text-left text-label text-ink-muted hover:text-ink"
          onClick={onOpen}
        >
          {topic ?? t('header.noTopic')}
        </button>
      </div>
    </div>
  );
};

/**
 * What the header does, in one group at one spacing: the panels it opens, then how this channel notifies and who is in it,
 * set apart by a hairline. Equal room either side of the views track keeps it where it is on the questions screen too, so
 * changing views moves nothing but the mark. On a narrow window they touch, and the last is filled: the ring is drawn inward
 * there, or the filled one covers its neighbour's side of it.
 */
const HeaderActions = ({
  channel,
  folded,
  centred,
  onAddPeople,
}: {
  readonly channel: Channel;
  /** The head is too narrow for the name: the panels and Add people are in the menu. */
  readonly folded: boolean;
  /** The views stand between two sides of equal room. */
  readonly centred: boolean;
  /** Opens Add people; null where nobody can be added by this person. */
  readonly onAddPeople: (() => void) | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-1 max-narrow:gap-0 max-narrow:*:focus-visible:-outline-offset-focus',
        // Folded, it is its two controls and no more: the name has the rest.
        centred && !folded ? cn(viewsSideClasses, 'max-narrow:flex-none') : 'shrink-0',
      )}
    >
      {/* Where no bell stands, its room is held, so the track is where Open questions has it. */}
      {folded && centred && channel.notificationLevel === null && <ControlRoom />}
      <PanelControls
        direct={channel.type === 'direct_message'}
        channel={channel}
        folded={folded}
        onAddPeople={onAddPeople}
      />
      {!folded && (
        <span
          aria-hidden="true"
          className="mx-1 h-4 shrink-0 border-l-hairline border-border-subtle max-narrow:hidden"
        />
      )}
      {/* On a narrow window both are in Channel menu: a finger-sized button each left the name one letter at 360 (D-500). */}
      <NotificationLevelMenu channel={channel} className="max-narrow:hidden" />
      {onAddPeople !== null && (
        // In the menu where the head is too narrow, on a phone and on a wide window alike.
        <div className={folded ? 'hidden' : 'contents'} data-folded={folded ? '' : undefined}>
          <IconButton
            label={t('people.add')}
            glyph="add"
            data-folds=""
            className="max-narrow:hidden"
            onClick={onAddPeople}
          />
        </div>
      )}
      {/* What the person can make from anywhere, on a phone alone, last and filled (D-450: New idea). */}
      <PhoneCreateHeadButton />
    </div>
  );
};

export const ChannelHeader = ({ channel }: { readonly channel: Channel }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const { user: me } = useSession();
  const title = useChannelTitle(channel);
  // This channel's open questions, not the workspace's: the number beside its name is its own.
  const open = useOpenCount(workspace.id, channel.id);
  const direct = channel.type === 'direct_message';
  const canAdd = useMayAddPeople(channel);
  const [adding, setAdding] = useState(false);
  const [details, setDetailsOpen] = useState(false);
  const [detailsOpened, setDetailsOpened] = useState(false);
  const setDetails = (open: boolean): void => {
    if (open) setDetailsOpened(true);
    setDetailsOpen(open);
  };
  const group = direct && channel.peers.length >= 2;
  // Adding people and a group's details are in the deferred chunk (D-163).
  const deferred = useDeferred([adding, setAdding], [group && details, setDetailsOpen]);
  const peerPresence = usePresence(channel.peer?.id ?? '', me.id);
  const openText =
    open !== null && open.count > 0 ? `${format.number(open.count)}${open.more ? '+' : ''}` : null;
  const views = !direct || openText !== null;
  const addPeople = (): void => {
    setAdding(true);
  };
  // With a panel or a thread beside it the conversation is about half as wide, and a track of words
  // centred between the name and the actions left the name no room at all: the views drop to the
  // narrow window's glyph, and the track gives up its centre to the name.
  const { panel } = useSidePanel();
  const { openId } = useOpenThread();
  const beside = panel !== null || openId !== null;
  // The views stand between two sides of equal room.
  const centred = views && !beside;
  // Where the head is too narrow for the name, what is used least goes into the menu (D-500).
  const { head, folded } = useTightHead(views && !beside);

  return (
    <header
      ref={head}
      className={cn(viewsLineClasses, 'border-border-subtle max-narrow:gap-1 max-narrow:pl-4')}
    >
      <div
        data-header-title=""
        className={cn(
          centred ? viewsNameSideClasses : viewsSideClasses,
          'flex min-w-0 items-center gap-2',
        )}
      >
        <NavToggle />
        {direct && channel.peer !== null ? (
          <Avatar
            name={nameOf(channel.peer, t('user.erased'))}
            username={channel.peer.username}
            size="sm"
            presence={peerPresence}
          />
        ) : group ? (
          // A group shows the faces it is named by, as its sidebar row does (D-167).
          <GroupFace peers={channel.peers} surface="surface" />
        ) : (
          <HeaderTile>
            <Icon
              name={direct ? 'person' : channel.type === 'private' ? 'private-channel' : 'channel'}
            />
          </HeaderTile>
        )}
        {group ? (
          <>
            {/* A group's people open its details (D-127); a conversation of two has none. */}
            <h1 className={titleClasses}>
              <button
                type="button"
                className={titleButtonClasses}
                onClick={() => {
                  setDetails(true);
                }}
              >
                {title}
              </button>
            </h1>
            {deferred !== null && (
              <deferred.GroupDetailsDialog
                channel={channel}
                title={title}
                open={details}
                onOpenChange={setDetails}
              />
            )}
          </>
        ) : direct && channel.peer !== null ? (
          <>
            <PeerHeading peer={channel.peer} title={title} />
            {/* The dot or ring is the avatar's, which a screen reader skips: said here instead (D-136). */}
            {peerPresence !== undefined && (
              <VisuallyHidden>
                {t(peerPresence === 'away' ? 'presence.away' : 'presence.online')}
              </VisuallyHidden>
            )}
          </>
        ) : direct ? (
          <h1 className="min-w-0 truncate text-title text-ink">{title}</h1>
        ) : (
          <>
            {/* The name opens the channel's details (D-123); the heading's name stays the channel's. */}
            <h1 className={titleClasses}>
              <button
                type="button"
                className={titleButtonClasses}
                onClick={() => {
                  setDetails(true);
                }}
              >
                {title}
              </button>
            </h1>
            {/* The star is the channel's own, beside its name where Slack and Linear keep it, not one
                more icon in the cluster of actions on the right. */}
            <StarToggle channel={channel} />
            {/* Said by name to a screen reader; the composer below says what it means (D-243). */}
            {channel.onlyAdminsPost && (
              <span className="inline-flex shrink-0 text-ink-subtle">
                <Icon name="announcement" size="sm" label={t('header.announcement')} />
              </span>
            )}
            <TopicLine
              topic={channel.topic}
              folded={folded}
              onOpen={() => {
                setDetails(true);
              }}
            />
            {detailsOpened && (
              <Suspense fallback={null}>
                <ChannelDetailsDialog channel={channel} open={details} onOpenChange={setDetails} />
              </Suspense>
            )}
          </>
        )}
        <MutedMark channel={channel} />
      </div>
      {/* A channel always offers its open questions — they are the product's argument; a
      conversation only while it has some, where an empty view would be one more control. */}
      {views && <ChannelViews channel={channel} openText={openText} beside={beside} />}
      <HeaderActions
        channel={channel}
        folded={folded}
        centred={centred}
        onAddPeople={canAdd ? addPeople : null}
      />
      {canAdd && deferred !== null && (
        <deferred.AddPeopleDialog channel={channel} open={adding} onOpenChange={setAdding} />
      )}
    </header>
  );
};
