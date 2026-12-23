import { knowledgeInput } from '../threads/knowledge-input';
/**
 * What can be done with a message, on the bar its row shows (`UX.md` §3, D-150): React, the slot for
 * Reply, Save, Pin and More — the same square controls, each with its tip and its key.
 *
 * **Where it sits.** On the row's own top edge, in its right corner, for every message (D-187: they all
 * hang from the left). So it never covers the name over a message, the words in it, or anything of the
 * row above — it does not reach above its own row at all.
 *
 * **More is on every message.** Copy text, Mark unread from here for a member (D-212), Save and Pin
 * again for whoever looks there, then Edit and
 * Delete on one's own; an owner or an admin may delete anybody's (`API.md`, D-103 §7), and is told
 * that doing so is on the audit trail. **Copy link** is first: the message's own address (D-149),
 * where a screen can say where it is (`useCopyMessageLink` is null outside a workspace).
 */
import { useEffect, useRef, useState } from 'react';
import type { Message } from '@purlay/types';
import { useCopyMessageLink } from './message-link';
import { useActions } from '../../../data/actions-provider';
import { useJoinedChannel } from '../../../data/queries';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { IconButton } from '../../../ui/icon-button';
import { Menu, MenuItem, MenuSeparator } from '../../../ui/menu';
import { holdUnread, releaseUnread } from '../channel/use-mark-read';
import { composerKey, focusComposer, quoteMarkdown, sendToComposer } from '../composer/quote';
import { authorOf, nameOf } from '../../../lib/author';
import { messageUrl } from './message-link';
import { useDeferred } from '../../../app/deferred-door';
import { useToast } from '../../../ui/toast';
import { useCopier } from '../../content/content-ports';
import { PinMenuItem, PinToggle } from '../pins/pin-toggle';
import { BlockPersonDialog, useBlocking } from '../profile/block-person';
import { ReminderMenuItem } from '../reminders/reminder-menu';
import { SaveMenuItem, SaveToggle } from '../saved/save-toggle';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { holdRow } from './active-row';
import { useStartEditing } from './editing';
import { ReactMenu } from './reactions';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import { selectedIn } from './selected-words';
import type { MessageActionOf } from '../../../modules/registry';
import {
  ModuleMessageItems,
  useMessageActions,
  usePreloadedMessageActions,
} from './module-actions';

/** The list a row is drawn in: a menu opened from the row stays inside it, above the composer. */
const LIST = '[data-message-list]';

interface MessageActionsProps {
  readonly message: Message;
  readonly meId: string;
  /** The author's own, sent and not deleted: theirs to edit and delete. */
  readonly mine: boolean;
  /** The row the bar is on, held while a menu from it is open (`active-row.ts`). */
  readonly rowKey: string;
  /** Whether this is the one row showing its bar (`active-row.ts`). */
  readonly shown: boolean;
  /** Reply, from the thread slice, after React. */
  readonly actions?: React.ReactNode;
}

/** How long a closed menu keeps its row the one when focus lands nowhere. */
const RELEASE_BOUND_MS = 1_000;

export const MessageActions = ({
  message,
  meId,
  mine,
  rowKey,
  shown,
  actions,
}: MessageActionsProps): React.JSX.Element => {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const [boundary, setBoundary] = useState<Element | null>(null);
  const moduleActions = useMessageActions(message.channelId);
  usePreloadedMessageActions(moduleActions, shown);
  // While a menu from the bar is open, the bar stays: focus and the pointer are in the menu.
  const opened = (open: boolean): void => {
    if (open) {
      setBoundary(bar.current?.closest(LIST) ?? null);
      holdRow(rowKey, true);
      return;
    }
    // Let go once focus has landed — back on the trigger, after the menu's closing motion, or
    // wherever the person went. Let go at once, the bar went inert before focus could return to its
    // trigger, and a keyboard's Escape left focus nowhere. A second is the bound if nothing is focused.
    const release = (): void => {
      document.removeEventListener('focusin', release);
      clearTimeout(bound);
      holdRow(rowKey, false);
    };
    const bound = setTimeout(release, RELEASE_BOUND_MS);
    document.addEventListener('focusin', release);
  };
  // Edit takes the bar away with its menu open, so the menu never says it closed: the bar lets go of its row as it goes.
  useEffect(
    () => (): void => {
      holdRow(rowKey, false);
    },
    [rowKey],
  );
  return (
    <div
      ref={bar}
      data-hover-controls=""
      role="group"
      aria-label={t('message.actions')}
      // Not the one row: out of the Tab order and the accessibility tree, as it is out of reach of a
      // click. Tab then reaches the feed's one row (its roving stop) instead of five buttons on every
      // message above it; focusing a row, or the pointer on it, brings its bar back.
      inert={!shown}
      className={cn(
        'absolute top-0 z-popover flex items-center rounded-row border-hairline border-border-subtle bg-surface-100 p-1 shadow-float transition-opacity duration-hover ease-standard',
        'right-2',
        // Hidden, it must not take a click meant for what is under it.
        !shown && 'pointer-events-none opacity-0',
      )}
    >
      {/* Menus mount only on the shown bar: each Radix menu listens to every key on the page (`Menu`'s `dormant`). */}
      <ReactMenu
        message={message}
        meId={meId}
        boundary={boundary}
        onOpenChange={opened}
        dormant={!shown}
      />
      {actions}
      {/* Five buttons covered a phone's whole author line; there both are in More, by name (D-500). */}
      <span className="contents touch-only:hidden">
        <SaveToggle message={message} />
        <PinToggle message={message} />
      </span>
      {/* Against the window, not the feed (D-466): a dozen items do not fit the feed's room above a message mid-way down. */}
      <MoreMenu
        message={message}
        meId={meId}
        mine={mine}
        moduleActions={moduleActions}
        onOpenChange={opened}
        dormant={!shown}
      />
    </div>
  );
};

/**
 * Quote reply (D-213): the part of the message the person selected, or all of it, into the composer it
 * answers in — the thread's for a reply, the channel's for a root.
 */
const useQuoteReply = (): ((message: Message, selected: string | null) => boolean) => {
  const { t } = useI18n();
  const { show } = useToast();
  const slug = useWorkspaceIfAny()?.workspace.slug ?? null;
  return (message, selected) => {
    const author = authorOf(message, t('user.erased')).displayName;
    const link = slug === null ? null : messageUrl(window.location.origin, slug, message);
    const sent = sendToComposer(
      composerKey(message.channelId, message.parentId),
      quoteMarkdown(selected ?? message.content, author, link),
    );
    // A reply quoted while its thread is closed has no composer to go to: say where to open it.
    if (!sent) show({ message: t('message.quoteNowhere') });
    return sent;
  };
};

/**
 * Whether an overlay is to be drawn: from the first time it is asked to be open, and from then on
 * open or closed, so its closing motion and its own state stay (as `app/deferred-door.ts` keeps the
 * overlays it opens). Set while drawing, so the first open is drawn open at once.
 */
const useDrawnOnceOpened = (open: boolean): boolean => {
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  return drawn || open;
};

const MoreMenu = ({
  message,
  meId,
  mine,
  moduleActions,
  onOpenChange,
  dormant,
}: {
  readonly message: Message;
  readonly meId: string;
  readonly mine: boolean;
  readonly moduleActions: readonly MessageActionOf[];
  readonly onOpenChange: (open: boolean) => void;
  readonly dormant: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown } = useSingleKeys();
  const actions = useActions();
  const { remove, setKnowledge } = actions;
  const { show } = useToast();
  const copyText = useCopier();
  const describe = useDescribeFailure();
  const start = useStartEditing();
  const copyLink = useCopyMessageLink();
  const scope = useWorkspaceIfAny();
  const role = scope?.role;
  const member = useJoinedChannel(scope?.workspace.id ?? '', message.channelId, scope !== null);
  const moderating = !mine && (role === 'owner' || role === 'admin');
  const quote = useQuoteReply();
  // A quote puts focus in its composer; the menu must not take it back to its button as it closes.
  const focusMoved = useRef(false);
  const selected = useRef<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const { block } = useBlocking();
  // Somebody else with an account: not the reader, and not a hook or an event, which nobody can block (D-478).
  const author =
    mine || message.sender?.id === meId || message.incomingWebhook !== undefined
      ? null
      : message.sender;
  const [reporting, setReporting] = useState(false);
  const deferred = useDeferred(
    [forwarding, setForwarding],
    [reminding, setReminding],
    [reporting, setReporting],
  );
  // Somebody else with an account: a hook's or an event's words are answered for by nobody (D-479).
  const reportable =
    mine || scope === null || message.deletedAt !== null || message.incomingWebhook !== undefined
      ? null
      : message.sender;
  // A dialog that was never asked for is not drawn: every row carries three, and a closed one draws
  // nothing but still re-renders with its row (Forward reads the channel list on every message).
  const forwardDrawn = useDrawnOnceOpened(forwarding);
  const reminderDrawn = useDrawnOnceOpened(reminding);
  const reportDrawn = useDrawnOnceOpened(reporting);
  const confirmDrawn = useDrawnOnceOpened(asking);
  const blockDrawn = useDrawnOnceOpened(blocking);

  const confirm = (): void => {
    setAsking(false);
    remove(message).catch((failure: unknown) => {
      show({ message: `${t('message.deleteFailed')} ${describe(failure)}` });
    });
  };

  return (
    <>
      <Menu
        align="end"
        side="top"
        dormant={dormant}
        onOpenChange={(open) => {
          if (open) {
            focusMoved.current = false;
            selected.current = selectedIn(message.id);
          }
          onOpenChange(open);
        }}
        returnFocus={() => {
          if (!focusMoved.current) return true;
          // Closed now: the quote's composer takes focus instead of the button (D-213).
          focusComposer(composerKey(message.channelId, message.parentId));
          return false;
        }}
        // Edit needs nothing to put focus in its editor: the bar is not drawn while a message is
        // edited, so the menu has no button to give focus back to, and the editor takes it.
        trigger={<IconButton size="bar" glyph="more" label={t('message.more')} />}
      >
        {copyLink !== null && (
          <MenuItem
            glyph="invite"
            onSelect={() => {
              copyLink(message);
            }}
          >
            {t('message.copyLink')}
          </MenuItem>
        )}
        <MenuItem
          glyph="copy"
          onSelect={() => {
            copyText(message.content);
          }}
        >
          {t('message.copyText')}
        </MenuItem>
        {member && message.parentId === null && message.deletedAt === null && (
          <MenuItem
            glyph="open-question"
            onSelect={() => {
              const input = knowledgeInput(message);
              void setKnowledge(message, {
                ...input,
                isQuestion: !input.isQuestion,
                assigneeId: null,
              }).catch((failure: unknown) => show({ message: describe(failure) }));
            }}
          >
            {t(
              message.thread?.knowledge?.isQuestion === true
                ? 'knowledge.unmark'
                : 'knowledge.mark',
            )}
          </MenuItem>
        )}
        {member && message.deletedAt === null && (
          <MenuItem
            glyph="forward"
            onSelect={() => {
              setForwarding(true);
            }}
          >
            {t('message.forward')}
          </MenuItem>
        )}
        {member && message.deletedAt === null && (
          <MenuItem
            glyph="quote"
            onSelect={() => {
              focusMoved.current = quote(message, selected.current);
            }}
          >
            {t('message.quoteReply')}
          </MenuItem>
        )}
        {member && message.deletedAt === null && (
          <MenuItem
            glyph="notifications"
            onSelect={() => {
              // Held first, so a read already waiting for its pause cannot undo it (D-212).
              holdUnread(actions, message.channelId);
              actions.markUnread(message.channelId, message.id).catch((failure: unknown) => {
                releaseUnread(actions, message.channelId);
                show({ message: `${t('message.unreadFailed')} ${describe(failure)}` });
              });
            }}
          >
            {t('message.markUnread')}
          </MenuItem>
        )}
        <SaveMenuItem message={message} />
        <PinMenuItem message={message} />
        <ReminderMenuItem
          message={message}
          onPick={() => {
            setReminding(true);
          }}
        />
        {message.deletedAt === null && (
          <ModuleMessageItems actions={moduleActions} message={message} />
        )}
        {(mine || moderating || author !== null || reportable !== null) && <MenuSeparator />}
        {reportable !== null && (
          <MenuItem
            glyph="warning"
            onSelect={() => {
              setReporting(true);
            }}
          >
            {t('report.menu')}
          </MenuItem>
        )}
        {author !== null && (
          <MenuItem
            glyph="unavailable"
            onSelect={() => {
              setBlocking(true);
            }}
          >
            {t('block.menu', { name: nameOf(author, t('user.erased')) })}
          </MenuItem>
        )}
        {mine && (
          <MenuItem
            glyph="edit"
            shortcut={shown('E')}
            onSelect={() => {
              start(message.id);
            }}
          >
            {t('message.edit')}
          </MenuItem>
        )}
        {(mine || moderating) && (
          <MenuItem
            glyph="delete"
            tone="danger"
            onSelect={() => {
              setAsking(true);
            }}
          >
            {t('message.delete')}
          </MenuItem>
        )}
      </Menu>
      {member && deferred !== null && forwardDrawn && (
        <deferred.ForwardDialog message={message} open={forwarding} onOpenChange={setForwarding} />
      )}
      {deferred !== null && reminderDrawn && (
        <deferred.ReminderDialog message={message} open={reminding} onOpenChange={setReminding} />
      )}
      {author !== null && blockDrawn && (
        <BlockPersonDialog
          person={author}
          open={blocking}
          onOpenChange={setBlocking}
          onConfirm={() => {
            block(author);
          }}
        />
      )}
      {reportable !== null && deferred !== null && reportDrawn && (
        <deferred.ReportDialog
          subject={{ person: reportable, message }}
          open={reporting}
          onOpenChange={setReporting}
        />
      )}
      {confirmDrawn && (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('message.deleteTitle')}
          description={t(moderating ? 'message.deleteBodyModerated' : 'message.deleteBody')}
          confirmLabel={t('message.delete')}
          confirmGlyph="delete"
          onConfirm={confirm}
        />
      )}
    </>
  );
};
